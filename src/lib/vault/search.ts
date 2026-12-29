import { parseFrontmatter } from "./frontmatter";
import type { NoteVaultAdapter, VaultFileMeta, VaultSearchHit } from "./types";

interface CachedEntry {
  path: string;
  version: string;
  title: string;
  body: string;
  bodyLower: string;
  updatedAt: string;
}

export interface HydrateSearchOptions {
  chunkSize?: number;
  scheduleIdle?: (callback: () => void) => void;
  titles?: Record<string, string>;
  onChunk?: () => void;
  signal?: AbortSignal;
}

const DEFAULT_CHUNK_SIZE = 8;
const DEFAULT_SNIPPET_LENGTH = 120;

function deriveTitleFromPath(path: string): string {
  const filename = path.slice(path.lastIndexOf("/") + 1);
  return filename.endsWith(".md") ? filename.slice(0, -3) : filename;
}

function isSearchableNote(file: VaultFileMeta): boolean {
  return file.kind === "note" && file.path.endsWith(".md");
}

function defaultScheduleIdle(callback: () => void): void {
  const ric = (
    globalThis as {
      requestIdleCallback?: (cb: () => void) => number;
    }
  ).requestIdleCallback;
  if (typeof ric === "function") {
    ric(callback);
  } else {
    setTimeout(callback, 0);
  }
}

export function extractSearchSnippet(
  body: string,
  query: string,
  maxLength = DEFAULT_SNIPPET_LENGTH,
): string {
  const flat = body.replace(/\s+/g, " ").trim();
  if (!flat) return "";
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return flat.length > maxLength
      ? `${flat.slice(0, maxLength - 1).trimEnd()}…`
      : flat;
  }

  const idx = flat.toLowerCase().indexOf(needle);
  if (idx === -1) {
    return flat.length > maxLength
      ? `${flat.slice(0, maxLength - 1).trimEnd()}…`
      : flat;
  }

  const context = Math.max(0, Math.floor((maxLength - needle.length) / 2));
  const start = Math.max(0, idx - context);
  const end = Math.min(flat.length, start + maxLength);
  const adjustedStart = Math.max(0, end - maxLength);
  const slice = flat.slice(adjustedStart, end).trim();
  return `${adjustedStart > 0 ? "…" : ""}${slice}${end < flat.length ? "…" : ""}`;
}

export function matchVaultMetadata(
  files: VaultFileMeta[],
  query: string,
  titles?: Record<string, string>,
): VaultSearchHit[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const hits: VaultSearchHit[] = [];
  for (const file of files) {
    if (!isSearchableNote(file)) continue;
    const stem = deriveTitleFromPath(file.path);
    const normalizedStem = stem.replace(/[-_]+/g, " ").toLowerCase();
    const title = titles?.[file.path]?.trim() || stem;
    if (
      title.toLowerCase().includes(needle) ||
      stem.toLowerCase().includes(needle) ||
      normalizedStem.includes(needle) ||
      file.path.toLowerCase().includes(needle)
    ) {
      hits.push({
        path: file.path,
        title,
        snippet: "",
        updatedAt: file.updatedAt,
      });
    }
  }

  return hits.sort(
    (a, b) =>
      b.updatedAt.localeCompare(a.updatedAt) || b.path.localeCompare(a.path),
  );
}

export class VaultSearchIndex {
  private entries = new Map<string, CachedEntry>();
  private generation = 0;

  update(
    meta: VaultFileMeta,
    rawContent: string,
    fallbackTitle?: string,
  ): void {
    if (!isSearchableNote(meta)) return;
    const { frontmatter, body } = parseFrontmatter(rawContent);
    this.entries.set(meta.path, {
      path: meta.path,
      version: meta.version,
      title:
        frontmatter.title?.trim() ||
        fallbackTitle?.trim() ||
        deriveTitleFromPath(meta.path),
      body,
      bodyLower: body.toLowerCase(),
      updatedAt: meta.updatedAt,
    });
  }

  remove(path: string): void {
    this.entries.delete(path);
  }

  prune(files: VaultFileMeta[]): void {
    const alive = new Set(files.map((file) => file.path));
    for (const path of this.entries.keys()) {
      if (!alive.has(path)) this.entries.delete(path);
    }
  }

  clear(): void {
    this.generation += 1;
    this.entries.clear();
  }

  async hydrate(
    adapter: NoteVaultAdapter,
    files: VaultFileMeta[],
    options: HydrateSearchOptions = {},
  ): Promise<void> {
    if (adapter.search) return;

    const {
      chunkSize = DEFAULT_CHUNK_SIZE,
      scheduleIdle = defaultScheduleIdle,
      titles,
      onChunk,
      signal,
    } = options;

    const startGen = this.generation;
    const pending = files.filter((file) => {
      if (!isSearchableNote(file)) return false;
      return this.entries.get(file.path)?.version !== file.version;
    });

    for (let i = 0; i < pending.length; i += chunkSize) {
      if (this.generation !== startGen || signal?.aborted) return;

      await new Promise<void>((resolve) => {
        scheduleIdle(resolve);
      });
      if (this.generation !== startGen || signal?.aborted) return;

      const chunk = pending.slice(i, i + chunkSize);
      const reads = await Promise.all(
        chunk.map((file) => adapter.readFile(file.path).catch(() => null)),
      );
      if (this.generation !== startGen || signal?.aborted) return;

      for (const read of reads) {
        if (!read) continue;
        this.update(read.meta, read.content, titles?.[read.meta.path]);
      }
      onChunk?.();
    }
  }

  searchCached(
    files: VaultFileMeta[],
    query: string,
    titles?: Record<string, string>,
  ): VaultSearchHit[] {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];

    const metaHits = matchVaultMetadata(files, query, titles);
    const metaPaths = new Set(metaHits.map((hit) => hit.path));
    const merged = new Map<string, VaultSearchHit>(
      metaHits.map((hit) => [hit.path, hit]),
    );

    for (const file of files) {
      if (!isSearchableNote(file)) continue;
      const entry = this.entries.get(file.path);
      if (!entry || !entry.bodyLower.includes(needle)) continue;
      const existing = merged.get(file.path);
      merged.set(file.path, {
        path: file.path,
        title: existing?.title || titles?.[file.path]?.trim() || entry.title,
        snippet: extractSearchSnippet(entry.body, query),
        updatedAt: file.updatedAt,
      });
    }

    return Array.from(merged.values()).sort((a, b) => {
      const aMeta = metaPaths.has(a.path) ? 0 : 1;
      const bMeta = metaPaths.has(b.path) ? 0 : 1;
      if (aMeta !== bMeta) return aMeta - bMeta;
      return (
        b.updatedAt.localeCompare(a.updatedAt) || b.path.localeCompare(a.path)
      );
    });
  }
}

export function mergeSearchHits(
  primary: VaultSearchHit[],
  secondary: VaultSearchHit[],
): VaultSearchHit[] {
  const byPath = new Map<string, VaultSearchHit>();
  for (const hit of primary) byPath.set(hit.path, hit);
  for (const hit of secondary) {
    const existing = byPath.get(hit.path);
    if (!existing) {
      byPath.set(hit.path, hit);
    } else if (!existing.snippet && hit.snippet) {
      byPath.set(hit.path, {
        ...existing,
        snippet: hit.snippet,
        title: existing.title || hit.title,
      });
    }
  }
  return Array.from(byPath.values());
}
