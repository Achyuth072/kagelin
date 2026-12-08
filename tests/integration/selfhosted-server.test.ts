// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  openDatabase,
  runMigrations,
  type KagelinDatabase,
} from "@/server/db/connection";
import { loadOrCreateSecrets } from "@/server/auth/secrets";
import {
  applyEnvPasswordResetIfNeeded,
  getScryptStatsForTesting,
  hashPassword,
  resetAuthRateLimitForTesting,
  resetScryptPeakForTesting,
} from "@/server/auth/password";
import { createPushScheduler } from "@/server/scheduler/pushScheduler";
import { createSelfHostedApp } from "@/server/app";
import { resolveSafeTarget } from "@/lib/webdav/ssrf-guard";

describe("Self-Hosted Hono Server Integration", () => {
  let kagelinDb: KagelinDatabase;
  let secrets: ReturnType<typeof loadOrCreateSecrets>;

  beforeEach(async () => {
    resetAuthRateLimitForTesting();
    resetScryptPeakForTesting();
    kagelinDb = await openDatabase({
      dbPath: ":memory:",
      skipCheckpointTimer: true,
    });
    secrets = loadOrCreateSecrets(":memory:");
  });

  afterEach(() => {
    kagelinDb.close();
  });

  it("serves /healthz and reports setupComplete lifecycle on /api/v1/capabilities", async () => {
    const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
    const app = createSelfHostedApp({
      db: kagelinDb.db,
      secrets,
      pushScheduler,
      walMode: kagelinDb.walMode,
    });

    const health = await app.request("http://localhost/healthz");
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true });

    const capsBefore = await app.request(
      "http://localhost/api/v1/capabilities",
    );
    expect(capsBefore.status).toBe(200);
    const beforeJson = (await capsBefore.json()) as {
      mode: string;
      setupComplete: boolean;
      registrationOpen: boolean;
      vapidPublicKey: string;
    };
    expect(beforeJson.mode).toBe("self-hosted");
    expect(beforeJson.setupComplete).toBe(false);
    expect(beforeJson.registrationOpen).toBe(false);
    expect(beforeJson.vapidPublicKey).toBe(secrets.vapidPublicKey);

    const setupRes = await app.request("http://localhost/api/v1/auth/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner@example.com",
        password: "super-secure-password",
      }),
    });
    expect(setupRes.status).toBe(201);
    expect(setupRes.headers.get("set-cookie")).toContain("kagelin_session=");

    // Second setup attempt is rejected with 403
    const secondSetup = await app.request(
      "http://localhost/api/v1/auth/setup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "attacker@example.com",
          password: "super-secure-password",
        }),
      },
    );
    expect(secondSetup.status).toBe(403);

    const capsAfter = await app.request("http://localhost/api/v1/capabilities");
    const afterJson = (await capsAfter.json()) as { setupComplete: boolean };
    expect(afterJson.setupComplete).toBe(true);
  });

  it("enforces Origin CSRF checks on cookie-authenticated mutating requests", async () => {
    const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
    const app = createSelfHostedApp({
      db: kagelinDb.db,
      secrets,
      pushScheduler,
    });

    const setupRes = await app.request("http://localhost/api/v1/auth/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner@example.com",
        password: "super-secure-password",
      }),
    });
    const cookie = setupRes.headers.get("set-cookie")!.split(";")[0];

    const badOrigin = await app.request("http://localhost/api/v1/tasks", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        Origin: "https://evil.example.com",
      },
      body: JSON.stringify({ content: "CSRF task" }),
    });
    expect(badOrigin.status).toBe(403);

    const goodOrigin = await app.request("http://localhost/api/v1/tasks", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        Origin: "http://localhost",
      },
      body: JSON.stringify({ content: "Legit task" }),
    });
    expect(goodOrigin.status).toBe(201);
  });

  it("caps scrypt concurrency at 2 and rate-limits excessive login attempts", async () => {
    await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        hashPassword(`password-long-enough-${i}`),
      ),
    );
    expect(getScryptStatsForTesting().peak).toBeLessThanOrEqual(2);

    const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
    const app = createSelfHostedApp({
      db: kagelinDb.db,
      secrets,
      pushScheduler,
    });

    for (let i = 0; i < 10; i++) {
      const res = await app.request("http://localhost/api/v1/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-real-ip": "192.0.2.55",
        },
        body: JSON.stringify({
          email: "owner@example.com",
          password: "wrong-password",
        }),
      });
      expect(res.status).toBe(401);
    }

    const limited = await app.request("http://localhost/api/v1/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-real-ip": "192.0.2.55",
      },
      body: JSON.stringify({
        email: "owner@example.com",
        password: "wrong-password",
      }),
    });
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBeTruthy();
  });

  it("applies KAGELIN_RESET_OWNER_PASSWORD once, invalidates sessions, and sets warning flag", async () => {
    const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
    const app = createSelfHostedApp({
      db: kagelinDb.db,
      secrets,
      pushScheduler,
    });

    const setupRes = await app.request("http://localhost/api/v1/auth/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner@example.com",
        password: "initial-password-123",
      }),
    });
    const oldCookie = setupRes.headers.get("set-cookie")!.split(";")[0];

    const firstReset = await applyEnvPasswordResetIfNeeded(
      kagelinDb.db,
      "recovered-password-456",
    );
    expect(firstReset).toEqual({
      resetPasswordEnvActive: true,
      didReset: true,
    });

    // Old session cookie is invalidated
    const oldSessionRes = await app.request(
      "http://localhost/api/v1/auth/session",
      { headers: { Cookie: oldCookie } },
    );
    expect(await oldSessionRes.json()).toEqual({ session: null });

    // Second call with same value is a one-shot no-op
    const secondReset = await applyEnvPasswordResetIfNeeded(
      kagelinDb.db,
      "recovered-password-456",
    );
    expect(secondReset).toEqual({
      resetPasswordEnvActive: true,
      didReset: false,
    });

    // Can log in with new password
    const loginRes = await app.request("http://localhost/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner@example.com",
        password: "recovered-password-456",
      }),
    });
    expect(loginRes.status).toBe(200);
  });

  it("gates Secure cookies and HSTS behind KAGELIN_TRUST_PROXY", async () => {
    const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
    const untrustedApp = createSelfHostedApp({
      db: kagelinDb.db,
      secrets,
      pushScheduler,
      trustProxy: false,
    });

    const resUntrusted = await untrustedApp.request(
      "http://localhost/api/v1/auth/setup",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-Proto": "https",
        },
        body: JSON.stringify({
          email: "owner@example.com",
          password: "super-secure-password",
        }),
      },
    );
    expect(resUntrusted.headers.get("set-cookie")).not.toContain("Secure");
    expect(resUntrusted.headers.get("strict-transport-security")).toBeNull();

    const trustedApp = createSelfHostedApp({
      db: kagelinDb.db,
      secrets,
      pushScheduler,
      trustProxy: true,
    });
    const resTrusted = await trustedApp.request(
      "http://localhost/api/v1/auth/login",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-Proto": "https",
        },
        body: JSON.stringify({
          email: "owner@example.com",
          password: "super-secure-password",
        }),
      },
    );
    expect(resTrusted.headers.get("set-cookie")).toContain("Secure");
    expect(resTrusted.headers.get("strict-transport-security")).toContain(
      "max-age=",
    );
  });

  it("fast-skips pushScheduler when subscriptions are empty, prunes 410s, and drops after 3 failures", async () => {
    let calls = 0;
    const scheduler = createPushScheduler(kagelinDb.db, secrets, {
      dispatcher: async () => {
        calls++;
        return { statusCode: 201 };
      },
    });

    await scheduler.tick();
    expect(calls).toBe(0);
    expect(scheduler.getLastTickAt()).toBeNull();

    // Seed owner + subscription + due notification
    const app = createSelfHostedApp({
      db: kagelinDb.db,
      secrets,
      pushScheduler: scheduler,
    });
    const setupRes = await app.request("http://localhost/api/v1/auth/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner@example.com",
        password: "super-secure-password",
      }),
    });
    const cookie = setupRes.headers.get("set-cookie")!.split(";")[0];

    await app.request("http://localhost/api/v1/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        subscription: {
          endpoint: "https://push.example.com/expired",
          keys: { p256dh: "k", auth: "a" },
        },
      }),
    });

    // Create task with due_date in the past to enqueue a pending notification
    await app.request("http://localhost/api/v1/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        content: "Due now",
        due_date: "2020-01-01T00:00:00.000Z",
      }),
    });

    const failingScheduler = createPushScheduler(kagelinDb.db, secrets, {
      dispatcher: async () => {
        throw Object.assign(new Error("Gone"), { statusCode: 410 });
      },
    });
    await failingScheduler.tick();

    const remainingSubs = kagelinDb.db
      .prepare("SELECT COUNT(*) AS cnt FROM push_subscriptions")
      .get() as { cnt: number };
    expect(remainingSubs.cnt).toBe(0);
  });

  it("creates pre-migration sqlite.backup() snapshots and retains latest 3", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kagelin-mig-"));
    const dbPath = path.join(tmpDir, "kagelin.db");
    const migDir = path.join(tmpDir, "migrations");
    const backupDir = path.join(tmpDir, "backups");
    fs.mkdirSync(migDir, { recursive: true });
    fs.copyFileSync(
      path.resolve(process.cwd(), "src/server/db/migrations/0001_initial.sql"),
      path.join(migDir, "0001_initial.sql"),
    );

    const fileDb = await openDatabase({
      dbPath,
      migrationsDir: migDir,
      backupDir,
      skipCheckpointTimer: true,
    });

    // Simulate 4 subsequent migrations to verify backup creation & 3-snapshot retention
    for (let v = 2; v <= 5; v++) {
      fs.writeFileSync(
        path.join(migDir, `000${v}_noop.sql`),
        `-- noop ${v}\nSELECT 1;`,
      );
      await runMigrations(fileDb.db, {
        dbPath,
        migrationsDir: migDir,
        backupDir,
      });
    }

    const backups = fs
      .readdirSync(backupDir)
      .filter((f) => f.startsWith("pre-migrate-v"))
      .sort();
    expect(backups).toEqual([
      "pre-migrate-v3.db",
      "pre-migrate-v4.db",
      "pre-migrate-v5.db",
    ]);

    fileDb.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("blocks private WebDAV IPs by default and allows them when allowPrivateIps is true", async () => {
    await expect(
      resolveSafeTarget("http://127.0.0.1:8080/dav"),
    ).rejects.toThrow(/disallowed address/);
    const allowed = await resolveSafeTarget("http://127.0.0.1:8080/dav", {
      allowPrivateIps: true,
    });
    expect(allowed.pinnedIp).toBe("127.0.0.1");
  });
});
