import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  openDatabase,
  getSchemaVersion,
  type KagelinDatabase,
} from "@/server/db/connection";
import {
  createPushTargetsRepo,
  toPublicPushTarget,
} from "@/server/db/repositories/pushTargets";

describe("push_targets migration and repository", () => {
  let kagelinDb: KagelinDatabase;
  const userId = "user-1";

  beforeEach(async () => {
    kagelinDb = await openDatabase({ dbPath: ":memory:" });
    const now = new Date().toISOString();
    kagelinDb.db
      .prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(userId, "owner@example.com", "hash", "salt", now, now);
  });

  afterEach(() => {
    kagelinDb.close();
  });

  it("applies migration 0002 and enforces one push target per user", () => {
    expect(getSchemaVersion(kagelinDb.db)).toBeGreaterThanOrEqual(2);

    const repo = createPushTargetsRepo(kagelinDb.db);
    expect(repo.getPushTarget(userId)).toBeNull();
    expect(repo.hasEnabledPushTarget()).toBe(false);

    const created = repo.upsertPushTarget(userId, {
      enabled: true,
      kind: "ntfy",
      url: "  https://ntfy.sh/kagelin-test  ",
      authToken: "  tk_secret123  ",
    });

    expect(created.user_id).toBe(userId);
    expect(created.enabled).toBe(true);
    expect(created.kind).toBe("ntfy");
    expect(created.url).toBe("https://ntfy.sh/kagelin-test");
    expect(created.auth_token).toBe("tk_secret123");
    expect(created.last_error).toBeNull();
    expect(created.last_error_at).toBeNull();
    expect(repo.hasEnabledPushTarget()).toBe(true);

    const pub = toPublicPushTarget(created);
    expect(pub.hasAuthToken).toBe(true);
    expect("auth_token" in pub).toBe(false);
    expect("authToken" in pub).toBe(false);
  });

  it("preserves auth_token on update when omitted or blank, and clears it only when clearAuthToken is true", () => {
    const repo = createPushTargetsRepo(kagelinDb.db);
    repo.upsertPushTarget(userId, {
      enabled: true,
      kind: "ntfy",
      url: "https://ntfy.sh/topic-a",
      authToken: "tk_initial",
    });

    // Update URL without providing authToken -> preserves existing token
    const updatedUrl = repo.upsertPushTarget(userId, {
      enabled: true,
      kind: "ntfy",
      url: "https://ntfy.sh/topic-b",
    });
    expect(updatedUrl.auth_token).toBe("tk_initial");

    // Update with whitespace-only authToken -> still preserves existing token
    const updatedBlank = repo.upsertPushTarget(userId, {
      enabled: false,
      kind: "ntfy",
      url: "https://ntfy.sh/topic-b",
      authToken: "   ",
    });
    expect(updatedBlank.auth_token).toBe("tk_initial");
    expect(updatedBlank.enabled).toBe(false);
    expect(repo.hasEnabledPushTarget()).toBe(false);

    // Explicitly clear token
    const cleared = repo.upsertPushTarget(userId, {
      enabled: true,
      kind: "ntfy",
      url: "https://ntfy.sh/topic-b",
      clearAuthToken: true,
    });
    expect(cleared.auth_token).toBeNull();
    expect(repo.getPublicPushTarget(userId)?.hasAuthToken).toBe(false);
  });

  it("records delivery errors truncated to 200 chars, clears them on success or config change, and deletes cleanly", () => {
    const repo = createPushTargetsRepo(kagelinDb.db);
    repo.upsertPushTarget(userId, {
      enabled: true,
      kind: "webhook",
      url: "https://hooks.example.com/notify",
    });

    const longError = "E".repeat(300);
    repo.recordPushTargetResult(userId, { ok: false, error: longError });
    const afterErr = repo.getPushTarget(userId);
    expect(afterErr?.last_error).toHaveLength(200);
    expect(afterErr?.last_error_at).not.toBeNull();

    // Toggling enabled without changing url/kind/token preserves last_error
    const toggled = repo.upsertPushTarget(userId, {
      enabled: false,
      kind: "webhook",
      url: "https://hooks.example.com/notify",
    });
    expect(toggled.last_error).toHaveLength(200);

    // Changing URL clears last_error
    const changedUrl = repo.upsertPushTarget(userId, {
      enabled: true,
      kind: "webhook",
      url: "https://hooks.example.com/notify-v2",
    });
    expect(changedUrl.last_error).toBeNull();
    expect(changedUrl.last_error_at).toBeNull();

    // Recording failure then success clears last_error
    repo.recordPushTargetResult(userId, { ok: false, error: "HTTP 502" });
    expect(repo.getPushTarget(userId)?.last_error).toBe("HTTP 502");
    repo.recordPushTargetResult(userId, { ok: true });
    expect(repo.getPushTarget(userId)?.last_error).toBeNull();
    expect(repo.getPushTarget(userId)?.last_error_at).toBeNull();

    // Delete removes the row
    expect(repo.deletePushTarget(userId)).toBe(true);
    expect(repo.getPushTarget(userId)).toBeNull();
    expect(repo.deletePushTarget(userId)).toBe(false);
  });
});
