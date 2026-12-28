import { describe, it, expect, beforeEach } from "vitest";
import { zipSync, strToU8 } from "fflate";
import {
  exportVaultZip,
  importVaultZip,
  VAULT_LAST_EXPORT_DATE_KEY,
  VaultZipError,
} from "@/lib/vault/zip";
import { sha256Hex } from "@/lib/vault/hash";
import { foldVaultPath, normalizeVaultPath } from "@/lib/vault/paths";
import {
  VaultInvalidPathError,
  type NoteVaultAdapter,
  type VaultFileMeta,
  type VaultFileRead,
} from "@/lib/vault/types";

class InMemoryVaultAdapter implements NoteVaultAdapter {
  readonly capabilities = {
    kind: "opfs" as const,
    userOwnedDisk: false,
    cloudSynced: false,
    requiresPermissionReverify: false,
  };
  files = new Map<string, { meta: VaultFileMeta; content: string }>();

  async listFiles(): Promise<VaultFileMeta[]> {
    return Array.from(this.files.values()).map((v) => v.meta);
  }

  async readFile(path: string): Promise<VaultFileRead | null> {
    const normalized = normalizeVaultPath(path);
    return this.files.get(foldVaultPath(normalized)) ?? null;
  }

  async writeFile(path: string, content: string): Promise<VaultFileMeta> {
    const normalized = normalizeVaultPath(path);
    const bytes = strToU8(content);
    const meta: VaultFileMeta = {
      path: normalized,
      kind: "note",
      version: await sha256Hex(bytes),
      sizeBytes: bytes.byteLength,
      updatedAt: new Date().toISOString(),
    };
    this.files.set(foldVaultPath(normalized), { meta, content });
    return meta;
  }

  async deleteFile(path: string): Promise<void> {
    const normalized = normalizeVaultPath(path);
    this.files.delete(foldVaultPath(normalized));
  }

  async moveFile(fromPath: string, toPath: string): Promise<VaultFileMeta> {
    const read = await this.readFile(fromPath);
    if (!read) throw new Error("not found");
    const meta = await this.writeFile(toPath, read.content);
    await this.deleteFile(fromPath);
    return meta;
  }
}

describe("Vault ZIP export and import", () => {
  let adapter: InMemoryVaultAdapter;

  beforeEach(() => {
    adapter = new InMemoryVaultAdapter();
    localStorage.clear();
  });

  it("exports all markdown notes to ZIP and records kanso_last_vault_export_date", async () => {
    await adapter.writeFile("Journal/2026/2026-12-28.md", "# Today\nGreat day");
    await adapter.writeFile(
      "Notes/ideas.md",
      "---\nid: abc-123\n---\n\nIdea 1",
    );

    const now = new Date("2026-12-28T10:00:00.000Z");
    const result = await exportVaultZip(adapter, { now });

    expect(result.fileCount).toBe(2);
    expect(result.filename).toBe("kanso-vault-2026-12-28.zip");
    expect(localStorage.getItem(VAULT_LAST_EXPORT_DATE_KEY)).toBe(
      "2026-12-28T10:00:00.000Z",
    );

    const target = new InMemoryVaultAdapter();
    const imported = await importVaultZip(target, result.blob, "merge", {
      now,
    });
    expect(imported).toEqual({
      imported: 2,
      skipped: 0,
      conflicts: 0,
      deleted: 0,
    });
    expect((await target.readFile("Journal/2026/2026-12-28.md"))?.content).toBe(
      "# Today\nGreat day",
    );
  });

  it("merge skips identical content and writes conflict copy with refreshed frontmatter id on differing content", async () => {
    await adapter.writeFile("Journal/2026/2026-12-28.md", "Same content");
    await adapter.writeFile(
      "Notes/plan.md",
      "---\nid: original-id\ntitle: Plan\n---\n\nLocal version",
    );

    const archive = zipSync({
      "Journal/2026/2026-12-28.md": strToU8("Same content"),
      "Notes/plan.md": strToU8(
        "---\nid: original-id\ntitle: Plan\n---\n\nIncoming version",
      ),
      "__MACOSX/Notes/._plan.md": strToU8("macOS resource fork"),
    });

    const result = await importVaultZip(adapter, archive, "merge", {
      now: new Date("2026-12-28T12:00:00.000Z"),
    });

    expect(result).toEqual({
      imported: 1,
      skipped: 1,
      conflicts: 1,
      deleted: 0,
    });
    const conflictFile = await adapter.readFile(
      "Notes/plan (imported 2026-12-28).md",
    );
    expect(conflictFile).not.toBeNull();
    expect(conflictFile!.content).toContain("Incoming version");
    expect(conflictFile!.content).not.toContain("id: original-id");
  });

  it("replace uses write-before-prune semantics and removes stale files only after all writes succeed", async () => {
    await adapter.writeFile("Notes/old.md", "Old note");
    await adapter.writeFile("Notes/keep.md", "Old keep");

    const archive = zipSync({
      "Notes/keep.md": strToU8("Updated keep"),
      "Notes/new.md": strToU8("Brand new"),
    });

    const result = await importVaultZip(adapter, archive, "replace");
    expect(result).toEqual({
      imported: 2,
      skipped: 0,
      conflicts: 0,
      deleted: 1,
    });
    expect(await adapter.readFile("Notes/old.md")).toBeNull();
    expect((await adapter.readFile("Notes/keep.md"))?.content).toBe(
      "Updated keep",
    );
    expect((await adapter.readFile("Notes/new.md"))?.content).toBe("Brand new");
  });

  it("rejects path traversal entries before mutating the vault", async () => {
    await adapter.writeFile("Notes/existing.md", "Keep me");

    const badArchive = zipSync({
      "../escape.md": strToU8("evil"),
    });

    await expect(
      importVaultZip(adapter, badArchive, "replace"),
    ).rejects.toThrow(VaultInvalidPathError);
    expect((await adapter.readFile("Notes/existing.md"))?.content).toBe(
      "Keep me",
    );
  });

  it("rejects excessive compression ratios (>= 4 KB uncompressed, > 100:1)", async () => {
    // 100 KB of repeated zeroes compresses to ~150 bytes (> 500:1 ratio).
    const bombArchive = zipSync(
      { "Notes/bomb.md": new Uint8Array(100 * 1024).fill(65) },
      { level: 9 },
    );

    await expect(importVaultZip(adapter, bombArchive, "merge")).rejects.toThrow(
      VaultZipError,
    );
  });
});
