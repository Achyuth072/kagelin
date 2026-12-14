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
      fs.writeFileSync(resolvedPath, JSON.stringify(backfilled, null, 2), {
        mode: 0o600,
      });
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
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    fs.writeFileSync(resolvedPath, JSON.stringify(secrets, null, 2), {
      mode: 0o600,
    });
  }

  return secrets;
}
