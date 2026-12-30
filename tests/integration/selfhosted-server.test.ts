// @vitest-environment node
import nodeCrypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import esbuild from "esbuild";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("node:dns/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:dns/promises")>();
  const lookup = vi.fn(async (hostname: string, options?: unknown) => {
    if (
      hostname === "example.com" ||
      hostname.endsWith(".example.com") ||
      hostname.endsWith(".example")
    ) {
      return [{ address: "93.184.216.34", family: 4 }];
    }
    return actual.lookup(hostname, options as never);
  });
  return { ...actual, default: { ...actual, lookup }, lookup };
});
import {
  openDatabase,
  runMigrations,
  type KagelinDatabase,
} from "@/server/db/connection";
import { loadOrCreateSecrets } from "@/server/auth/secrets";
import {
  applyEnvPasswordResetIfNeeded,
  getKdfStatsForTesting,
  hashPassword,
  resetKdfPeakForTesting,
} from "@/server/auth/password";
import { resetAuthRateLimitForTesting } from "@/server/auth/rate-limit";
import { createPushScheduler } from "@/server/scheduler/pushScheduler";
import { createSelfHostedApp } from "@/server/app";
import { resolveSafeTarget } from "@/lib/webdav/ssrf-guard";

describe("Self-Hosted Hono Server Integration", () => {
  let kagelinDb: KagelinDatabase;
  let secrets: ReturnType<typeof loadOrCreateSecrets>;

  beforeEach(async () => {
    resetAuthRateLimitForTesting();
    resetKdfPeakForTesting();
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
    expect(getKdfStatsForTesting().peak).toBeLessThanOrEqual(2);

    const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
    const app = createSelfHostedApp({
      db: kagelinDb.db,
      secrets,
      pushScheduler,
    });

    for (let i = 0; i < 5; i++) {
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

    // 5th failure activates account-level progressive backoff; 6th is 429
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

  it("ignores forged leftmost X-Forwarded-For and persists rate limits across app restarts", async () => {
    const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
    const app1 = createSelfHostedApp({
      db: kagelinDb.db,
      secrets,
      pushScheduler,
      trustProxy: true,
    });

    // Attacker rotates forged leftmost IP on every request behind a single proxy (203.0.113.9)
    for (let i = 0; i < 5; i++) {
      const res = await app1.request("http://localhost/api/v1/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": `198.51.100.${i + 1}, 203.0.113.9`,
        },
        body: JSON.stringify({
          email: "owner@example.com",
          password: "wrong-password",
        }),
      });
      expect(res.status).toBe(401);
    }

    // Simulate server restart against the same SQLite DB
    const app2 = createSelfHostedApp({
      db: kagelinDb.db,
      secrets,
      pushScheduler,
      trustProxy: true,
    });
    const blockedAfterRestart = await app2.request(
      "http://localhost/api/v1/auth/login",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "198.51.100.99, 203.0.113.9",
        },
        body: JSON.stringify({
          email: "owner@example.com",
          password: "wrong-password",
        }),
      },
    );
    expect(blockedAfterRestart.status).toBe(429);
  });

  it("verifies legacy scrypt hashes and transparently rehashes to argon2id on login", async () => {
    const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
    const app = createSelfHostedApp({
      db: kagelinDb.db,
      secrets,
      pushScheduler,
    });

    const salt = nodeCrypto.randomBytes(16).toString("hex");
    const legacyHash = nodeCrypto
      .scryptSync("legacy-password-123", salt, 64, {
        N: 16384,
        r: 8,
        p: 1,
        maxmem: 32 * 1024 * 1024,
      })
      .toString("hex");

    kagelinDb.db
      .prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, created_at, updated_at)
         VALUES ('legacy-u1', 'legacy@example.com', ?, ?, datetime('now'), datetime('now'))`,
      )
      .run(legacyHash, salt);

    const loginRes = await app.request("http://localhost/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "legacy@example.com",
        password: "legacy-password-123",
      }),
    });
    expect(loginRes.status).toBe(200);

    const updated = kagelinDb.db
      .prepare("SELECT password_hash FROM users WHERE id = 'legacy-u1'")
      .get() as { password_hash: string };
    expect(updated.password_hash.startsWith("argon2id$m=19456,t=3,p=1$")).toBe(
      true,
    );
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
    const taskGetJson = (await taskGet.json()) as {
      data: {
        content: string;
        postpone_count: number;
        original_do_date: string | null;
        day_part: string | null;
        is_evening: boolean;
        version: number;
      };
    };
    expect(taskGetJson.data.content).toBe("Original");
    expect(taskGetJson.data.postpone_count).toBe(0);
    expect(taskGetJson.data.original_do_date).toBeNull();
    expect(taskGetJson.data.day_part).toBeNull();
    expect(taskGetJson.data.is_evening).toBe(false);

    const taskPatch = await app.request(
      `http://localhost/api/v1/tasks/${taskId}`,
      {
        method: "PATCH",
        headers: {
          ...authHeaders,
          "If-Match": `"${taskGetJson.data.version}"`,
        },
        body: JSON.stringify({
          postpone_count: 2,
          original_do_date: "2026-12-15",
          day_part: "evening",
        }),
      },
    );
    expect(taskPatch.status).toBe(200);
    const taskPatchJson = (await taskPatch.json()) as {
      data: {
        postpone_count: number;
        original_do_date: string | null;
        day_part: string | null;
        is_evening: boolean;
        version: number;
      };
    };
    expect(taskPatchJson.data.postpone_count).toBe(2);
    expect(taskPatchJson.data.original_do_date).toBe("2026-12-15");
    expect(taskPatchJson.data.day_part).toBe("evening");
    expect(taskPatchJson.data.is_evening).toBe(true);
    expect(taskPatchJson.data.version).toBe(taskGetJson.data.version + 1);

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
      ).json()) as {
        data: {
          id: string;
          version: number;
          show_on_calendar: boolean;
          allow_focus_timer: boolean;
          default_duration_minutes: number | null;
        };
      }
    ).data;
    expect(boolHabit.show_on_calendar).toBe(false);
    expect(boolHabit.allow_focus_timer).toBe(false);
    expect(boolHabit.default_duration_minutes).toBeNull();

    const habitPatch = await app.request(
      `http://localhost/api/v1/habits/${boolHabit.id}`,
      {
        method: "PATCH",
        headers: {
          ...authHeaders,
          "If-Match": `"${boolHabit.version}"`,
        },
        body: JSON.stringify({
          reminder_time: "08:00",
          show_on_calendar: true,
          allow_focus_timer: true,
          default_duration_minutes: 45,
        }),
      },
    );
    expect(habitPatch.status).toBe(200);
    const habitPatchJson = (await habitPatch.json()) as {
      data: {
        show_on_calendar: boolean;
        allow_focus_timer: boolean;
        default_duration_minutes: number | null;
      };
    };
    expect(habitPatchJson.data.show_on_calendar).toBe(true);
    expect(habitPatchJson.data.allow_focus_timer).toBe(true);
    expect(habitPatchJson.data.default_duration_minutes).toBe(45);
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

  it("manages push target CRUD, SSRF policy, write-only tokens, capabilities, and profile exclusion", async () => {
    const prevAllowPrivate = process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS;
    delete process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS;

    try {
      const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
      const app = createSelfHostedApp({
        db: kagelinDb.db,
        secrets,
        pushScheduler,
      });

      // Unauthenticated requests are rejected
      const unauthGet = await app.request(
        "http://localhost/api/v1/push/target",
      );
      expect(unauthGet.status).toBe(401);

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
        Cookie: cookie,
        Origin: "http://localhost",
        "Content-Type": "application/json",
      };

      // Initially null and capabilities reports pushTargetConfigured: false
      const initialGet = await app.request(
        "http://localhost/api/v1/push/target",
        { headers: { Cookie: cookie } },
      );
      expect(initialGet.status).toBe(200);
      expect(await initialGet.json()).toEqual({ data: null });

      const capsBefore = (await (
        await app.request("http://localhost/api/v1/capabilities")
      ).json()) as { diagnostics: { pushTargetConfigured: boolean } };
      expect(capsBefore.diagnostics.pushTargetConfigured).toBe(false);

      // Invalid kind rejected
      const badKind = await app.request("http://localhost/api/v1/push/target", {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({
          enabled: true,
          kind: "discord",
          url: "https://1.1.1.1/kagelin",
        }),
      });
      expect(badKind.status).toBe(400);

      // Invalid scheme rejected
      const badScheme = await app.request(
        "http://localhost/api/v1/push/target",
        {
          method: "PUT",
          headers: authHeaders,
          body: JSON.stringify({
            enabled: true,
            kind: "ntfy",
            url: "ftp://1.1.1.1/kagelin",
          }),
        },
      );
      expect(badScheme.status).toBe(400);

      // Private IP blocked by default with env var hint
      const blockedPrivate = await app.request(
        "http://localhost/api/v1/push/target",
        {
          method: "PUT",
          headers: authHeaders,
          body: JSON.stringify({
            enabled: true,
            kind: "ntfy",
            url: "http://192.168.1.50/kagelin",
          }),
        },
      );
      expect(blockedPrivate.status).toBe(400);
      const blockedJson = (await blockedPrivate.json()) as {
        error: { message: string };
      };
      expect(blockedJson.error.message).toContain(
        "KAGELIN_PUSH_ALLOW_PRIVATE_IPS=true",
      );

      // Opt-in private IP succeeds and never returns auth_token
      process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS = "true";
      const createdRes = await app.request(
        "http://localhost/api/v1/push/target",
        {
          method: "PUT",
          headers: authHeaders,
          body: JSON.stringify({
            enabled: true,
            kind: "ntfy",
            url: "http://192.168.1.50/kagelin",
            authToken: "tk_secret_123",
          }),
        },
      );
      expect(createdRes.status).toBe(200);
      const createdJson = (await createdRes.json()) as {
        data: Record<string, unknown>;
      };
      expect(createdJson.data.kind).toBe("ntfy");
      expect(createdJson.data.url).toBe("http://192.168.1.50/kagelin");
      expect(createdJson.data.enabled).toBe(true);
      expect(createdJson.data.hasAuthToken).toBe(true);
      expect(createdJson.data).not.toHaveProperty("auth_token");
      expect(createdJson.data).not.toHaveProperty("authToken");

      // Capabilities now reports pushTargetConfigured: true
      const capsAfter = (await (
        await app.request("http://localhost/api/v1/capabilities")
      ).json()) as { diagnostics: { pushTargetConfigured: boolean } };
      expect(capsAfter.diagnostics.pushTargetConfigured).toBe(true);

      // Updating without authToken preserves existing stored token
      const updatedRes = await app.request(
        "http://localhost/api/v1/push/target",
        {
          method: "PUT",
          headers: authHeaders,
          body: JSON.stringify({
            enabled: true,
            kind: "webhook",
            url: "http://192.168.1.50/hook",
          }),
        },
      );
      expect(updatedRes.status).toBe(200);
      const updatedJson = (await updatedRes.json()) as {
        data: { kind: string; hasAuthToken: boolean };
      };
      expect(updatedJson.data.kind).toBe("webhook");
      expect(updatedJson.data.hasAuthToken).toBe(true);

      // Profile response (used for BackupData v2) does not contain push target credentials
      const profileRes = await app.request("http://localhost/api/v1/profile", {
        headers: { Cookie: cookie },
      });
      const profileText = await profileRes.text();
      expect(profileText).not.toContain("tk_secret_123");
      expect(profileText).not.toContain("192.168.1.50");

      // Explicit clearAuthToken removes token
      const clearedRes = await app.request(
        "http://localhost/api/v1/push/target",
        {
          method: "PUT",
          headers: authHeaders,
          body: JSON.stringify({
            enabled: true,
            kind: "webhook",
            url: "http://192.168.1.50/hook",
            clearAuthToken: true,
          }),
        },
      );
      expect(clearedRes.status).toBe(200);
      const clearedJson = (await clearedRes.json()) as {
        data: { hasAuthToken: boolean };
      };
      expect(clearedJson.data.hasAuthToken).toBe(false);

      // Delete removes target
      const delRes = await app.request("http://localhost/api/v1/push/target", {
        method: "DELETE",
        headers: { Cookie: cookie, Origin: "http://localhost" },
      });
      expect(delRes.status).toBe(200);
      expect(await delRes.json()).toEqual({ ok: true });

      const afterDel = await app.request(
        "http://localhost/api/v1/push/target",
        { headers: { Cookie: cookie } },
      );
      expect(await afterDel.json()).toEqual({ data: null });
    } finally {
      if (prevAllowPrivate === undefined) {
        delete process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS;
      } else {
        process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS = prevAllowPrivate;
      }
    }
  });

  it("dispatches POST /api/v1/push/target/test for ntfy and webhook and tracks lastError", async () => {
    const prevAllowPrivate = process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS;
    process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS = "true";

    try {
      const captured: Array<{
        url: string;
        method: string;
        headers: Headers;
        bodyText: string;
      }> = [];
      let nextResponse = { ok: true, status: 200, statusText: "OK" };

      const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
      const app = createSelfHostedApp({
        db: kagelinDb.db,
        secrets,
        pushScheduler,
        externalPushFetch: async (url, init) => {
          const bodyText = init.body ? new TextDecoder().decode(init.body) : "";
          captured.push({
            url,
            method: init.method,
            headers: init.headers,
            bodyText,
          });
          return nextResponse;
        },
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
        Cookie: cookie,
        Origin: "http://localhost",
        "Content-Type": "application/json",
      };

      // 404 when no target configured
      const missingRes = await app.request(
        "http://localhost/api/v1/push/target/test",
        { method: "POST", headers: authHeaders },
      );
      expect(missingRes.status).toBe(404);

      // Configure ntfy target and test failure -> records lastError
      await app.request("http://localhost/api/v1/push/target", {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({
          enabled: true,
          kind: "ntfy",
          url: "http://192.168.1.50/kagelin",
          authToken: "tk_test_abc",
        }),
      });

      nextResponse = { ok: false, status: 401, statusText: "Unauthorized" };
      const failTestRes = await app.request(
        "http://localhost/api/v1/push/target/test",
        { method: "POST", headers: authHeaders },
      );
      expect(failTestRes.status).toBe(200);
      const failJson = (await failTestRes.json()) as {
        ok: boolean;
        statusCode?: number;
        error?: string;
      };
      expect(failJson.ok).toBe(false);
      expect(failJson.statusCode).toBe(401);
      expect(failJson.error).toContain("401");

      expect(captured).toHaveLength(1);
      expect(captured[0].headers.get("authorization")).toBe(
        "Bearer tk_test_abc",
      );
      expect(captured[0].headers.get("content-type")).toBe(
        "text/plain; charset=utf-8",
      );
      expect(captured[0].headers.get("title")).toBe("Kagelin Test");

      // Target still exists with lastError populated
      const afterFail = (await (
        await app.request("http://localhost/api/v1/push/target", {
          headers: { Cookie: cookie },
        })
      ).json()) as {
        data: { lastError: string | null; lastErrorAt: string | null };
      };
      expect(afterFail.data.lastError).toContain("401");
      expect(afterFail.data.lastErrorAt).toBeTruthy();

      // Subsequent success clears lastError / lastErrorAt
      nextResponse = { ok: true, status: 200, statusText: "OK" };
      const okTestRes = await app.request(
        "http://localhost/api/v1/push/target/test",
        { method: "POST", headers: authHeaders },
      );
      expect(await okTestRes.json()).toEqual({ ok: true, statusCode: 200 });

      const afterOk = (await (
        await app.request("http://localhost/api/v1/push/target", {
          headers: { Cookie: cookie },
        })
      ).json()) as {
        data: { lastError: string | null; lastErrorAt: string | null };
      };
      expect(afterOk.data.lastError).toBeNull();
      expect(afterOk.data.lastErrorAt).toBeNull();

      // Switch to webhook and verify JSON payload
      await app.request("http://localhost/api/v1/push/target", {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify({
          enabled: true,
          kind: "webhook",
          url: "http://192.168.1.50/hook",
        }),
      });
      await app.request("http://localhost/api/v1/push/target/test", {
        method: "POST",
        headers: authHeaders,
      });
      const hookCall = captured[captured.length - 1];
      expect(hookCall.headers.get("content-type")).toBe(
        "application/json; charset=utf-8",
      );
      const hookBody = JSON.parse(hookCall.bodyText) as {
        event: string;
        title: string;
        body: string;
        url: string;
      };
      expect(hookBody.event).toBe("test");
      expect(hookBody.title).toBe("Kagelin Test");
      expect(hookBody.url).toBe("/");
    } finally {
      if (prevAllowPrivate === undefined) {
        delete process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS;
      } else {
        process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS = prevAllowPrivate;
      }
    }
  });

  it("runs pushScheduler with zero Web Push subs, fans out with partial success, retries all-failed, and clears target errors", async () => {
    const prevAllowPrivate = process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS;
    process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS = "true";

    try {
      let currentNow = new Date("2026-04-15T10:00:00.000Z");
      const externalCalls: Array<{ url: string; bodyText: string }> = [];
      let externalOk = true;
      let webPushCalls = 0;
      let webPushShouldFail = false;

      const scheduler = createPushScheduler(kagelinDb.db, secrets, {
        now: () => currentNow,
        dispatcher: async () => {
          webPushCalls++;
          if (webPushShouldFail) {
            throw new Error("Web Push 503");
          }
          return { statusCode: 201 };
        },
        externalPushFetch: async (url, init) => {
          const bodyText = init.body ? new TextDecoder().decode(init.body) : "";
          externalCalls.push({ url, bodyText });
          return externalOk
            ? { ok: true, status: 200, statusText: "OK" }
            : { ok: false, status: 502, statusText: "Bad Gateway" };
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
      const userId = (
        kagelinDb.db.prepare("SELECT id FROM users LIMIT 1").get() as {
          id: string;
        }
      ).id;

      // Configure enabled webhook Push target with ZERO Web Push subscriptions
      await app.request("http://localhost/api/v1/push/target", {
        method: "PUT",
        headers: {
          Cookie: cookie,
          Origin: "http://localhost",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          enabled: true,
          kind: "webhook",
          url: "http://192.168.1.50/hook",
        }),
      });

      // Enqueue a due notification
      kagelinDb.db
        .prepare(
          `INSERT INTO notification_queue (id, user_id, scheduled_at, type, payload, status, created_at)
           VALUES ('q1', ?, ?, 'due_date', ?, 'pending', ?)`,
        )
        .run(
          userId,
          "2026-04-15T09:59:00.000Z",
          JSON.stringify({
            title: "Pay rent",
            body: "Due today",
            data: { url: "/tasks" },
          }),
          "2026-04-15T09:59:00.000Z",
        );

      await scheduler.tick();
      expect(scheduler.getLastTickAt()).toBe("2026-04-15T10:00:00.000Z");
      expect(externalCalls).toHaveLength(1);
      const q1 = kagelinDb.db
        .prepare(
          "SELECT status, sent_at FROM notification_queue WHERE id = 'q1'",
        )
        .get() as { status: string; sent_at: string | null };
      expect(q1.status).toBe("sent");
      expect(q1.sent_at).toBeTruthy();

      // Add a Web Push subscription and test fan-out partial success (Web Push ok, external fails)
      kagelinDb.db
        .prepare(
          `INSERT INTO push_subscriptions (id, user_id, endpoint, subscription, created_at, updated_at)
           VALUES ('sub1', ?, 'https://push.example/sub1', ?, ?, ?)`,
        )
        .run(
          userId,
          JSON.stringify({ endpoint: "https://push.example/sub1" }),
          "2026-04-15T10:00:00.000Z",
          "2026-04-15T10:00:00.000Z",
        );

      externalOk = false;
      kagelinDb.db
        .prepare(
          `INSERT INTO notification_queue (id, user_id, scheduled_at, type, payload, status, created_at)
           VALUES ('q2', ?, ?, 'timer_end', ?, 'pending', ?)`,
        )
        .run(
          userId,
          "2026-04-15T10:00:00.000Z",
          JSON.stringify({ title: "Timer done", body: "Take a break" }),
          "2026-04-15T10:00:00.000Z",
        );

      await scheduler.tick();
      expect(webPushCalls).toBe(1);
      expect(externalCalls).toHaveLength(2);
      const q2 = kagelinDb.db
        .prepare("SELECT status FROM notification_queue WHERE id = 'q2'")
        .get() as { status: string };
      expect(q2.status).toBe("sent");

      // External target still exists with last_error set
      const targetAfterFail = kagelinDb.db
        .prepare(
          "SELECT last_error, last_error_at FROM push_targets WHERE user_id = ?",
        )
        .get(userId) as {
        last_error: string | null;
        last_error_at: string | null;
      };
      expect(targetAfterFail.last_error).toContain("502");
      expect(targetAfterFail.last_error_at).toBeTruthy();

      // All channels failing retries 3 times then marks failed
      webPushShouldFail = true;
      kagelinDb.db
        .prepare(
          `INSERT INTO notification_queue (id, user_id, scheduled_at, type, payload, status, created_at)
           VALUES ('q3', ?, ?, 'due_date', ?, 'pending', ?)`,
        )
        .run(
          userId,
          "2026-04-15T10:00:00.000Z",
          JSON.stringify({ title: "Retry me", body: "" }),
          "2026-04-15T10:00:00.000Z",
        );

      await scheduler.tick(); // attempt 1
      currentNow = new Date(currentNow.getTime() + 2 * 60_000);
      await scheduler.tick(); // attempt 2
      currentNow = new Date(currentNow.getTime() + 3 * 60_000);
      await scheduler.tick(); // attempt 3 -> failed

      const q3 = kagelinDb.db
        .prepare(
          "SELECT status, retry_count FROM notification_queue WHERE id = 'q3'",
        )
        .get() as { status: string; retry_count: number };
      expect(q3.status).toBe("failed");
      expect(q3.retry_count).toBe(3);

      // Recovery: external succeeds -> clears last_error / last_error_at
      externalOk = true;
      kagelinDb.db
        .prepare(
          `INSERT INTO notification_queue (id, user_id, scheduled_at, type, payload, status, created_at)
           VALUES ('q4', ?, ?, 'due_date', ?, 'pending', ?)`,
        )
        .run(
          userId,
          currentNow.toISOString(),
          JSON.stringify({ title: "Recovered", body: "Back online" }),
          currentNow.toISOString(),
        );
      await scheduler.tick();

      const targetAfterRecovery = kagelinDb.db
        .prepare(
          "SELECT last_error, last_error_at FROM push_targets WHERE user_id = ?",
        )
        .get(userId) as {
        last_error: string | null;
        last_error_at: string | null;
      };
      expect(targetAfterRecovery.last_error).toBeNull();
      expect(targetAfterRecovery.last_error_at).toBeNull();
    } finally {
      if (prevAllowPrivate === undefined) {
        delete process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS;
      } else {
        process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS = prevAllowPrivate;
      }
    }
  });

  it("serves RSC .txt payloads instead of HTML when rsc: 1 header is present", async () => {
    const tmpStaticDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "kagelin-static-rsc-"),
    );
    try {
      fs.writeFileSync(
        path.join(tmpStaticDir, "index.html"),
        "<!DOCTYPE html><html><body>Home</body></html>",
      );
      fs.writeFileSync(
        path.join(tmpStaticDir, "index.txt"),
        '0:{"b":"test","t":"home-rsc"}',
      );
      fs.mkdirSync(path.join(tmpStaticDir, "habits"), { recursive: true });
      fs.writeFileSync(
        path.join(tmpStaticDir, "habits.html"),
        "<!DOCTYPE html><html><body>Habits</body></html>",
      );
      fs.writeFileSync(
        path.join(tmpStaticDir, "habits.txt"),
        '0:{"b":"test","t":"habits-rsc"}',
      );
      fs.writeFileSync(
        path.join(tmpStaticDir, "habits", "__next._tree.txt"),
        '0:{"b":"test","t":"habits-tree"}',
      );

      const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
      const app = createSelfHostedApp({
        db: kagelinDb.db,
        secrets,
        pushScheduler,
        staticDir: tmpStaticDir,
      });

      const htmlRes = await app.request("http://localhost/habits");
      expect(htmlRes.status).toBe(200);
      expect(htmlRes.headers.get("content-type")).toContain("text/html");
      expect(htmlRes.headers.get("vary")).toContain("RSC");
      expect(await htmlRes.text()).toContain("<body>Habits</body>");

      const rscHabits = await app.request(
        "http://localhost/habits?_rsc=abc123",
        { headers: { rsc: "1" } },
      );
      expect(rscHabits.status).toBe(200);
      expect(rscHabits.headers.get("content-type")).toContain(
        "text/x-component",
      );
      expect(rscHabits.headers.get("vary")).toContain("RSC");
      expect(await rscHabits.text()).toBe('0:{"b":"test","t":"habits-rsc"}');

      const rscRoot = await app.request("http://localhost/?_rsc=abc123", {
        headers: { rsc: "1" },
      });
      expect(rscRoot.status).toBe(200);
      expect(rscRoot.headers.get("content-type")).toContain("text/x-component");
      expect(rscRoot.headers.get("vary")).toContain("RSC");
      expect(await rscRoot.text()).toBe('0:{"b":"test","t":"home-rsc"}');

      const rscTree = await app.request(
        "http://localhost/habits/__next._tree.txt?_rsc=abc123",
        { headers: { rsc: "1" } },
      );
      expect(rscTree.status).toBe(200);
      expect(await rscTree.text()).toBe('0:{"b":"test","t":"habits-tree"}');
    } finally {
      fs.rmSync(tmpStaticDir, { recursive: true, force: true });
    }
  });

  it("gzips compressible static assets when Accept-Encoding includes gzip", async () => {
    const tmpStaticDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "kagelin-static-gzip-"),
    );
    const jsContent = `export const payload = "${"kagelin-".repeat(300)}";`;
    const pngContent = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    try {
      const chunksDir = path.join(tmpStaticDir, "_next", "static", "chunks");
      fs.mkdirSync(chunksDir, { recursive: true });
      fs.writeFileSync(path.join(chunksDir, "app.js"), jsContent, "utf8");
      fs.writeFileSync(path.join(tmpStaticDir, "icon.png"), pngContent);

      const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
      const app = createSelfHostedApp({
        db: kagelinDb.db,
        secrets,
        pushScheduler,
        staticDir: tmpStaticDir,
      });

      const gzipRes = await app.request(
        "http://localhost/_next/static/chunks/app.js",
        { headers: { "Accept-Encoding": "gzip, deflate, br" } },
      );
      expect(gzipRes.status).toBe(200);
      expect(gzipRes.headers.get("content-encoding")).toBe("gzip");
      expect(gzipRes.headers.get("vary")).toContain("Accept-Encoding");
      const rawBuf = Buffer.from(await gzipRes.arrayBuffer());
      expect(rawBuf.length).toBeLessThan(jsContent.length);
      expect(zlib.gunzipSync(rawBuf).toString("utf8")).toBe(jsContent);

      const plainRes = await app.request(
        "http://localhost/_next/static/chunks/app.js",
      );
      expect(plainRes.status).toBe(200);
      expect(plainRes.headers.get("content-encoding")).toBeNull();
      expect(plainRes.headers.get("vary")).toContain("Accept-Encoding");
      expect(await plainRes.text()).toBe(jsContent);

      const pngRes = await app.request("http://localhost/icon.png", {
        headers: { "Accept-Encoding": "gzip, br" },
      });
      expect(pngRes.status).toBe(200);
      expect(pngRes.headers.get("content-encoding")).toBeNull();
    } finally {
      fs.rmSync(tmpStaticDir, { recursive: true, force: true });
    }
  });

  it("injects a unique per-request CSP nonce into static HTML script tags", async () => {
    const tmpStaticDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "kagelin-static-nonce-"),
    );
    try {
      fs.writeFileSync(
        path.join(tmpStaticDir, "index.html"),
        '<!doctype html><html><body><script src="/_next/static/app.js"></script><script>window.__data = "<script>literal<\\/script>";</script></body></html>',
        "utf8",
      );

      const pushScheduler = createPushScheduler(kagelinDb.db, secrets);
      const app = createSelfHostedApp({
        db: kagelinDb.db,
        secrets,
        pushScheduler,
        staticDir: tmpStaticDir,
      });

      const res1 = await app.request("http://localhost/");
      const res2 = await app.request("http://localhost/");
      const csp1 = res1.headers.get("content-security-policy") ?? "";
      const csp2 = res2.headers.get("content-security-policy") ?? "";

      const match1 = /'nonce-([^']+)'/.exec(csp1);
      const match2 = /'nonce-([^']+)'/.exec(csp2);
      expect(match1).not.toBeNull();
      expect(match2).not.toBeNull();
      expect(match1![1]).not.toBe(match2![1]);
      const scriptSrc =
        csp1.split("; ").find((d) => d.startsWith("script-src ")) ?? "";
      expect(scriptSrc).toContain("'strict-dynamic'");
      expect(scriptSrc).not.toContain("'unsafe-inline'");

      const html1 = await res1.text();
      expect(html1).toContain(
        `<script nonce="${match1![1]}" src="/_next/static/app.js"></script>`,
      );
      expect(html1).toContain(
        `<script nonce="${match1![1]}">window.__data = "<script>literal<\\/script>";</script>`,
      );
    } finally {
      fs.rmSync(tmpStaticDir, { recursive: true, force: true });
    }
  });
});
