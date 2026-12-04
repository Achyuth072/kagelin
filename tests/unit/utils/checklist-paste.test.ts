import { describe, it, expect } from "vitest";
import {
  CHECKLIST_PASTE_MAX_ITEM_LENGTH,
  CHECKLIST_PASTE_MAX_ITEMS,
  formatChecklistPasteToast,
  parseChecklistPaste,
} from "@/lib/utils/checklist-paste";

describe("parseChecklistPaste", () => {
  it("strips markdown bullets, numbered prefixes, and checkbox markers", () => {
    const raw = [
      "- Buy milk",
      "* Walk the dog",
      "• Call mom",
      "1. Draft proposal",
      "2) Review slides",
      "- [ ] Pack charger",
      "- [x] Book flights",
      "* [X] Check passport",
      "[ ] Standalone unchecked",
      "[x] Standalone checked",
    ].join("\n");

    const result = parseChecklistPaste(raw);

    expect(result.items).toEqual([
      "Buy milk",
      "Walk the dog",
      "Call mom",
      "Draft proposal",
      "Review slides",
      "Pack charger",
      "Book flights",
      "Check passport",
      "Standalone unchecked",
      "Standalone checked",
    ]);
    expect(result.hasListMarkers).toBe(true);
    expect(result.truncated).toBe(false);
    expect(result.totalCount).toBe(10);
  });

  it("ignores blank lines and marker-only lines", () => {
    const raw = "\n  \n- First\n\n-   \n- [ ] \n  * Second  \r\n\r\n";

    const result = parseChecklistPaste(raw);

    expect(result.items).toEqual(["First", "Second"]);
    expect(result.hasListMarkers).toBe(true);
    expect(result.truncated).toBe(false);
  });

  it("reports hasListMarkers as false for plain multi-line text", () => {
    const raw =
      "This is a wrapped paragraph\nthat spans two lines\nwith no markers.";

    const result = parseChecklistPaste(raw);

    expect(result.items).toEqual([
      "This is a wrapped paragraph",
      "that spans two lines",
      "with no markers.",
    ]);
    expect(result.hasListMarkers).toBe(false);
    expect(result.truncated).toBe(false);
  });

  it("caps output at 50 items and sets truncated metadata", () => {
    const lines = Array.from({ length: 62 }, (_, i) => `- Step ${i + 1}`);
    const result = parseChecklistPaste(lines.join("\n"));

    expect(CHECKLIST_PASTE_MAX_ITEMS).toBe(50);
    expect(result.items).toHaveLength(50);
    expect(result.items[0]).toBe("Step 1");
    expect(result.items[49]).toBe("Step 50");
    expect(result.truncated).toBe(true);
    expect(result.totalCount).toBe(62);
  });

  it("truncates pasted items exceeding the 500-char content limit", () => {
    const longLine = `- ${"a".repeat(520)}`;
    const result = parseChecklistPaste(longLine);

    expect(CHECKLIST_PASTE_MAX_ITEM_LENGTH).toBe(500);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toHaveLength(500);
    expect(result.hasListMarkers).toBe(true);
  });

  it("formats 1-line summary toast copy using canonical step terminology", () => {
    expect(formatChecklistPasteToast(1, false)).toBe("Added 1 step");
    expect(formatChecklistPasteToast(4, false)).toBe("Added 4 steps");
    expect(formatChecklistPasteToast(50, true)).toBe(
      "Added first 50 steps (limit reached)",
    );
  });
});
