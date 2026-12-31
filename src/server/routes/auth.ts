import { Hono } from "hono";
import { z } from "zod";
import { newId, nowIso } from "../db/repositories/shared";
import {
  ARGON2_PARAMS,
  hashPassword,
  KdfBusyError,
  needsPasswordRehash,
  verifyPassword,
} from "../auth/password";
import {
  acquireInFlightLoginSlot,
  checkAuthRateLimit,
  clearAccountAuthFailures,
  recordAuthFailure,
  releaseInFlightLoginSlot,
} from "../auth/rate-limit";
import {
  buildClearSessionCookie,
  buildSessionCookie,
  createSession,
  deleteAllSessionsForUser,
  deleteSessionByToken,
  isRequestHttps,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
} from "../auth/sessions";
import { apiError, readJsonBody, type RouteDeps } from "./shared";

const setupSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(10).max(256),
});

const loginSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(1).max(256),
});

const changePasswordSchema = z.object({
  currentPassword: z.string(),
  password: z.string().min(10).max(256),
});

// Used on unknown login emails to equalize Argon2id verification timing.
const DUMMY_PASSWORD_SALT = "0".repeat(32);
const DUMMY_PASSWORD_HASH = `argon2id$m=${ARGON2_PARAMS.memory},t=${ARGON2_PARAMS.passes},p=${ARGON2_PARAMS.parallelism}$${"0".repeat(ARGON2_PARAMS.tagLength * 2)}`;

export function createAuthRoutes(deps: RouteDeps): Hono {
  const { db, trustProxy, getSession, requireUser, getRequestClientIp } = deps;
  const router = new Hono();

  function enforceAuthRateLimit(
    ip: string,
    message: string,
    checkAccount = false,
  ): Response | null {
    const rate = checkAuthRateLimit(db, ip, { checkAccount });
    if (!rate.allowed) {
      return Response.json(
        { error: { code: "RATE_LIMITED", message } },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }
    return null;
  }

  function busyRateLimitResponse(message: string): Response {
    return Response.json(
      { error: { code: "RATE_LIMITED", message } },
      {
        status: 429,
        headers: { "Retry-After": "1" },
      },
    );
  }

  async function runKdf<T>(
    fn: () => Promise<T>,
    busyMessage: string,
  ): Promise<T | Response> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof KdfBusyError) {
        return busyRateLimitResponse(busyMessage);
      }
      throw err;
    }
  }

  router.post("/setup", async (c) => {
    const ip = getRequestClientIp(c);
    const rateLimited = enforceAuthRateLimit(ip, "Too many auth attempts");
    if (rateLimited) return rateLimited;

    const userCount = db.prepare("SELECT COUNT(*) AS cnt FROM users").get() as {
      cnt: number;
    };
    if (userCount.cnt > 0) {
      recordAuthFailure(db, ip);
      return apiError(
        403,
        "REGISTRATION_CLOSED",
        "Owner account already configured",
      );
    }

    const rawBody = await readJsonBody(c.req.raw);
    const parsed = setupSchema.safeParse(rawBody);
    if (!parsed.success) {
      recordAuthFailure(db, ip);
      return apiError(
        422,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid setup payload",
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const hashed = await runKdf(
      () => hashPassword(parsed.data.password),
      "Too many auth attempts",
    );
    if (hashed instanceof Response) return hashed;
    const { hash, salt } = hashed;
    const userId = newId();
    const now = nowIso();

    db.exec("BEGIN IMMEDIATE");
    try {
      const checkAgain = db
        .prepare("SELECT COUNT(*) AS cnt FROM users")
        .get() as { cnt: number };
      if (checkAgain.cnt > 0) {
        db.exec("ROLLBACK");
        recordAuthFailure(db, ip);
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

  router.post("/login", async (c) => {
    const ip = getRequestClientIp(c);
    const rateLimited = enforceAuthRateLimit(
      ip,
      "Too many login attempts",
      true,
    );
    if (rateLimited) return rateLimited;

    if (!acquireInFlightLoginSlot(ip)) {
      return busyRateLimitResponse("Too many concurrent login attempts");
    }

    try {
      const rawBody = await readJsonBody(c.req.raw);
      const parsed = loginSchema.safeParse(rawBody);
      if (!parsed.success) {
        recordAuthFailure(db, ip);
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
        await verifyPassword(
          parsed.data.password,
          DUMMY_PASSWORD_SALT,
          DUMMY_PASSWORD_HASH,
        );
        recordAuthFailure(db, ip, { recordAccount: true });
        return apiError(
          401,
          "INVALID_CREDENTIALS",
          "Invalid email or password",
        );
      }

      const valid = await verifyPassword(
        parsed.data.password,
        user.password_salt,
        user.password_hash,
      );
      if (!valid) {
        recordAuthFailure(db, ip, { recordAccount: true });
        return apiError(
          401,
          "INVALID_CREDENTIALS",
          "Invalid email or password",
        );
      }

      clearAccountAuthFailures(db);

      if (needsPasswordRehash(user.password_hash)) {
        try {
          const rehashed = await hashPassword(parsed.data.password);
          db.prepare(
            "UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?",
          ).run(rehashed.hash, rehashed.salt, nowIso(), user.id);
        } catch (err) {
          // Defer transparent rehash to the next login rather than aborting a
          // verified sign-in when the KDF queue is saturated.
          if (!(err instanceof KdfBusyError)) throw err;
        }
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
    } catch (err) {
      if (err instanceof KdfBusyError) {
        return busyRateLimitResponse("Too many login attempts");
      }
      throw err;
    } finally {
      releaseInFlightLoginSlot(ip);
    }
  });

  router.post("/logout", (c) => {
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

  router.get("/session", (c) => {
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

  router.post("/change-password", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;

    const ip = getRequestClientIp(c);
    const rateLimited = enforceAuthRateLimit(ip, "Too many attempts");
    if (rateLimited) return rateLimited;

    const rawBody = await readJsonBody(c.req.raw);
    const parsed = changePasswordSchema.safeParse(rawBody);
    if (!parsed.success) {
      recordAuthFailure(db, ip);
      return apiError(
        422,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ??
          "Password must be at least 10 characters",
      );
    }

    const current = db
      .prepare("SELECT password_hash, password_salt FROM users WHERE id = ?")
      .get(auth.userId) as { password_hash: string; password_salt: string };
    const currentValid = await runKdf(
      () =>
        verifyPassword(
          parsed.data.currentPassword,
          current.password_salt,
          current.password_hash,
        ),
      "Too many attempts",
    );
    if (currentValid instanceof Response) return currentValid;
    if (!currentValid) {
      recordAuthFailure(db, ip);
      return apiError(
        403,
        "INVALID_CURRENT_PASSWORD",
        "Current password is incorrect",
      );
    }

    const hashed = await runKdf(
      () => hashPassword(parsed.data.password),
      "Too many attempts",
    );
    if (hashed instanceof Response) return hashed;
    const { hash, salt } = hashed;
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

  return router;
}
