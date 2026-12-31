#!/usr/bin/env node
/**
 * Isolated self-hosted build pipeline:
 * 1. Stages a temporary workspace copy (never mutating tracked files).
 * 2. Removes Cloud/SSR-only routes (`app/api/`, `app/auth/callback/`, `app/admin/`, `proxy.ts`).
 * 3. Runs `NEXT_PUBLIC_DEPLOYMENT_MODE=self-hosted next build --webpack` to produce `out/`.
 * 4. Bundles `src/server/index.ts` via `esbuild` into `dist-server/index.mjs`.
 * 5. Copies `src/server/db/migrations/*.sql` into `dist-server/migrations/`.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const COPY_ITEMS = [
  "app",
  "src",
  "public",
  "instrumentation-client.ts",
  "package.json",
  "next.config.ts",
  "tsconfig.json",
  "postcss.config.js",
  "components.json",
];

const EXCLUDED_STAGING_PATHS = [
  "app/api",
  "app/auth/callback",
  "app/admin",
  "proxy.ts",
];

function copyIfExists(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.cpSync(src, dest, { recursive: true });
}

function main() {
  const stagingDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "kagelin-selfhosted-"),
  );

  try {
    console.log(`[build:selfhosted] Staging workspace in ${stagingDir}`);

    for (const item of COPY_ITEMS) {
      copyIfExists(path.join(repoRoot, item), path.join(stagingDir, item));
    }

    // Symlink node_modules so Next.js and webpack resolve dependencies without copying them.
    fs.symlinkSync(
      path.join(repoRoot, "node_modules"),
      path.join(stagingDir, "node_modules"),
      "dir",
    );

    // Ensure sql-wasm.wasm is present in staged public/
    const wasmSrc = path.join(
      repoRoot,
      "node_modules/sql.js/dist/sql-wasm.wasm",
    );
    const wasmDest = path.join(stagingDir, "public/sql-wasm.wasm");
    if (fs.existsSync(wasmSrc)) {
      fs.mkdirSync(path.dirname(wasmDest), { recursive: true });
      fs.copyFileSync(wasmSrc, wasmDest);
    }

    // Remove Cloud/SSR-only paths from the staged copy
    for (const relPath of EXCLUDED_STAGING_PATHS) {
      const target = path.join(stagingDir, relPath);
      if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
      }
    }

    // Run Next.js static export build in the staged directory
    console.log("[build:selfhosted] Running Next.js static export build...");
    const nextBin = path.join(repoRoot, "node_modules/.bin/next");
    execFileSync(nextBin, ["build", "--webpack"], {
      cwd: stagingDir,
      stdio: "inherit",
      env: {
        ...process.env,
        NEXT_PUBLIC_DEPLOYMENT_MODE: "self-hosted",
      },
    });

    // Copy static export output back to repoRoot/out
    const stagedOut = path.join(stagingDir, "out");
    const targetOut = path.join(repoRoot, "out");
    if (!fs.existsSync(stagedOut)) {
      throw new Error(
        "Next.js static export did not produce an out/ directory",
      );
    }
    fs.rmSync(targetOut, { recursive: true, force: true });
    fs.cpSync(stagedOut, targetOut, { recursive: true });
    console.log(`[build:selfhosted] Copied static export to ${targetOut}`);

    // Bundle server entry point with esbuild (stripping "server-only" via an empty stub)
    const distServerDir = path.join(repoRoot, "dist-server");
    fs.rmSync(distServerDir, { recursive: true, force: true });
    fs.mkdirSync(distServerDir, { recursive: true });

    const serverOnlyStub = path.join(stagingDir, "server-only-stub.mjs");
    fs.writeFileSync(serverOnlyStub, "export {};\n", "utf8");

    console.log("[build:selfhosted] Bundling server with esbuild...");
    const esbuildBin = path.join(repoRoot, "node_modules/.bin/esbuild");
    execFileSync(
      esbuildBin,
      [
        path.join(repoRoot, "src/server/index.ts"),
        "--bundle",
        "--platform=node",
        "--format=esm",
        "--packages=external",
        `--alias:server-only=${serverOnlyStub}`,
        `--outfile=${path.join(distServerDir, "index.mjs")}`,
      ],
      {
        cwd: repoRoot,
        stdio: "inherit",
      },
    );

    // Copy SQL migrations into dist-server/migrations/
    const migrationsSrc = path.join(repoRoot, "src/server/db/migrations");
    const migrationsDest = path.join(distServerDir, "migrations");
    fs.mkdirSync(migrationsDest, { recursive: true });
    for (const file of fs.readdirSync(migrationsSrc)) {
      if (file.endsWith(".sql")) {
        fs.copyFileSync(
          path.join(migrationsSrc, file),
          path.join(migrationsDest, file),
        );
      }
    }

    console.log(
      `[build:selfhosted] Done. Static output: ${targetOut}, Server bundle: ${distServerDir}`,
    );
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

main();
