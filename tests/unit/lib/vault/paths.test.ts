import { describe, expect, it } from "vitest";
import { VaultInvalidPathError } from "@/lib/vault/types";
import {
  dailyNotePath,
  foldVaultPath,
  getVaultFileKind,
  monthlyNotePath,
  normalizeVaultPath,
  notePath,
  resolveCollisionPath,
  slugifyNoteTitle,
  weeklyNotePath,
} from "@/lib/vault/paths";

describe("vault paths", () => {
  it("accepts NFC-normalized relative paths under Journal/, Notes/, and assets/", () => {
    const nfd = "Notes/cafe\u0301.md";
    const expected = "Notes/caf\u00e9.md";

    expect(normalizeVaultPath(nfd)).toBe(expected);
    expect(normalizeVaultPath("Journal/2026/2026-12-27.md")).toBe(
      "Journal/2026/2026-12-27.md",
    );
    expect(normalizeVaultPath("assets/0123456789abcdef.png")).toBe(
      "assets/0123456789abcdef.png",
    );
  });

  it.each([
    "",
    "Journal/",
    "Notes/",
    "assets/",
    "Other/file.md",
    "/Notes/a.md",
    "Notes/a.md/",
    "Notes//a.md",
    "Notes/./a.md",
    "Notes/../Journal/a.md",
    "../Notes/a.md",
    "Notes/sub/..",
    "Notes\\a.md",
    "Notes/a\0b.md",
    "Notes/a\nb.md",
    "Notes/a\x7fb.md",
    "Notes/a<b.md",
    "Notes/a>b.md",
    "Notes/a:b.md",
    'Notes/a"b.md',
    "Notes/a|b.md",
    "Notes/a?b.md",
    "Notes/a*b.md",
    `Notes/${"a".repeat(235)}.md`,
  ])("rejects invalid path %j", (badPath) => {
    expect(() => normalizeVaultPath(badPath)).toThrow(VaultInvalidPathError);
  });

  it("allows paths at the exact 240-character NFC limit", () => {
    const maxPath = `Notes/${"a".repeat(231)}.md`;
    expect(maxPath.length).toBe(240);
    expect(normalizeVaultPath(maxPath)).toBe(maxPath);
  });

  it("classifies file kinds and folds case on NFC-normalized paths", () => {
    expect(getVaultFileKind("Journal/2026/2026-12-27.md")).toBe("note");
    expect(getVaultFileKind("Notes/hello.md")).toBe("note");
    expect(getVaultFileKind("assets/abcdef0123456789.webp")).toBe("asset");
    expect(foldVaultPath("Notes/Cafe\u0301.md")).toBe("notes/caf\u00e9.md");
  });

  it("builds canonical daily, weekly, monthly, and standalone note paths", () => {
    expect(dailyNotePath("2026-12-27")).toBe("Journal/2026/2026-12-27.md");
    expect(weeklyNotePath("2026-12-27")).toBe("Journal/Weekly/2026-12-27.md");
    expect(monthlyNotePath("2026-12")).toBe("Journal/Monthly/2026-12.md");
    expect(notePath("My-Note")).toBe("Notes/My-Note.md");

    expect(() => dailyNotePath("2026/12/27")).toThrow(VaultInvalidPathError);
    expect(() => weeklyNotePath("2026-W52")).toThrow(VaultInvalidPathError);
    expect(() => monthlyNotePath("2026-12-01")).toThrow(VaultInvalidPathError);
  });

  it("slugifies note titles safely and resolves case-insensitive collisions", () => {
    expect(slugifyNoteTitle("Hello, World! 2026?")).toBe("hello-world-2026");
    expect(slugifyNoteTitle("  ___  ")).toBe("untitled");
    expect(slugifyNoteTitle("Café Notes")).toBe("cafe-notes");

    expect(resolveCollisionPath("Notes/meeting.md", ["Notes/other.md"])).toBe(
      "Notes/meeting.md",
    );
    expect(
      resolveCollisionPath("Notes/meeting.md", [
        "Notes/Meeting.md",
        "Notes/meeting-2.md",
      ]),
    ).toBe("Notes/meeting-3.md");
  });
});
