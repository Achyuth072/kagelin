import { Hono } from "hono";
import {
  handleCalDavConnect,
  handleCalDavDisconnect,
  handleCalDavProxy,
  handleCalDavUpdateCredentials,
  type CalDavHandlerDeps,
} from "@/lib/api/handlers/caldav";
import type { RouteDeps } from "./shared";

function isPrivateIpOptIn(): boolean {
  const caldavFlag = process.env.KAGELIN_CALDAV_ALLOW_PRIVATE_IPS;
  if (caldavFlag !== undefined) {
    return caldavFlag === "true";
  }
  return process.env.KAGELIN_WEBDAV_ALLOW_PRIVATE_IPS === "true";
}

function buildHandlerDeps(deps: RouteDeps, userId: string): CalDavHandlerDeps {
  return {
    userId,
    store: deps.caldavCredentialsRepo,
    encKeyHex: deps.secrets.credentialEncKey,
    allowPrivateIps: isPrivateIpOptIn(),
  };
}

export function createCalDavRoutes(deps: RouteDeps): Hono {
  const router = new Hono();

  router.post("/connect", async (c) => {
    const auth = deps.requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return handleCalDavConnect(c.req.raw, buildHandlerDeps(deps, auth.userId));
  });

  router.patch("/connections/:id/credentials", async (c) => {
    const auth = deps.requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return handleCalDavUpdateCredentials(
      c.req.raw,
      c.req.param("id"),
      buildHandlerDeps(deps, auth.userId),
    );
  });

  router.delete("/connections/:id", async (c) => {
    const auth = deps.requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return handleCalDavDisconnect(
      c.req.param("id"),
      buildHandlerDeps(deps, auth.userId),
    );
  });

  router.all("/proxy/:connectionId/*", async (c) => {
    const auth = deps.requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const connectionId = c.req.param("connectionId");
    const reqUrl = new URL(c.req.raw.url);
    const prefix = `/api/v1/caldav/proxy/${connectionId}/`;
    const rest = reqUrl.pathname.startsWith(prefix)
      ? reqUrl.pathname.slice(prefix.length)
      : "";
    const pathSegments = rest.split("/").filter((seg) => seg.length > 0);
    return handleCalDavProxy(
      c.req.raw,
      connectionId,
      pathSegments,
      buildHandlerDeps(deps, auth.userId),
    );
  });

  return router;
}
