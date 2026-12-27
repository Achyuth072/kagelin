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

const txDepth = new WeakMap<DatabaseSync, number>();

export function withImmediateTx<T>(db: DatabaseSync, fn: () => T): T {
  const depth = txDepth.get(db) ?? 0;
  txDepth.set(db, depth + 1);
  const savepoint = depth > 0 ? `sp_${depth}` : null;
  db.exec(savepoint ? `SAVEPOINT ${savepoint}` : "BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec(savepoint ? `RELEASE SAVEPOINT ${savepoint}` : "COMMIT");
    return result;
  } catch (error) {
    db.exec(
      savepoint
        ? `ROLLBACK TO SAVEPOINT ${savepoint}; RELEASE SAVEPOINT ${savepoint}`
        : "ROLLBACK",
    );
    throw error;
  } finally {
    if (depth === 0) {
      txDepth.delete(db);
    } else {
      txDepth.set(db, depth);
    }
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
