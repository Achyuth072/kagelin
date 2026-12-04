export const CHECKLIST_PASTE_MAX_ITEMS = 50;
export const CHECKLIST_PASTE_MAX_ITEM_LENGTH = 500;

export interface ParsedChecklistPaste {
  items: string[];
  hasListMarkers: boolean;
  truncated: boolean;
  totalCount: number;
}

const LIST_PREFIX_RE = /^(?:[-*•]|\d+[.)])(?:\s+|$)/;
const CHECKBOX_PREFIX_RE = /^\[[ xX]\](?:\s+|$)/;

/**
 * Parses pasted multi-line text into clean checklist items.
 * Strips leading bullets (`-`, `*`, `•`), numbered prefixes (`1.`, `1)`),
 * and checkbox markers (`[ ]`, `[x]`, `[X]`), ignores blank lines, and
 * caps output at `maxItems` (default 50).
 */
export function parseChecklistPaste(
  raw: string,
  maxItems: number = CHECKLIST_PASTE_MAX_ITEMS,
  maxItemLength: number = CHECKLIST_PASTE_MAX_ITEM_LENGTH,
): ParsedChecklistPaste {
  const lines = raw.split(/\r?\n|\r/);
  const parsed: string[] = [];
  let hasListMarkers = false;

  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;

    let lineHadMarker = false;

    const listMatch = LIST_PREFIX_RE.exec(line);
    if (listMatch) {
      line = line.slice(listMatch[0].length).trimStart();
      lineHadMarker = true;
    }

    const checkboxMatch = CHECKBOX_PREFIX_RE.exec(line);
    if (checkboxMatch) {
      line = line.slice(checkboxMatch[0].length).trimStart();
      lineHadMarker = true;
    }

    const cleaned = line.trim().slice(0, maxItemLength).trimEnd();
    if (!cleaned) continue;

    if (lineHadMarker) {
      hasListMarkers = true;
    }
    parsed.push(cleaned);
  }

  const totalCount = parsed.length;
  const truncated = totalCount > maxItems;
  const items = truncated ? parsed.slice(0, maxItems) : parsed;

  return {
    items,
    hasListMarkers,
    truncated,
    totalCount,
  };
}

export function formatChecklistPasteToast(
  addedCount: number,
  truncated: boolean,
): string {
  if (truncated) {
    return `Added first ${addedCount} steps (limit reached)`;
  }
  return addedCount === 1 ? "Added 1 step" : `Added ${addedCount} steps`;
}
