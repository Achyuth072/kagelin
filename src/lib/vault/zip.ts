import {
  Zip,
  ZipDeflate,
  Unzip,
  UnzipInflate,
  strToU8,
  strFromU8,
} from "fflate";
import { downloadBackup } from "@/lib/backup/export-import";
import {
  parseFrontmatter,
  serializeFrontmatter,
} from "@/lib/vault/frontmatter";
import { sha256Hex } from "@/lib/vault/hash";
import { foldVaultPath, normalizeVaultPath } from "@/lib/vault/paths";
import {
  VaultInvalidPathError,
  type NoteVaultAdapter,
} from "@/lib/vault/types";

export const VAULT_LAST_EXPORT_DATE_KEY = "kanso_last_vault_export_date";

export const MAX_VAULT_ZIP_TOTAL_BYTES = 200 * 1024 * 1024; // 200 MB
export const MAX_VAULT_ZIP_FILES = 5000;
export const MAX_VAULT_ZIP_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_VAULT_ZIP_RATIO = 100;
export const RATIO_CHECK_MIN_BYTES = 4096;

export type VaultZipImportMode = "merge" | "replace";

export interface VaultZipExportResult {
  blob: Blob;
  fileCount: number;
  filename: string;
}

export interface VaultZipImportResult {
  imported: number;
  skipped: number;
  conflicts: number;
  deleted: number;
}

export class VaultZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultZipError";
  }
}

export function recordVaultExportTimestamp(now: Date = new Date()): void {
  if (typeof window !== "undefined") {
    localStorage.setItem(VAULT_LAST_EXPORT_DATE_KEY, now.toISOString());
  }
}

export async function exportVaultZip(
  adapter: NoteVaultAdapter,
  options?: { download?: boolean; now?: Date },
): Promise<VaultZipExportResult> {
  const files = await adapter.listFiles();
  const noteFiles = files.filter((f) => f.kind === "note");
  const chunks: Uint8Array[] = [];

  await new Promise<void>((resolve, reject) => {
    const zip = new Zip((err, data, final) => {
      if (err) {
        reject(err);
        return;
      }
      if (data.byteLength > 0) {
        chunks.push(new Uint8Array(data));
      }
      if (final) resolve();
    });

    (async () => {
      try {
        for (const meta of noteFiles) {
          const read = await adapter.readFile(meta.path);
          if (!read) continue;
          const entry = new ZipDeflate(meta.path, { level: 6 });
          zip.add(entry);
          entry.push(strToU8(read.content), true);
        }
        zip.end();
      } catch (err) {
        reject(err);
      }
    })();
  });

  const now = options?.now ?? new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const filename = `kanso-vault-${dateStr}.zip`;
  const blob = new Blob(chunks as BlobPart[], { type: "application/zip" });

  if (options?.download) {
    downloadBackup(blob, filename);
  }
  recordVaultExportTimestamp(now);

  return { blob, fileCount: noteFiles.length, filename };
}

interface ValidatedZipEntry {
  path: string;
  content: string;
  hash: string;
}

function buildImportedConflictPath(
  path: string,
  dateSuffix: string,
  suffix: number,
): string {
  const slashIdx = path.lastIndexOf("/");
  const dir = path.slice(0, slashIdx + 1);
  const file = path.slice(slashIdx + 1);
  const dotIdx = file.lastIndexOf(".");
  const stem = dotIdx > 0 ? file.slice(0, dotIdx) : file;
  const ext = dotIdx > 0 ? file.slice(dotIdx) : "";
  const numbered = suffix === 1 ? "" : `-${suffix}`;
  return normalizeVaultPath(
    `${dir}${stem} (imported ${dateSuffix}${numbered})${ext}`,
  );
}

function refreshFrontmatterId(content: string): string {
  const parsed = parseFrontmatter(content);
  if (!parsed.frontmatter.id) return content;
  const nextId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`;
  return serializeFrontmatter(
    { ...parsed.frontmatter, id: nextId },
    parsed.body,
  );
}

async function toUint8Array(input: Blob | Uint8Array): Promise<Uint8Array> {
  if (input instanceof Uint8Array) return input;
  if (typeof input.arrayBuffer === "function") {
    return new Uint8Array(await input.arrayBuffer());
  }
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new VaultZipError("Failed to read ZIP file"));
    reader.readAsArrayBuffer(input);
  });
  return new Uint8Array(buffer);
}

async function parseAndValidateVaultZip(
  input: Blob | Uint8Array,
): Promise<ValidatedZipEntry[]> {
  const rawBytes = await toUint8Array(input);
  if (rawBytes.byteLength === 0) {
    throw new VaultZipError("Vault archive is empty");
  }

  let totalUncompressed = 0;
  let fileCount = 0;
  let abortedError: Error | null = null;
  const seenFolded = new Set<string>();
  const rawEntries: { path: string; chunks: Uint8Array[] }[] = [];

  const unzip = new Unzip((file) => {
    if (abortedError) return;
    if (file.name.includes("__MACOSX/") || file.name.endsWith("/")) return;

    let normalized: string;
    try {
      normalized = normalizeVaultPath(file.name);
    } catch (err) {
      abortedError =
        err instanceof VaultInvalidPathError
          ? err
          : new VaultInvalidPathError(`Invalid path in archive: ${file.name}`);
      return;
    }

    if (!normalized.toLowerCase().endsWith(".md")) {
      abortedError = new VaultZipError(
        `Unsupported non-Markdown file in Vault archive: ${normalized}`,
      );
      return;
    }

    const folded = foldVaultPath(normalized);
    if (seenFolded.has(folded)) {
      abortedError = new VaultZipError(
        `Duplicate path in Vault archive: ${normalized}`,
      );
      return;
    }
    seenFolded.add(folded);

    fileCount += 1;
    if (fileCount > MAX_VAULT_ZIP_FILES) {
      abortedError = new VaultZipError(
        `Vault archive exceeds maximum file count (${MAX_VAULT_ZIP_FILES})`,
      );
      return;
    }

    let entryBytes = 0;
    const entryChunks: Uint8Array[] = [];
    const compressedSize = file.size ?? 0;

    file.ondata = (err, data, final) => {
      if (abortedError) return;
      if (err) {
        abortedError = new VaultZipError(
          `Failed to decompress ${normalized}: ${err.message}`,
        );
        return;
      }

      if (data.byteLength > 0) {
        entryBytes += data.byteLength;
        totalUncompressed += data.byteLength;

        if (entryBytes > MAX_VAULT_ZIP_FILE_BYTES) {
          abortedError = new VaultZipError(
            `File exceeds maximum size (${MAX_VAULT_ZIP_FILE_BYTES / (1024 * 1024)} MB): ${normalized}`,
          );
          return;
        }
        if (totalUncompressed > MAX_VAULT_ZIP_TOTAL_BYTES) {
          abortedError = new VaultZipError(
            `Vault archive exceeds maximum uncompressed size (${MAX_VAULT_ZIP_TOTAL_BYTES / (1024 * 1024)} MB)`,
          );
          return;
        }
        if (
          entryBytes >= RATIO_CHECK_MIN_BYTES &&
          compressedSize > 0 &&
          entryBytes / compressedSize > MAX_VAULT_ZIP_RATIO
        ) {
          abortedError = new VaultZipError(
            `Suspicious compression ratio detected in ${normalized}`,
          );
          return;
        }

        entryChunks.push(new Uint8Array(data));
      }

      if (final) {
        rawEntries.push({ path: normalized, chunks: entryChunks });
      }
    };

    file.start();
  });

  unzip.register(UnzipInflate);
  unzip.push(rawBytes, true);

  if (abortedError) {
    throw abortedError;
  }

  const validated: ValidatedZipEntry[] = [];
  for (const entry of rawEntries) {
    const totalLen = entry.chunks.reduce((sum, c) => sum + c.byteLength, 0);
    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of entry.chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const content = strFromU8(merged);
    const hash = await sha256Hex(merged);
    validated.push({ path: entry.path, content, hash });
  }

  return validated;
}

export async function importVaultZip(
  adapter: NoteVaultAdapter,
  file: Blob | Uint8Array,
  mode: VaultZipImportMode,
  options?: { now?: Date },
): Promise<VaultZipImportResult> {
  const entries = await parseAndValidateVaultZip(file);
  const existingFiles = await adapter.listFiles();
  const existingByFolded = new Map(
    existingFiles.map((meta) => [foldVaultPath(meta.path), meta]),
  );

  if (mode === "replace") {
    const importedFolded = new Set<string>();
    let imported = 0;
    // ADR 0015 write-before-prune: upsert all imported files before deleting stale ones.
    for (const entry of entries) {
      await adapter.writeFile(entry.path, entry.content);
      importedFolded.add(foldVaultPath(entry.path));
      imported += 1;
    }
    let deleted = 0;
    for (const existing of existingFiles) {
      if (!importedFolded.has(foldVaultPath(existing.path))) {
        await adapter.deleteFile(existing.path);
        deleted += 1;
      }
    }
    return { imported, skipped: 0, conflicts: 0, deleted };
  }

  // Merge mode
  const dateSuffix = (options?.now ?? new Date()).toISOString().slice(0, 10);
  let imported = 0;
  let skipped = 0;
  let conflicts = 0;

  for (const entry of entries) {
    const folded = foldVaultPath(entry.path);
    const existing = existingByFolded.get(folded);
    if (!existing) {
      const written = await adapter.writeFile(entry.path, entry.content, {
        ifNoneMatch: true,
      });
      existingByFolded.set(foldVaultPath(written.path), written);
      imported += 1;
      continue;
    }

    if (existing.version === entry.hash) {
      skipped += 1;
      continue;
    }

    const conflictContent = refreshFrontmatterId(entry.content);
    let destPath: string | null = null;
    for (let suffix = 1; ; suffix += 1) {
      const candidate = buildImportedConflictPath(
        entry.path,
        dateSuffix,
        suffix,
      );
      if (!existingByFolded.has(foldVaultPath(candidate))) {
        destPath = candidate;
        break;
      }
    }

    const written = await adapter.writeFile(destPath, conflictContent, {
      ifNoneMatch: true,
    });
    existingByFolded.set(foldVaultPath(written.path), written);
    imported += 1;
    conflicts += 1;
  }

  return { imported, skipped, conflicts, deleted: 0 };
}
