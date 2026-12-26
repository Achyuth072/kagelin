import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import webPush from "web-push";

export interface ServerSecrets {
  sessionSecret: string;
  vapidPublicKey: string;
  vapidPrivateKey: string;
  credentialEncKey: string;
}

function writeSecretsAtomically(
  filePath: string,
  secrets: ServerSecrets,
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(6).toString("hex")}`;
  let fd: number | undefined;
  try {
    fd = fs.openSync(tmpPath, "wx", 0o600);
    fs.writeFileSync(fd, JSON.stringify(secrets, null, 2), "utf8");
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
    try {
      fs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }
}

export function loadOrCreateSecrets(secretsPath?: string): ServerSecrets {
  const resolvedPath =
    secretsPath ?? process.env.KAGELIN_SECRETS_PATH ?? "/data/secrets.json";

  if (resolvedPath !== ":memory:" && fs.existsSync(resolvedPath)) {
    const raw = fs.readFileSync(resolvedPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<ServerSecrets>;
    if (
      parsed.sessionSecret &&
      parsed.vapidPublicKey &&
      parsed.vapidPrivateKey
    ) {
      if (parsed.credentialEncKey) {
        return {
          sessionSecret: parsed.sessionSecret,
          vapidPublicKey: parsed.vapidPublicKey,
          vapidPrivateKey: parsed.vapidPrivateKey,
          credentialEncKey: parsed.credentialEncKey,
        };
      }
      // Lazily backfill credentialEncKey for pre-existing /data/secrets.json files.
      const backfilled: ServerSecrets = {
        sessionSecret: parsed.sessionSecret,
        vapidPublicKey: parsed.vapidPublicKey,
        vapidPrivateKey: parsed.vapidPrivateKey,
        credentialEncKey: crypto.randomBytes(32).toString("hex"),
      };
      writeSecretsAtomically(resolvedPath, backfilled);
      return backfilled;
    }
  }

  const vapid = webPush.generateVAPIDKeys();
  const secrets: ServerSecrets = {
    sessionSecret: crypto.randomBytes(32).toString("hex"),
    vapidPublicKey: vapid.publicKey,
    vapidPrivateKey: vapid.privateKey,
    credentialEncKey: crypto.randomBytes(32).toString("hex"),
  };

  if (resolvedPath !== ":memory:") {
    writeSecretsAtomically(resolvedPath, secrets);
  }

  return secrets;
}
