import crypto from "node:crypto";
import { describe, it, expect } from "vitest";
import { sealEnvelope } from "@/lib/crypto/envelope";
import { openDatabase } from "@/server/db/connection";
import { applyEnvPasswordResetIfNeeded } from "@/server/auth/password";
import { parseCookieHeader } from "@/server/auth/sessions";
import { withImmediateTx } from "@/server/db/repositories/shared";
import { createPushTargetsRepo } from "@/server/db/repositories/pushTargets";
import { createSelfHostedApp } from "@/server/app";
import { createPushScheduler } from "@/server/scheduler/pushScheduler";
import type { ServerSecrets } from "@/server/auth/secrets";

const TEST_SECRETS: ServerSecrets = {
  sessionSecret: crypto.randomBytes(32).toString("hex"),
  credentialEncKey: crypto.randomBytes(32).toString("hex"),
  vapidPublicKey:
    "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
  vapidPrivateKey: "UUxI4O8-FbRouAevSmBQ6o18hgE4nSG3qwvJTfKc-ls",
};

describe("PR 2 E2EE & self-hosted server hardening", () => {
  it("sealEnvelope refuses an all-zero wiped key", async () => {
    const wipedKey = new Uint8Array(32);
    await expect(
      sealEnvelope(wipedKey, new TextEncoder().encode("secret")),
    ).rejects.toThrow("Refusing to seal with a wiped key");
  });

  it("applyEnvPasswordResetIfNeeded honors legacy SHA-256 sentinel without re-resetting", async () => {
    const { db, close } = await openDatabase({ dbPath: ":memory:" });
    try {
      const resetPw = "existing-reset-password-123";
      // Seed an owner user and a legacy SHA-256 sentinel from a pre-HMAC install.
      db.prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, created_at, updated_at)
         VALUES ('u1', 'owner@example.com', 'hash', 'salt', datetime('now'), datetime('now'))`,
      ).run();
      const legacySentinel = crypto
        .createHash("sha256")
        .update(resetPw)
        .digest("hex");
      db.prepare(
        `INSERT INTO system_meta (key, value, updated_at) VALUES ('reset_owner_password_sentinel', ?, datetime('now'))`,
      ).run(legacySentinel);

      const res = await applyEnvPasswordResetIfNeeded(
        db,
        resetPw,
        TEST_SECRETS.credentialEncKey,
      );
      expect(res).toEqual({ resetPasswordEnvActive: true, didReset: false });
      const row = db
        .prepare("SELECT password_hash FROM users WHERE id = 'u1'")
        .get() as { password_hash: string };
      expect(row.password_hash).toBe("hash");

      // Clearing the env var removes the sentinel row from system_meta.
      const cleared = await applyEnvPasswordResetIfNeeded(
        db,
        undefined,
        TEST_SECRETS.credentialEncKey,
      );
      expect(cleared).toEqual({
        resetPasswordEnvActive: false,
        didReset: false,
      });
      const sentinelRow = db
        .prepare(
          "SELECT value FROM system_meta WHERE key = 'reset_owner_password_sentinel'",
        )
        .get();
      expect(sentinelRow).toBeUndefined();
    } finally {
      close();
    }
  });

  it("withImmediateTx supports nested SAVEPOINT transactions with inner rollback", async () => {
    const { db, close } = await openDatabase({ dbPath: ":memory:" });
    try {
      withImmediateTx(db, () => {
        db.prepare(
          `INSERT INTO system_meta (key, value, updated_at) VALUES ('outer', '1', datetime('now'))`,
        ).run();
        expect(() =>
          withImmediateTx(db, () => {
            db.prepare(
              `INSERT INTO system_meta (key, value, updated_at) VALUES ('inner', '2', datetime('now'))`,
            ).run();
            throw new Error("rollback inner");
          }),
        ).toThrow("rollback inner");
      });

      const outer = db
        .prepare("SELECT value FROM system_meta WHERE key = 'outer'")
        .get() as { value: string } | undefined;
      const inner = db
        .prepare("SELECT value FROM system_meta WHERE key = 'inner'")
        .get() as { value: string } | undefined;
      expect(outer?.value).toBe("1");
      expect(inner).toBeUndefined();
    } finally {
      close();
    }
  });

  it("parseCookieHeader does not throw on malformed percent-encoding", () => {
    const parsed = parseCookieHeader("good=hello%20world; bad=%E0%A4%A");
    expect(parsed.good).toBe("hello world");
    expect(parsed.bad).toBe("%E0%A4%A");
  });

  it("encrypts push_targets.auth_token at rest and decrypts on read", async () => {
    const { db, close } = await openDatabase({ dbPath: ":memory:" });
    try {
      db.prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, created_at, updated_at)
         VALUES ('u1', 'owner@example.com', 'hash', 'salt', datetime('now'), datetime('now'))`,
      ).run();
      const repo = createPushTargetsRepo(db, TEST_SECRETS.credentialEncKey);
      repo.upsertPushTarget("u1", {
        enabled: true,
        kind: "ntfy",
        url: "https://ntfy.example.com/topic",
        authToken: "super-secret-token",
      });

      const rawRow = db
        .prepare("SELECT auth_token FROM push_targets WHERE user_id = 'u1'")
        .get() as { auth_token: string };
      expect(rawRow.auth_token.startsWith("enc:v1:")).toBe(true);
      expect(rawRow.auth_token).not.toContain("super-secret-token");

      const loaded = repo.getPushTarget("u1");
      expect(loaded?.auth_token).toBe("super-secret-token");
    } finally {
      close();
    }
  });

  it("POST /api/v1/auth/change-password requires valid currentPassword", async () => {
    const { db, close } = await openDatabase({ dbPath: ":memory:" });
    try {
      const app = createSelfHostedApp({
        db,
        secrets: TEST_SECRETS,
        staticDir: "/nonexistent",
        pushScheduler: createPushScheduler(db, TEST_SECRETS),
      });

      const setupRes = await app.request("http://localhost/api/v1/auth/setup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost",
        },
        body: JSON.stringify({
          email: "owner@example.com",
          password: "initial-password-123",
        }),
      });
      expect(setupRes.status).toBe(201);
      const cookie = setupRes.headers.get("set-cookie")?.split(";")[0] ?? "";

      const badRes = await app.request(
        "http://localhost/api/v1/auth/change-password",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost",
            Cookie: cookie,
          },
          body: JSON.stringify({
            currentPassword: "wrong-password-123",
            password: "updated-password-456",
          }),
        },
      );
      expect(badRes.status).toBe(403);
      const badBody = (await badRes.json()) as { error: { code: string } };
      expect(badBody.error.code).toBe("INVALID_CURRENT_PASSWORD");

      const okRes = await app.request(
        "http://localhost/api/v1/auth/change-password",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost",
            Cookie: cookie,
          },
          body: JSON.stringify({
            currentPassword: "initial-password-123",
            password: "updated-password-456",
          }),
        },
      );
      expect(okRes.status).toBe(200);
    } finally {
      close();
    }
  });
});
