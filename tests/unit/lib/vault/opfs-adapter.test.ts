import { afterEach, describe, expect, it, vi } from "vitest";
import { OpfsVaultAdapter } from "@/lib/vault/opfs-adapter";
import {
  VaultConflictError,
  VaultPermissionError,
  VaultQuotaError,
  VaultUnavailableError,
} from "@/lib/vault/types";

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

function makeFileHandle(
  node: MockFileNode,
  opts?: {
    omitCreateWritable?: boolean;
    writeError?: DOMException;
  },
): FileSystemFileHandle {
  const handle: Record<string, unknown> = {
    kind: "file",
    name: node.name,
    getFile: async () => ({
      name: node.name,
      size: node.data.byteLength,
      lastModified: node.lastModified,
      arrayBuffer: async () => new Uint8Array(node.data).buffer,
    }),
  };
  if (!opts?.omitCreateWritable) {
    handle.createWritable = async () => {
      if (opts?.writeError) throw opts.writeError;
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
    };
  }
  return handle as unknown as FileSystemFileHandle;
}

function makeDirHandle(
  node: MockDirNode,
  opts?: {
    omitCreateWritable?: boolean;
    writeError?: DOMException;
  },
): FileSystemDirectoryHandle {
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
        return makeDirHandle(existing, opts);
      }
      if (!options?.create) throw notFound(name);
      const created: MockDirNode = {
        kind: "directory",
        name,
        children: new Map(),
      };
      node.children.set(name, created);
      return makeDirHandle(created, opts);
    },
    getFileHandle: async (name: string, options?: FileSystemGetFileOptions) => {
      const existing = node.children.get(name);
      if (existing) {
        if (existing.kind !== "file") {
          throw new DOMException(`${name} is not a file`, "TypeMismatchError");
        }
        return makeFileHandle(existing, opts);
      }
      if (!options?.create) throw notFound(name);
      const created: MockFileNode = {
        kind: "file",
        name,
        data: new Uint8Array(0),
        lastModified: Date.now(),
      };
      node.children.set(name, created);
      return makeFileHandle(created, opts);
    },
    removeEntry: async (name: string) => {
      if (!node.children.delete(name)) throw notFound(name);
    },
    entries: async function* () {
      for (const [name, child] of node.children.entries()) {
        yield [
          name,
          child.kind === "directory"
            ? makeDirHandle(child, opts)
            : makeFileHandle(child, opts),
        ] as [string, FileSystemHandle];
      }
    },
  } as unknown as FileSystemDirectoryHandle;
}

function stubOpfs(opts?: {
  omitCreateWritable?: boolean;
  getDirectoryError?: DOMException;
  writeError?: DOMException;
}) {
  const rootNode: MockDirNode = {
    kind: "directory",
    name: "",
    children: new Map(),
  };
  const persist = vi.fn().mockResolvedValue(true);
  const getDirectory = opts?.getDirectoryError
    ? vi.fn().mockRejectedValue(opts.getDirectoryError)
    : vi.fn().mockResolvedValue(makeDirHandle(rootNode, opts));

  vi.stubGlobal("navigator", {
    storage: { getDirectory, persist },
  });

  return { rootNode, getDirectory, persist };
}

describe("OpfsVaultAdapter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("isolates guest and account vaults under vault/guest/ and vault/accounts/<userId>/", async () => {
    const { rootNode, persist } = stubOpfs();
    const guest = new OpfsVaultAdapter({ kind: "guest" });
    const alice = new OpfsVaultAdapter({ kind: "account", userId: "alice-1" });
    const bob = new OpfsVaultAdapter({ kind: "account", userId: "bob-2" });

    await guest.writeFile("Notes/shared.md", "guest content");
    await alice.writeFile("Notes/shared.md", "alice content");
    await bob.writeFile("Notes/shared.md", "bob content");

    expect((await guest.readFile("Notes/shared.md"))?.content).toBe(
      "guest content",
    );
    expect((await alice.readFile("Notes/shared.md"))?.content).toBe(
      "alice content",
    );
    expect((await bob.readFile("Notes/shared.md"))?.content).toBe(
      "bob content",
    );

    const vaultDir = rootNode.children.get("vault") as MockDirNode;
    expect(vaultDir.children.has("guest")).toBe(true);
    const accountsDir = vaultDir.children.get("accounts") as MockDirNode;
    expect(accountsDir.children.has("alice-1")).toBe(true);
    expect(accountsDir.children.has("bob-2")).toBe(true);
    expect(persist).toHaveBeenCalledTimes(3);
  });

  it("throws VaultUnavailableError when navigator.storage.getDirectory is missing", async () => {
    vi.stubGlobal("navigator", {});
    const adapter = new OpfsVaultAdapter({ kind: "guest" });

    await expect(adapter.listFiles()).rejects.toThrow(VaultUnavailableError);
    await expect(adapter.writeFile("Notes/a.md", "hi")).rejects.toThrow(
      VaultUnavailableError,
    );
  });

  it("throws VaultUnavailableError on Safari/Private Browsing SecurityError", async () => {
    stubOpfs({
      getDirectoryError: new DOMException("Private mode", "SecurityError"),
    });
    const adapter = new OpfsVaultAdapter({ kind: "guest" });

    await expect(adapter.readFile("Notes/a.md")).rejects.toThrow(
      VaultUnavailableError,
    );
  });

  it("throws VaultUnavailableError when createWritable is missing on file handles", async () => {
    stubOpfs({ omitCreateWritable: true });
    const adapter = new OpfsVaultAdapter({ kind: "guest" });

    await expect(adapter.writeFile("Notes/a.md", "hi")).rejects.toThrow(
      VaultUnavailableError,
    );
  });

  it("throws VaultUnavailableError when FileSystemFileHandle.prototype.createWritable is absent", async () => {
    stubOpfs();
    vi.stubGlobal("FileSystemFileHandle", class {});
    const adapter = new OpfsVaultAdapter({ kind: "guest" });

    await expect(adapter.writeFile("Notes/a.md", "hi")).rejects.toThrow(
      VaultUnavailableError,
    );
  });

  it("maps QuotaExceededError and NotAllowedError to typed vault errors", async () => {
    stubOpfs({
      writeError: new DOMException("Full", "QuotaExceededError"),
    });
    const quotaAdapter = new OpfsVaultAdapter({ kind: "guest" });
    await expect(quotaAdapter.writeFile("Notes/a.md", "hi")).rejects.toThrow(
      VaultQuotaError,
    );

    stubOpfs({
      writeError: new DOMException("Denied", "NotAllowedError"),
    });
    const permAdapter = new OpfsVaultAdapter({ kind: "guest" });
    await expect(permAdapter.writeFile("Notes/a.md", "hi")).rejects.toThrow(
      VaultPermissionError,
    );
  });

  it("serializes concurrent writes to the same path with per-path locking", async () => {
    stubOpfs();
    const adapter = new OpfsVaultAdapter({ kind: "guest" });
    const initial = await adapter.writeFile("Notes/race.md", "v0");

    const results = await Promise.allSettled([
      adapter.writeFile("Notes/race.md", "v1", {
        expectedVersion: initial.version,
      }),
      adapter.writeFile("Notes/race.md", "v2", {
        expectedVersion: initial.version,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
      VaultConflictError,
    );
  });

  it("exposes expected OPFS capabilities", () => {
    const adapter = new OpfsVaultAdapter({ kind: "guest" });
    expect(adapter.capabilities).toEqual({
      kind: "opfs",
      userOwnedDisk: false,
      cloudSynced: false,
      requiresPermissionReverify: false,
    });
  });

  it("rejects invalid account owner IDs", async () => {
    stubOpfs();
    expect(
      () => new OpfsVaultAdapter({ kind: "account", userId: "../evil" }),
    ).toThrow();
  });
});
