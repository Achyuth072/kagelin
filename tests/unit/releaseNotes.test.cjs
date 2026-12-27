const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const {
  getLastTag,
  getContributorsSince,
} = require("../../scripts/lib/git-commits.cjs");
const { formatReleaseNotes } = require("../../scripts/release-notes.cjs");

describe("getContributorsSince", () => {
  let cwd;

  beforeEach(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), "release-notes-test-"));
    execFileSync("git", ["init", "-q"], { cwd });
    execFileSync("git", ["config", "user.email", "owner@example.com"], { cwd });
    execFileSync("git", ["config", "user.name", "Owner"], { cwd });

    execFileSync(
      "git",
      ["commit", "-q", "--no-verify", "--allow-empty", "-m", "chore: initial"],
      { cwd },
    );
    execFileSync("git", ["tag", "v1.0.0"], { cwd });

    execFileSync(
      "git",
      [
        "commit",
        "-q",
        "--no-verify",
        "--allow-empty",
        "-m",
        "feat: community change\n\nCo-authored-by: Liana Sargent <56692582+Liana64@users.noreply.github.com>",
      ],
      { cwd },
    );
    execFileSync(
      "git",
      [
        "commit",
        "-q",
        "--no-verify",
        "--allow-empty",
        "-m",
        "chore: dup trailer\n\nCo-authored-by: Liana Sargent <56692582+Liana64@users.noreply.github.com>",
      ],
      { cwd },
    );
    execFileSync(
      "git",
      [
        "commit",
        "-q",
        "--no-verify",
        "--allow-empty",
        "--author",
        "dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>",
        "-m",
        "chore: bump deps",
      ],
      { cwd },
    );
    execFileSync("git", ["tag", "v1.1.0"], { cwd });
  });

  afterEach(() => {
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  it("finds previous tag while excluding the current release tag", () => {
    expect(getLastTag({ cwd, excludeTag: "v1.1.0" })).toBe("v1.0.0");
  });

  it("collects deduplicated Co-authored-by handles and skips excluded names and bots", () => {
    expect(
      getContributorsSince("v1.0.0", { cwd, excludeNames: ["Owner"] }),
    ).toEqual(["@Liana64"]);
  });
});

describe("formatReleaseNotes", () => {
  it("renders sections, contributors, and full changelog compare link", () => {
    const output = formatReleaseNotes({
      version: "1.60.3",
      entry: {
        sections: {
          Improved: ["Lighter heatmaps"],
          Fixed: ["CalDAV sync edge cases"],
        },
      },
      prevTag: "v1.60.2",
      contributors: ["@Liana64"],
      repoUrl: "https://github.com/Achyuth072/kagelin",
    });

    expect(output).toBe(
      [
        "### Improved",
        "",
        "- Lighter heatmaps",
        "",
        "### Fixed",
        "",
        "- CalDAV sync edge cases",
        "",
        "### Contributors",
        "",
        "- @Liana64",
        "",
        "**Full Changelog**: https://github.com/Achyuth072/kagelin/compare/v1.60.2...v1.60.3",
      ].join("\n"),
    );
  });

  it("omits empty sections, contributors, and compare link when absent", () => {
    expect(
      formatReleaseNotes({
        version: "1.60.3",
        entry: { sections: {} },
      }),
    ).toBe("_No changelog entries for this release._");
  });
});
