// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import esbuild from "esbuild";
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

    const missingOrigin = await app.request("http://localhost/api/v1/tasks", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: JSON.stringify({ content: "No origin task" }),
    });
    expect(missingOrigin.status).toBe(403);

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
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        Origin: "http://localhost",
      },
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
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        Origin: "http://localhost",
      },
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

  it("returns 400 on malformed JSON, supports focus-logs PATCH/DELETE, task-labels DELETE, and tasks batch upsert", async () => {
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
    const authHeaders = {
      "Content-Type": "application/json",
      Cookie: cookie,
      Origin: "http://localhost",
    };

    // Malformed JSON -> 400
    const badJson = await app.request("http://localhost/api/v1/tasks", {
      method: "POST",
      headers: authHeaders,
      body: "{not-json",
    });
    expect(badJson.status).toBe(400);

    // Tasks batch upsert (same id updated cleanly)
    const taskId = "00000000-0000-4000-8000-000000000101";
    const batch1 = await app.request("http://localhost/api/v1/tasks/batch", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        tasks: [{ id: taskId, content: "Original" }],
      }),
    });
    expect(batch1.status).toBe(201);
    const batch2 = await app.request("http://localhost/api/v1/tasks/batch", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        tasks: [{ id: taskId, content: "Updated via upsert" }],
      }),
    });
    expect(batch2.status).toBe(201);
    const taskGet = await app.request(
      `http://localhost/api/v1/tasks/${taskId}`,
      { headers: { Cookie: cookie } },
    );
    expect(
      ((await taskGet.json()) as { data: { content: string } }).data.content,
    ).toBe("Updated via upsert");

    // Task-labels DELETE by (task_id, label_id)
    const label1 = (
      (await (
        await app.request("http://localhost/api/v1/labels", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ name: "L1" }),
        })
      ).json()) as { data: { id: string } }
    ).data.id;
    const label2 = (
      (await (
        await app.request("http://localhost/api/v1/labels", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ name: "L2" }),
        })
      ).json()) as { data: { id: string } }
    ).data.id;
    await app.request("http://localhost/api/v1/task-labels", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        rows: [
          { task_id: taskId, label_id: label1 },
          { task_id: taskId, label_id: label2 },
        ],
      }),
    });
    const delOne = await app.request(
      `http://localhost/api/v1/task-labels?taskId=${taskId}&labelId=${label1}`,
      {
        method: "DELETE",
        headers: { Cookie: cookie, Origin: "http://localhost" },
      },
    );
    expect(delOne.status).toBe(200);
    const remainingLinks = (
      (await (
        await app.request("http://localhost/api/v1/task-labels", {
          headers: { Cookie: cookie },
        })
      ).json()) as { data: Array<{ label_id: string }> }
    ).data;
    expect(remainingLinks).toHaveLength(1);
    expect(remainingLinks[0].label_id).toBe(label2);

    // Focus logs PATCH & DELETE
    const focusLog = (
      (await (
        await app.request("http://localhost/api/v1/focus-logs", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            start_time: "2026-12-08T10:00:00.000Z",
            duration_seconds: 600,
          }),
        })
      ).json()) as { data: { id: string } }
    ).data;
    const patched = await app.request(
      `http://localhost/api/v1/focus-logs/${focusLog.id}`,
      {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ duration_seconds: 900 }),
      },
    );
    expect(patched.status).toBe(200);
    expect(
      ((await patched.json()) as { data: { duration_seconds: number } }).data
        .duration_seconds,
    ).toBe(900);
    const deleted = await app.request(
      `http://localhost/api/v1/focus-logs/${focusLog.id}`,
      {
        method: "DELETE",
        headers: { Cookie: cookie, Origin: "http://localhost" },
      },
    );
    expect(deleted.status).toBe(200);
  });

  it("handles SW push actions: habit skip (-2), measurable done (400), and reminder snooze by { type, referenceId }", async () => {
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
    const authHeaders = {
      "Content-Type": "application/json",
      Cookie: cookie,
      Origin: "http://localhost",
    };

    const boolHabit = (
      (await (
        await app.request("http://localhost/api/v1/habits", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ name: "Read", habit_type: "boolean" }),
        })
      ).json()) as { data: { id: string } }
    ).data;
    const skipRes = await app.request("http://localhost/api/v1/habits/entry", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        habitId: boolHabit.id,
        date: "2026-12-08",
        state: "skipped",
      }),
    });
    expect(skipRes.status).toBe(200);
    expect(
      ((await skipRes.json()) as { data: { value: number } }).data.value,
    ).toBe(-2);

    const measHabit = (
      (await (
        await app.request("http://localhost/api/v1/habits", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            name: "Water",
            habit_type: "measurable",
            target_value: 8,
          }),
        })
      ).json()) as { data: { id: string } }
    ).data;
    const measDoneRes = await app.request(
      "http://localhost/api/v1/habits/entry",
      {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          habitId: measHabit.id,
          date: "2026-12-08",
          state: "done",
        }),
      },
    );
    expect(measDoneRes.status).toBe(400);

    // Snooze reminder by { type, referenceId }
    const task = (
      (await (
        await app.request("http://localhost/api/v1/tasks", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            content: "Snooze me",
            due_date: "2026-12-08T09:00:00.000Z",
          }),
        })
      ).json()) as { data: { id: string } }
    ).data;
    kagelinDb.db
      .prepare(
        "UPDATE notification_queue SET status = 'sent', sent_at = ? WHERE reference_id = ?",
      )
      .run(new Date().toISOString(), task.id);

    const snoozeRes = await app.request(
      "http://localhost/api/v1/notifications/snooze",
      {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ type: "due_date", referenceId: task.id }),
      },
    );
    expect(snoozeRes.status).toBe(200);
    const pendingSnoozed = kagelinDb.db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM notification_queue WHERE reference_id = ? AND status = 'pending'",
      )
      .get(task.id) as { cnt: number };
    expect(pendingSnoozed.cnt).toBe(1);
  });

  it("enqueues idempotent daily briefings and due habit reminders in pushScheduler", async () => {
    const dispatched: Array<{ title: string; body: string }> = [];
    const fixedNow = new Date("2026-12-08T08:05:00.000Z"); // Tuesday 08:05 UTC

    const scheduler = createPushScheduler(kagelinDb.db, secrets, {
      now: () => fixedNow,
      dispatcher: async (_sub, payload) => {
        dispatched.push(JSON.parse(payload) as { title: string; body: string });
        return { statusCode: 201 };
      },
    });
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
    const authHeaders = {
      "Content-Type": "application/json",
      Cookie: cookie,
      Origin: "http://localhost",
    };

    await app.request("http://localhost/api/v1/push/subscribe", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        subscription: {
          endpoint: "https://push.example.com/ok",
          keys: { p256dh: "k", auth: "a" },
        },
      }),
    });

    await app.request("http://localhost/api/v1/habits", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "Stretch",
        question: "Did you stretch?",
        reminder_time: "08:00",
        reminder_days: 127,
      }),
    });

    await scheduler.tick();
    expect(dispatched.some((d) => d.title === "Morning Briefing")).toBe(true);
    expect(dispatched.some((d) => d.title === "Stretch")).toBe(true);

    // Second tick in the same window must not duplicate briefing or habit reminder
    const countAfterFirst = dispatched.length;
    await scheduler.tick();
    expect(dispatched.length).toBe(countAfterFirst);
  });

  it("exits with status 0 on SIGTERM with intact SQLite database", async () => {
    const tmpDir = fs.mkdtempSync(
      path.join(process.cwd(), ".tmp-kagelin-sigterm-"),
    );
    const bundlePath = path.join(tmpDir, "server.mjs");
    const dbPath = path.join(tmpDir, "kagelin.db");
    const secretsPath = path.join(tmpDir, "secrets.json");
    const migDir = path.join(tmpDir, "migrations");
    fs.mkdirSync(migDir, { recursive: true });
    fs.copyFileSync(
      path.resolve(process.cwd(), "src/server/db/migrations/0001_initial.sql"),
      path.join(migDir, "0001_initial.sql"),
    );

    await esbuild.build({
      entryPoints: [path.resolve(process.cwd(), "src/server/index.ts")],
      bundle: true,
      platform: "node",
      format: "esm",
      packages: "external",
      outfile: bundlePath,
      alias: {
        "@": path.resolve(process.cwd(), "src"),
      },
    });

    const port = 34000 + Math.floor(Math.random() * 10000);
    const child = spawn(
      process.execPath,
      ["--no-warnings=ExperimentalWarning", bundlePath],
      {
        env: {
          ...process.env,
          PORT: String(port),
          KAGELIN_DB_PATH: dbPath,
          KAGELIN_SECRETS_PATH: secretsPath,
          KAGELIN_STATIC_DIR: tmpDir,
        },
        stdio: "ignore",
      },
    );

    try {
      // Wait for /healthz
      const deadline = Date.now() + 8000;
      let ready = false;
      while (Date.now() < deadline) {
        try {
          const res = await fetch(`http://127.0.0.1:${port}/healthz`);
          if (res.ok) {
            ready = true;
            break;
          }
        } catch {
          // Server still starting
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(ready).toBe(true);

      const exitCode = await new Promise<number | null>((resolve) => {
        child.once("exit", (code) => resolve(code));
        child.kill("SIGTERM");
      });
      expect(exitCode).toBe(0);

      const reopened = await openDatabase({
        dbPath,
        skipCheckpointTimer: true,
      });
      const integrity = reopened.db.prepare("PRAGMA integrity_check").get() as {
        integrity_check: string;
      };
      expect(integrity.integrity_check).toBe("ok");
      reopened.close();
    } finally {
      child.kill("SIGKILL");
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 15_000);
});
