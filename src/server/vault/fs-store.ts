import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { parseFrontmatter } from "@/lib/vault/frontmatter";
import {
  foldVaultPath,
  getVaultFileKind,
  normalizeVaultPath,
} from "@/lib/vault/paths";
import { extractSearchSnippet } from "@/lib/vault/search";
import {
  VaultConflictError,
  VaultInvalidPathError,
  type VaultFileMeta,
  type VaultFileRead,
  type VaultSearchHit,
} from "@/lib/vault/types";

export const MAX_NOTE_BYTES = 1024 * 1024;
export const MAX_ASSET_BYTES = 10 * 1024 * 1024;
export const ASSET_FILENAME_RE = /^[0-9a-f]{16}\.[a-z0-9]{1,10}$/;
export const RASTER_CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

const VAULT_ROOT_DIRS = ["Journal", "Notes", "assets"] as const;
const TMP_DIR_NAME = ".tmp";
const O_NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;

export class VaultPathCollisionError extends VaultConflictError {
  constructor(message: string, currentVersion?: string) {
    super(message, currentVersion);
    this.name = "VaultPathCollisionError";
  }
}

export class VaultPayloadTooLargeError extends Error {
  constructor(message = "Payload too large") {
    super(message);
    this.name = "VaultPayloadTooLargeError";
  }
}

export class VaultAssetMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultAssetMismatchError";
  }
}

export interface VaultWriteOptions {
  expectedVersion?: string;
  ifNoneMatch?: boolean;
}

export interface VaultFsStore {
  readonly vaultDir: string;
  listFiles(): Promise<VaultFileMeta[]>;
  readFile(rawPath: string): Promise<VaultFileRead | null>;
  writeFile(
    rawPath: string,
    content: string,
    opts?: VaultWriteOptions,
  ): Promise<{ meta: VaultFileMeta; created: boolean }>;
  deleteFile(
    rawPath: string,
    opts?: { expectedVersion?: string },
  ): Promise<boolean>;
  moveFile(
    rawFromPath: string,
    rawToPath: string,
    opts?: { expectedVersion?: string },
  ): Promise<VaultFileMeta>;
  search(query: string): Promise<VaultSearchHit[]>;
  readAsset(
    filename: string,
  ): Promise<{ data: Buffer; meta: VaultFileMeta; ext: string } | null>;
  writeAsset(
    filename: string,
    data: Buffer,
  ): Promise<{ meta: VaultFileMeta; created: boolean }>;
  deleteAsset(filename: string): Promise<boolean>;
}

interface HashCacheEntry {
  mtimeMs: number;
  sizeBytes: number;
  sha256: string;
}

export function isEnoent(err: unknown): boolean {
  return (err as NodeJS.ErrnoException)?.code === "ENOENT";
}

function isEloop(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException)?.code;
  return code === "ELOOP" || code === "EISDIR";
}

function sha256Hex(data: Buffer | Uint8Array): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function deriveTitle(vaultPath: string, frontmatterTitle?: string): string {
  if (frontmatterTitle?.trim()) return frontmatterTitle.trim();
  const base = path.posix.basename(vaultPath);
  return base.endsWith(".md") ? base.slice(0, -3) : base;
}

export function detectRasterExtension(data: Buffer): string | null {
  if (
    data.length >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47 &&
    data[4] === 0x0d &&
    data[5] === 0x0a &&
    data[6] === 0x1a &&
    data[7] === 0x0a
  ) {
    return "png";
  }
  if (
    data.length >= 3 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff
  ) {
    return "jpg";
  }
  if (
    data.length >= 6 &&
    data
      .subarray(0, 6)
      .toString("ascii")
      .match(/^GIF8[79]a$/)
  ) {
    return "gif";
  }
  if (
    data.length >= 12 &&
    data.subarray(0, 4).toString("ascii") === "RIFF" &&
    data.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

export function isRasterExtension(ext: string): boolean {
  return Object.hasOwn(RASTER_CONTENT_TYPES, ext);
}

export function assertValidAssetFilename(filename: string): string {
  if (!ASSET_FILENAME_RE.test(filename)) {
    throw new VaultInvalidPathError(`Invalid asset filename: ${filename}`);
  }
  return filename;
}

function matchesExpectedRasterMagic(ext: string, data: Buffer): boolean {
  const detected = detectRasterExtension(data);
  if (!detected) return false;
  if (ext === "jpeg") return detected === "jpg";
  return detected === ext;
}

export function createVaultFsStore(vaultDir: string): VaultFsStore {
  const resolvedVaultDir = path.resolve(vaultDir);
  const hashCache = new Map<string, HashCacheEntry>();
  let realVaultDirCache: string | null = null;

  async function ensureRealVaultDir(): Promise<string> {
    if (realVaultDirCache) return realVaultDirCache;
    await fsp.mkdir(resolvedVaultDir, { recursive: true });
    realVaultDirCache = await fsp.realpath(resolvedVaultDir);
    return realVaultDirCache;
  }

  function assertContained(realRoot: string, candidate: string): void {
    if (!candidate.startsWith(realRoot + path.sep)) {
      throw new VaultInvalidPathError("Vault path escapes vault directory");
    }
  }

  // Walk every path segment checking lstat so symlinks are rejected before opening,
  // and verify the deepest existing ancestor resolves inside realVaultDir.
  async function resolveSafePath(
    vaultPath: string,
    opts?: { allowMissing?: boolean },
  ): Promise<{
    realRoot: string;
    absPath: string;
    existingPath: string | null;
  }> {
    const realRoot = await ensureRealVaultDir();
    const segments = vaultPath.split("/");
    let current = realRoot;
    let deepestExisting = realRoot;

    for (let i = 0; i < segments.length; i += 1) {
      current = path.join(current, segments[i]);
      try {
        const st = await fsp.lstat(current);
        if (st.isSymbolicLink()) {
          throw new VaultInvalidPathError(
            `Symlinks are not permitted inside vault: ${vaultPath}`,
          );
        }
        const realCurrent = await fsp.realpath(current);
        assertContained(realRoot, realCurrent);
        deepestExisting = realCurrent;
        if (i < segments.length - 1 && !st.isDirectory()) {
          throw new VaultInvalidPathError(
            `Vault parent path is not a directory: ${vaultPath}`,
          );
        }
      } catch (err) {
        if (isEnoent(err)) {
          if (!opts?.allowMissing) {
            return { realRoot, absPath: current, existingPath: null };
          }
          break;
        }
        throw err;
      }
    }

    const fullPath = path.join(realRoot, ...segments);
    assertContained(realRoot, fullPath);
    const realAncestor = await fsp.realpath(deepestExisting);
    if (realAncestor !== realRoot) {
      assertContained(realRoot, realAncestor);
    }
    return { realRoot, absPath: fullPath, existingPath: deepestExisting };
  }

  async function ensureParentDirs(
    realRoot: string,
    vaultPath: string,
  ): Promise<void> {
    const segments = vaultPath.split("/").slice(0, -1);
    let current = realRoot;
    for (const seg of segments) {
      current = path.join(current, seg);
      try {
        const st = await fsp.lstat(current);
        if (st.isSymbolicLink() || !st.isDirectory()) {
          throw new VaultInvalidPathError(
            `Invalid parent directory in vault: ${vaultPath}`,
          );
        }
      } catch (err) {
        if (isEnoent(err)) {
          await fsp.mkdir(current);
        } else {
          throw err;
        }
      }
      const realCurrent = await fsp.realpath(current);
      assertContained(realRoot, realCurrent);
    }
  }

  async function readBufferNoFollow(absPath: string): Promise<{
    data: Buffer;
    stat: fs.Stats;
  } | null> {
    let fh: fsp.FileHandle | null = null;
    try {
      fh = await fsp.open(absPath, fs.constants.O_RDONLY | O_NOFOLLOW);
      const stat = await fh.stat();
      if (!stat.isFile()) {
        throw new VaultInvalidPathError("Vault target is not a regular file");
      }
      const data = await fh.readFile();
      return { data, stat };
    } catch (err) {
      if (isEnoent(err)) return null;
      if (isEloop(err)) {
        throw new VaultInvalidPathError(
          "Symlinks are not permitted inside vault",
        );
      }
      throw err;
    } finally {
      await fh?.close();
    }
  }

  function cachedHash(
    vaultPath: string,
    stat: fs.Stats,
    data?: Buffer,
  ): string | null {
    if (data) {
      const digest = sha256Hex(data);
      hashCache.set(vaultPath, {
        mtimeMs: stat.mtimeMs,
        sizeBytes: stat.size,
        sha256: digest,
      });
      return digest;
    }
    const hit = hashCache.get(vaultPath);
    if (hit && hit.mtimeMs === stat.mtimeMs && hit.sizeBytes === stat.size) {
      return hit.sha256;
    }
    return null;
  }

  async function buildMeta(
    vaultPath: string,
    absPath: string,
    stat?: fs.Stats,
    data?: Buffer,
  ): Promise<VaultFileMeta> {
    let fileStat = stat;
    let fileData = data;
    if (!fileStat) {
      const opened = await readBufferNoFollow(absPath);
      if (!opened) {
        throw new VaultInvalidPathError(`Vault file missing: ${vaultPath}`);
      }
      fileStat = opened.stat;
      fileData = opened.data;
    }
    let version = cachedHash(vaultPath, fileStat, fileData);
    if (!version) {
      const opened = await readBufferNoFollow(absPath);
      if (!opened) {
        throw new VaultInvalidPathError(`Vault file missing: ${vaultPath}`);
      }
      fileStat = opened.stat;
      version = cachedHash(vaultPath, fileStat, opened.data)!;
    }
    return {
      path: vaultPath,
      kind: getVaultFileKind(vaultPath),
      version,
      sizeBytes: fileStat.size,
      updatedAt: fileStat.mtime.toISOString(),
    };
  }

  async function atomicWrite(
    realRoot: string,
    targetAbsPath: string,
    vaultPath: string,
    data: Buffer,
  ): Promise<VaultFileMeta> {
    const tmpDir = path.join(realRoot, TMP_DIR_NAME);
    await fsp.mkdir(tmpDir, { recursive: true });
    const tmpPath = path.join(
      tmpDir,
      `${Date.now()}-${crypto.randomBytes(8).toString("hex")}.tmp`,
    );
    try {
      await fsp.writeFile(tmpPath, data, { flag: "wx", mode: 0o600 });
      await fsp.rename(tmpPath, targetAbsPath);
    } catch (err) {
      await fsp.unlink(tmpPath).catch(() => {});
      throw err;
    }
    const stat = await fsp.lstat(targetAbsPath);
    const version = sha256Hex(data);
    hashCache.set(vaultPath, {
      mtimeMs: stat.mtimeMs,
      sizeBytes: stat.size,
      sha256: version,
    });
    return {
      path: vaultPath,
      kind: getVaultFileKind(vaultPath),
      version,
      sizeBytes: stat.size,
      updatedAt: stat.mtime.toISOString(),
    };
  }

  async function listAllPaths(realRoot: string): Promise<string[]> {
    const results: string[] = [];
    async function walk(absDir: string, relPrefix: string): Promise<void> {
      let entries: fs.Dirent[];
      try {
        entries = await fsp.readdir(absDir, { withFileTypes: true });
      } catch (err) {
        if (isEnoent(err)) return;
        throw err;
      }
      for (const entry of entries) {
        if (entry.name === TMP_DIR_NAME || entry.name.startsWith(".")) continue;
        if (entry.isSymbolicLink()) continue;
        const absEntry = path.join(absDir, entry.name);
        const relEntry = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          await walk(absEntry, relEntry);
        } else if (entry.isFile()) {
          results.push(relEntry);
        }
      }
    }
    for (const rootDir of VAULT_ROOT_DIRS) {
      const rootAbs = path.join(realRoot, rootDir);
      try {
        const st = await fsp.lstat(rootAbs);
        if (st.isSymbolicLink() || !st.isDirectory()) continue;
      } catch (err) {
        if (isEnoent(err)) continue;
        throw err;
      }
      await walk(rootAbs, rootDir);
    }
    return results;
  }

  async function assertCaseFoldedUnique(
    realRoot: string,
    targetVaultPath: string,
    ignoreExactPath?: string,
  ): Promise<void> {
    const folded = foldVaultPath(targetVaultPath);
    const existing = await listAllPaths(realRoot);
    for (const rel of existing) {
      if (rel === targetVaultPath || rel === ignoreExactPath) continue;
      if (rel.toLowerCase() === folded) {
        throw new VaultPathCollisionError(
          `Path collides case-insensitively with existing file: ${rel}`,
        );
      }
    }
  }

  async function listFiles(): Promise<VaultFileMeta[]> {
    const realRoot = await ensureRealVaultDir();
    const relPaths = await listAllPaths(realRoot);
    const metas: VaultFileMeta[] = [];
    for (const rel of relPaths) {
      let normalized: string;
      try {
        normalized = normalizeVaultPath(rel);
      } catch {
        continue;
      }
      const absPath = path.join(realRoot, ...normalized.split("/"));
      try {
        const st = await fsp.lstat(absPath);
        if (st.isSymbolicLink() || !st.isFile()) continue;
        metas.push(await buildMeta(normalized, absPath, st));
      } catch (err) {
        if (!isEnoent(err)) throw err;
      }
    }
    return metas.sort((a, b) => a.path.localeCompare(b.path));
  }

  async function readFile(rawPath: string): Promise<VaultFileRead | null> {
    const vaultPath = normalizeVaultPath(rawPath);
    const { absPath } = await resolveSafePath(vaultPath);
    const opened = await readBufferNoFollow(absPath);
    if (!opened) return null;
    const meta = await buildMeta(vaultPath, absPath, opened.stat, opened.data);
    return { meta, content: opened.data.toString("utf8") };
  }

  async function writeFile(
    rawPath: string,
    content: string,
    opts?: VaultWriteOptions,
  ): Promise<{ meta: VaultFileMeta; created: boolean }> {
    const vaultPath = normalizeVaultPath(rawPath);
    if (getVaultFileKind(vaultPath) !== "note") {
      throw new VaultInvalidPathError(
        `Use the assets endpoint for binary files: ${vaultPath}`,
      );
    }
    const buf = Buffer.from(content, "utf8");
    if (buf.byteLength > MAX_NOTE_BYTES) {
      throw new VaultPayloadTooLargeError("Note exceeds 1 MB limit");
    }

    const { realRoot, absPath } = await resolveSafePath(vaultPath, {
      allowMissing: true,
    });
    const existing = await readBufferNoFollow(absPath);

    if (opts?.ifNoneMatch && existing) {
      const actualVersion = (
        await buildMeta(vaultPath, absPath, existing.stat, existing.data)
      ).version;
      throw new VaultConflictError(
        `File already exists: ${vaultPath}`,
        actualVersion,
      );
    }

    if (opts?.expectedVersion !== undefined) {
      if (!existing) {
        throw new VaultConflictError(
          `Version mismatch: file does not exist: ${vaultPath}`,
        );
      }
      const actualVersion = (
        await buildMeta(vaultPath, absPath, existing.stat, existing.data)
      ).version;
      if (actualVersion !== opts.expectedVersion) {
        throw new VaultConflictError(
          `Version mismatch for ${vaultPath}`,
          actualVersion,
        );
      }
    }

    await assertCaseFoldedUnique(realRoot, vaultPath);

    await ensureParentDirs(realRoot, vaultPath);
    const meta = await atomicWrite(realRoot, absPath, vaultPath, buf);
    return { meta, created: !existing };
  }

  async function deleteFile(
    rawPath: string,
    opts?: { expectedVersion?: string },
  ): Promise<boolean> {
    const vaultPath = normalizeVaultPath(rawPath);
    const { absPath } = await resolveSafePath(vaultPath);
    const existing = await readBufferNoFollow(absPath);
    if (!existing) return false;
    if (opts?.expectedVersion !== undefined) {
      const actualVersion = (
        await buildMeta(vaultPath, absPath, existing.stat, existing.data)
      ).version;
      if (actualVersion !== opts.expectedVersion) {
        throw new VaultConflictError(
          `Version mismatch for ${vaultPath}`,
          actualVersion,
        );
      }
    }
    await fsp.unlink(absPath);
    hashCache.delete(vaultPath);
    return true;
  }

  async function moveFile(
    rawFromPath: string,
    rawToPath: string,
    opts?: { expectedVersion?: string },
  ): Promise<VaultFileMeta> {
    const fromPath = normalizeVaultPath(rawFromPath);
    const toPath = normalizeVaultPath(rawToPath);
    if (getVaultFileKind(fromPath) !== getVaultFileKind(toPath)) {
      throw new VaultInvalidPathError("Cannot move between notes and assets");
    }
    const fromResolved = await resolveSafePath(fromPath);
    const source = await readBufferNoFollow(fromResolved.absPath);
    if (!source) {
      const err = new Error(
        `File not found: ${fromPath}`,
      ) as NodeJS.ErrnoException;
      err.code = "ENOENT";
      throw err;
    }
    const sourceMeta = await buildMeta(
      fromPath,
      fromResolved.absPath,
      source.stat,
      source.data,
    );
    if (
      opts?.expectedVersion !== undefined &&
      sourceMeta.version !== opts.expectedVersion
    ) {
      throw new VaultConflictError(
        `Version mismatch for ${fromPath}`,
        sourceMeta.version,
      );
    }

    if (fromPath === toPath) return sourceMeta;

    const toResolved = await resolveSafePath(toPath, { allowMissing: true });
    const targetExists = await readBufferNoFollow(toResolved.absPath);
    if (targetExists && fromPath.toLowerCase() !== toPath.toLowerCase()) {
      const targetMeta = await buildMeta(
        toPath,
        toResolved.absPath,
        targetExists.stat,
        targetExists.data,
      );
      throw new VaultPathCollisionError(
        `Destination already exists: ${toPath}`,
        targetMeta.version,
      );
    }
    await assertCaseFoldedUnique(toResolved.realRoot, toPath, fromPath);
    await ensureParentDirs(toResolved.realRoot, toPath);
    await fsp.rename(fromResolved.absPath, toResolved.absPath);
    hashCache.delete(fromPath);
    const movedStat = await fsp.lstat(toResolved.absPath);
    hashCache.set(toPath, {
      mtimeMs: movedStat.mtimeMs,
      sizeBytes: movedStat.size,
      sha256: sourceMeta.version,
    });
    return {
      path: toPath,
      kind: getVaultFileKind(toPath),
      version: sourceMeta.version,
      sizeBytes: movedStat.size,
      updatedAt: movedStat.mtime.toISOString(),
    };
  }

  async function search(query: string): Promise<VaultSearchHit[]> {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    const realRoot = await ensureRealVaultDir();
    const relPaths = await listAllPaths(realRoot);
    const metaHits: VaultSearchHit[] = [];
    const bodyHits: VaultSearchHit[] = [];

    for (const rel of relPaths) {
      if (!rel.endsWith(".md") || rel.startsWith("assets/")) continue;
      let vaultPath: string;
      try {
        vaultPath = normalizeVaultPath(rel);
      } catch {
        continue;
      }
      const absPath = path.join(realRoot, ...vaultPath.split("/"));
      const opened = await readBufferNoFollow(absPath);
      if (!opened) continue;
      const content = opened.data.toString("utf8");
      const { frontmatter, body } = parseFrontmatter(content);
      const title = deriveTitle(vaultPath, frontmatter.title);
      const updatedAt = opened.stat.mtime.toISOString();
      const titleOrPathMatch =
        title.toLowerCase().includes(needle) ||
        vaultPath.toLowerCase().includes(needle);
      const bodyMatch = body.toLowerCase().includes(needle);

      if (titleOrPathMatch) {
        metaHits.push({
          path: vaultPath,
          title,
          snippet: bodyMatch ? extractSearchSnippet(body, query) : "",
          updatedAt,
        });
      } else if (bodyMatch) {
        bodyHits.push({
          path: vaultPath,
          title,
          snippet: extractSearchSnippet(body, query),
          updatedAt,
        });
      }
    }

    const byRecent = (a: VaultSearchHit, b: VaultSearchHit) =>
      b.updatedAt.localeCompare(a.updatedAt) || b.path.localeCompare(a.path);
    return [...metaHits.sort(byRecent), ...bodyHits.sort(byRecent)];
  }

  async function readAsset(
    filename: string,
  ): Promise<{ data: Buffer; meta: VaultFileMeta; ext: string } | null> {
    assertValidAssetFilename(filename);
    const vaultPath = normalizeVaultPath(`assets/${filename}`);
    const { absPath } = await resolveSafePath(vaultPath);
    const opened = await readBufferNoFollow(absPath);
    if (!opened) return null;
    const meta = await buildMeta(vaultPath, absPath, opened.stat, opened.data);
    const ext = filename.slice(filename.lastIndexOf(".") + 1).toLowerCase();
    return { data: opened.data, meta, ext };
  }

  async function writeAsset(
    filename: string,
    data: Buffer,
  ): Promise<{ meta: VaultFileMeta; created: boolean }> {
    assertValidAssetFilename(filename);
    if (data.byteLength > MAX_ASSET_BYTES) {
      throw new VaultPayloadTooLargeError("Asset exceeds 10 MB limit");
    }
    const dotIdx = filename.lastIndexOf(".");
    const expectedPrefix = filename.slice(0, dotIdx);
    const ext = filename.slice(dotIdx + 1).toLowerCase();
    const digest = sha256Hex(data);
    if (!digest.startsWith(expectedPrefix)) {
      throw new VaultAssetMismatchError(
        "Asset SHA-256 prefix does not match filename",
      );
    }
    if (isRasterExtension(ext) && !matchesExpectedRasterMagic(ext, data)) {
      throw new VaultAssetMismatchError(
        `Asset bytes do not match expected ${ext} image format`,
      );
    }

    const vaultPath = normalizeVaultPath(`assets/${filename}`);
    const { realRoot, absPath } = await resolveSafePath(vaultPath, {
      allowMissing: true,
    });
    const existing = await readBufferNoFollow(absPath);
    await ensureParentDirs(realRoot, vaultPath);
    const meta = await atomicWrite(realRoot, absPath, vaultPath, data);
    return { meta, created: !existing };
  }

  async function deleteAsset(filename: string): Promise<boolean> {
    assertValidAssetFilename(filename);
    const vaultPath = normalizeVaultPath(`assets/${filename}`);
    const { absPath } = await resolveSafePath(vaultPath);
    const existing = await readBufferNoFollow(absPath);
    if (!existing) return false;
    await fsp.unlink(absPath);
    hashCache.delete(vaultPath);
    return true;
  }

  return {
    vaultDir: resolvedVaultDir,
    listFiles,
    readFile,
    writeFile,
    deleteFile,
    moveFile,
    search,
    readAsset,
    writeAsset,
    deleteAsset,
  };
}
