import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { useMigrationStrategy } from "@/lib/hooks/useMigrationStrategy";
import { useAuth } from "@/components/AuthProvider";
import { createClient } from "@/lib/supabase/client";
import { migrationIntent } from "@/lib/migration/intent";
import { STORAGE_KEY as GUEST_DATA_STORAGE_KEY } from "@/lib/mock/mock-store";
import { OpfsVaultAdapter } from "@/lib/vault/opfs-adapter";
import { notify } from "@/lib/notify";

vi.mock("@/components/AuthProvider", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/notify", () => ({
  notify: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/telemetry/client", () => ({ trackSignupCompleted: vi.fn() }));

const idbStore = new Map<string, unknown>();
vi.mock("idb-keyval", () => ({
  get: vi.fn(async (key: string) => idbStore.get(key)),
  set: vi.fn(async (key: string, value: unknown) => {
    idbStore.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    idbStore.delete(key);
  }),
}));

interface MockFileNode {
  kind: "file";
  name: string;
  data: Uint8Array;
  lastModified: number;
}

interface MockDirNode {
  kind: "directory";
  name: string;
  children: Map<string, MockFileNode | MockDirNode>;
}

function notFound(name: string): DOMException {
  return new DOMException(`Entry not found: ${name}`, "NotFoundError");
}

function createMemoryOpfs(opts?: {
  shouldFailWrite?: (dirName: string, fileName: string) => DOMException | null;
}) {
  const rootNode: MockDirNode = {
    kind: "directory",
    name: "",
    children: new Map(),
  };

  const makeFileHandle = (
    node: MockFileNode,
    parentName: string,
  ): FileSystemFileHandle => {
    return {
      kind: "file",
      name: node.name,
      getFile: async () => ({
        name: node.name,
        size: node.data.byteLength,
        lastModified: node.lastModified,
        arrayBuffer: async () => new Uint8Array(node.data).buffer,
      }),
      createWritable: async () => {
        const fail = opts?.shouldFailWrite?.(parentName, node.name);
        if (fail) throw fail;
        let staged = new Uint8Array(0);
        return {
          write: async (chunk: BufferSource | string) => {
            staged =
              typeof chunk === "string"
                ? new TextEncoder().encode(chunk)
                : chunk instanceof ArrayBuffer
                  ? new Uint8Array(chunk.slice(0))
                  : new Uint8Array(
                      chunk.buffer.slice(
                        chunk.byteOffset,
                        chunk.byteOffset + chunk.byteLength,
                      ),
                    );
          },
          close: async () => {
            node.data = staged;
            node.lastModified = Date.now();
          },
        };
      },
    } as unknown as FileSystemFileHandle;
  };

  const makeDirHandle = (node: MockDirNode): FileSystemDirectoryHandle => {
    return {
      kind: "directory",
      name: node.name,
      getDirectoryHandle: async (
        name: string,
        options?: FileSystemGetDirectoryOptions,
      ) => {
        const existing = node.children.get(name);
        if (existing) {
          if (existing.kind !== "directory") {
            throw new DOMException(
              `${name} is not a directory`,
              "TypeMismatchError",
            );
          }
          return makeDirHandle(existing);
        }
        if (!options?.create) throw notFound(name);
        const created: MockDirNode = {
          kind: "directory",
          name,
          children: new Map(),
        };
        node.children.set(name, created);
        return makeDirHandle(created);
      },
      getFileHandle: async (
        name: string,
        options?: FileSystemGetFileOptions,
      ) => {
        const existing = node.children.get(name);
        if (existing) {
          if (existing.kind !== "file") {
            throw new DOMException(
              `${name} is not a file`,
              "TypeMismatchError",
            );
          }
          return makeFileHandle(existing, node.name);
        }
        if (!options?.create) throw notFound(name);
        const created: MockFileNode = {
          kind: "file",
          name,
          data: new Uint8Array(0),
          lastModified: Date.now(),
        };
        node.children.set(name, created);
        return makeFileHandle(created, node.name);
      },
      removeEntry: async (name: string) => {
        if (!node.children.delete(name)) throw notFound(name);
      },
      entries: async function* () {
        for (const [name, child] of node.children.entries()) {
          yield [
            name,
            child.kind === "directory"
              ? makeDirHandle(child)
              : makeFileHandle(child, node.name),
          ] as [string, FileSystemHandle];
        }
      },
    } as unknown as FileSystemDirectoryHandle;
  };

  vi.stubGlobal("navigator", {
    storage: {
      getDirectory: vi.fn().mockResolvedValue(makeDirHandle(rootNode)),
      persist: vi.fn().mockResolvedValue(true),
    },
  });

  return rootNode;
}

function makeSupabaseClient(opts?: {
  hasManualProject?: boolean;
  existingTaskCount?: number;
  existingHabitCount?: number;
}) {
  const responses = [
    {
      data: opts?.hasManualProject
        ? [{ id: "p-1", name: "Work", is_inbox: false }]
        : [],
      error: null,
    },
    { data: [], error: null, count: opts?.existingTaskCount ?? 0 },
    { data: [], error: null, count: opts?.existingHabitCount ?? 0 },
  ];
  let idx = 0;
  const makeBuilder = () => {
    const result = responses[idx++] ?? { data: [], error: null, count: 0 };
    const promise = Promise.resolve(result);
    const b = promise as unknown as Record<string, unknown>;
    b.from = vi.fn(() => makeBuilder());
    b.select = vi.fn(() => b);
    b.insert = vi.fn(() => b);
    b.update = vi.fn(() => b);
    b.upsert = vi.fn(() => b);
    b.eq = vi.fn(() => b);
    b.single = vi.fn(() => b);
    b.maybeSingle = vi.fn(() => b);
    return b;
  };
  return {
    from: vi.fn(() => makeBuilder()),
  };
}

describe("useMigrationStrategy vault migration", () => {
  const mockUser = { id: "real-user-id" } as unknown as User;
  const reload = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    idbStore.clear();
    vi.stubGlobal("location", { reload });
    vi.useRealTimers();
    migrationIntent.record(mockUser.id);
    vi.mocked(useAuth).mockReturnValue({
      user: mockUser,
      isGuestMode: false,
    } as unknown as ReturnType<typeof useAuth>);
    vi.mocked(createClient).mockReturnValue(
      makeSupabaseClient() as unknown as ReturnType<typeof createClient>,
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("migrates guest vault files even when GUEST_DATA_STORAGE_KEY is absent", async () => {
    createMemoryOpfs();
    const guestVault = new OpfsVaultAdapter({ kind: "guest" });
    const accountVault = new OpfsVaultAdapter({
      kind: "account",
      userId: mockUser.id,
    });
    await guestVault.writeFile("Notes/guest-only.md", "# Guest note");

    renderHook(() => useMigrationStrategy());

    await waitFor(async () => {
      expect(
        (await accountVault.readFile("Notes/guest-only.md"))?.content,
      ).toBe("# Guest note");
      expect(await guestVault.listFiles()).toEqual([]);
    });
    expect(migrationIntent.isFor(mockUser.id)).toBe(false);
    expect(notify.success).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  it("migrates guest vault files when hasRealContent is false (notes-only guest with demo seed)", async () => {
    createMemoryOpfs();
    const guestVault = new OpfsVaultAdapter({ kind: "guest" });
    const accountVault = new OpfsVaultAdapter({
      kind: "account",
      userId: mockUser.id,
    });
    await guestVault.writeFile("Journal/2026/2026-12-27.md", "Today I wrote.");
    localStorage.setItem(
      GUEST_DATA_STORAGE_KEY,
      JSON.stringify({
        tasks: [],
        habits: [],
        projects: [],
        events: [],
        habit_entries: [],
        focus_logs: [],
      }),
    );

    renderHook(() => useMigrationStrategy());

    await waitFor(async () => {
      expect(
        (await accountVault.readFile("Journal/2026/2026-12-27.md"))?.content,
      ).toBe("Today I wrote.");
      expect(await guestVault.listFiles()).toEqual([]);
    });
    expect(migrationIntent.isFor(mockUser.id)).toBe(false);
    expect(notify.success).toHaveBeenCalledTimes(1);
  });

  it("migrates guest vault files even when the target cloud account already has content, handling collisions idempotently", async () => {
    createMemoryOpfs();
    const today = new Date().toISOString().slice(0, 10);
    const guestVault = new OpfsVaultAdapter({ kind: "guest" });
    const accountVault = new OpfsVaultAdapter({
      kind: "account",
      userId: mockUser.id,
    });
    await guestVault.writeFile("Notes/same.md", "Identical");
    await accountVault.writeFile("Notes/same.md", "Identical");
    await guestVault.writeFile("Notes/clash.md", "Guest version");
    await accountVault.writeFile("Notes/clash.md", "Account version");

    localStorage.setItem(
      GUEST_DATA_STORAGE_KEY,
      JSON.stringify({
        tasks: [{ id: "g-t1", content: "Guest task", is_demo: false }],
        habits: [],
        projects: [],
        events: [],
        habit_entries: [],
        focus_logs: [],
      }),
    );

    vi.mocked(createClient).mockReturnValue(
      makeSupabaseClient({ existingTaskCount: 5 }) as unknown as ReturnType<
        typeof createClient
      >,
    );

    renderHook(() => useMigrationStrategy());

    await waitFor(async () => {
      const files = await accountVault.listFiles();
      expect(files.map((f) => f.path).sort()).toEqual([
        `Notes/clash (migrated ${today}).md`,
        "Notes/clash.md",
        "Notes/same.md",
      ]);
      expect(await guestVault.listFiles()).toEqual([]);
    });

    expect((await accountVault.readFile("Notes/clash.md"))?.content).toBe(
      "Account version",
    );
    expect(
      (await accountVault.readFile(`Notes/clash (migrated ${today}).md`))
        ?.content,
    ).toBe("Guest version");
    expect(migrationIntent.isFor(mockUser.id)).toBe(false);
    expect(notify.success).toHaveBeenCalledTimes(1);
  });

  it("keeps vault/guest intact when a write fails and retries idempotently without duplicating files", async () => {
    let failSecond = false;
    createMemoryOpfs({
      shouldFailWrite: (_dir, fileName) =>
        failSecond && fileName === "second.md"
          ? new DOMException("Disk full", "QuotaExceededError")
          : null,
    });
    const today = new Date().toISOString().slice(0, 10);
    const guestVault = new OpfsVaultAdapter({ kind: "guest" });
    const accountVault = new OpfsVaultAdapter({
      kind: "account",
      userId: mockUser.id,
    });
    await guestVault.writeFile("Notes/first.md", "First");
    await guestVault.writeFile("Notes/second.md", "Second");
    await accountVault.writeFile("Notes/first.md", "Account first");
    failSecond = true;

    const firstMount = renderHook(() => useMigrationStrategy());

    await waitFor(() => {
      expect(notify.error).toHaveBeenCalledTimes(1);
    });
    // Guest files MUST remain intact until all destination writes succeed.
    expect((await guestVault.listFiles()).map((f) => f.path).sort()).toEqual([
      "Notes/first.md",
      "Notes/second.md",
    ]);
    expect(migrationIntent.isFor(mockUser.id)).toBe(true);
    firstMount.unmount();

    // Simulate reload retry after quota issue clears.
    failSecond = false;
    renderHook(() => useMigrationStrategy());

    await waitFor(async () => {
      expect(await guestVault.listFiles()).toEqual([]);
      const files = await accountVault.listFiles();
      expect(files.map((f) => f.path).sort()).toEqual([
        `Notes/first (migrated ${today}).md`,
        "Notes/first.md",
        "Notes/second.md",
      ]);
    });
    expect(migrationIntent.isFor(mockUser.id)).toBe(false);
  });
});
