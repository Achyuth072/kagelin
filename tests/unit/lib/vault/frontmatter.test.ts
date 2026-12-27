import { describe, expect, it } from "vitest";
import {
  parseFrontmatter,
  serializeFrontmatter,
} from "@/lib/vault/frontmatter";

describe("vault frontmatter", () => {
  it("round-trips id, title, timestamps, and inline tags for standalone notes", () => {
    const id = "f47ac10b-58cc-4372-a567-0e02b2c3d479";
    const input = {
      id,
      title: 'Meeting: "Q4 Planning" [Draft]',
      created_at: "2026-12-27T10:00:00.000Z",
      updated_at: "2026-12-27T12:30:00.000Z",
      tags: ["planning", "q4-review", "tag:with-colon"],
    };
    const body = "# Notes\n\nBody paragraph.\n";

    const serialized = serializeFrontmatter(input, body);
    expect(serialized.startsWith("---\n")).toBe(true);
    expect(serialized).toContain(`id: ${id}`);
    expect(serialized).toContain("tags: [");

    const parsed = parseFrontmatter(serialized);
    expect(parsed.hasFrontmatter).toBe(true);
    expect(parsed.frontmatter).toEqual(input);
    expect(parsed.body).toBe(body);
  });

  it("omits frontmatter for untagged daily and periodic notes", () => {
    const body = "Quiet day.\n";

    expect(serializeFrontmatter({}, body)).toBe(body);
    expect(serializeFrontmatter({ tags: [] }, body)).toBe(body);
    expect(serializeFrontmatter({ title: "" }, body)).toBe(body);

    const parsed = parseFrontmatter(body);
    expect(parsed.hasFrontmatter).toBe(false);
    expect(parsed.frontmatter).toEqual({});
    expect(parsed.body).toBe(body);
  });

  it("serializes tags-only frontmatter when daily notes are tagged", () => {
    const serialized = serializeFrontmatter(
      { tags: ["gratitude", "weekly"] },
      "Good week.",
    );
    expect(serialized).toBe("---\ntags: [gratitude, weekly]\n---\nGood week.");
    expect(parseFrontmatter(serialized)).toEqual({
      hasFrontmatter: true,
      frontmatter: { tags: ["gratitude", "weekly"] },
      body: "Good week.",
    });
  });

  it("handles CRLF, single quotes, empty tags, and unclosed frontmatter safely", () => {
    const crlf = "---\r\ntitle: 'It''s fine'\r\ntags: []\r\n---\r\nHello";
    expect(parseFrontmatter(crlf)).toEqual({
      hasFrontmatter: true,
      frontmatter: { title: "It's fine", tags: [] },
      body: "Hello",
    });

    const unclosed = "---\ntitle: broken\nno closing fence";
    expect(parseFrontmatter(unclosed)).toEqual({
      hasFrontmatter: false,
      frontmatter: {},
      body: unclosed,
    });
  });

  it("ignores unknown keys and handles commas inside quoted tag values", () => {
    const raw =
      "---\nid: abc-123\nunknown: ignored\ntags: [\"a, b\", 'c', plain]\n---\nBody";
    expect(parseFrontmatter(raw)).toEqual({
      hasFrontmatter: true,
      frontmatter: {
        id: "abc-123",
        tags: ["a, b", "c", "plain"],
      },
      body: "Body",
    });
  });
});
