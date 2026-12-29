import { describe, expect, it, vi } from "vitest";
import { serializeFrontmatter } from "@/lib/vault/frontmatter";
import {
  VaultSearchIndex,
  extractSearchSnippet,
  matchVaultMetadata,
} from "@/lib/vault/search";
import type {
  NoteVaultAdapter,
  VaultFileMeta,
  VaultFileRead,
} from "@/lib/vault/types";

function makeMeta(
  path: string,
  version = "v1",
  updatedAt = "2026-12-27T12:00:00.000Z",
): VaultFileMeta {
  return {
    path,
    kind: path.startsWith("assets/") ? "asset" : "note",
    version,
    sizeBytes: 64,
    updatedAt,
  };
}

function makeAdapter(
  files: Record<string, string>,
  overrides: Partial<NoteVaultAdapter> = {},
): NoteVaultAdapter {
  const metas = Object.keys(files).map((path) => makeMeta(path));
  return {
    capabilities: {
      kind: "opfs",
      userOwnedDisk: false,
      cloudSynced: false,
      requiresPermissionReverify: false,
    },
    listFiles: vi.fn(async () => metas),
    readFile: vi.fn(async (path) => {
      const content = files[path];
      if (content === undefined) return null;
      return { meta: makeMeta(path), content };
    }),
    writeFile: vi.fn(),
    deleteFile: vi.fn(),
    moveFile: vi.fn(),
    ...overrides,
  };
}

describe("vault search", () => {
  it("matches filenames and titles immediately from metadata and skips assets", () => {
    const files = [
      makeMeta("Notes/roadmap.md", "v1", "2026-12-26T10:00:00.000Z"),
      makeMeta("Journal/2026/2026-12-27.md", "v1", "2026-12-27T10:00:00.000Z"),
      makeMeta("assets/roadmap.png", "v1", "2026-12-27T11:00:00.000Z"),
    ];
    const titles = {
      "Notes/roadmap.md": "Product Roadmap",
      "Journal/2026/2026-12-27.md": "Sun, Dec 27, 2026",
    };

    const hits = matchVaultMetadata(files, "roadmap", titles);
    expect(hits).toEqual([
      {
        path: "Notes/roadmap.md",
        title: "Product Roadmap",
        snippet: "",
        updatedAt: "2026-12-26T10:00:00.000Z",
      },
    ]);

    expect(matchVaultMetadata(files, "   ", titles)).toEqual([]);
  });

  it("matches space-separated queries against hyphenated filename stems", () => {
    const files = [
      makeMeta("Notes/browser-check-note.md", "v1", "2026-12-28T10:00:00.000Z"),
    ];

    const hits = matchVaultMetadata(files, "Browser Check");
    expect(hits).toHaveLength(1);
    expect(hits[0]?.path).toBe("Notes/browser-check-note.md");
  });

  it("extracts a compact snippet centered around the first match", () => {
    const body =
      "Intro text that is fairly long so we can confirm ellipsis trimming works properly around our special keyword lighthouse in the middle of the paragraph followed by trailing context that should be clipped.";
    const snippet = extractSearchSnippet(body, "LIGHTHOUSE", 80);

    expect(snippet.toLowerCase()).toContain("lighthouse");
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
    expect(snippet.length).toBeLessThanOrEqual(82);
  });

  it("hydrates local OPFS bodies lazily in idle chunks and notifies per chunk", async () => {
    const contents: Record<string, string> = {};
    const files: VaultFileMeta[] = [];
    for (let i = 0; i < 5; i += 1) {
      const path = `Notes/note-${i}.md`;
      contents[path] = serializeFrontmatter(
        { id: `0000000${i}-0000-4000-8000-000000000000`, title: `Note ${i}` },
        i === 4 ? "Contains secret lantern word" : "Ordinary body text",
      );
      files.push(makeMeta(path));
    }

    const adapter = makeAdapter(contents);
    const scheduled: Array<() => void> = [];
    const scheduleIdle = vi.fn((cb: () => void) => {
      scheduled.push(cb);
      cb();
    });
    const onChunk = vi.fn();
    const index = new VaultSearchIndex();

    await index.hydrate(adapter, files, {
      chunkSize: 2,
      scheduleIdle,
      onChunk,
    });

    expect(adapter.readFile).toHaveBeenCalledTimes(5);
    expect(onChunk).toHaveBeenCalledTimes(3);
    expect(scheduleIdle).toHaveBeenCalledTimes(3);

    const hits = index.searchCached(files, "lantern");
    expect(hits).toHaveLength(1);
    expect(hits[0].path).toBe("Notes/note-4.md");
    expect(hits[0].title).toBe("Note 4");
    expect(hits[0].snippet).toContain("lantern");
  });

  it("skips body hydration when adapter.search() is available (Self-Hosted)", async () => {
    const serverHits = [
      {
        path: "Notes/server.md",
        title: "Server Note",
        snippet: "matched remotely",
        updatedAt: "2026-12-27T12:00:00.000Z",
      },
    ];
    const adapter = makeAdapter(
      { "Notes/server.md": "matched remotely" },
      { search: vi.fn(async () => serverHits) },
    );
    const files = [makeMeta("Notes/server.md")];
    const index = new VaultSearchIndex();

    await index.hydrate(adapter, files);
    expect(adapter.readFile).not.toHaveBeenCalled();
  });

  it("updates and removes cached entries incrementally on write/delete and discards in-flight reads on clear()", async () => {
    const meta = makeMeta("Notes/draft.md", "v1");
    const index = new VaultSearchIndex();

    index.update(
      meta,
      serializeFrontmatter({ title: "Draft" }, "alpha bravo charlie"),
    );
    expect(index.searchCached([meta], "bravo")).toHaveLength(1);

    const updatedMeta = makeMeta("Notes/draft.md", "v2");
    index.update(
      updatedMeta,
      serializeFrontmatter({ title: "Draft" }, "delta echo"),
    );
    expect(index.searchCached([updatedMeta], "bravo")).toEqual([]);
    expect(index.searchCached([updatedMeta], "echo")).toHaveLength(1);

    index.remove("Notes/draft.md");
    expect(index.searchCached([updatedMeta], "echo")).toEqual([]);

    // Ensure clear() prevents in-flight reads from repopulating cache
    let resolveRead!: (val: VaultFileRead) => void;
    const adapter = makeAdapter(
      {},
      {
        readFile: vi.fn(
          () =>
            new Promise<VaultFileRead>((resolve) => {
              resolveRead = resolve;
            }),
        ),
      },
    );
    const pending = index.hydrate(adapter, [meta], {
      scheduleIdle: (cb) => cb(),
    });
    await Promise.resolve();
    expect(adapter.readFile).toHaveBeenCalledTimes(1);
    index.clear();
    resolveRead({ meta, content: "stale post-purge body" });
    await pending;

    expect(index.searchCached([meta], "stale")).toEqual([]);
  });
});
