import type { KeyboardEvent } from "react";

export type MarkdownCommand =
  | "heading"
  | "bold"
  | "italic"
  | "strikethrough"
  | "code"
  | "link"
  | "bullet"
  | "checklist"
  | "quote"
  | "indent"
  | "outdent";

export interface TextEditResult {
  value: string;
  start: number;
  end: number;
}

function getLineBounds(
  value: string,
  start: number,
  end: number,
): { lineStart: number; blockEnd: number } {
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const rawEnd = value.indexOf("\n", end);
  const blockEnd = rawEnd === -1 ? value.length : rawEnd;
  return { lineStart, blockEnd };
}

function wrapInline(
  value: string,
  start: number,
  end: number,
  mark: string,
): TextEditResult {
  const selected = value.slice(start, end);
  return {
    value: value.slice(0, start) + mark + selected + mark + value.slice(end),
    start: start + mark.length,
    end: end + mark.length,
  };
}

function toggleLinePrefix(
  value: string,
  start: number,
  end: number,
  prefix: string,
  matchRe: RegExp,
): TextEditResult {
  const { lineStart, blockEnd } = getLineBounds(value, start, end);
  const lines = value.slice(lineStart, blockEnd).split("\n");
  const allMatched = lines.every((ln) => matchRe.test(ln));

  let firstDelta = 0;
  let totalDelta = 0;
  const nextLines = lines.map((ln, idx) => {
    if (allMatched) {
      const m = matchRe.exec(ln);
      const cut = m ? m[0].length : 0;
      if (idx === 0) firstDelta = -cut;
      totalDelta -= cut;
      return ln.slice(cut);
    }
    if (idx === 0) firstDelta = prefix.length;
    totalDelta += prefix.length;
    return prefix + ln;
  });

  const next = nextLines.join("\n");
  return {
    value: value.slice(0, lineStart) + next + value.slice(blockEnd),
    start: Math.max(lineStart, start + firstDelta),
    end: Math.max(lineStart, end + totalDelta),
  };
}

function cycleHeading(
  value: string,
  start: number,
  end: number,
): TextEditResult {
  const { lineStart, blockEnd } = getLineBounds(value, start, start);
  const line = value.slice(lineStart, blockEnd);
  const match = /^(#{1,3})\s+/.exec(line);

  let nextPrefix = "# ";
  let oldLen = 0;
  if (match) {
    oldLen = match[0].length;
    const level = match[1].length;
    nextPrefix = level < 3 ? `${"#".repeat(level + 1)} ` : "";
  }

  const delta = nextPrefix.length - oldLen;
  const nextLine = nextPrefix + line.slice(oldLen);
  return {
    value: value.slice(0, lineStart) + nextLine + value.slice(blockEnd),
    start: Math.max(lineStart, start + delta),
    end: Math.max(lineStart, end + delta),
  };
}

function indentSelection(
  value: string,
  start: number,
  end: number,
  outdent: boolean,
): TextEditResult {
  const { lineStart, blockEnd } = getLineBounds(value, start, end);
  if (outdent) {
    const lines = value.slice(lineStart, blockEnd).split("\n");
    let removedFirst = 0;
    let removedTotal = 0;
    const next = lines
      .map((ln, idx) => {
        const cut = ln.startsWith("  ") ? 2 : ln.startsWith(" ") ? 1 : 0;
        if (idx === 0) removedFirst = cut;
        removedTotal += cut;
        return ln.slice(cut);
      })
      .join("\n");
    return {
      value: value.slice(0, lineStart) + next + value.slice(blockEnd),
      start: Math.max(lineStart, start - removedFirst),
      end: Math.max(lineStart, end - removedTotal),
    };
  }
  if (start === end) {
    return {
      value: value.slice(0, start) + "  " + value.slice(end),
      start: start + 2,
      end: start + 2,
    };
  }
  const lines = value.slice(lineStart, blockEnd).split("\n");
  const next = lines.map((ln) => "  " + ln).join("\n");
  return {
    value: value.slice(0, lineStart) + next + value.slice(blockEnd),
    start: start + 2,
    end: end + lines.length * 2,
  };
}

export function applyMarkdownCommand(
  value: string,
  start: number,
  end: number,
  command: MarkdownCommand,
): TextEditResult {
  switch (command) {
    case "heading":
      return cycleHeading(value, start, end);
    case "bold":
      return wrapInline(value, start, end, "**");
    case "italic":
      return wrapInline(value, start, end, "*");
    case "strikethrough":
      return wrapInline(value, start, end, "~~");
    case "code":
      return wrapInline(value, start, end, "`");
    case "link": {
      const selected = value.slice(start, end);
      const label = selected || "text";
      const inserted = `[${label}](url)`;
      return {
        value: value.slice(0, start) + inserted + value.slice(end),
        start: start + label.length + 3,
        end: start + label.length + 6,
      };
    }
    case "bullet":
      return toggleLinePrefix(value, start, end, "- ", /^[-*+]\s+/);
    case "checklist":
      return toggleLinePrefix(
        value,
        start,
        end,
        "- [ ] ",
        /^[-*+]\s+\[[ xX]\]\s+/,
      );
    case "quote":
      return toggleLinePrefix(value, start, end, "> ", /^>\s?/);
    case "indent":
      return indentSelection(value, start, end, false);
    case "outdent":
      return indentSelection(value, start, end, true);
  }
}

export function applyMarkdownKey(
  el: HTMLTextAreaElement,
  e: KeyboardEvent<HTMLTextAreaElement>,
): TextEditResult | null {
  const { value, selectionStart: start, selectionEnd: end } = el;
  const mod = e.metaKey || e.ctrlKey;
  if (e.key === "Tab") {
    return applyMarkdownCommand(
      value,
      start,
      end,
      e.shiftKey ? "outdent" : "indent",
    );
  }
  if (mod && ["b", "i", "k"].includes(e.key.toLowerCase())) {
    const key = e.key.toLowerCase();
    const cmd: MarkdownCommand =
      key === "k" ? "link" : key === "b" ? "bold" : "italic";
    return applyMarkdownCommand(value, start, end, cmd);
  }
  if (e.key === "Enter" && !mod && !e.shiftKey) {
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const before = value.slice(lineStart, start);
    const chk = /^(\s*[-*+]\s+)\[[ xX]\]\s*(.*)$/.exec(before);
    const bul = chk ? null : /^(\s*[-*+]\s+)(.*)$/.exec(before);
    const ord = chk || bul ? null : /^(\s*)(\d+)\.\s+(.*)$/.exec(before);
    if (!chk && !bul && !ord) return null;
    const isEmpty = chk ? !chk[2] : bul ? !bul[2] : !ord![3];
    if (isEmpty) {
      return {
        value: value.slice(0, lineStart) + value.slice(start),
        start: lineStart,
        end: lineStart,
      };
    }
    const prefix = chk
      ? `${chk[1]}[ ] `
      : bul
        ? bul[1]
        : `${ord![1]}${Number(ord![2]) + 1}. `;
    return {
      value: value.slice(0, start) + "\n" + prefix + value.slice(end),
      start: start + 1 + prefix.length,
      end: start + 1 + prefix.length,
    };
  }
  return null;
}
