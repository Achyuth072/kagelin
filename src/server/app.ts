import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { Hono } from "hono";
import type { DatabaseSync } from "node:sqlite";
import { contentSecurityPolicyHeader } from "@/lib/security/csp";
import { parseTrustProxyHops } from "@/lib/rate-limit";
import { getSchemaVersion } from "./db/connection";
import { createTasksRepo } from "./db/repositories/tasks";
import { createHabitsRepo } from "./db/repositories/habits";
import { createCalendarRepo } from "./db/repositories/calendar";
import { createFocusRepo } from "./db/repositories/focus";
import { createProfileRepo } from "./db/repositories/profile";
import { createPushTargetsRepo } from "./db/repositories/pushTargets";
import { createCalDavCredentialsRepo } from "./db/repositories/caldavCredentials";
import type { ExternalPushFetch } from "./push/externalDispatch";
import {
  isRequestHttps,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  validateCsrfOrigin,
} from "./auth/sessions";
import type { ServerSecrets } from "./auth/secrets";
import type { PushDispatcher, PushScheduler } from "./scheduler/pushScheduler";
import {
  apiError,
  createSessionHelpers,
  handleRepoMutationError,
  InvalidJsonError,
  PayloadTooLargeError,
  type RouteDeps,
} from "./routes/shared";
import { createAuthRoutes } from "./routes/auth";
import { createTaskRoutes } from "./routes/tasks";
import { createHabitRoutes } from "./routes/habits";
import { createCalendarRoutes } from "./routes/calendar";
import { createFocusRoutes } from "./routes/focus";
import { createProfileRoutes } from "./routes/profile";
import { createCalDavRoutes } from "./routes/caldav";
import { createNoteRoutes } from "./routes/notes";
import pkg from "../../package.json";

export interface SelfHostedAppOptions {
  db: DatabaseSync;
  secrets: ServerSecrets;
  pushScheduler: PushScheduler;
  walMode?: string;
  version?: string;
  staticDir?: string;
  vaultDir?: string;
  trustProxy?: boolean | number;
  resetPasswordEnvActive?: boolean;
  pushDispatcher?: PushDispatcher;
  externalPushFetch?: ExternalPushFetch;
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

const COMPRESSIBLE_EXTS = new Set([
  ".html",
  ".js",
  ".mjs",
  ".css",
  ".json",
  ".txt",
  ".svg",
  ".wasm",
  ".webmanifest",
]);
const MIN_GZIP_BYTES = 1024;
const MAX_GZIP_CACHE_ENTRIES = 128;

function acceptsGzip(acceptEncoding: string | null): boolean {
  if (!acceptEncoding) return false;
  return /\bgzip\b(?!\s*;\s*q=0(?:\.0+)?\b)/i.test(acceptEncoding);
}

function injectScriptNonce(html: string, nonce: string): string {
  // Match complete <script>...</script> elements so literal "<script" inside
  // inline JS strings (e.g. RSC payloads) is never rewritten.
  return html.replace(
    /<script(\b[^>]*)>([\s\S]*?)<\/script>/gi,
    (match, attrs: string, body: string) => {
      if (/\bnonce\s*=/i.test(attrs)) return match;
      return `<script nonce="${nonce}"${attrs}>${body}</script>`;
    },
  );
}

function serveStaticFile(
  staticDir: string,
  reqPath: string,
  isRsc = false,
  acceptEncoding: string | null = null,
  gzipCache?: Map<string, Buffer>,
): Response | null {
  const safePath = path.posix
    .normalize(reqPath)
    .replace(/^(\.\.(\/|\\|$))+/, "");
  const trimmed = safePath.replace(/^\/+/, "");

  // Static export full-prefetch sends `rsc: 1` without `.txt`; serve the sibling Flight payload.
  const rscCandidates =
    isRsc && !trimmed.endsWith(".txt")
      ? trimmed === ""
        ? ["index.txt"]
        : [`${trimmed}.txt`, path.posix.join(trimmed, "index.txt")]
      : [];

  const htmlCandidates =
    trimmed === ""
      ? ["index.html"]
      : [trimmed, `${trimmed}.html`, path.posix.join(trimmed, "index.html")];

  const candidates = [...rscCandidates, ...htmlCandidates];

  const resolvedRoot = path.resolve(staticDir);

  for (const candidate of candidates) {
    const fullPath = path.resolve(resolvedRoot, candidate);
    if (
      !fullPath.startsWith(resolvedRoot + path.sep) &&
      fullPath !== resolvedRoot
    ) {
      continue;
    }
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      const ext = path.extname(fullPath).toLowerCase();
      const isRscPayload = isRsc && ext === ".txt";
      const contentType = isRscPayload
        ? "text/x-component; charset=utf-8"
        : (MIME_TYPES[ext] ?? "application/octet-stream");
      const isImmutable = trimmed.startsWith("_next/static/");
      const cacheControl = isImmutable
        ? "public, max-age=31536000, immutable"
        : "no-cache";
      const headers: Record<string, string> = {
        "Content-Type": contentType,
        "Cache-Control": cacheControl,
      };
      const varyParts: string[] = [];
      if (isRscPayload || ext === ".html") {
        varyParts.push("RSC");
      }
      const compressible = COMPRESSIBLE_EXTS.has(ext);
      if (compressible) {
        varyParts.push("Accept-Encoding");
      }
      if (varyParts.length > 0) {
        headers.Vary = varyParts.join(", ");
      }
      const isHtml = ext === ".html";
      if (isHtml) {
        const nonce = crypto.randomBytes(16).toString("base64");
        const htmlCsp = contentSecurityPolicyHeader({
          selfHosted: true,
          nonce,
        });
        headers[htmlCsp.key] = htmlCsp.value;
        const noncedRaw = Buffer.from(
          injectScriptNonce(fs.readFileSync(fullPath, "utf8"), nonce),
          "utf8",
        );
        let body: Buffer = noncedRaw;
        if (acceptsGzip(acceptEncoding) && noncedRaw.length >= MIN_GZIP_BYTES) {
          body = zlib.gzipSync(noncedRaw);
          headers["Content-Encoding"] = "gzip";
        }
        return new Response(new Uint8Array(body), {
          status: 200,
          headers,
        });
      }

      let body: Buffer;
      if (compressible && acceptsGzip(acceptEncoding)) {
        const cached = isImmutable ? gzipCache?.get(fullPath) : undefined;
        if (cached) {
          body = cached;
          headers["Content-Encoding"] = "gzip";
        } else {
          const raw = fs.readFileSync(fullPath);
          if (raw.length >= MIN_GZIP_BYTES) {
            body = zlib.gzipSync(raw);
            headers["Content-Encoding"] = "gzip";
            if (isImmutable && gzipCache) {
              if (gzipCache.size >= MAX_GZIP_CACHE_ENTRIES) {
                const oldestKey = gzipCache.keys().next().value;
                if (oldestKey !== undefined) gzipCache.delete(oldestKey);
              }
              gzipCache.set(fullPath, body);
            }
          } else {
            body = raw;
          }
        }
      } else {
        body = fs.readFileSync(fullPath);
      }
      return new Response(new Uint8Array(body), {
        status: 200,
        headers,
      });
    }
  }

  const notFound = path.resolve(resolvedRoot, "404.html");
  if (fs.existsSync(notFound)) {
    const nonce = crypto.randomBytes(16).toString("base64");
    const htmlCsp = contentSecurityPolicyHeader({ selfHosted: true, nonce });
    const noncedHtml = injectScriptNonce(
      fs.readFileSync(notFound, "utf8"),
      nonce,
    );
    return new Response(noncedHtml, {
      status: 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
        [htmlCsp.key]: htmlCsp.value,
      },
    });
  }

  return null;
}

export function createSelfHostedApp(options: SelfHostedAppOptions): Hono {
  const {
    db,
    secrets,
    pushScheduler,
    walMode = "wal",
    version = pkg.version,
    staticDir,
    vaultDir,
    trustProxy = parseTrustProxyHops(process.env.KAGELIN_TRUST_PROXY),
    resetPasswordEnvActive = Boolean(
      process.env.KAGELIN_RESET_OWNER_PASSWORD?.trim(),
    ),
    pushDispatcher,
    externalPushFetch,
  } = options;
  const trustProxyHops = parseTrustProxyHops(trustProxy);
  const trustProxyEnabled = trustProxyHops > 0;

  const tasksRepo = createTasksRepo(db);
  const habitsRepo = createHabitsRepo(db);
  const calendarRepo = createCalendarRepo(db);
  const focusRepo = createFocusRepo(db);
  const profileRepo = createProfileRepo(db);
  const pushTargetsRepo = createPushTargetsRepo(db, secrets.credentialEncKey);
  const caldavCredentialsRepo = createCalDavCredentialsRepo(db);
  const { getSession, requireUser, getRequestClientIp } = createSessionHelpers(
    db,
    trustProxyHops,
  );

  const deps: RouteDeps = {
    db,
    secrets,
    trustProxy: trustProxyEnabled,
    vaultDir:
      vaultDir ?? path.join(process.env.KAGELIN_DATA_DIR ?? "/data", "vault"),
    pushDispatcher,
    externalPushFetch,
    tasksRepo,
    habitsRepo,
    calendarRepo,
    focusRepo,
    profileRepo,
    pushTargetsRepo,
    caldavCredentialsRepo,
    getSession,
    requireUser,
    getRequestClientIp,
  };

  const app = new Hono();
  const selfHostedCsp = contentSecurityPolicyHeader({ selfHosted: true });

  // Global error handler: malformed JSON -> 400 and repo concurrency/conflict errors
  app.onError((err) => {
    if (err instanceof PayloadTooLargeError) {
      return apiError(413, "PAYLOAD_TOO_LARGE", "Request body too large");
    }
    if (err instanceof InvalidJsonError) {
      return apiError(400, "BAD_REQUEST", "Malformed JSON body");
    }
    const repoErr = handleRepoMutationError(err);
    if (repoErr) return repoErr;
    console.error("[selfhosted] Unhandled route error:", err);
    return apiError(500, "INTERNAL_ERROR", "Internal server error");
  });

  // Security headers + HSTS (only under trusted HTTPS)
  app.use("*", async (c, next) => {
    await next();
    c.res.headers.set("X-Frame-Options", "DENY");
    c.res.headers.set("X-Content-Type-Options", "nosniff");
    c.res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    if (!c.res.headers.has(selfHostedCsp.key)) {
      c.res.headers.set(selfHostedCsp.key, selfHostedCsp.value);
    }
    if (isRequestHttps(c.req.raw, trustProxyEnabled)) {
      c.res.headers.set(
        "Strict-Transport-Security",
        "max-age=31536000; includeSubDomains",
      );
    }
  });

  // CSRF validation on cookie-authenticated mutating requests
  app.use("/api/v1/*", async (c, next) => {
    const cookies = parseCookieHeader(c.req.raw.headers.get("cookie"));
    const hasSessionCookie = Boolean(cookies[SESSION_COOKIE_NAME]);
    if (hasSessionCookie && !validateCsrfOrigin(c.req.raw, trustProxyEnabled)) {
      return apiError(403, "FORBIDDEN", "CSRF origin mismatch");
    }
    await next();
  });

  // System routes
  app.get("/healthz", (c) => c.json({ ok: true }));

  app.get("/api/v1/capabilities", (c) => {
    const userCountRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM users")
      .get() as { cnt: number };
    const setupComplete = userCountRow.cnt > 0;
    const requestIsHttps = isRequestHttps(c.req.raw, trustProxyEnabled);

    return c.json({
      mode: "self-hosted",
      version,
      setupComplete,
      registrationOpen: false,
      e2eeEnabled: false,
      vapidPublicKey: secrets.vapidPublicKey,
      resetPasswordEnvActive,
      requestIsHttps,
      diagnostics: {
        schemaVersion: getSchemaVersion(db),
        walMode,
        pushSubscriptions: profileRepo.countPushSubscriptions(),
        pushTargetConfigured: pushTargetsRepo.hasEnabledPushTarget(),
        lastPushTickAt: pushScheduler.getLastTickAt(),
      },
    });
  });

  // Domain API routers
  app.route("/api/v1/auth", createAuthRoutes(deps));
  app.route("/api/v1", createTaskRoutes(deps));
  app.route("/api/v1", createHabitRoutes(deps));
  app.route("/api/v1", createCalendarRoutes(deps));
  app.route("/api/v1", createFocusRoutes(deps));
  app.route("/api/v1", createProfileRoutes(deps));
  app.route("/api/v1/caldav", createCalDavRoutes(deps));
  app.route("/api/v1/notes", createNoteRoutes(deps));

  // Static UI fallback (when staticDir is provided, e.g. out/ in Docker)
  if (staticDir) {
    const gzipCache = new Map<string, Buffer>();
    app.get("*", (c) => {
      const reqUrl = new URL(c.req.raw.url);
      const isRsc = c.req.header("rsc") === "1";
      const acceptEncoding = c.req.header("accept-encoding") ?? null;
      const res = serveStaticFile(
        staticDir,
        reqUrl.pathname,
        isRsc,
        acceptEncoding,
        gzipCache,
      );
      return res ?? c.text("Not found", 404);
    });
  }

  return app;
}
