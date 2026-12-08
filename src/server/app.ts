import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import type { DatabaseSync } from "node:sqlite";
import webPush from "web-push";
import { z } from "zod";
import { handleWebDavProxy } from "@/lib/api/handlers/webdav";
import { getClientIp } from "@/lib/rate-limit";
import { contentSecurityPolicyHeader } from "@/lib/security/csp";
import { getSchemaVersion } from "./db/connection";
import { createTasksRepo } from "./db/repositories/tasks";
import { createHabitsRepo } from "./db/repositories/habits";
import { createCalendarRepo } from "./db/repositories/calendar";
import { createFocusRepo } from "./db/repositories/focus";
import { createProfileRepo } from "./db/repositories/profile";
import { snoozeNotification } from "./db/repositories/notifications";
import { newId, nowIso } from "./db/repositories/shared";
import {
  checkAuthRateLimit,
  hashPassword,
  verifyPassword,
} from "./auth/password";
import {
  buildClearSessionCookie,
  buildSessionCookie,
  createSession,
  deleteAllSessionsForUser,
  deleteSessionByToken,
  getSessionByToken,
  isRequestHttps,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  validateCsrfOrigin,
  type AuthenticatedSession,
} from "./auth/sessions";
import type { ServerSecrets } from "./auth/secrets";
import type { PushDispatcher, PushScheduler } from "./scheduler/pushScheduler";
import pkg from "../../package.json";

export interface SelfHostedAppOptions {
  db: DatabaseSync;
  secrets: ServerSecrets;
  pushScheduler: PushScheduler;
  walMode?: string;
  version?: string;
  staticDir?: string;
  trustProxy?: boolean;
  resetPasswordEnvActive?: boolean;
  pushDispatcher?: PushDispatcher;
}

const setupSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(10).max(256),
});

const loginSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(1).max(256),
});

const changePasswordSchema = z.object({
  password: z.string().min(10).max(256),
});

function apiError(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new Error("INVALID_JSON");
  }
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

function serveStaticFile(staticDir: string, reqPath: string): Response | null {
  const safePath = path.posix
    .normalize(reqPath)
    .replace(/^(\.\.(\/|\\|$))+/, "");
  const trimmed = safePath.replace(/^\/+/, "");

  const candidates =
    trimmed === ""
      ? ["index.html"]
      : [trimmed, `${trimmed}.html`, path.posix.join(trimmed, "index.html")];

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
      const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
      const isImmutable = trimmed.startsWith("_next/static/");
      const cacheControl = isImmutable
        ? "public, max-age=31536000, immutable"
        : "no-cache";
      const body = fs.readFileSync(fullPath);
      return new Response(body, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": cacheControl,
        },
      });
    }
  }

  const notFound = path.resolve(resolvedRoot, "404.html");
  if (fs.existsSync(notFound)) {
    return new Response(fs.readFileSync(notFound), {
      status: 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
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
    trustProxy = process.env.KAGELIN_TRUST_PROXY === "true",
    resetPasswordEnvActive = Boolean(
      process.env.KAGELIN_RESET_OWNER_PASSWORD?.trim(),
    ),
  } = options;

  const tasksRepo = createTasksRepo(db);
  const habitsRepo = createHabitsRepo(db);
  const calendarRepo = createCalendarRepo(db);
  const focusRepo = createFocusRepo(db);
  const profileRepo = createProfileRepo(db);

  const app = new Hono();

  const selfHostedCsp = contentSecurityPolicyHeader({ selfHosted: true });

  // Security headers + HSTS (only under trusted HTTPS)
  app.use("*", async (c, next) => {
    await next();
    c.res.headers.set("X-Frame-Options", "DENY");
    c.res.headers.set("X-Content-Type-Options", "nosniff");
    c.res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    c.res.headers.set(selfHostedCsp.key, selfHostedCsp.value);
    if (trustProxy && isRequestHttps(c.req.raw, true)) {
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
    if (hasSessionCookie && !validateCsrfOrigin(c.req.raw, trustProxy)) {
      return apiError(403, "FORBIDDEN", "CSRF origin mismatch");
    }
    await next();
  });

  function getSession(request: Request): AuthenticatedSession | null {
    const cookies = parseCookieHeader(request.headers.get("cookie"));
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) return null;
    return getSessionByToken(db, token);
  }

  function requireUser(request: Request): AuthenticatedSession | Response {
    const session = getSession(request);
    if (!session) {
      return apiError(401, "UNAUTHORIZED", "Authentication required");
    }
    return session;
  }

  // =========================================================================
  // SYSTEM ROUTES
  // =========================================================================

  app.get("/healthz", (c) => c.json({ ok: true }));

  app.get("/api/v1/capabilities", (c) => {
    const userCountRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM users")
      .get() as { cnt: number };
    const setupComplete = userCountRow.cnt > 0;
    const requestIsHttps = isRequestHttps(c.req.raw, trustProxy);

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
        lastPushTickAt: pushScheduler.getLastTickAt(),
      },
    });
  });

  // =========================================================================
  // AUTH ROUTES
  // =========================================================================

  app.post("/api/v1/auth/setup", async (c) => {
    const ip = getClientIp(c.req.raw);
    const rate = checkAuthRateLimit(ip);
    if (!rate.allowed) {
      return Response.json(
        { error: { code: "RATE_LIMITED", message: "Too many auth attempts" } },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const userCount = db.prepare("SELECT COUNT(*) AS cnt FROM users").get() as {
      cnt: number;
    };
    if (userCount.cnt > 0) {
      return apiError(
        403,
        "REGISTRATION_CLOSED",
        "Owner account already configured",
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await readJsonBody(c.req.raw);
    } catch {
      return apiError(400, "BAD_REQUEST", "Malformed JSON body");
    }

    const parsed = setupSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        422,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid setup payload",
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const { hash, salt } = await hashPassword(parsed.data.password);
    const userId = newId();
    const now = nowIso();

    db.exec("BEGIN IMMEDIATE");
    try {
      const checkAgain = db
        .prepare("SELECT COUNT(*) AS cnt FROM users")
        .get() as { cnt: number };
      if (checkAgain.cnt > 0) {
        db.exec("ROLLBACK");
        return apiError(
          403,
          "REGISTRATION_CLOSED",
          "Owner account already configured",
        );
      }

      db.prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(userId, email, hash, salt, now, now);

      db.prepare(
        `INSERT INTO profiles (id, display_name, settings, timezone, is_premium, is_admin, created_at, updated_at)
         VALUES (?, ?, '{}', 'UTC', 0, 1, ?, ?)`,
      ).run(userId, email.split("@")[0] ?? "Owner", now, now);

      db.prepare(
        `INSERT INTO projects (id, user_id, name, color, view_style, is_inbox, is_archived, sort_order, created_at, updated_at)
         VALUES (?, ?, 'Inbox', '#D0BCFF', 'list', 1, 0, 0, ?, ?)`,
      ).run(newId(), userId, now, now);

      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }

    const session = createSession(db, userId);
    const https = isRequestHttps(c.req.raw, trustProxy);
    return Response.json(
      { user: { id: userId, email } },
      {
        status: 201,
        headers: {
          "Set-Cookie": buildSessionCookie(session.token, https),
        },
      },
    );
  });

  app.post("/api/v1/auth/login", async (c) => {
    const ip = getClientIp(c.req.raw);
    const rate = checkAuthRateLimit(ip);
    if (!rate.allowed) {
      return Response.json(
        { error: { code: "RATE_LIMITED", message: "Too many login attempts" } },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await readJsonBody(c.req.raw);
    } catch {
      return apiError(400, "BAD_REQUEST", "Malformed JSON body");
    }

    const parsed = loginSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(422, "VALIDATION_ERROR", "Invalid email or password");
    }

    const email = parsed.data.email.trim().toLowerCase();
    const user = db
      .prepare(
        "SELECT id, email, password_hash, password_salt FROM users WHERE email = ?",
      )
      .get(email) as
      | {
          id: string;
          email: string;
          password_hash: string;
          password_salt: string;
        }
      | undefined;

    if (!user) {
      return apiError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const valid = await verifyPassword(
      parsed.data.password,
      user.password_salt,
      user.password_hash,
    );
    if (!valid) {
      return apiError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const session = createSession(db, user.id);
    const https = isRequestHttps(c.req.raw, trustProxy);
    return Response.json(
      { user: { id: user.id, email: user.email } },
      {
        status: 200,
        headers: {
          "Set-Cookie": buildSessionCookie(session.token, https),
        },
      },
    );
  });

  app.post("/api/v1/auth/logout", (c) => {
    const cookies = parseCookieHeader(c.req.raw.headers.get("cookie"));
    const token = cookies[SESSION_COOKIE_NAME];
    if (token) {
      deleteSessionByToken(db, token);
    }
    const https = isRequestHttps(c.req.raw, trustProxy);
    return Response.json(
      { ok: true },
      {
        status: 200,
        headers: { "Set-Cookie": buildClearSessionCookie(https) },
      },
    );
  });

  app.get("/api/v1/auth/session", (c) => {
    const session = getSession(c.req.raw);
    if (!session) {
      return c.json({ session: null });
    }
    return c.json({
      session: {
        user: {
          id: session.userId,
          email: session.email,
        },
      },
    });
  });

  app.post("/api/v1/auth/change-password", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;

    const ip = getClientIp(c.req.raw);
    const rate = checkAuthRateLimit(ip);
    if (!rate.allowed) {
      return Response.json(
        { error: { code: "RATE_LIMITED", message: "Too many attempts" } },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await readJsonBody(c.req.raw);
    } catch {
      return apiError(400, "BAD_REQUEST", "Malformed JSON body");
    }

    const parsed = changePasswordSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        422,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ??
          "Password must be at least 10 characters",
      );
    }

    const { hash, salt } = await hashPassword(parsed.data.password);
    const now = nowIso();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(
        "UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?",
      ).run(hash, salt, now, auth.userId);
      deleteAllSessionsForUser(db, auth.userId);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }

    const nextSession = createSession(db, auth.userId);
    const https = isRequestHttps(c.req.raw, trustProxy);
    return Response.json(
      { ok: true },
      {
        status: 200,
        headers: {
          "Set-Cookie": buildSessionCookie(nextSession.token, https),
        },
      },
    );
  });

  // =========================================================================
  // PROJECTS, TASKS & LABELS ROUTES
  // =========================================================================

  app.get("/api/v1/projects", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const isArchivedParam = c.req.query("isArchived");
    const isArchived =
      isArchivedParam === "true"
        ? true
        : isArchivedParam === "false"
          ? false
          : undefined;
    const data = tasksRepo.listProjects(auth.userId, { isArchived });
    return c.json({ data, total: data.length });
  });

  app.get("/api/v1/projects/inbox", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: tasksRepo.getInboxProject(auth.userId) });
  });

  app.get("/api/v1/projects/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const project = tasksRepo.getProject(auth.userId, c.req.param("id"));
    if (!project) return apiError(404, "NOT_FOUND", "Project not found");
    return c.json({ data: project });
  });

  app.post("/api/v1/projects", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    const project = tasksRepo.createProject(auth.userId, body);
    return c.json({ data: project }, 201);
  });

  app.post("/api/v1/projects/batch-delete", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as { ids?: string[] };
    tasksRepo.deleteProjects(auth.userId, body.ids ?? []);
    return c.json({ ok: true });
  });

  app.patch("/api/v1/projects/:id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    const updated = tasksRepo.updateProject(
      auth.userId,
      c.req.param("id"),
      body,
    );
    if (!updated) return apiError(404, "NOT_FOUND", "Project not found");
    return c.json({ data: updated });
  });

  app.delete("/api/v1/projects/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    tasksRepo.deleteProject(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  app.get("/api/v1/tasks", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;

    const q = c.req.query();
    const focusStart = q.focusStart;
    const focusEnd = q.focusEnd;

    const result = tasksRepo.listTasks(auth.userId, {
      projectId: q.projectId ?? undefined,
      filter: q.filter ?? undefined,
      showCompleted:
        q.showCompleted === "false"
          ? false
          : q.showCompleted === "true"
            ? true
            : undefined,
      includeSubtasks:
        q.includeSubtasks === "false"
          ? false
          : q.includeSubtasks === "true"
            ? true
            : undefined,
      seriesId: q.seriesId ?? undefined,
      focusPicker:
        focusStart && focusEnd
          ? { startISO: focusStart, endISO: focusEnd }
          : undefined,
      limit: q.limit ? Number(q.limit) : undefined,
      offset: q.offset ? Number(q.offset) : undefined,
    });
    return c.json(result);
  });

  app.get("/api/v1/tasks/subtask-summaries", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: tasksRepo.listSubtaskSummaries(auth.userId) });
  });

  app.get("/api/v1/tasks/max-day-order", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ maxDayOrder: tasksRepo.getMaxDayOrder(auth.userId) });
  });

  app.get("/api/v1/tasks/recurring-duplicates", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const projectId = c.req.query("projectId") ?? null;
    const dueDateIso = c.req.query("dueDateIso") ?? "";
    const resolvedProjectId = projectId === "null" ? null : projectId;
    return c.json({
      data: tasksRepo.findOpenRecurringDuplicates(
        auth.userId,
        resolvedProjectId,
        dueDateIso,
      ),
    });
  });

  app.post("/api/v1/tasks/batch", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      tasks?: Record<string, unknown>[];
    };
    const created = tasksRepo.createTasks(auth.userId, body.tasks ?? []);
    return c.json({ data: created }, 201);
  });

  app.post("/api/v1/tasks/batch-update", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      ids?: string[];
      updates?: Record<string, unknown>;
    };
    tasksRepo.updateTasks(auth.userId, body.ids ?? [], body.updates ?? {});
    return c.json({ ok: true });
  });

  app.post("/api/v1/tasks/batch-delete", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as { ids?: string[] };
    tasksRepo.deleteTasks(auth.userId, body.ids ?? []);
    return c.json({ ok: true });
  });

  app.post("/api/v1/tasks/move-to-inbox", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as { projectId?: string };
    if (!body.projectId) {
      return apiError(400, "BAD_REQUEST", "projectId required");
    }
    tasksRepo.moveTasksToInbox(auth.userId, body.projectId);
    return c.json({ ok: true });
  });

  app.post("/api/v1/tasks/complete", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as { taskId?: string };
    if (!body.taskId) {
      return apiError(400, "BAD_REQUEST", "taskId required");
    }
    const updated = tasksRepo.completeTaskFromNotification(
      auth.userId,
      body.taskId,
    );
    if (!updated) return apiError(404, "NOT_FOUND", "Task not found");
    return c.json({ data: updated });
  });

  app.delete("/api/v1/tasks/by-project/:projectId", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    tasksRepo.deleteTasksForProject(auth.userId, c.req.param("projectId"));
    return c.json({ ok: true });
  });

  app.delete("/api/v1/tasks/completed", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    tasksRepo.deleteCompletedTasks(auth.userId);
    return c.json({ ok: true });
  });

  app.get("/api/v1/tasks/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const task = tasksRepo.getTask(auth.userId, c.req.param("id"));
    if (!task) return apiError(404, "NOT_FOUND", "Task not found");
    return c.json({ data: task });
  });

  app.get("/api/v1/tasks/:id/subtasks", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const ordered = c.req.query("ordered") === "true";
    return c.json({
      data: tasksRepo.listSubtasks(auth.userId, c.req.param("id"), {
        ordered,
      }),
    });
  });

  app.post("/api/v1/tasks", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    const created = tasksRepo.createTask(auth.userId, body);
    return c.json({ data: created }, 201);
  });

  app.patch("/api/v1/tasks/:id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    const updated = tasksRepo.updateTask(auth.userId, c.req.param("id"), body);
    if (!updated) return apiError(404, "NOT_FOUND", "Task not found");
    return c.json({ data: updated });
  });

  app.delete("/api/v1/tasks/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    tasksRepo.deleteTask(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  app.get("/api/v1/labels", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    return c.json(
      tasksRepo.listLabels(auth.userId, {
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  app.post("/api/v1/labels", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    return c.json({ data: tasksRepo.createLabel(auth.userId, body) }, 201);
  });

  app.patch("/api/v1/labels/:id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    const updated = tasksRepo.updateLabel(auth.userId, c.req.param("id"), body);
    if (!updated) return apiError(404, "NOT_FOUND", "Label not found");
    return c.json({ data: updated });
  });

  app.delete("/api/v1/labels/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    tasksRepo.deleteLabel(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  app.get("/api/v1/task-labels", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    return c.json(
      tasksRepo.listTaskLabels(auth.userId, {
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  app.post("/api/v1/task-labels", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      rows?: Array<{ task_id: string; label_id: string }>;
    };
    tasksRepo.upsertTaskLabels(auth.userId, body.rows ?? []);
    return c.json({ ok: true });
  });

  app.delete("/api/v1/task-labels/:taskId", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    tasksRepo.deleteTaskLabelsForTask(auth.userId, c.req.param("taskId"));
    return c.json({ ok: true });
  });

  // =========================================================================
  // HABITS ROUTES
  // =========================================================================

  app.get("/api/v1/habits", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    return c.json(
      habitsRepo.listHabits(auth.userId, {
        includeArchived: q.includeArchived === "true",
        ordered: q.ordered !== "false",
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  app.get("/api/v1/habits/max-sort-order", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ maxSortOrder: habitsRepo.getMaxSortOrder(auth.userId) });
  });

  app.post("/api/v1/habits/reorder", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      updates?: Array<{ id: string; sort_order: number }>;
    };
    habitsRepo.reorderHabits(auth.userId, body.updates ?? []);
    return c.json({ ok: true });
  });

  app.post("/api/v1/habits/entry", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      habitId?: string;
      date?: string;
      state?: "done" | "skip";
    };
    if (!body.habitId || !body.date || !body.state) {
      return apiError(400, "BAD_REQUEST", "habitId, date, and state required");
    }
    const entry = habitsRepo.recordHabitEntryAction(
      auth.userId,
      body.habitId,
      body.date,
      body.state,
    );
    if (!entry) return apiError(404, "NOT_FOUND", "Habit not found");
    return c.json({ data: entry });
  });

  app.post("/api/v1/habits", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    return c.json({ data: habitsRepo.createHabit(auth.userId, body) }, 201);
  });

  app.patch("/api/v1/habits/:id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    const updated = habitsRepo.updateHabit(
      auth.userId,
      c.req.param("id"),
      body,
    );
    if (!updated) return apiError(404, "NOT_FOUND", "Habit not found");
    return c.json({ data: updated });
  });

  app.delete("/api/v1/habits/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    habitsRepo.deleteHabit(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  app.get("/api/v1/habit-entries", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    const habitIds =
      q.habitIds !== undefined
        ? q.habitIds
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    return c.json(
      habitsRepo.listHabitEntries(auth.userId, habitIds, {
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  app.post("/api/v1/habit-entries/find-id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      habitId?: string;
      date?: string;
    };
    return c.json({
      id:
        body.habitId && body.date
          ? habitsRepo.findHabitEntryId(auth.userId, body.habitId, body.date)
          : null,
    });
  });

  app.post("/api/v1/habit-entries/find-ids", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      habitIds?: string[];
      dates?: string[];
    };
    return c.json({
      data: habitsRepo.findHabitEntryIds(
        auth.userId,
        body.habitIds ?? [],
        body.dates ?? [],
      ),
    });
  });

  app.post("/api/v1/habit-entries", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    if (Array.isArray(body.inputs)) {
      if (body.mode === "insert") {
        habitsRepo.insertHabitEntries(
          auth.userId,
          body.inputs as Record<string, unknown>[],
        );
      } else {
        habitsRepo.upsertHabitEntries(
          auth.userId,
          body.inputs as Record<string, unknown>[],
        );
      }
      return c.json({ ok: true });
    }
    const entry = habitsRepo.upsertHabitEntry(auth.userId, body);
    return c.json({ data: entry });
  });

  app.post("/api/v1/habit-entries/delete-rest", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      habitIds?: string[];
      dates?: string[];
      restValue?: number;
    };
    habitsRepo.deleteRestHabitEntries(
      auth.userId,
      body.habitIds ?? [],
      body.dates ?? [],
      Number(body.restValue ?? -3),
    );
    return c.json({ ok: true });
  });

  app.delete("/api/v1/habit-entries", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const habitId = c.req.query("habitId");
    const date = c.req.query("date");
    if (!habitId || !date) {
      return apiError(400, "BAD_REQUEST", "habitId and date required");
    }
    habitsRepo.deleteHabitEntry(auth.userId, habitId, date);
    return c.json({ ok: true });
  });

  app.get("/api/v1/habit-imports", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    return c.json(
      habitsRepo.listHabitImports(auth.userId, {
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  app.post("/api/v1/habit-imports", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    habitsRepo.createHabitImport(auth.userId, body);
    return c.json({ ok: true }, 201);
  });

  app.delete("/api/v1/habit-imports/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    habitsRepo.deleteHabitImport(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  // =========================================================================
  // CALENDAR ROUTES
  // =========================================================================

  app.get("/api/v1/events", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    return c.json(
      calendarRepo.listEvents(auth.userId, {
        startIso: q.startIso ?? undefined,
        endIso: q.endIso ?? undefined,
        isArchived:
          q.isArchived === "true"
            ? true
            : q.isArchived === "false"
              ? false
              : undefined,
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  app.get("/api/v1/events/calendar-tasks", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: calendarRepo.listCalendarTasks(auth.userId) });
  });

  app.get("/api/v1/events/ics-uids", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: calendarRepo.listIcsUids(auth.userId) });
  });

  app.get("/api/v1/events/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const event = calendarRepo.getEvent(auth.userId, c.req.param("id"));
    if (!event) return apiError(404, "NOT_FOUND", "Event not found");
    return c.json({ data: event });
  });

  app.post("/api/v1/events", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    return c.json({ data: calendarRepo.createEvent(auth.userId, body) }, 201);
  });

  app.patch("/api/v1/events/:id", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    const updated = calendarRepo.updateEvent(
      auth.userId,
      c.req.param("id"),
      body,
    );
    if (!updated) return apiError(404, "NOT_FOUND", "Event not found");
    return c.json({ data: updated });
  });

  app.delete("/api/v1/events/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    calendarRepo.deleteEvent(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  app.get("/api/v1/external-calendars", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    return c.json(
      calendarRepo.listExternalCalendars(auth.userId, {
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
      }),
    );
  });

  app.get("/api/v1/external-calendars/first-bidirectional", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({
      id: calendarRepo.findFirstBidirectionalCalendarId(auth.userId),
    });
  });

  app.post("/api/v1/external-calendars", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    calendarRepo.upsertExternalCalendar(auth.userId, body);
    return c.json({ ok: true });
  });

  app.delete("/api/v1/external-calendars/:id", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    calendarRepo.deleteExternalCalendar(auth.userId, c.req.param("id"));
    return c.json({ ok: true });
  });

  // =========================================================================
  // FOCUS & TIMER ROUTES
  // =========================================================================

  app.get("/api/v1/focus-logs", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query();
    return c.json(
      focusRepo.listFocusLogs(auth.userId, {
        startIso: q.startIso ?? undefined,
        endIso: q.endIso ?? undefined,
        limit: q.limit ? Number(q.limit) : undefined,
        offset: q.offset ? Number(q.offset) : undefined,
        ascending: q.ascending === "true",
      }),
    );
  });

  app.get("/api/v1/focus-logs/summary", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const startIso = c.req.query("startIso") ?? "1970-01-01T00:00:00.000Z";
    return c.json({
      hasFocusLog: focusRepo.hasFocusLog(auth.userId),
      count: focusRepo.countFocusLogsSince(auth.userId, startIso),
      totalSeconds: focusRepo.getFocusTotalSecondsSince(auth.userId, startIso),
    });
  });

  app.get("/api/v1/focus-logs/stats", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const startIso = c.req.query("startIso") ?? "1970-01-01T00:00:00.000Z";
    const habitStartDate = c.req.query("habitStartDate") ?? undefined;
    return c.json({
      completedTaskTimestamps: focusRepo.listCompletedTaskTimestamps(
        auth.userId,
        startIso,
      ),
      statsTasks: focusRepo.listStatsTasks(auth.userId),
      statsHabitEntries: focusRepo.listStatsHabitEntries(
        auth.userId,
        habitStartDate,
      ),
      statsHabits: focusRepo.listStatsHabits(auth.userId),
    });
  });

  app.post("/api/v1/focus-logs", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    return c.json({ data: focusRepo.createFocusLog(auth.userId, body) }, 201);
  });

  app.get("/api/v1/timer", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: focusRepo.getTimerState(auth.userId) });
  });

  app.put("/api/v1/timer", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    return c.json({ data: focusRepo.upsertTimerState(auth.userId, body) });
  });

  app.patch("/api/v1/timer", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    const updated = focusRepo.updateTimerState(auth.userId, body);
    if (!updated) return apiError(404, "NOT_FOUND", "Timer state not found");
    return c.json({ data: updated });
  });

  app.get("/api/v1/timer/now", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ server_now_ms: Date.now() });
  });

  app.post("/api/v1/timer/claim", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      expectedEndsAt?: string;
      nextState?: Record<string, unknown>;
    };
    if (!body.expectedEndsAt) {
      return apiError(400, "BAD_REQUEST", "expectedEndsAt required");
    }
    const claimed = focusRepo.claimTimerCompletion(
      auth.userId,
      body.expectedEndsAt,
      body.nextState,
    );
    return c.json({ claimed });
  });

  // =========================================================================
  // PROFILE, BACKUP, PUSH & WEBDAV ROUTES
  // =========================================================================

  app.get("/api/v1/profile", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: profileRepo.getProfile(auth.userId) });
  });

  app.patch("/api/v1/profile", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    const updated = profileRepo.updateProfile(auth.userId, body);
    if (!updated) return apiError(404, "NOT_FOUND", "Profile not found");
    return c.json({ data: updated });
  });

  app.post("/api/v1/profile/backup-profile", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    profileRepo.upsertBackupProfile(auth.userId, body);
    return c.json({ ok: true });
  });

  app.post("/api/v1/profile/clear", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    profileRepo.clearAccountData(auth.userId);
    return c.json({ ok: true });
  });

  app.get("/api/v1/push/subscribe", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: profileRepo.listPushSubscriptions(auth.userId) });
  });

  app.post("/api/v1/push/subscribe", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      subscription?: Record<string, unknown> & { endpoint?: string };
    };
    const endpoint = body.subscription?.endpoint;
    if (!endpoint || typeof endpoint !== "string") {
      return apiError(400, "BAD_REQUEST", "subscription.endpoint required");
    }
    const stored = profileRepo.upsertPushSubscription(
      auth.userId,
      endpoint,
      body.subscription!,
    );
    return c.json({ data: stored });
  });

  app.delete("/api/v1/push/subscribe", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const endpoint = c.req.query("endpoint");
    if (!endpoint) {
      return apiError(400, "BAD_REQUEST", "endpoint query param required");
    }
    profileRepo.deletePushSubscription(auth.userId, endpoint);
    return c.json({ ok: true });
  });

  app.post("/api/v1/push/send", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      endpoint?: string;
      title?: string;
      body?: string;
      data?: Record<string, unknown>;
    };
    const subs = profileRepo.listPushSubscriptions(auth.userId);
    const targets = body.endpoint
      ? subs.filter((s) => s.endpoint === body.endpoint)
      : subs;

    const payload = JSON.stringify({
      title: body.title ?? "Kagelin",
      body: body.body ?? "",
      data: body.data ?? {},
    });

    let sentCount = 0;
    let failedCount = 0;

    webPush.setVapidDetails(
      "mailto:selfhosted@kagelin.local",
      secrets.vapidPublicKey,
      secrets.vapidPrivateKey,
    );

    for (const sub of targets) {
      try {
        if (options.pushDispatcher) {
          await options.pushDispatcher(
            sub.subscription as unknown as webPush.PushSubscription,
            payload,
            AbortSignal.timeout(10_000),
          );
        } else {
          await webPush.sendNotification(
            sub.subscription as unknown as webPush.PushSubscription,
            payload,
            { timeout: 10_000 },
          );
        }
        sentCount++;
      } catch (err) {
        failedCount++;
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          profileRepo.deletePushSubscription(auth.userId, sub.endpoint);
        }
      }
    }

    return c.json({
      success: sentCount > 0,
      sentCount,
      failedCount,
      endpointMatched: body.endpoint ? targets.length > 0 : undefined,
    });
  });

  app.post("/api/v1/notifications/snooze", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      notificationId?: string;
      minutes?: number;
    };
    if (!body.notificationId) {
      return apiError(400, "BAD_REQUEST", "notificationId required");
    }
    const ok = snoozeNotification(
      db,
      auth.userId,
      body.notificationId,
      Number(body.minutes ?? 10),
    );
    return c.json({ ok });
  });

  app.all("/api/v1/webdav/*", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const reqUrl = new URL(c.req.raw.url);
    const prefix = "/api/v1/webdav/";
    const rest = reqUrl.pathname.startsWith(prefix)
      ? reqUrl.pathname.slice(prefix.length)
      : "";
    const segments = rest ? rest.split("/").filter(Boolean) : [];
    return handleWebDavProxy(c.req.raw, segments);
  });

  // Static UI fallback (when staticDir is provided, e.g. out/ in Docker)
  if (staticDir) {
    app.get("*", (c) => {
      const reqUrl = new URL(c.req.raw.url);
      const res = serveStaticFile(staticDir, reqUrl.pathname);
      return res ?? c.text("Not found", 404);
    });
  }

  return app;
}
