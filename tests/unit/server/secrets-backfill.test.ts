import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, afterEach } from "vitest";
import { loadOrCreateSecrets } from "@/server/auth/secrets";

const tempDirs: string[] = [];

function makeTempPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kagelin-secrets-"));
  tempDirs.push(dir);
  return path.join(dir, "secrets.json");
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("loadOrCreateSecrets credentialEncKey backfill", () => {
  it("generates a 32-byte hex credentialEncKey on fresh creation", () => {
    const filePath = makeTempPath();
    const secrets = loadOrCreateSecrets(filePath);

    expect(secrets.credentialEncKey).toMatch(/^[0-9a-f]{64}$/);
    const stat = fs.statSync(filePath);
    expect(stat.mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(path.dirname(filePath))).toEqual(["secrets.json"]);
  });

  it("lazily backfills credentialEncKey into an existing secrets.json while preserving existing keys", () => {
    const filePath = makeTempPath();
    const legacy = {
      sessionSecret: "existing-session-secret",
      vapidPublicKey: "existing-vapid-pub",
      vapidPrivateKey: "existing-vapid-priv",
    };
    fs.writeFileSync(filePath, JSON.stringify(legacy, null, 2), {
      mode: 0o600,
    });

    const loaded = loadOrCreateSecrets(filePath);
    expect(loaded.sessionSecret).toBe(legacy.sessionSecret);
    expect(loaded.vapidPublicKey).toBe(legacy.vapidPublicKey);
    expect(loaded.vapidPrivateKey).toBe(legacy.vapidPrivateKey);
    expect(loaded.credentialEncKey).toMatch(/^[0-9a-f]{64}$/);

    // Subsequent load returns the exact same backfilled key.
    const reloaded = loadOrCreateSecrets(filePath);
    expect(reloaded.credentialEncKey).toBe(loaded.credentialEncKey);
    const stat = fs.statSync(filePath);
    expect(stat.mode & 0o777).toBe(0o600);
  });
});
