export interface NoteFrontmatter {
  id?: string;
  title?: string;
  created_at?: string;
  updated_at?: string;
  tags?: string[];
}

export interface ParsedFrontmatter {
  frontmatter: NoteFrontmatter;
  body: string;
  hasFrontmatter: boolean;
}

const STRING_KEYS = new Set(["id", "title", "created_at", "updated_at"]);
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const SAFE_PLAIN_RE = /^[A-Za-z0-9_./:@+-]+$/;

function unquoteYamlString(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed
      .slice(1, -1)
      .replace(/\\(["\\])/g, "$1")
      .replace(/\\n/g, "\n");
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function formatYamlString(value: string, allowSpaces = false): string {
  const normalized = value.replace(/\r?\n/g, " ");
  const isSafe = allowSpaces
    ? /^[A-Za-z0-9][A-Za-z0-9_./:@+\- ]*$/.test(normalized) &&
      !normalized.includes(": ") &&
      !normalized.endsWith(":") &&
      !normalized.endsWith(" ")
    : SAFE_PLAIN_RE.test(normalized);
  if (isSafe) return normalized;
  return `"${normalized.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function parseInlineArray(raw: string): string[] {
  const inner = raw.trim();
  if (!inner.startsWith("[") || !inner.endsWith("]")) return [];
  const content = inner.slice(1, -1).trim();
  if (!content) return [];

  const items: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < content.length) {
        current += ch + content[i + 1];
        i += 1;
        continue;
      }
      if (ch === "'" && quote === "'" && content[i + 1] === "'") {
        current += "''";
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === ",") {
      const value = unquoteYamlString(current);
      if (value) items.push(value);
      current = "";
    } else {
      current += ch;
    }
  }

  const tail = unquoteYamlString(current);
  if (tail) items.push(tail);
  return items;
}

export function parseFrontmatter(content: string): ParsedFrontmatter {
  const match = FRONTMATTER_RE.exec(content);
  if (!match) {
    return { frontmatter: {}, body: content, hasFrontmatter: false };
  }

  const frontmatter: NoteFrontmatter = {};
  for (const line of match[1].split(/\r?\n/)) {
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;
    const key = line.slice(0, colonIdx).trim();
    const rawValue = line.slice(colonIdx + 1).trim();

    if (key === "tags") {
      frontmatter.tags = parseInlineArray(rawValue);
    } else if (STRING_KEYS.has(key)) {
      const value = unquoteYamlString(rawValue);
      if (value) {
        frontmatter[key as "id" | "title" | "created_at" | "updated_at"] =
          value;
      }
    }
  }

  return {
    frontmatter,
    body: content.slice(match[0].length),
    hasFrontmatter: true,
  };
}

export function serializeFrontmatter(
  frontmatter: NoteFrontmatter,
  body: string,
): string {
  const lines: string[] = [];
  if (frontmatter.id) {
    lines.push(`id: ${formatYamlString(frontmatter.id)}`);
  }
  if (frontmatter.title) {
    lines.push(`title: ${formatYamlString(frontmatter.title, true)}`);
  }
  if (frontmatter.created_at) {
    lines.push(`created_at: ${formatYamlString(frontmatter.created_at)}`);
  }
  if (frontmatter.updated_at) {
    lines.push(`updated_at: ${formatYamlString(frontmatter.updated_at)}`);
  }
  const tags = frontmatter.tags?.filter((tag) => tag.length > 0) ?? [];
  if (tags.length > 0) {
    lines.push(
      `tags: [${tags.map((tag) => formatYamlString(tag, true)).join(", ")}]`,
    );
  }

  if (lines.length === 0) return body;
  return `---\n${lines.join("\n")}\n---\n${body}`;
}
