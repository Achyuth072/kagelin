// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type KagelinDatabase } from "@/server/db/connection";
import { loadOrCreateSecrets } from "@/server/auth/secrets";
import { resetAuthRateLimitForTesting } from "@/server/auth/rate-limit";
import { createPushScheduler } from "@/server/scheduler/pushScheduler";
import { createSelfHostedApp } from "@/server/app";
import { parseVaultIfMatchHeader } from "@/server/routes/shared";

const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

const SVG_BYTES = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
  "utf8",
);

function assetNameFor(data: Buffer, ext: string): string {
  const hash = crypto.createHash("sha256").update(data).digest("hex");
  return `${hash.slice(0, 16)}.${ext}`;
}

describe("Self-Hosted Notes Vault API", () => {
  let kagelinDb: KagelinDatabase;
  let secrets: ReturnType<typeof loadOrCreateSecrets>;
  let tmpRoot: string;
  let vaultDir: string;
  let app: ReturnType<typeof createSelfHostedApp>;
  let cookie: string;

  beforeEach(async () => {
    resetAuthRateLimitForTesting();
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "kagelin-vault-test-"));
    vaultDir = path.join(tmpRoot, "vault");
    kagelinDb = await openDatabase({
      dbPath: ":memory:",
      skipCheckpointTimer: true,
    });
    secrets = loadOrCreateSecrets(":memory:");
    const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
    app = createSelfHostedApp({
      db: kagelinDb.db,
      secrets,
      pushScheduler,
      walMode: kagelinDb.walMode,
      vaultDir,
    });

    const setupRes = await app.request("http://localhost/api/v1/auth/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner@example.com",
        password: "super-secure-password",
      }),
    });
    expect(setupRes.status).toBe(201);
    cookie = setupRes.headers.get("set-cookie")!.split(";")[0];
  });

  afterEach(() => {
    kagelinDb.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  function authedHeaders(extra?: Record<string, string>): Headers {
    return new Headers({
      Cookie: cookie,
      Origin: "http://localhost",
      ...extra,
    });
  }

  it("rejects unauthenticated requests to /api/v1/notes/*", async () => {
    const res = await app.request("http://localhost/api/v1/notes");
    expect(res.status).toBe(401);
  });

  it("parses quoted/unquoted hex ETags and If-None-Match: * in parseVaultIfMatchHeader", () => {
    const valid = "a".repeat(64);
    expect(parseVaultIfMatchHeader(`"${valid}"`)).toEqual({
      expectedVersion: valid,
    });
    expect(parseVaultIfMatchHeader(valid.toUpperCase())).toEqual({
      expectedVersion: valid,
    });
    expect(parseVaultIfMatchHeader(undefined, "*")).toEqual({
      ifNoneMatch: true,
    });
    expect(parseVaultIfMatchHeader(undefined, undefined)).toBeUndefined();

    const bad = parseVaultIfMatchHeader('"123"');
    expect(bad).toBeInstanceOf(Response);
    expect((bad as Response).status).toBe(400);
  });

  it("supports CRUD, nested directories, ETags, If-None-Match: *, and excludes .tmp/", async () => {
    const notePath = "Journal/2026/2026-12-28.md";
    const put1 = await app.request(
      `http://localhost/api/v1/notes/file?path=${encodeURIComponent(notePath)}`,
      {
        method: "PUT",
        headers: authedHeaders({
          "Content-Type": "application/json",
          "If-None-Match": "*",
        }),
        body: JSON.stringify({ content: "# Hello\nFirst entry" }),
      },
    );
    expect(put1.status).toBe(201);
    const { meta: meta1 } = (await put1.json()) as {
      meta: { path: string; version: string };
    };
    expect(meta1.path).toBe(notePath);
    expect(meta1.version).toMatch(/^[0-9a-f]{64}$/);
    expect(put1.headers.get("etag")).toBe(`"${meta1.version}"`);

    // If-None-Match: * on existing file returns 412 VAULT_CONFLICT
    const putExisting = await app.request(
      `http://localhost/api/v1/notes/file?path=${encodeURIComponent(notePath)}`,
      {
        method: "PUT",
        headers: authedHeaders({
          "Content-Type": "application/json",
          "If-None-Match": "*",
        }),
        body: JSON.stringify({ content: "Overwrite" }),
      },
    );
    expect(putExisting.status).toBe(412);
    const errExisting = (await putExisting.json()) as {
      error: { code: string; actualVersion: string };
    };
    expect(errExisting.error.code).toBe("VAULT_CONFLICT");
    expect(errExisting.error.actualVersion).toBe(meta1.version);

    // Unquoted hex If-Match with stale hash returns 412 with expectedVersion & actualVersion
    const stale = "0".repeat(64);
    const putStale = await app.request(
      `http://localhost/api/v1/notes/file?path=${encodeURIComponent(notePath)}`,
      {
        method: "PUT",
        headers: authedHeaders({
          "Content-Type": "application/json",
          "If-Match": stale,
        }),
        body: JSON.stringify({ content: "Stale update" }),
      },
    );
    expect(putStale.status).toBe(412);
    const errStale = (await putStale.json()) as {
      error: { code: string; expectedVersion: string; actualVersion: string };
    };
    expect(errStale.error.code).toBe("VAULT_CONFLICT");
    expect(errStale.error.expectedVersion).toBe(stale);
    expect(errStale.error.actualVersion).toBe(meta1.version);

    // Quoted matching If-Match updates file
    const put2 = await app.request(
      `http://localhost/api/v1/notes/file?path=${encodeURIComponent(notePath)}`,
      {
        method: "PUT",
        headers: authedHeaders({
          "Content-Type": "application/json",
          "If-Match": `"${meta1.version}"`,
        }),
        body: JSON.stringify({ content: "# Hello\nUpdated entry" }),
      },
    );
    expect(put2.status).toBe(200);
    const { meta: meta2 } = (await put2.json()) as {
      meta: { version: string };
    };
    expect(meta2.version).not.toBe(meta1.version);

    // Drop a stray temp file inside vault/.tmp/ and verify listFiles excludes it
    fs.mkdirSync(path.join(vaultDir, ".tmp"), { recursive: true });
    fs.writeFileSync(path.join(vaultDir, ".tmp", "stray.tmp"), "temp");

    const listRes = await app.request("http://localhost/api/v1/notes", {
      headers: authedHeaders(),
    });
    expect(listRes.status).toBe(200);
    const { files } = (await listRes.json()) as { files: { path: string }[] };
    expect(files.map((f) => f.path)).toEqual([notePath]);

    // GET returns content and ETag
    const getRes = await app.request(
      `http://localhost/api/v1/notes/file?path=${encodeURIComponent(notePath)}`,
      { headers: authedHeaders() },
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("etag")).toBe(`"${meta2.version}"`);

    // DELETE with matching If-Match returns 204
    const delRes = await app.request(
      `http://localhost/api/v1/notes/file?path=${encodeURIComponent(notePath)}`,
      {
        method: "DELETE",
        headers: authedHeaders({ "If-Match": `"${meta2.version}"` }),
      },
    );
    expect(delRes.status).toBe(204);
  });

  it("enforces 1 MB .md body cap (413) and case-folded uniqueness (409)", async () => {
    const oversized = await app.request(
      "http://localhost/api/v1/notes/file?path=Notes%2Fbig.md",
      {
        method: "PUT",
        headers: authedHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ content: "x".repeat(1024 * 1024 + 10) }),
      },
    );
    expect(oversized.status).toBe(413);

    const first = await app.request(
      "http://localhost/api/v1/notes/file?path=Notes%2FAlpha.md",
      {
        method: "PUT",
        headers: authedHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ content: "alpha" }),
      },
    );
    expect(first.status).toBe(201);

    const collision = await app.request(
      "http://localhost/api/v1/notes/file?path=Notes%2Falpha.md",
      {
        method: "PUT",
        headers: authedHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ content: "collision" }),
      },
    );
    expect(collision.status).toBe(409);

    const second = await app.request(
      "http://localhost/api/v1/notes/file?path=Notes%2FBeta.md",
      {
        method: "PUT",
        headers: authedHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ content: "beta" }),
      },
    );
    expect(second.status).toBe(201);

    const moveCollision = await app.request(
      "http://localhost/api/v1/notes/move",
      {
        method: "POST",
        headers: authedHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          fromPath: "Notes/Beta.md",
          toPath: "Notes/alpha.md",
        }),
      },
    );
    expect(moveCollision.status).toBe(409);

    const moveOk = await app.request("http://localhost/api/v1/notes/move", {
      method: "POST",
      headers: authedHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        fromPath: "Notes/Beta.md",
        toPath: "Notes/Gamma.md",
      }),
    });
    expect(moveOk.status).toBe(200);
  });

  it("blocks symlink escapes inside vaultDir", async () => {
    const outsideFile = path.join(tmpRoot, "secret.md");
    fs.writeFileSync(outsideFile, "TOP SECRET");
    fs.mkdirSync(path.join(vaultDir, "Notes"), { recursive: true });
    fs.symlinkSync(outsideFile, path.join(vaultDir, "Notes", "escape.md"));

    const res = await app.request(
      "http://localhost/api/v1/notes/file?path=Notes%2Fescape.md",
      { headers: authedHeaders() },
    );
    expect(res.status).toBe(400);

    const listRes = await app.request("http://localhost/api/v1/notes", {
      headers: authedHeaders(),
    });
    const { files } = (await listRes.json()) as { files: { path: string }[] };
    expect(files).toEqual([]);
  });

  it("supports server-side substring search via GET /api/v1/notes/search", async () => {
    await app.request(
      "http://localhost/api/v1/notes/file?path=Notes%2Fproject-plan.md",
      {
        method: "PUT",
        headers: authedHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          content: "---\ntitle: Q4 Roadmap\n---\nShip local-first notes vault.",
        }),
      },
    );

    const res = await app.request(
      "http://localhost/api/v1/notes/search?q=local-first",
      { headers: authedHeaders() },
    );
    expect(res.status).toBe(200);
    const { hits } = (await res.json()) as {
      hits: { path: string; title: string; snippet: string }[];
    };
    expect(hits).toHaveLength(1);
    expect(hits[0].path).toBe("Notes/project-plan.md");
    expect(hits[0].title).toBe("Q4 Roadmap");
    expect(hits[0].snippet.toLowerCase()).toContain("local-first");
  });

  it("preserves sandbox CSP and nosniff on raster and SVG asset responses through full middleware", async () => {
    const pngName = assetNameFor(TINY_PNG, "png");
    const svgName = assetNameFor(SVG_BYTES, "svg");

    const badName = await app.request(
      "http://localhost/api/v1/notes/assets/not-a-hash.png",
      {
        method: "PUT",
        headers: authedHeaders(),
        body: TINY_PNG,
      },
    );
    expect(badName.status).toBe(400);

    const spoofedPng = assetNameFor(SVG_BYTES, "png");
    const spoofRes = await app.request(
      `http://localhost/api/v1/notes/assets/${spoofedPng}`,
      {
        method: "PUT",
        headers: authedHeaders(),
        body: SVG_BYTES,
      },
    );
    expect(spoofRes.status).toBe(400);

    const putPng = await app.request(
      `http://localhost/api/v1/notes/assets/${pngName}`,
      {
        method: "PUT",
        headers: authedHeaders(),
        body: TINY_PNG,
      },
    );
    expect(putPng.status).toBe(201);

    const getPng = await app.request(
      `http://localhost/api/v1/notes/assets/${pngName}`,
      { headers: authedHeaders() },
    );
    expect(getPng.status).toBe(200);
    expect(getPng.headers.get("content-security-policy")).toBe(
      "default-src 'none'; sandbox",
    );
    expect(getPng.headers.get("x-content-type-options")).toBe("nosniff");
    expect(getPng.headers.get("content-disposition")).toBeNull();

    const putSvg = await app.request(
      `http://localhost/api/v1/notes/assets/${svgName}`,
      {
        method: "PUT",
        headers: authedHeaders(),
        body: SVG_BYTES,
      },
    );
    expect(putSvg.status).toBe(201);

    const getSvg = await app.request(
      `http://localhost/api/v1/notes/assets/${svgName}`,
      { headers: authedHeaders() },
    );
    expect(getSvg.status).toBe(200);
    expect(getSvg.headers.get("content-security-policy")).toBe(
      "default-src 'none'; sandbox",
    );
    expect(getSvg.headers.get("x-content-type-options")).toBe("nosniff");
    expect(getSvg.headers.get("content-disposition")).toBe("attachment");

    const delSvg = await app.request(
      `http://localhost/api/v1/notes/assets/${svgName}`,
      {
        method: "DELETE",
        headers: authedHeaders(),
      },
    );
    expect(delSvg.status).toBe(204);
  });

  it("rejects HTTP-level path traversal variants on /api/v1/notes/file", async () => {
    const badPaths = [
      "../etc/passwd",
      "%2e%2e/secret.md",
      "Notes\\..\\secret.md",
      "/Notes/leading.md",
      "Notes/null\0byte.md",
    ];
    for (const raw of badPaths) {
      const res = await app.request(
        `http://localhost/api/v1/notes/file?path=${encodeURIComponent(raw)}`,
        { headers: authedHeaders() },
      );
      expect(res.status, `expected 400 for ${raw}`).toBe(400);
    }
  });

  it("rejects SHA-256 prefix mismatch (400) and >10 MB asset uploads (413)", async () => {
    const wrongHashName = "0000000000000000.png";
    const mismatchRes = await app.request(
      `http://localhost/api/v1/notes/assets/${wrongHashName}`,
      {
        method: "PUT",
        headers: authedHeaders(),
        body: TINY_PNG,
      },
    );
    expect(mismatchRes.status).toBe(400);
    expect(mismatchRes.headers.get("content-security-policy")).toBe(
      "default-src 'none'; sandbox",
    );

    const oversized = Buffer.alloc(10 * 1024 * 1024 + 1, 0x41);
    const oversizedName = assetNameFor(oversized, "bin");
    const capRes = await app.request(
      `http://localhost/api/v1/notes/assets/${oversizedName}`,
      {
        method: "PUT",
        headers: authedHeaders(),
        body: oversized,
      },
    );
    expect(capRes.status).toBe(413);
    expect(capRes.headers.get("content-security-policy")).toBe(
      "default-src 'none'; sandbox",
    );
  });

  it("detects same-length external overwrites even with identical mtimeMs", async () => {
    const createRes = await app.request(
      "http://localhost/api/v1/notes/file?path=Notes%2Fsame-tick.md",
      {
        method: "PUT",
        headers: authedHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ content: "aaaa" }),
      },
    );
    expect(createRes.status).toBe(201);
    const { meta: v1 } = (await createRes.json()) as {
      meta: { version: string };
    };

    const filePath = path.join(vaultDir, "Notes", "same-tick.md");
    const origStat = fs.statSync(filePath);
    fs.writeFileSync(filePath, "bbbb");
    fs.utimesSync(filePath, origStat.atime, origStat.mtime);

    const staleWrite = await app.request(
      "http://localhost/api/v1/notes/file?path=Notes%2Fsame-tick.md",
      {
        method: "PUT",
        headers: authedHeaders({
          "Content-Type": "application/json",
          "If-Match": `"${v1.version}"`,
        }),
        body: JSON.stringify({ content: "cccc" }),
      },
    );
    expect(staleWrite.status).toBe(412);
  });
});
