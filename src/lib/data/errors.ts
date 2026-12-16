export type VersionedEntityType = "task" | "habit" | "project" | "event";

export class VersionConflictError extends Error {
  readonly status = 412 as const;
  readonly code = "VERSION_CONFLICT" as const;
  readonly entityType: VersionedEntityType;
  readonly entityId: string;
  readonly expectedVersion: number;
  readonly actualVersion: number | null;

  constructor(params: {
    entityType: VersionedEntityType;
    entityId: string;
    expectedVersion: number;
    actualVersion?: number | null;
    message?: string;
  }) {
    super(
      params.message ??
        `${params.entityType} ${params.entityId} version conflict (expected ${params.expectedVersion}, actual ${params.actualVersion ?? "unknown"})`,
    );
    this.name = "VersionConflictError";
    this.entityType = params.entityType;
    this.entityId = params.entityId;
    this.expectedVersion = params.expectedVersion;
    this.actualVersion = params.actualVersion ?? null;
  }
}

export class RecordNotFoundError extends Error {
  readonly status = 404 as const;
  readonly code = "NOT_FOUND" as const;
  readonly entityType: VersionedEntityType;
  readonly entityId: string;

  constructor(params: {
    entityType: VersionedEntityType;
    entityId: string;
    message?: string;
  }) {
    super(
      params.message ?? `${params.entityType} ${params.entityId} not found`,
    );
    this.name = "RecordNotFoundError";
    this.entityType = params.entityType;
    this.entityId = params.entityId;
  }
}

export class CrossUserConflictError extends Error {
  readonly status = 409 as const;
  readonly code = "CONFLICT" as const;

  constructor(message = "Resource already exists for another user") {
    super(message);
    this.name = "CrossUserConflictError";
  }
}

export function isVersionConflictError(
  error: unknown,
): error is VersionConflictError {
  return (
    error instanceof VersionConflictError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { code?: unknown }).code === "VERSION_CONFLICT" &&
      (error as { status?: unknown }).status === 412)
  );
}

export function isRecordNotFoundError(
  error: unknown,
): error is RecordNotFoundError {
  return (
    error instanceof RecordNotFoundError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { code?: unknown }).code === "NOT_FOUND" &&
      (error as { status?: unknown }).status === 404)
  );
}
