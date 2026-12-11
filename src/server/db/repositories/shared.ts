import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(): string {
  return crypto.randomUUID();
}

export function toBool(value: unknown): boolean {
  return value === 1 || value === true;
}

export function fromBool(value: unknown): 0 | 1 {
  return value ? 1 : 0;
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== "string") return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function stringifyJson(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

export function withImmediateTx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function clampPagination(
  limit?: number,
  offset?: number,
): { limit: number; offset: number } {
  const safeLimit =
    typeof limit === "number" && Number.isFinite(limit)
      ? Math.min(Math.max(Math.trunc(limit), 1), 1000)
      : 500;
  const safeOffset =
    typeof offset === "number" && Number.isFinite(offset)
      ? Math.max(Math.trunc(offset), 0)
      : 0;
  return { limit: safeLimit, offset: safeOffset };
}
