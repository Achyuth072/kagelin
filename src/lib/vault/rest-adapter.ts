import { normalizeVaultPath } from "./paths";
import {
  VaultConflictError,
  VaultInvalidPathError,
  VaultPermissionError,
  VaultQuotaError,
  VaultUnavailableError,
  type NoteVaultAdapter,
  type VaultCapabilities,
  type VaultFileMeta,
  type VaultFileRead,
  type VaultSearchHit,
} from "./types";

const BASE_PATH = "/api/v1/notes";

interface VaultErrorBody {
  error?: {
    code?: string;
    message?: string;
    actualVersion?: string;
  };
}

async function readErrorPayload(res: Response): Promise<{
  message: string;
  actualVersion?: string;
}> {
  try {
    const body = (await res.json()) as VaultErrorBody;
    return {
      message: body?.error?.message || `Vault request failed (${res.status})`,
      actualVersion: body?.error?.actualVersion,
    };
  } catch {
    return { message: `Vault request failed (${res.status})` };
  }
}

async function throwForResponse(res: Response): Promise<never> {
  const { message, actualVersion } = await readErrorPayload(res);
  if (res.status === 412 || res.status === 409) {
    throw new VaultConflictError(message, actualVersion);
  }
  if (res.status === 400) {
    throw new VaultInvalidPathError(message);
  }
  if (res.status === 413) {
    throw new VaultQuotaError(message);
  }
  if (res.status === 401 || res.status === 403) {
    throw new VaultPermissionError(message);
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    throw new VaultUnavailableError(message);
  }
  throw new Error(message);
}

function buildPreconditionHeaders(opts?: {
  expectedVersion?: string;
  ifNoneMatch?: boolean;
}): HeadersInit {
  const headers: Record<string, string> = {};
  if (opts?.ifNoneMatch) {
    headers["If-None-Match"] = "*";
  }
  if (opts?.expectedVersion !== undefined) {
    headers["If-Match"] = `"${opts.expectedVersion}"`;
  }
  return headers;
}

export class RestVaultAdapter implements NoteVaultAdapter {
  readonly capabilities: VaultCapabilities = {
    kind: "rest",
    userOwnedDisk: false,
    cloudSynced: true,
    requiresPermissionReverify: false,
  };

  private readonly fetchImpl: typeof fetch;

  constructor(fetchImpl?: typeof fetch) {
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
  }

  private request(path: string, init: RequestInit = {}): Promise<Response> {
    return this.fetchImpl(`${BASE_PATH}${path}`, {
      ...init,
      credentials: "include",
    });
  }

  async listFiles(): Promise<VaultFileMeta[]> {
    const res = await this.request("");
    if (!res.ok) await throwForResponse(res);
    const body = (await res.json()) as { files: VaultFileMeta[] };
    return body.files;
  }

  async readFile(path: string): Promise<VaultFileRead | null> {
    const normalized = normalizeVaultPath(path);
    const res = await this.request(
      `/file?path=${encodeURIComponent(normalized)}`,
    );
    if (res.status === 404) return null;
    if (!res.ok) await throwForResponse(res);
    return (await res.json()) as VaultFileRead;
  }

  async writeFile(
    path: string,
    content: string,
    opts?: { expectedVersion?: string; ifNoneMatch?: boolean },
  ): Promise<VaultFileMeta> {
    const normalized = normalizeVaultPath(path);
    const res = await this.request(
      `/file?path=${encodeURIComponent(normalized)}`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...buildPreconditionHeaders(opts),
        },
        body: JSON.stringify({ content }),
      },
    );
    if (!res.ok) await throwForResponse(res);
    const body = (await res.json()) as { meta: VaultFileMeta };
    return body.meta;
  }

  async deleteFile(
    path: string,
    opts?: { expectedVersion?: string },
  ): Promise<void> {
    const normalized = normalizeVaultPath(path);
    const res = await this.request(
      `/file?path=${encodeURIComponent(normalized)}`,
      {
        method: "DELETE",
        headers: buildPreconditionHeaders(opts),
      },
    );
    if (res.status === 404) {
      if (opts?.expectedVersion !== undefined) {
        throw new VaultConflictError(`Version mismatch for ${normalized}`);
      }
      return;
    }
    if (!res.ok) await throwForResponse(res);
  }

  async moveFile(
    fromPath: string,
    toPath: string,
    opts?: { expectedVersion?: string },
  ): Promise<VaultFileMeta> {
    const from = normalizeVaultPath(fromPath);
    const to = normalizeVaultPath(toPath);
    const res = await this.request("/move", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...buildPreconditionHeaders(opts),
      },
      body: JSON.stringify({ fromPath: from, toPath: to }),
    });
    if (res.status === 404) {
      throw new VaultConflictError(`Source file does not exist: ${from}`);
    }
    if (!res.ok) await throwForResponse(res);
    const body = (await res.json()) as { meta: VaultFileMeta };
    return body.meta;
  }

  async search(query: string): Promise<VaultSearchHit[]> {
    const res = await this.request(`/search?q=${encodeURIComponent(query)}`);
    if (!res.ok) await throwForResponse(res);
    const body = (await res.json()) as { hits: VaultSearchHit[] };
    return body.hits;
  }
}
