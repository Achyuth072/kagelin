import { describe, expect, it } from "vitest";
import {
  appendLinksToDescription,
  extractLinks,
  formatLinkChipLabel,
  getFirstTaskLink,
} from "@/lib/utils/link-utils";

describe("extractLinks", () => {
  it("extracts https? URLs and strips trailing sentence punctuation", () => {
    const text =
      "Check https://example.com/docs/intro, and http://linear.app/issue/KAG-12). Also https://github.com/org/repo!";
    const links = extractLinks(text);
    expect(links.map((l) => l.url)).toEqual([
      "https://example.com/docs/intro",
      "http://linear.app/issue/KAG-12",
      "https://github.com/org/repo",
    ]);
    // Span ends before the stripped punctuation so callers preserve it.
    expect(text.slice(links[0].start, links[0].end)).toBe(
      "https://example.com/docs/intro",
    );
    expect(text[links[0].end]).toBe(",");
    expect(text[links[1].end]).toBe(")");
    expect(text[links[2].end]).toBe("!");
  });

  it("ignores malformed http strings", () => {
    expect(extractLinks("Broken https:// and http://:bad")).toEqual([]);
  });
});

describe("formatLinkChipLabel", () => {
  it("strips leading www. and formats hostname + short path", () => {
    expect(
      formatLinkChipLabel("https://www.github.com/org/repo?tab=1#top"),
    ).toBe("github.com/org/repo");
    expect(formatLinkChipLabel("https://example.com/")).toBe("example.com");
  });

  it("supports hostnameOnly mode for compact row chips", () => {
    expect(
      formatLinkChipLabel("https://www.docs.google.com/document/d/123", {
        hostnameOnly: true,
      }),
    ).toBe("docs.google.com");
  });

  it("truncates overly long hostname/path labels", () => {
    const label = formatLinkChipLabel(
      "https://example.com/very/deep/nested/path/that/exceeds/maximum/length",
      { maxLength: 24 },
    );
    expect(label.length).toBe(24);
    expect(label.endsWith("…")).toBe(true);
  });
});

describe("appendLinksToDescription", () => {
  it("appends unique bare URLs on new lines and deduplicates existing ones", () => {
    expect(
      appendLinksToDescription("", [
        "https://a.com",
        "https://b.com",
        "https://a.com",
      ]),
    ).toBe("https://a.com\nhttps://b.com");

    expect(
      appendLinksToDescription("See https://a.com for context.", [
        "https://a.com",
        "https://c.com",
      ]),
    ).toBe("See https://a.com for context.\nhttps://c.com");
  });
});

describe("getFirstTaskLink", () => {
  it("prefers description URLs over content URLs and deduplicates extraCount", () => {
    expect(
      getFirstTaskLink({
        description:
          "Spec https://www.notion.so/page-1 and https://github.com/a/b and https://www.notion.so/page-1",
        content: "Legacy https://old.example.com",
      }),
    ).toEqual({
      url: "https://www.notion.so/page-1",
      label: "notion.so",
      extraCount: 1,
    });
  });

  it("falls back to legacy task content when description has no links", () => {
    expect(
      getFirstTaskLink({
        description: "No links here",
        content: "Read https://blog.example.com/post",
      }),
    ).toEqual({
      url: "https://blog.example.com/post",
      label: "blog.example.com",
      extraCount: 0,
    });
  });

  it("returns null when neither description nor content contains a URL", () => {
    expect(
      getFirstTaskLink({ description: "Plain note", content: "Plain task" }),
    ).toBeNull();
  });
});
