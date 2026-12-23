export interface ExtractedLink {
  url: string;
  label: string;
  matchedText: string;
  start: number;
  end: number;
}

export interface TaskLinkSummary {
  url: string;
  label: string;
  extraCount: number;
}

const BARE_URL_RE = /https?:\/\/[^\s]+/gi;
const TRAILING_PUNCT_RE = /[.,;:!?)]+$/;
const MAX_CHIP_LABEL_LENGTH = 36;

function parseValidHttpUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function formatLinkChipLabel(
  url: string,
  options?: { hostnameOnly?: boolean; maxLength?: number },
): string {
  const parsed = parseValidHttpUrl(url);
  if (!parsed) return url;

  const hostname = parsed.hostname.replace(/^www\./i, "");
  if (options?.hostnameOnly) {
    return hostname;
  }

  const maxLength = options?.maxLength ?? MAX_CHIP_LABEL_LENGTH;
  const pathname =
    parsed.pathname && parsed.pathname !== "/"
      ? parsed.pathname.replace(/\/+$/, "")
      : "";
  const combined = pathname ? `${hostname}${pathname}` : hostname;

  if (combined.length <= maxLength) {
    return combined;
  }
  return `${combined.slice(0, maxLength - 1)}…`;
}

export function extractLinks(text: string): ExtractedLink[] {
  if (!text) return [];
  const links: ExtractedLink[] = [];
  BARE_URL_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = BARE_URL_RE.exec(text)) !== null) {
    let url = match[0];
    const punctMatch = url.match(TRAILING_PUNCT_RE);
    if (punctMatch) {
      url = url.slice(0, -punctMatch[0].length);
    }

    if (!parseValidHttpUrl(url)) {
      continue;
    }

    links.push({
      url,
      label: formatLinkChipLabel(url),
      matchedText: url,
      start: match.index,
      end: match.index + url.length,
    });
  }

  return links;
}

export function appendLinksToDescription(
  description: string,
  urls: readonly string[],
): string {
  if (urls.length === 0) return description;

  const existingUrls = new Set(extractLinks(description).map((l) => l.url));
  const toAppend: string[] = [];

  for (const rawUrl of urls) {
    const trimmedUrl = rawUrl.trim();
    if (!trimmedUrl || !parseValidHttpUrl(trimmedUrl)) continue;
    if (existingUrls.has(trimmedUrl)) continue;
    existingUrls.add(trimmedUrl);
    toAppend.push(trimmedUrl);
  }

  if (toAppend.length === 0) return description;

  const trimmedDescription = description.trim();
  const block = toAppend.join("\n");
  return trimmedDescription ? `${trimmedDescription}\n${block}` : block;
}

export function getFirstTaskLink(task: {
  description?: string | null;
  content?: string | null;
}): TaskLinkSummary | null {
  const fromDescription = task.description
    ? extractLinks(task.description)
    : [];
  const source =
    fromDescription.length > 0
      ? fromDescription
      : task.content
        ? extractLinks(task.content)
        : [];

  if (source.length === 0) return null;

  const uniqueUrls = Array.from(new Set(source.map((l) => l.url)));
  const firstUrl = uniqueUrls[0];

  return {
    url: firstUrl,
    label: formatLinkChipLabel(firstUrl, { hostnameOnly: true }),
    extraCount: uniqueUrls.length - 1,
  };
}
