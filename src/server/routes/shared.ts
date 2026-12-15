import type { Context } from "hono";
import type { DatabaseSync } from "node:sqlite";
import { getClientIp } from "@/lib/rate-limit";
import {
  getSessionByToken,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  type AuthenticatedSession,
} from "../auth/sessions";
import type { ServerSecrets } from "../auth/secrets";
import type { PushDispatcher } from "../push/dispatch";
import type { ExternalPushFetch } from "../push/externalDispatch";
import type { createTasksRepo } from "../db/repositories/tasks";
import type { createHabitsRepo } from "../db/repositories/habits";
import type { createCalendarRepo } from "../db/repositories/calendar";
import type { createFocusRepo } from "../db/repositories/focus";
import type { createProfileRepo } from "../db/repositories/profile";
import type { createPushTargetsRepo } from "../db/repositories/pushTargets";
import type { createCalDavCredentialsRepo } from "../db/repositories/caldavCredentials";

export class InvalidJsonError extends Error {
  constructor() {
    super("Malformed JSON body");
    this.name = "InvalidJsonError";
  }
}

export function apiError(
  status: number,
  code: string,
  message: string,
): Response {
  return Response.json({ error: { code, message } }, { status });
}

export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new InvalidJsonError();
  }
}

export interface RouteDeps {
  db: DatabaseSync;
  secrets: ServerSecrets;
  trustProxy: boolean;
  pushDispatcher?: PushDispatcher;
  externalPushFetch?: ExternalPushFetch;
  tasksRepo: ReturnType<typeof createTasksRepo>;
  habitsRepo: ReturnType<typeof createHabitsRepo>;
  calendarRepo: ReturnType<typeof createCalendarRepo>;
  focusRepo: ReturnType<typeof createFocusRepo>;
  profileRepo: ReturnType<typeof createProfileRepo>;
  pushTargetsRepo: ReturnType<typeof createPushTargetsRepo>;
  caldavCredentialsRepo: ReturnType<typeof createCalDavCredentialsRepo>;
  getSession: (request: Request) => AuthenticatedSession | null;
  requireUser: (request: Request) => AuthenticatedSession | Response;
  getRequestClientIp: (c: Context) => string;
}

export function createSessionHelpers(db: DatabaseSync, trustProxy: boolean) {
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

  function getRequestClientIp(c: Context): string {
    const incoming = (
      c.env as
        { incoming?: { socket?: { remoteAddress?: string } } } | undefined
    )?.incoming;
    const remoteAddress = incoming?.socket?.remoteAddress;
    return getClientIp(c.req.raw, {
      trustProxy,
      fallbackIp: remoteAddress,
    });
  }

  return { getSession, requireUser, getRequestClientIp };
}
