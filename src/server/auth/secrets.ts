import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import webPush from "web-push";

export interface ServerSecrets {
  sessionSecret: string;
  vapidPublicKey: string;
  vapidPrivateKey: string;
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
      return {
        sessionSecret: parsed.sessionSecret,
        vapidPublicKey: parsed.vapidPublicKey,
        vapidPrivateKey: parsed.vapidPrivateKey,
      };
    }
  }

  const vapid = webPush.generateVAPIDKeys();
  const secrets: ServerSecrets = {
    sessionSecret: crypto.randomBytes(32).toString("hex"),
    vapidPublicKey: vapid.publicKey,
    vapidPrivateKey: vapid.privateKey,
  };

  if (resolvedPath !== ":memory:") {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    fs.writeFileSync(resolvedPath, JSON.stringify(secrets, null, 2), {
      mode: 0o600,
    });
  }

  return secrets;
}
