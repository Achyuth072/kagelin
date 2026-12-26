import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const SESSION_COOKIE_NAME = "kagelin_session";
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface AuthenticatedSession {
  sessionId: string;
  userId: string;
  email: string;
  expiresAt: string;
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function createSession(
  db: DatabaseSync,
  userId: string,
): { token: string; expiresAt: string } {
  const id = crypto.randomUUID();
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + SESSION_TTL_SECONDS * 1000,
  ).toISOString();

  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(id, userId, tokenHash, expiresAt, now.toISOString());

  return { token, expiresAt };
}

export function getSessionByToken(
  db: DatabaseSync,
  token: string,
): AuthenticatedSession | null {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const nowIso = new Date().toISOString();

  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.user_id, s.expires_at, u.email
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(tokenHash, nowIso) as
    | {
        session_id: string;
        user_id: string;
        expires_at: string;
        email: string;
      }
    | undefined;

  if (!row) return null;

  return {
    sessionId: row.session_id,
    userId: row.user_id,
    email: row.email,
    expiresAt: row.expires_at,
  };
}

export function deleteSessionByToken(db: DatabaseSync, token: string): void {
  if (!token) return;
  const tokenHash = hashSessionToken(token);
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}

export function deleteAllSessionsForUser(
  db: DatabaseSync,
  userId: string,
): void {
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
}

export function parseCookieHeader(
  cookieHeader: string | null,
): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function isRequestHttps(request: Request, trustProxy: boolean): boolean {
  if (trustProxy) {
    const forwardedProto = request.headers.get("x-forwarded-proto");
    if (forwardedProto) {
      const first = forwardedProto.split(",")[0]?.trim().toLowerCase();
      if (first === "https") return true;
      if (first === "http") return false;
    }
  }
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function buildSessionCookie(token: string, isHttps: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

export function buildClearSessionCookie(isHttps: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

export function validateCsrfOrigin(
  request: Request,
  trustProxy: boolean,
): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }

  const reqUrl = new URL(request.url);
  const scheme = isRequestHttps(request, trustProxy) ? "https" : "http";
  const host = request.headers.get("host") ?? reqUrl.host;
  const expectedOrigin = `${scheme}://${host}`;

  const origin = request.headers.get("origin");
  if (origin) {
    return origin === expectedOrigin;
  }

  const referer = request.headers.get("referer");
  if (referer) {
    try {
      return new URL(referer).origin === expectedOrigin;
    } catch {
      return false;
    }
  }

  // Cookie-authenticated mutating requests must present Origin or Referer.
  return false;
}
