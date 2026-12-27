/**
 * Internal smoke test executed inside a running self-hosted container under
 * `--memory=256m --network=none`.
 *
 * Verifies:
 * 1. GET /healthz returns 200 { ok: true }
 * 2. First-boot owner setup via POST /api/v1/auth/setup
 * 3. BackupData v2 round-trip (projects, labels, tasks, task_labels, habits,
 *    habit_entries, events, focus_logs, profile)
 * 4. Push send path succeeds cleanly with zero external network egress
 */

import assert from "node:assert/strict";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const BASE = `http://127.0.0.1:${process.env.PORT || 3000}`;

async function request(path, options = {}) {
  const headers = {
    Origin: BASE,
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, body: json };
}

async function main() {
  // 1. Healthz
  const health = await request("/healthz");
  assert.equal(
    health.status,
    200,
    `Expected /healthz 200, got ${health.status}`,
  );
  assert.equal(health.body?.ok, true, "Expected /healthz { ok: true }");

  // 2. Initial capabilities (pre-setup)
  const capsBefore = await request("/api/v1/capabilities");
  assert.equal(capsBefore.status, 200);
  assert.equal(capsBefore.body?.mode, "self-hosted");
  assert.equal(capsBefore.body?.setupComplete, false);

  // 3. Owner setup
  const setup = await request("/api/v1/auth/setup", {
    method: "POST",
    body: JSON.stringify({
      email: "owner@smoke.local",
      password: "smoke-test-password-123",
    }),
  });
  assert.equal(
    setup.status,
    201,
    `Expected /api/v1/auth/setup 201, got ${setup.status}: ${JSON.stringify(setup.body)}`,
  );
  const setCookie = setup.headers.get("set-cookie");
  assert.ok(
    setCookie && setCookie.includes("kagelin_session="),
    "Expected session cookie",
  );
  const authHeaders = { Cookie: setCookie.split(";")[0] };

  async function postOk(path, body) {
    const res = await request(path, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify(body),
    });
    assert.ok(
      res.status === 200 || res.status === 201,
      `POST ${path} failed: ${res.status}`,
    );
    return res;
  }

  // 4. BackupData v2 round-trip across all portable tables
  const now = new Date().toISOString();
  const projectId = "00000000-0000-4000-8000-000000000001";
  const labelId = "00000000-0000-4000-8000-000000000002";
  const taskId = "00000000-0000-4000-8000-000000000003";
  const habitId = "00000000-0000-4000-8000-000000000004";
  const eventId = "00000000-0000-4000-8000-000000000005";
  const focusId = "00000000-0000-4000-8000-000000000006";

  await postOk("/api/v1/projects", {
    id: projectId,
    name: "Smoke Project",
    color: "#4A6B5D",
  });
  await postOk("/api/v1/labels", {
    id: labelId,
    name: "smoke",
    color: "#4A6B5D",
  });
  await postOk("/api/v1/tasks/batch", {
    tasks: [
      {
        id: taskId,
        content: "Smoke Task",
        project_id: projectId,
        is_completed: false,
        priority: 2,
        created_at: now,
        updated_at: now,
      },
    ],
  });
  await postOk("/api/v1/task-labels", {
    rows: [{ task_id: taskId, label_id: labelId }],
  });
  await postOk("/api/v1/habits", {
    id: habitId,
    name: "Smoke Habit",
    color: "#4A6B5D",
  });
  await postOk("/api/v1/habits/entry", {
    habitId,
    date: "2026-12-08",
    state: "done",
  });
  await postOk("/api/v1/events", {
    id: eventId,
    title: "Smoke Event",
    start_time: now,
    end_time: now,
  });
  await postOk("/api/v1/focus-logs", {
    id: focusId,
    start_time: now,
    duration_seconds: 1500,
  });

  const profileRes = await request("/api/v1/profile", {
    method: "PATCH",
    headers: authHeaders,
    body: JSON.stringify({ timezone: "UTC", week_starts_on: 1 }),
  });
  assert.equal(
    profileRes.status,
    200,
    `profile PATCH failed: ${profileRes.status}`,
  );

  // Read back and verify every portable table
  const [
    projectsGet,
    tasksGet,
    labelsGet,
    tlGet,
    habitsGet,
    entriesGet,
    eventsGet,
    focusGet,
    profileGet,
  ] = await Promise.all([
    request("/api/v1/projects", { headers: authHeaders }),
    request("/api/v1/tasks", { headers: authHeaders }),
    request("/api/v1/labels", { headers: authHeaders }),
    request("/api/v1/task-labels", { headers: authHeaders }),
    request("/api/v1/habits", { headers: authHeaders }),
    request("/api/v1/habit-entries", { headers: authHeaders }),
    request("/api/v1/events", { headers: authHeaders }),
    request("/api/v1/focus-logs", { headers: authHeaders }),
    request("/api/v1/profile", { headers: authHeaders }),
  ]);

  assert.ok(
    projectsGet.body?.data?.some((p) => p.id === projectId),
    "Expected Smoke Project in /api/v1/projects",
  );
  assert.equal(tasksGet.body?.data?.length, 1);
  assert.equal(labelsGet.body?.data?.length, 1);
  assert.equal(tlGet.body?.data?.length, 1);
  assert.equal(habitsGet.body?.data?.length, 1);
  assert.equal(entriesGet.body?.data?.length, 1);
  assert.equal(eventsGet.body?.data?.length, 1);
  assert.equal(focusGet.body?.data?.length, 1);
  assert.equal(profileGet.body?.data?.timezone, "UTC");

  // 5. Push send / tick under --network=none (zero external egress)
  await postOk("/api/v1/push/send", { title: "Smoke", body: "Tick check" });

  // 6. Post-setup capabilities & WAL mode
  const capsAfter = await request("/api/v1/capabilities");
  assert.equal(capsAfter.status, 200);
  assert.equal(capsAfter.body?.setupComplete, true);
  assert.equal(capsAfter.body?.diagnostics?.walMode, "wal");

  // 7. SQLite database integrity check
  const dataDir = process.env.KAGELIN_DATA_DIR || "/data";
  const dbPath =
    process.env.KAGELIN_DB_PATH || path.join(dataDir, "kagelin.db");
  const checkDb = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const integrityRow = checkDb.prepare("PRAGMA integrity_check").get();
    assert.equal(
      integrityRow?.integrity_check,
      "ok",
      `Expected PRAGMA integrity_check = ok, got ${JSON.stringify(integrityRow)}`,
    );
  } finally {
    checkDb.close();
  }

  console.log("[docker-smoke] All smoke checks passed.");
}

main().catch((err) => {
  console.error("[docker-smoke] FAILED:", err);
  process.exit(1);
});
