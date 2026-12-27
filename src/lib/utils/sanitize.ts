/**
 * Sanitizes and strips HTML tags, decoding HTML entities into clean plain text.
 * Zero-dependency, safe to run in SSR, Node, and browser environments.
 */
export function stripHtmlTags(html?: string | null): string {
  if (!html || typeof html !== "string") {
    return "";
  }

  let text = html;

  // Strip script and style blocks entirely (including whitespace before '>' and unclosed tails)
  text = text.replace(/<script\b[\s\S]*?(?:<\/script\s*>|$)/gi, "");
  text = text.replace(/<style\b[\s\S]*?(?:<\/style\s*>|$)/gi, "");

  // Convert line breaks and paragraph/block closures into newlines
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<\/p\s*>/gi, "\n\n");
  text = text.replace(/<\/(div|li|tr|h[1-6])\s*>/gi, "\n");

  // Strip remaining HTML tags
  text = text.replace(/<[^>]+>/g, "");

  // Decode numeric and common named HTML entities in a single pass to prevent double-unescaping
  const namedEntities: Record<string, string> = {
    nbsp: " ",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    amp: "&",
  };
  text = text.replace(
    /&(?:#(\d+)|#x([0-9a-fA-F]+)|(nbsp|lt|gt|quot|apos|amp));/gi,
    (
      _,
      dec: string | undefined,
      hex: string | undefined,
      named: string | undefined,
    ) => {
      if (dec !== undefined) {
        try {
          return String.fromCodePoint(Number(dec));
        } catch {
          return "";
        }
      }
      if (hex !== undefined) {
        try {
          return String.fromCodePoint(parseInt(hex, 16));
        } catch {
          return "";
        }
      }
      return namedEntities[named!.toLowerCase()] ?? "";
    },
  );

  // Normalize line breaks and remove carriage returns
  text = text.replace(/\r\n|\r/g, "\n");

  // Split lines, trim trailing space per line
  const lines = text.split("\n").map((line) => line.trimEnd());
  text = lines.join("\n");

  // Collapse 3 or more consecutive newlines into 2
  text = text.replace(/\n{3,}/g, "\n\n");

  return text.trim();
}
