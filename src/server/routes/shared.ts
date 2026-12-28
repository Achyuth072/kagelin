import type { Context } from "hono";
import type { DatabaseSync } from "node:sqlite";
import {
  CrossUserConflictError,
  RecordNotFoundError,
  VersionConflictError,
} from "@/lib/data/errors";
import { VaultConflictError, VaultInvalidPathError } from "@/lib/vault/types";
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

export class PayloadTooLargeError extends Error {
  constructor() {
    super("Request body too large");
    this.name = "PayloadTooLargeError";
  }
}

export function apiError(
  status: number,
  code: string,
  message: string,
): Response {
  return Response.json({ error: { code, message } }, { status });
}

export function parseIfMatchHeader(
  header: string | null | undefined,
): number | undefined | Response {
  if (header === null || header === undefined) return undefined;
  const trimmed = header.trim();
  const unquoted =
    trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2
      ? trimmed.slice(1, -1)
      : trimmed;
  if (!/^[1-9]\d*$/.test(unquoted)) {
    return apiError(400, "INVALID_IF_MATCH", "Malformed If-Match header");
  }
  const parsed = Number(unquoted);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return apiError(400, "INVALID_IF_MATCH", "Malformed If-Match header");
  }
  return parsed;
}

const VAULT_ETAG_RE = /^[0-9a-f]{64}$/i;

export interface ParsedVaultPreconditions {
  expectedVersion?: string;
  ifNoneMatch?: boolean;
}

export function parseVaultIfMatchHeader(
  ifMatchHeader: string | null | undefined,
  ifNoneMatchHeader?: string | null | undefined,
): ParsedVaultPreconditions | undefined | Response {
  const result: ParsedVaultPreconditions = {};

  if (ifNoneMatchHeader !== null && ifNoneMatchHeader !== undefined) {
    const trimmed = ifNoneMatchHeader.trim();
    if (trimmed === "*") {
      result.ifNoneMatch = true;
    } else if (trimmed.length > 0) {
      return apiError(
        400,
        "INVALID_IF_NONE_MATCH",
        "Only If-None-Match: * is supported",
      );
    }
  }

  if (ifMatchHeader !== null && ifMatchHeader !== undefined) {
    const trimmed = ifMatchHeader.trim();
    const unquoted =
      trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2
        ? trimmed.slice(1, -1)
        : trimmed;
    if (!VAULT_ETAG_RE.test(unquoted)) {
      return apiError(400, "INVALID_IF_MATCH", "Malformed If-Match ETag");
    }
    result.expectedVersion = unquoted.toLowerCase();
  }

  if (result.expectedVersion === undefined && !result.ifNoneMatch) {
    return undefined;
  }
  return result;
}

export class VaultPathCollisionError extends VaultConflictError {
  constructor(message: string, currentVersion?: string) {
    super(message, currentVersion);
    this.name = "VaultPathCollisionError";
  }
}

export function handleVaultRouteError(
  err: unknown,
  expectedVersion?: string,
): Response | null {
  if (err instanceof VaultPathCollisionError) {
    return Response.json(
      {
        error: {
          code: "VAULT_CONFLICT",
          message: err.message,
          actualVersion: err.currentVersion,
        },
      },
      { status: 409 },
    );
  }
  if (err instanceof VaultConflictError) {
    return Response.json(
      {
        error: {
          code: "VAULT_CONFLICT",
          message: err.message,
          expectedVersion,
          actualVersion: err.currentVersion,
        },
      },
      { status: 412 },
    );
  }
  if (err instanceof VaultInvalidPathError) {
    return apiError(400, "INVALID_PATH", err.message);
  }
  return null;
}

export function handleRepoMutationError(err: unknown): Response | null {
  if (err instanceof VersionConflictError) {
    return Response.json(
      {
        error: {
          code: "VERSION_CONFLICT",
          message: err.message,
          expectedVersion: err.expectedVersion,
          actualVersion: err.actualVersion,
        },
      },
      { status: 412 },
    );
  }
  if (err instanceof RecordNotFoundError) {
    return apiError(404, "NOT_FOUND", err.message);
  }
  if (err instanceof CrossUserConflictError) {
    return apiError(409, "CONFLICT", err.message);
  }
  return null;
}

export const MAX_JSON_BODY_BYTES = 5 * 1024 * 1024;

export async function readJsonBody(
  request: Request,
  maxBytes = MAX_JSON_BODY_BYTES,
): Promise<unknown> {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new PayloadTooLargeError();
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw new InvalidJsonError();
  }
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new PayloadTooLargeError();
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new InvalidJsonError();
  }
}

export interface RouteDeps {
  db: DatabaseSync;
  secrets: ServerSecrets;
  trustProxy: boolean;
  vaultDir?: string;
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
