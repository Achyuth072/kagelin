import { withCollectionLock } from "@/lib/sync/orchestrator";
import { sha256Hex } from "./hash";
import { foldVaultPath, getVaultFileKind, normalizeVaultPath } from "./paths";
import {
  VaultConflictError,
  VaultInvalidPathError,
  VaultPermissionError,
  VaultQuotaError,
  VaultUnavailableError,
  type NoteVaultAdapter,
  type VaultCapabilities,
  type VaultFileMeta,
  type VaultFileRead,
} from "./types";

export type VaultOwner =
  { kind: "guest" } | { kind: "account"; userId: string };

const VALID_OWNER_ID_RE = /^[^/\\\x00-\x1f\x7f]+$/;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function isDomError(err: unknown, name: string): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { name?: unknown }).name === name
  );
}

function mapOpfsError(err: unknown): never {
  if (
    err instanceof VaultInvalidPathError ||
    err instanceof VaultConflictError ||
    err instanceof VaultPermissionError ||
    err instanceof VaultQuotaError ||
    err instanceof VaultUnavailableError
  ) {
    throw err;
  }
  if (isDomError(err, "SecurityError")) {
    throw new VaultUnavailableError(
      "OPFS is unavailable in this browser context",
    );
  }
  if (isDomError(err, "QuotaExceededError")) {
    throw new VaultQuotaError("Browser storage quota exceeded");
  }
  if (isDomError(err, "NotAllowedError")) {
    throw new VaultPermissionError("Storage permission denied");
  }
  throw err;
}

function assertOwnerSegments(owner: VaultOwner): {
  segments: string[];
  key: string;
} {
  if (owner.kind === "guest") {
    return { segments: ["vault", "guest"], key: "guest" };
  }
  const id = owner.userId.trim();
  if (!id || id === "." || id.includes("..") || !VALID_OWNER_ID_RE.test(id)) {
    throw new VaultInvalidPathError(`Invalid vault owner ID: ${owner.userId}`);
  }
  return { segments: ["vault", "accounts", id], key: `account:${id}` };
}

export function isOpfsAvailable(): boolean {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.storage?.getDirectory !== "function"
  ) {
    return false;
  }
  if (
    typeof FileSystemFileHandle !== "undefined" &&
    typeof FileSystemFileHandle.prototype?.createWritable !== "function"
  ) {
    return false;
  }
  return true;
}

export async function removeOpfsVault(owner: VaultOwner): Promise<void> {
  const { segments } = assertOwnerSegments(owner);
  if (
    typeof navigator === "undefined" ||
    typeof navigator.storage?.getDirectory !== "function"
  ) {
    return;
  }
  try {
    let dir = await navigator.storage.getDirectory();
    for (let i = 0; i < segments.length - 1; i += 1) {
      dir = await dir.getDirectoryHandle(segments[i], { create: false });
    }
    await dir.removeEntry(segments[segments.length - 1], { recursive: true });
  } catch (err) {
    if (isDomError(err, "NotFoundError")) return;
    throw err;
  }
}

function assertCreateWritablePrototype(): void {
  if (
    typeof FileSystemFileHandle !== "undefined" &&
    typeof FileSystemFileHandle.prototype?.createWritable !== "function"
  ) {
    throw new VaultUnavailableError(
      "OPFS createWritable() is not supported in this browser",
    );
  }
}

async function findEntryFolded(
  dir: FileSystemDirectoryHandle,
  targetName: string,
): Promise<{ name: string; kind: FileSystemHandleKind } | null> {
  const lower = targetName.toLowerCase();
  for await (const [name, handle] of dir.entries()) {
    if (name.toLowerCase() === lower) {
      return { name, kind: handle.kind };
    }
  }
  return null;
}

async function walkDirs(
  start: FileSystemDirectoryHandle,
  segments: string[],
  create: boolean,
  checkCaseCollision = false,
): Promise<FileSystemDirectoryHandle | null> {
  let current = start;
  for (const seg of segments) {
    if (checkCaseCollision) {
      const match = await findEntryFolded(current, seg);
      if (match && (match.name !== seg || match.kind !== "directory")) {
        throw new VaultConflictError(
          `Directory collides case-insensitively with ${match.name}`,
        );
      }
    }
    try {
      current = await current.getDirectoryHandle(seg, { create });
    } catch (err) {
      if (!create && isDomError(err, "NotFoundError")) return null;
      mapOpfsError(err);
    }
  }
  return current;
}

async function readMetaAndBytes(path: string, file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const meta: VaultFileMeta = {
    path,
    kind: getVaultFileKind(path),
    version: await sha256Hex(bytes),
    sizeBytes: bytes.byteLength,
    updatedAt: new Date(file.lastModified).toISOString(),
  };
  return { meta, bytes };
}

function assertExpectedVersion(
  path: string,
  actual: string | undefined,
  expected: string | undefined,
): void {
  if (expected !== undefined && actual !== expected) {
    throw new VaultConflictError(`Version mismatch for ${path}`, actual);
  }
}

export class OpfsVaultAdapter implements NoteVaultAdapter {
  readonly capabilities: VaultCapabilities = {
    kind: "opfs",
    userOwnedDisk: false,
    cloudSynced: false,
    requiresPermissionReverify: false,
  };

  private readonly rootSegments: string[];
  private readonly ownerKey: string;
  private persistAttempted = false;

  constructor(owner: VaultOwner) {
    const resolved = assertOwnerSegments(owner);
    this.rootSegments = resolved.segments;
    this.ownerKey = resolved.key;
  }

  private async withLocks<T>(
    paths: string[],
    fn: () => Promise<T>,
  ): Promise<T> {
    const keys = Array.from(
      new Set(paths.map((p) => `vault:${this.ownerKey}:${foldVaultPath(p)}`)),
    ).sort();
    const run = (i: number): Promise<T> =>
      i >= keys.length ? fn() : withCollectionLock(keys[i], () => run(i + 1));
    return run(0);
  }

  private async getOwnerRoot(
    create: boolean,
  ): Promise<FileSystemDirectoryHandle | null> {
    if (
      typeof navigator === "undefined" ||
      typeof navigator.storage?.getDirectory !== "function"
    ) {
      throw new VaultUnavailableError("OPFS is unavailable in this browser");
    }
    try {
      const root = await navigator.storage.getDirectory();
      if (!this.persistAttempted) {
        this.persistAttempted = true;
        void navigator.storage.persist?.().catch(() => undefined);
      }
      return await walkDirs(root, this.rootSegments, create);
    } catch (err) {
      mapOpfsError(err);
    }
  }

  private async readExact(root: FileSystemDirectoryHandle, normalized: string) {
    const segments = normalized.split("/");
    const parent = await walkDirs(root, segments.slice(0, -1), false);
    if (!parent) return null;
    const fileName = segments[segments.length - 1];
    try {
      const handle = await parent.getFileHandle(fileName, { create: false });
      const { meta, bytes } = await readMetaAndBytes(
        normalized,
        await handle.getFile(),
      );
      return { parent, fileName, meta, bytes };
    } catch (err) {
      if (isDomError(err, "NotFoundError")) return null;
      mapOpfsError(err);
    }
  }

  private async writeBytes(
    parent: FileSystemDirectoryHandle,
    fileName: string,
    path: string,
    bytes: Uint8Array,
    removeOnError = false,
  ): Promise<VaultFileMeta> {
    assertCreateWritablePrototype();
    try {
      const handle = await parent.getFileHandle(fileName, { create: true });
      if (typeof handle.createWritable !== "function") {
        if (removeOnError) {
          await parent.removeEntry(fileName).catch(() => undefined);
        }
        throw new VaultUnavailableError(
          "OPFS createWritable() is not supported in this browser",
        );
      }
      let writable: FileSystemWritableFileStream | undefined;
      try {
        writable = await handle.createWritable();
        await writable.write(new Uint8Array(bytes));
        await writable.close();
      } catch (writeErr) {
        await writable?.abort?.().catch(() => undefined);
        // Remove the empty entry left by getFileHandle({ create: true }) on new-file failure.
        if (removeOnError) {
          await parent.removeEntry(fileName).catch(() => undefined);
        }
        throw writeErr;
      }
      const file = await handle.getFile();
      return {
        path,
        kind: getVaultFileKind(path),
        version: await sha256Hex(bytes),
        sizeBytes: bytes.byteLength,
        updatedAt: new Date(file.lastModified).toISOString(),
      };
    } catch (err) {
      mapOpfsError(err);
    }
  }

  async listFiles(): Promise<VaultFileMeta[]> {
    const root = await this.getOwnerRoot(false);
    if (!root) return [];
    const results: VaultFileMeta[] = [];
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
      for await (const [name, handle] of dir.entries()) {
        const rel = prefix ? `${prefix}/${name}` : name;
        if (handle.kind === "directory") {
          await walk(handle, rel);
          continue;
        }
        try {
          const normalized = normalizeVaultPath(rel);
          const { meta } = await readMetaAndBytes(
            normalized,
            await handle.getFile(),
          );
          results.push(meta);
        } catch (err) {
          if (!(err instanceof VaultInvalidPathError)) mapOpfsError(err);
        }
      }
    };
    try {
      await walk(root, "");
    } catch (err) {
      mapOpfsError(err);
    }
    return results.sort((a, b) => a.path.localeCompare(b.path));
  }

  async readFile(path: string): Promise<VaultFileRead | null> {
    const normalized = normalizeVaultPath(path);
    const root = await this.getOwnerRoot(false);
    const found = root ? await this.readExact(root, normalized) : null;
    return found
      ? { meta: found.meta, content: textDecoder.decode(found.bytes) }
      : null;
  }

  async writeFile(
    path: string,
    content: string,
    opts?: { expectedVersion?: string; ifNoneMatch?: boolean },
  ): Promise<VaultFileMeta> {
    const normalized = normalizeVaultPath(path);
    return this.withLocks([normalized], async () => {
      assertCreateWritablePrototype();
      const root = (await this.getOwnerRoot(true))!;
      const segments = normalized.split("/");
      const parent = (await walkDirs(root, segments.slice(0, -1), true, true))!;
      const fileName = segments[segments.length - 1];
      const match = await findEntryFolded(parent, fileName);
      if (match && (match.name !== fileName || match.kind !== "file")) {
        throw new VaultConflictError(
          `Path collides case-insensitively with ${match.name}`,
        );
      }
      const existing = match ? await this.readExact(root, normalized) : null;
      if (opts?.ifNoneMatch && existing) {
        throw new VaultConflictError(
          `File already exists: ${normalized}`,
          existing.meta.version,
        );
      }
      assertExpectedVersion(
        normalized,
        existing?.meta.version,
        opts?.expectedVersion,
      );
      return this.writeBytes(
        parent,
        fileName,
        normalized,
        textEncoder.encode(content),
        existing === null,
      );
    });
  }

  async deleteFile(
    path: string,
    opts?: { expectedVersion?: string },
  ): Promise<void> {
    const normalized = normalizeVaultPath(path);
    return this.withLocks([normalized], async () => {
      const root = await this.getOwnerRoot(false);
      const found = root ? await this.readExact(root, normalized) : null;
      if (!found) {
        assertExpectedVersion(normalized, undefined, opts?.expectedVersion);
        return;
      }
      assertExpectedVersion(
        normalized,
        found.meta.version,
        opts?.expectedVersion,
      );
      try {
        await found.parent.removeEntry(found.fileName);
      } catch (err) {
        if (!isDomError(err, "NotFoundError")) mapOpfsError(err);
      }
    });
  }

  async moveFile(
    fromPath: string,
    toPath: string,
    opts?: { expectedVersion?: string },
  ): Promise<VaultFileMeta> {
    const from = normalizeVaultPath(fromPath);
    const to = normalizeVaultPath(toPath);
    return this.withLocks([from, to], async () => {
      assertCreateWritablePrototype();
      const root = await this.getOwnerRoot(false);
      const source = root ? await this.readExact(root, from) : null;
      if (!source || !root) {
        throw new VaultConflictError(`Source file does not exist: ${from}`);
      }
      assertExpectedVersion(from, source.meta.version, opts?.expectedVersion);
      if (from === to) return source.meta;

      const caseOnlyRename = foldVaultPath(from) === foldVaultPath(to);
      const toSegments = to.split("/");
      const destParent = (await walkDirs(
        root,
        toSegments.slice(0, -1),
        true,
        !caseOnlyRename,
      ))!;
      const destFileName = toSegments[toSegments.length - 1];
      if (!caseOnlyRename) {
        const match = await findEntryFolded(destParent, destFileName);
        if (match) {
          throw new VaultConflictError(
            `Destination collides with ${match.name}`,
          );
        }
      }
      if (caseOnlyRename) {
        // Remove source before writing destination so case-insensitive OPFS
        // backends (macOS/Windows) don't delete the newly written entry.
        try {
          await source.parent.removeEntry(source.fileName);
        } catch (err) {
          if (!isDomError(err, "NotFoundError")) mapOpfsError(err);
        }
        try {
          return await this.writeBytes(
            destParent,
            destFileName,
            to,
            source.bytes,
            false,
          );
        } catch (err) {
          // Best-effort rollback of source if destination write fails.
          await this.writeBytes(
            source.parent,
            source.fileName,
            from,
            source.bytes,
            false,
          ).catch(() => {});
          throw err;
        }
      }

      const movedMeta = await this.writeBytes(
        destParent,
        destFileName,
        to,
        source.bytes,
        true,
      );
      try {
        await source.parent.removeEntry(source.fileName);
      } catch (err) {
        if (!isDomError(err, "NotFoundError")) mapOpfsError(err);
      }
      return movedMeta;
    });
  }
}
