import path from "node:path";
import { Hono } from "hono";
import {
  apiError,
  handleVaultRouteError,
  parseVaultIfMatchHeader,
  readJsonBody,
  type RouteDeps,
} from "./shared";
import {
  assertValidAssetFilename,
  createVaultFsStore,
  isRasterExtension,
  MAX_ASSET_BYTES,
  MAX_NOTE_BYTES,
  RASTER_CONTENT_TYPES,
  VaultAssetMismatchError,
  VaultPayloadTooLargeError,
} from "../vault/fs-store";

const ASSET_CSP = "default-src 'none'; sandbox";

function applyAssetSecurityHeaders(headers: Headers, ext?: string): void {
  headers.set("Content-Security-Policy", ASSET_CSP);
  headers.set("X-Content-Type-Options", "nosniff");
  if (ext && !isRasterExtension(ext)) {
    headers.set("Content-Disposition", "attachment");
  }
}

async function readStreamWithLimit(
  request: Request,
  maxBytes: number,
): Promise<Buffer> {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new VaultPayloadTooLargeError();
  }
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);

  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new VaultPayloadTooLargeError();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

function isEnoent(err: unknown): boolean {
  return (err as NodeJS.ErrnoException)?.code === "ENOENT";
}

function mapVaultError(
  err: unknown,
  expectedVersion?: string,
): Response | null {
  if (err instanceof VaultPayloadTooLargeError) {
    return apiError(413, "PAYLOAD_TOO_LARGE", err.message);
  }
  if (err instanceof VaultAssetMismatchError) {
    return apiError(400, "INVALID_ASSET", err.message);
  }
  if (isEnoent(err)) {
    return apiError(404, "NOT_FOUND", "Vault file not found");
  }
  return handleVaultRouteError(err, expectedVersion);
}

export function createNoteRoutes(deps: RouteDeps): Hono {
  const { requireUser } = deps;
  const vaultDir = deps.vaultDir ?? path.join(process.cwd(), ".vault");
  const store = createVaultFsStore(vaultDir);
  const router = new Hono();

  router.get("/", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const files = await store.listFiles();
    return c.json({ files });
  });

  router.get("/search", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const q = c.req.query("q") ?? "";
    const hits = await store.search(q);
    return c.json({ hits });
  });

  router.get("/file", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const rawPath = c.req.query("path");
    if (!rawPath) {
      return apiError(400, "BAD_REQUEST", "path query parameter required");
    }
    try {
      const file = await store.readFile(rawPath);
      if (!file) return apiError(404, "NOT_FOUND", "Vault file not found");
      return Response.json(file, {
        status: 200,
        headers: { ETag: `"${file.meta.version}"` },
      });
    } catch (err) {
      const mapped = mapVaultError(err);
      if (mapped) return mapped;
      throw err;
    }
  });

  router.put("/file", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const rawPath = c.req.query("path");
    if (!rawPath) {
      return apiError(400, "BAD_REQUEST", "path query parameter required");
    }
    const ifMatch = parseVaultIfMatchHeader(
      c.req.header("if-match"),
      c.req.header("if-none-match"),
    );
    if (ifMatch instanceof Response) return ifMatch;

    const body = (await readJsonBody(c.req.raw, MAX_NOTE_BYTES)) as {
      content?: unknown;
    };
    if (typeof body?.content !== "string") {
      return apiError(400, "BAD_REQUEST", "content string required");
    }

    try {
      const { meta, created } = await store.writeFile(rawPath, body.content, {
        expectedVersion: ifMatch?.expectedVersion,
        ifNoneMatch: ifMatch?.ifNoneMatch,
      });
      return Response.json(
        { meta },
        {
          status: created ? 201 : 200,
          headers: { ETag: `"${meta.version}"` },
        },
      );
    } catch (err) {
      const mapped = mapVaultError(err, ifMatch?.expectedVersion);
      if (mapped) return mapped;
      throw err;
    }
  });

  router.delete("/file", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const rawPath = c.req.query("path");
    if (!rawPath) {
      return apiError(400, "BAD_REQUEST", "path query parameter required");
    }
    const ifMatch = parseVaultIfMatchHeader(c.req.header("if-match"));
    if (ifMatch instanceof Response) return ifMatch;

    try {
      const deleted = await store.deleteFile(rawPath, {
        expectedVersion: ifMatch?.expectedVersion,
      });
      if (!deleted) return apiError(404, "NOT_FOUND", "Vault file not found");
      return new Response(null, { status: 204 });
    } catch (err) {
      const mapped = mapVaultError(err, ifMatch?.expectedVersion);
      if (mapped) return mapped;
      throw err;
    }
  });

  router.post("/move", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const ifMatch = parseVaultIfMatchHeader(c.req.header("if-match"));
    if (ifMatch instanceof Response) return ifMatch;

    const body = (await readJsonBody(c.req.raw)) as {
      fromPath?: unknown;
      toPath?: unknown;
    };
    if (
      typeof body?.fromPath !== "string" ||
      typeof body?.toPath !== "string"
    ) {
      return apiError(400, "BAD_REQUEST", "fromPath and toPath required");
    }

    try {
      const meta = await store.moveFile(body.fromPath, body.toPath, {
        expectedVersion: ifMatch?.expectedVersion,
      });
      return Response.json(
        { meta },
        { status: 200, headers: { ETag: `"${meta.version}"` } },
      );
    } catch (err) {
      const mapped = mapVaultError(err, ifMatch?.expectedVersion);
      if (mapped) return mapped;
      throw err;
    }
  });

  router.get("/assets/:filename", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) {
      applyAssetSecurityHeaders(auth.headers);
      return auth;
    }
    const filename = c.req.param("filename");
    try {
      assertValidAssetFilename(filename);
      const asset = await store.readAsset(filename);
      if (!asset) {
        const res = apiError(404, "NOT_FOUND", "Asset not found");
        applyAssetSecurityHeaders(res.headers);
        return res;
      }
      const headers = new Headers({
        "Content-Type":
          RASTER_CONTENT_TYPES[asset.ext] ?? "application/octet-stream",
        ETag: `"${asset.meta.version}"`,
        "Cache-Control": "private, max-age=31536000, immutable",
      });
      applyAssetSecurityHeaders(headers, asset.ext);
      return new Response(new Uint8Array(asset.data), { status: 200, headers });
    } catch (err) {
      const res =
        mapVaultError(err) ??
        apiError(500, "INTERNAL_ERROR", "Internal server error");
      applyAssetSecurityHeaders(res.headers);
      return res;
    }
  });

  router.put("/assets/:filename", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) {
      applyAssetSecurityHeaders(auth.headers);
      return auth;
    }
    const filename = c.req.param("filename");
    try {
      assertValidAssetFilename(filename);
      const data = await readStreamWithLimit(c.req.raw, MAX_ASSET_BYTES);
      const { meta, created } = await store.writeAsset(filename, data);
      const headers = new Headers({ ETag: `"${meta.version}"` });
      applyAssetSecurityHeaders(headers);
      return Response.json({ meta }, { status: created ? 201 : 200, headers });
    } catch (err) {
      const res =
        mapVaultError(err) ??
        apiError(500, "INTERNAL_ERROR", "Internal server error");
      applyAssetSecurityHeaders(res.headers);
      return res;
    }
  });

  router.delete("/assets/:filename", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) {
      applyAssetSecurityHeaders(auth.headers);
      return auth;
    }
    const filename = c.req.param("filename");
    try {
      assertValidAssetFilename(filename);
      const deleted = await store.deleteAsset(filename);
      if (!deleted) {
        const res = apiError(404, "NOT_FOUND", "Asset not found");
        applyAssetSecurityHeaders(res.headers);
        return res;
      }
      const headers = new Headers();
      applyAssetSecurityHeaders(headers);
      return new Response(null, { status: 204, headers });
    } catch (err) {
      const res =
        mapVaultError(err) ??
        apiError(500, "INTERNAL_ERROR", "Internal server error");
      applyAssetSecurityHeaders(res.headers);
      return res;
    }
  });

  return router;
}
