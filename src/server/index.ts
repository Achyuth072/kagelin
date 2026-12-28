import path from "node:path";
import { pathToFileURL } from "node:url";
import { serve } from "@hono/node-server";
import { openDatabase } from "./db/connection";
import { loadOrCreateSecrets } from "./auth/secrets";
import { applyEnvPasswordResetIfNeeded } from "./auth/password";
import { createPushScheduler } from "./scheduler/pushScheduler";
import { createSelfHostedApp } from "./app";

export async function startServer() {
  const dataDir = process.env.KAGELIN_DATA_DIR ?? "/data";
  const dbPath =
    process.env.KAGELIN_DB_PATH ?? path.join(dataDir, "kagelin.db");
  const secretsPath =
    process.env.KAGELIN_SECRETS_PATH ?? path.join(dataDir, "secrets.json");
  const staticDir =
    process.env.KAGELIN_STATIC_DIR ?? path.resolve(process.cwd(), "out");
  const parsedPort = Number(process.env.PORT ?? 3000);
  const port =
    Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
      ? parsedPort
      : 3000;

  const database = await openDatabase({ dbPath });
  const secrets = loadOrCreateSecrets(secretsPath);
  const { resetPasswordEnvActive } = await applyEnvPasswordResetIfNeeded(
    database.db,
    process.env.KAGELIN_RESET_OWNER_PASSWORD,
    secrets.credentialEncKey,
  );

  const pushScheduler = createPushScheduler(database.db, secrets);
  pushScheduler.start();

  const app = createSelfHostedApp({
    db: database.db,
    secrets,
    pushScheduler,
    walMode: database.walMode,
    staticDir,
    vaultDir: path.join(dataDir, "vault"),
    resetPasswordEnvActive,
  });

  const server = serve({
    fetch: app.fetch,
    port,
    hostname: "0.0.0.0",
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    pushScheduler.stop();
    server.close(() => {
      database.close();
      process.exit(0);
    });
    // Fallback if keep-alive sockets delay close
    setTimeout(() => {
      database.close();
      process.exit(0);
    }, 3000).unref();
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  return { server, database, pushScheduler, app, shutdown };
}

const isMainModule =
  typeof process !== "undefined" &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  void startServer();
}
