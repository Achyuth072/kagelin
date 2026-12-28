import { VaultInvalidPathError, type VaultFileKind } from "./types";

const MAX_VAULT_PATH_LENGTH = 240;
const ALLOWED_ROOTS = new Set(["Journal", "Notes", "assets"]);
const INVALID_CHARS_RE = /[\x00-\x1f\x7f<>:"|?*\\]/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const DAILY_NOTE_PATH_RE = /^Journal\/\d{4}\/(\d{4}-\d{2}-\d{2})\.md$/;

export function normalizeVaultPath(rawPath: string): string {
  const normalized = rawPath.normalize("NFC");
  if (!normalized) {
    throw new VaultInvalidPathError("Vault path must not be empty");
  }
  if (normalized.length > MAX_VAULT_PATH_LENGTH) {
    throw new VaultInvalidPathError(
      `Vault path exceeds ${MAX_VAULT_PATH_LENGTH} characters`,
    );
  }
  if (normalized.startsWith("/") || normalized.endsWith("/")) {
    throw new VaultInvalidPathError(`Invalid vault path: ${rawPath}`);
  }
  if (INVALID_CHARS_RE.test(normalized)) {
    throw new VaultInvalidPathError(
      `Vault path contains forbidden characters: ${rawPath}`,
    );
  }

  const segments = normalized.split("/");
  if (segments.length < 2 || !ALLOWED_ROOTS.has(segments[0])) {
    throw new VaultInvalidPathError(
      `Vault path must reside under Journal/, Notes/, or assets/: ${rawPath}`,
    );
  }
  for (const segment of segments) {
    if (!segment || segment === "." || segment === "..") {
      throw new VaultInvalidPathError(`Invalid vault path segment: ${rawPath}`);
    }
  }

  return normalized;
}

export function foldVaultPath(path: string): string {
  return normalizeVaultPath(path).toLowerCase();
}

export function getVaultFileKind(path: string): VaultFileKind {
  return normalizeVaultPath(path).startsWith("assets/") ? "asset" : "note";
}

export function dailyNotePath(date: string): string {
  if (!DATE_RE.test(date)) {
    throw new VaultInvalidPathError(`Invalid daily note date: ${date}`);
  }
  return normalizeVaultPath(`Journal/${date.slice(0, 4)}/${date}.md`);
}

export function parseDailyNoteDate(path: string): string | null {
  const match = DAILY_NOTE_PATH_RE.exec(path);
  return match ? match[1] : null;
}

export function appendPathSuffix(path: string, suffix: string): string {
  const slashIdx = path.lastIndexOf("/");
  const dir = path.slice(0, slashIdx + 1);
  const file = path.slice(slashIdx + 1);
  const dotIdx = file.lastIndexOf(".");
  const stem = dotIdx > 0 ? file.slice(0, dotIdx) : file;
  const ext = dotIdx > 0 ? file.slice(dotIdx) : "";
  return normalizeVaultPath(`${dir}${stem}${suffix}${ext}`);
}

export function weeklyNotePath(weekStartDate: string): string {
  if (!DATE_RE.test(weekStartDate)) {
    throw new VaultInvalidPathError(
      `Invalid weekly note date: ${weekStartDate}`,
    );
  }
  return normalizeVaultPath(`Journal/Weekly/${weekStartDate}.md`);
}

export function monthlyNotePath(month: string): string {
  if (!MONTH_RE.test(month)) {
    throw new VaultInvalidPathError(`Invalid monthly note month: ${month}`);
  }
  return normalizeVaultPath(`Journal/Monthly/${month}.md`);
}

export function slugifyNoteTitle(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/g, "");
  return slug || "untitled";
}

export function notePath(slug: string): string {
  return normalizeVaultPath(`Notes/${slug}.md`);
}

export function resolveCollisionPath(
  desiredPath: string,
  existingPaths: Iterable<string>,
): string {
  const normalized = normalizeVaultPath(desiredPath);
  const taken = new Set(Array.from(existingPaths, (p) => foldVaultPath(p)));
  if (!taken.has(normalized.toLowerCase())) {
    return normalized;
  }

  const slashIdx = normalized.lastIndexOf("/");
  const dir = normalized.slice(0, slashIdx + 1);
  const file = normalized.slice(slashIdx + 1);
  const dotIdx = file.lastIndexOf(".");
  const stem = dotIdx > 0 ? file.slice(0, dotIdx) : file;
  const ext = dotIdx > 0 ? file.slice(dotIdx) : "";

  for (let suffix = 2; ; suffix += 1) {
    const candidate = normalizeVaultPath(`${dir}${stem}-${suffix}${ext}`);
    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
}
