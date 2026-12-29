export type VaultFileKind = "note" | "asset";

export interface VaultFileMeta {
  path: string;
  kind: VaultFileKind;
  version: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface VaultFileRead {
  meta: VaultFileMeta;
  content: string;
}

export interface VaultCapabilities {
  kind: "opfs" | "rest";
  userOwnedDisk: boolean;
  cloudSynced: boolean;
  requiresPermissionReverify: boolean;
}

export interface VaultSearchHit {
  path: string;
  title: string;
  snippet: string;
  updatedAt: string;
}

export interface NoteVaultAdapter {
  readonly capabilities: VaultCapabilities;
  listFiles(): Promise<VaultFileMeta[]>;
  readFile(path: string): Promise<VaultFileRead | null>;
  writeFile(
    path: string,
    content: string,
    opts?: { expectedVersion?: string; ifNoneMatch?: boolean },
  ): Promise<VaultFileMeta>;
  deleteFile(path: string, opts?: { expectedVersion?: string }): Promise<void>;
  moveFile(
    fromPath: string,
    toPath: string,
    opts?: { expectedVersion?: string },
  ): Promise<VaultFileMeta>;
  search?(query: string): Promise<VaultSearchHit[]>;
}

export class VaultInvalidPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultInvalidPathError";
  }
}

export class VaultConflictError extends Error {
  readonly currentVersion?: string;

  constructor(message: string, currentVersion?: string) {
    super(message);
    this.name = "VaultConflictError";
    this.currentVersion = currentVersion;
  }
}

export class VaultPermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultPermissionError";
  }
}

export class VaultQuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultQuotaError";
  }
}

export class VaultUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultUnavailableError";
  }
}
