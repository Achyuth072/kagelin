// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OpfsVaultAdapter } from "@/lib/vault/opfs-adapter";
import { RestVaultAdapter } from "@/lib/vault/rest-adapter";
import {
  VaultConflictError,
  VaultInvalidPathError,
  VaultQuotaError,
  type NoteVaultAdapter,
} from "@/lib/vault/types";
import { createSelfHostedApp } from "@/server/app";
import { resetAuthRateLimitForTesting } from "@/server/auth/rate-limit";
import { loadOrCreateSecrets } from "@/server/auth/secrets";
import { openDatabase } from "@/server/db/connection";
import { createPushScheduler } from "@/server/scheduler/pushScheduler";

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

function createMemoryOpfsRoot(): FileSystemDirectoryHandle {
  const notFound = (name: string) =>
    new DOMException(`Entry not found: ${name}`, "NotFoundError");

  const makeFile = (node: MockFileNode): FileSystemFileHandle =>
    ({
      kind: "file",
      name: node.name,
      getFile: async () => ({
        name: node.name,
        size: node.data.byteLength,
        lastModified: node.lastModified,
        arrayBuffer: async () => new Uint8Array(node.data).buffer,
      }),
      createWritable: async () => {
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
    }) as unknown as FileSystemFileHandle;

  const makeDir = (node: MockDirNode): FileSystemDirectoryHandle =>
    ({
      kind: "directory",
      name: node.name,
      getDirectoryHandle: async (
        name: string,
        opts?: FileSystemGetDirectoryOptions,
      ) => {
        const existing = node.children.get(name);
        if (existing) {
          if (existing.kind !== "directory") {
            throw new DOMException(`${name} is not a dir`, "TypeMismatchError");
          }
          return makeDir(existing);
        }
        if (!opts?.create) throw notFound(name);
        const created: MockDirNode = {
          kind: "directory",
          name,
          children: new Map(),
        };
        node.children.set(name, created);
        return makeDir(created);
      },
      getFileHandle: async (name: string, opts?: FileSystemGetFileOptions) => {
        const existing = node.children.get(name);
        if (existing) {
          if (existing.kind !== "file") {
            throw new DOMException(
              `${name} is not a file`,
              "TypeMismatchError",
            );
          }
          return makeFile(existing);
        }
        if (!opts?.create) throw notFound(name);
        const created: MockFileNode = {
          kind: "file",
          name,
          data: new Uint8Array(0),
          lastModified: Date.now(),
        };
        node.children.set(name, created);
        return makeFile(created);
      },
      removeEntry: async (name: string) => {
        if (!node.children.delete(name)) throw notFound(name);
      },
      entries: async function* () {
        for (const [name, child] of node.children.entries()) {
          yield [
            name,
            child.kind === "directory" ? makeDir(child) : makeFile(child),
          ] as [string, FileSystemHandle];
        }
      },
    }) as unknown as FileSystemDirectoryHandle;

  return makeDir({ kind: "directory", name: "", children: new Map() });
}

export function describeVaultAdapterContract(
  adapterName: string,
  createAdapter: () => Promise<{
    adapter: NoteVaultAdapter;
    cleanup?: () => Promise<void>;
  }>,
) {
  describe(`NoteVaultAdapter contract: ${adapterName}`, () => {
    let cleanup: (() => Promise<void>) | undefined;

    afterEach(async () => {
      await cleanup?.();
      cleanup = undefined;
    });

    const setup = async () => {
      const created = await createAdapter();
      cleanup = created.cleanup;
      return created.adapter;
    };

    it("supports create, read, list, update, and delete", async () => {
      const adapter = await setup();
      expect(await adapter.listFiles()).toEqual([]);
      expect(await adapter.readFile("Notes/missing.md")).toBeNull();

      const created = await adapter.writeFile("Notes/hello.md", "# Hello\n");
      expect(created.path).toBe("Notes/hello.md");
      expect(created.kind).toBe("note");
      expect(created.sizeBytes).toBe(
        new TextEncoder().encode("# Hello\n").byteLength,
      );
      expect(created.version).toMatch(/^[0-9a-f]{64}$/);

      const read = await adapter.readFile("Notes/hello.md");
      expect(read?.content).toBe("# Hello\n");
      expect(read?.meta.version).toBe(created.version);

      const daily = await adapter.writeFile(
        "Journal/2026/2026-12-27.md",
        "Quiet day.",
      );
      const list = await adapter.listFiles();
      expect(list.map((f) => f.path)).toEqual([daily.path, created.path]);

      const updated = await adapter.writeFile("Notes/hello.md", "# Updated\n", {
        expectedVersion: created.version,
      });
      expect(updated.version).not.toBe(created.version);

      await adapter.deleteFile("Notes/hello.md", {
        expectedVersion: updated.version,
      });
      expect(await adapter.readFile("Notes/hello.md")).toBeNull();
    });

    it("enforces ifNoneMatch and expectedVersion preconditions", async () => {
      const adapter = await setup();
      const first = await adapter.writeFile("Notes/locked.md", "v1", {
        ifNoneMatch: true,
      });

      await expect(
        adapter.writeFile("Notes/locked.md", "v2", { ifNoneMatch: true }),
      ).rejects.toThrow(VaultConflictError);

      await expect(
        adapter.writeFile("Notes/locked.md", "v2", {
          expectedVersion: "0".repeat(64),
        }),
      ).rejects.toThrow(VaultConflictError);

      await expect(
        adapter.writeFile("Notes/does-not-exist.md", "v1", {
          expectedVersion: first.version,
        }),
      ).rejects.toThrow(VaultConflictError);

      await expect(
        adapter.deleteFile("Notes/locked.md", {
          expectedVersion: "0".repeat(64),
        }),
      ).rejects.toThrow(VaultConflictError);

      expect((await adapter.readFile("Notes/locked.md"))?.content).toBe("v1");
    });

    it("enforces case-folded path uniqueness on write and move", async () => {
      const adapter = await setup();
      await adapter.writeFile("Notes/Foo.md", "original");

      await expect(
        adapter.writeFile("Notes/foo.md", "duplicate"),
      ).rejects.toThrow(VaultConflictError);

      await adapter.writeFile("Notes/bar.md", "other");
      await expect(
        adapter.moveFile("Notes/bar.md", "Notes/FOO.md"),
      ).rejects.toThrow(VaultConflictError);

      expect((await adapter.readFile("Notes/Foo.md"))?.content).toBe(
        "original",
      );
      expect((await adapter.readFile("Notes/bar.md"))?.content).toBe("other");
    });

    it("moves files with version checks and rejects missing sources", async () => {
      const adapter = await setup();
      const meta = await adapter.writeFile("Notes/draft.md", "draft body");

      await expect(
        adapter.moveFile("Notes/missing.md", "Notes/dest.md"),
      ).rejects.toThrow(VaultConflictError);

      await expect(
        adapter.moveFile("Notes/draft.md", "Notes/final.md", {
          expectedVersion: "0".repeat(64),
        }),
      ).rejects.toThrow(VaultConflictError);

      const moved = await adapter.moveFile("Notes/draft.md", "Notes/final.md", {
        expectedVersion: meta.version,
      });
      expect(moved.path).toBe("Notes/final.md");
      expect(moved.version).toBe(meta.version);
      expect(await adapter.readFile("Notes/draft.md")).toBeNull();
      expect((await adapter.readFile("Notes/final.md"))?.content).toBe(
        "draft body",
      );
    });

    it("rejects invalid paths across operations", async () => {
      const adapter = await setup();
      await expect(adapter.readFile("../secret.md")).rejects.toThrow(
        VaultInvalidPathError,
      );
      await expect(adapter.writeFile("/Notes/a.md", "x")).rejects.toThrow(
        VaultInvalidPathError,
      );
      await expect(adapter.deleteFile("Notes\\a.md")).rejects.toThrow(
        VaultInvalidPathError,
      );
      await expect(
        adapter.moveFile("Notes/a.md", "Other/b.md"),
      ).rejects.toThrow(VaultInvalidPathError);
    });

    it("treats deleting an absent file without expectedVersion as a no-op", async () => {
      const adapter = await setup();
      await expect(
        adapter.deleteFile("Notes/absent.md"),
      ).resolves.toBeUndefined();
      await expect(
        adapter.deleteFile("Notes/absent.md", {
          expectedVersion: "0".repeat(64),
        }),
      ).rejects.toThrow(VaultConflictError);
    });
  });
}

describeVaultAdapterContract("OpfsVaultAdapter", async () => {
  const root = createMemoryOpfsRoot();
  vi.stubGlobal("navigator", {
    storage: {
      getDirectory: async () => root,
      persist: async () => true,
    },
  });
  return {
    adapter: new OpfsVaultAdapter({ kind: "guest" }),
    cleanup: async () => {
      vi.unstubAllGlobals();
    },
  };
});

async function createSelfHostedVaultFixture() {
  resetAuthRateLimitForTesting();
  const tmpRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "kagelin-rest-vault-contract-"),
  );
  const vaultDir = path.join(tmpRoot, "vault");
  const kagelinDb = await openDatabase({
    dbPath: ":memory:",
    skipCheckpointTimer: true,
  });
  const secrets = loadOrCreateSecrets(":memory:");
  const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
  const app = createSelfHostedApp({
    db: kagelinDb.db,
    secrets,
    pushScheduler,
    walMode: kagelinDb.walMode,
    vaultDir,
  });

  const setupRes = await app.request("http://localhost/api/v1/auth/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "owner@example.com",
      password: "super-secure-password",
    }),
  });
  expect(setupRes.status).toBe(201);
  const cookie = setupRes.headers.get("set-cookie")!.split(";")[0];

  const seenCredentials: Array<RequestCredentials | undefined> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    seenCredentials.push(init?.credentials);
    const headers = new Headers(init?.headers);
    headers.set("Cookie", cookie);
    headers.set("Origin", "http://localhost");
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const url = rawUrl.startsWith("http")
      ? rawUrl
      : `http://localhost${rawUrl}`;
    return app.request(url, { ...init, headers });
  };

  return {
    adapter: new RestVaultAdapter(fetchImpl),
    vaultDir,
    seenCredentials,
    cleanup: async () => {
      kagelinDb.close();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    },
  };
}

describeVaultAdapterContract("RestVaultAdapter", async () => {
  const fixture = await createSelfHostedVaultFixture();
  return {
    adapter: fixture.adapter,
    cleanup: fixture.cleanup,
  };
});

describe("RestVaultAdapter self-hosted specifics", () => {
  let cleanup: (() => Promise<void>) | undefined;

  afterEach(async () => {
    await cleanup?.();
    cleanup = undefined;
  });

  it("exposes rest capabilities with cloudSynced=true and sends credentials: include on every request", async () => {
    const fixture = await createSelfHostedVaultFixture();
    cleanup = fixture.cleanup;
    const { adapter, seenCredentials } = fixture;

    expect(adapter.capabilities).toEqual({
      kind: "rest",
      userOwnedDisk: false,
      cloudSynced: true,
      requiresPermissionReverify: false,
    });

    await adapter.listFiles();
    const meta = await adapter.writeFile("Notes/hello.md", "hi");
    await adapter.readFile("Notes/hello.md");
    await adapter.search("hi");
    await adapter.moveFile("Notes/hello.md", "Notes/world.md", {
      expectedVersion: meta.version,
    });
    await adapter.deleteFile("Notes/world.md", {
      expectedVersion: meta.version,
    });

    expect(seenCredentials.length).toBeGreaterThanOrEqual(6);
    expect(seenCredentials.every((c) => c === "include")).toBe(true);
  });

  it("detects external on-disk edits via 412 VaultConflictError and surfaces currentVersion", async () => {
    const fixture = await createSelfHostedVaultFixture();
    cleanup = fixture.cleanup;
    const { adapter, vaultDir } = fixture;

    const initial = await adapter.writeFile("Notes/shared.md", "v1");
    fs.writeFileSync(
      path.join(vaultDir, "Notes", "shared.md"),
      "external edit",
      "utf8",
    );

    const err = await adapter
      .writeFile("Notes/shared.md", "stale write", {
        expectedVersion: initial.version,
      })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(VaultConflictError);
    const conflict = err as VaultConflictError;
    expect(conflict.currentVersion).toMatch(/^[0-9a-f]{64}$/);
    expect(conflict.currentVersion).not.toBe(initial.version);
  });

  it("maps 400 to VaultInvalidPathError, 413 to VaultQuotaError, and delegates search to /api/v1/notes/search", async () => {
    const fixture = await createSelfHostedVaultFixture();
    cleanup = fixture.cleanup;
    const { adapter } = fixture;

    await expect(
      adapter.writeFile("Notes/big.md", "x".repeat(1024 * 1024 + 10)),
    ).rejects.toThrow(VaultQuotaError);

    const badAssetAdapter = new RestVaultAdapter(async () =>
      Response.json(
        { error: { code: "INVALID_PATH", message: "bad path" } },
        { status: 400 },
      ),
    );
    await expect(badAssetAdapter.listFiles()).rejects.toThrow(
      VaultInvalidPathError,
    );

    await adapter.writeFile(
      "Notes/roadmap.md",
      "---\ntitle: Vault Plan\n---\nRest adapter contract parity.",
    );
    const hits = await adapter.search("contract parity");
    expect(hits).toHaveLength(1);
    expect(hits[0].path).toBe("Notes/roadmap.md");
    expect(hits[0].title).toBe("Vault Plan");
  });
});
