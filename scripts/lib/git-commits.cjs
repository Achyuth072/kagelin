const { execFileSync } = require("child_process");

function isPreReleaseTag(tag) {
  return /-(preview|rc)/.test(tag);
}

function selectLastTag(tags, { excludePreRelease = false } = {}) {
  if (!excludePreRelease) return tags[0] ?? null;
  return tags.find((t) => !isPreReleaseTag(t)) ?? null;
}

function getLastTag({
  cwd = process.cwd(),
  excludeTag,
  ...selectOptions
} = {}) {
  let tags;
  try {
    tags = execFileSync(
      "git",
      [
        "-c",
        "versionsort.suffix=-rc",
        "-c",
        "versionsort.suffix=-preview",
        "tag",
        "--list",
        "--sort=-v:refname",
        "--merged",
        "HEAD",
      ],
      { encoding: "utf-8", cwd },
    )
      .split("\n")
      .map((t) => t.trim())
      .filter((t) => Boolean(t) && t !== excludeTag);
  } catch {
    return null;
  }

  return selectLastTag(tags, selectOptions);
}

const NOREPLY_EMAIL_RE = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/i;
const CO_AUTHOR_RE = /^co-authored-by:\s*(.+?)\s*<([^>]+)>\s*$/gim;

function formatContributorLabel(name, email) {
  const cleanEmail = email.trim();
  const cleanName = name.trim();
  const match = cleanEmail.match(NOREPLY_EMAIL_RE);
  if (match) {
    return `@${match[1]}`;
  }
  return cleanName || cleanEmail;
}

function getContributorsSince(
  tag,
  { cwd = process.cwd(), excludeNames = [] } = {},
) {
  const range = tag ? `${tag}..HEAD` : "HEAD";
  let raw;
  try {
    raw = execFileSync(
      "git",
      ["log", range, "--no-merges", "--format=%an%x00%ae%x00%B%x1e"],
      { encoding: "utf-8", cwd },
    );
  } catch {
    return [];
  }

  const excluded = new Set(
    excludeNames.map((n) => n.trim().toLowerCase().replace(/^@/, "")),
  );
  const byKey = new Map();

  const record = (name, email) => {
    const label = formatContributorLabel(name, email);
    if (!label) return;
    const normalized = label.toLowerCase().replace(/^@/, "");
    if (normalized.endsWith("[bot]")) return;
    if (excluded.has(normalized)) return;
    if (!byKey.has(normalized)) {
      byKey.set(normalized, label);
    }
  };

  for (const entry of raw.split("\x1e")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const [authorName = "", authorEmail = "", body = ""] = trimmed.split("\0");
    record(authorName, authorEmail);
    for (const match of body.matchAll(CO_AUTHOR_RE)) {
      record(match[1], match[2]);
    }
  }

  return Array.from(byKey.values());
}

function getCommitSubjectsSince(tag) {
  const range = tag ? `${tag}..HEAD` : "HEAD";
  return execFileSync("git", ["log", range, "--no-merges", "--format=%s"], {
    encoding: "utf-8",
  })
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

module.exports = {
  isPreReleaseTag,
  selectLastTag,
  getLastTag,
  getContributorsSince,
  getCommitSubjectsSince,
};
