import { Hono } from "hono";
import type webPush from "web-push";
import { handleWebDavProxy } from "@/lib/api/handlers/webdav";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  assertSafePushEndpointResolved,
  SsrfBlockedError,
} from "@/lib/webdav/ssrf-guard";
import {
  snoozeNotification,
  snoozeReminder,
  type SnoozeReminderType,
} from "../db/repositories/notifications";
import {
  createWebPushDispatcher,
  dispatchToSubscriptions,
} from "../push/dispatch";
import {
  toPublicPushTarget,
  type PushTargetKind,
} from "../db/repositories/pushTargets";
import {
  dispatchToExternalTarget,
  validatePushTargetUrl,
} from "../push/externalDispatch";
import { apiError, readJsonBody, type RouteDeps } from "./shared";

const VALID_SNOOZE_TYPES = new Set<SnoozeReminderType>([
  "due_date",
  "do_date",
  "event_reminder",
]);

export function createProfileRoutes(deps: RouteDeps): Hono {
  const {
    db,
    secrets,
    trustProxy,
    pushDispatcher,
    externalPushFetch,
    profileRepo,
    pushTargetsRepo,
    requireUser,
    getRequestClientIp,
  } = deps;
  const router = new Hono();

  router.get("/profile", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: profileRepo.getProfile(auth.userId) });
  });

  router.patch("/profile", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    const updated = profileRepo.updateProfile(auth.userId, body);
    if (!updated) return apiError(404, "NOT_FOUND", "Profile not found");
    return c.json({ data: updated });
  });

  router.post("/profile/backup-profile", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as Record<string, unknown>;
    profileRepo.upsertBackupProfile(auth.userId, body);
    return c.json({ ok: true });
  });

  router.post("/profile/clear", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    profileRepo.clearAccountData(auth.userId);
    return c.json({ ok: true });
  });

  router.get("/push/subscribe", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: profileRepo.listPushSubscriptions(auth.userId) });
  });

  router.post("/push/subscribe", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      subscription?: Record<string, unknown> & { endpoint?: string };
    };
    const endpoint = body.subscription?.endpoint;
    if (!endpoint || typeof endpoint !== "string") {
      return apiError(400, "BAD_REQUEST", "subscription.endpoint required");
    }
    try {
      await assertSafePushEndpointResolved(endpoint);
    } catch (err) {
      if (err instanceof SsrfBlockedError) {
        return apiError(400, "BAD_REQUEST", err.message);
      }
      throw err;
    }
    const stored = profileRepo.upsertPushSubscription(
      auth.userId,
      endpoint,
      body.subscription!,
    );
    return c.json({ data: stored });
  });

  router.delete("/push/subscribe", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const endpoint = c.req.query("endpoint");
    if (!endpoint) {
      return apiError(400, "BAD_REQUEST", "endpoint query param required");
    }
    profileRepo.deletePushSubscription(auth.userId, endpoint);
    return c.json({ ok: true });
  });

  router.post("/push/send", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const limited = await enforceRateLimit("push-send", auth.userId);
    if (limited) return limited;
    const body = (await readJsonBody(c.req.raw)) as {
      endpoint?: string;
      title?: string;
      body?: string;
      data?: Record<string, unknown>;
    };
    const subs = profileRepo.listPushSubscriptions(auth.userId);
    const targets = (
      body.endpoint ? subs.filter((s) => s.endpoint === body.endpoint) : subs
    ).map((s) => ({
      endpoint: s.endpoint,
      subscription: s.subscription as unknown as webPush.PushSubscription,
    }));

    const payload = JSON.stringify({
      title: body.title ?? "Kagelin",
      body: body.body ?? "",
      data: body.data ?? {},
    });

    const dispatcher = pushDispatcher ?? createWebPushDispatcher(secrets);
    const summary = await dispatchToSubscriptions(
      targets,
      payload,
      dispatcher,
      {
        onExpired: (target) => {
          profileRepo.deletePushSubscription(auth.userId, target.endpoint);
        },
      },
    );

    return c.json({
      success: summary.sentCount > 0,
      sentCount: summary.sentCount,
      failedCount: summary.failedCount,
      endpointMatched: body.endpoint ? targets.length > 0 : undefined,
    });
  });

  router.get("/push/target", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    return c.json({ data: pushTargetsRepo.getPublicPushTarget(auth.userId) });
  });

  router.put("/push/target", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      enabled?: unknown;
      kind?: unknown;
      url?: unknown;
      authToken?: unknown;
      clearAuthToken?: unknown;
    };

    if (body.kind !== "ntfy" && body.kind !== "webhook") {
      return apiError(400, "BAD_REQUEST", "kind must be 'ntfy' or 'webhook'");
    }
    if (typeof body.url !== "string") {
      return apiError(400, "BAD_REQUEST", "url is required");
    }

    const validation = await validatePushTargetUrl(body.url);
    if (!validation.ok) {
      return apiError(400, "BAD_REQUEST", validation.error);
    }

    const stored = pushTargetsRepo.upsertPushTarget(auth.userId, {
      enabled: body.enabled !== false,
      kind: body.kind as PushTargetKind,
      url: validation.url,
      authToken: typeof body.authToken === "string" ? body.authToken : null,
      clearAuthToken: body.clearAuthToken === true,
    });

    return c.json({ data: toPublicPushTarget(stored) });
  });

  router.delete("/push/target", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    pushTargetsRepo.deletePushTarget(auth.userId);
    return c.json({ ok: true });
  });

  router.post("/push/target/test", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const limited = await enforceRateLimit("push-send", auth.userId);
    if (limited) return limited;
    const target = pushTargetsRepo.getPushTarget(auth.userId);
    if (!target) {
      return apiError(404, "NOT_FOUND", "No push target configured");
    }

    const result = await dispatchToExternalTarget(
      target,
      {
        event: "test",
        title: "Kagelin Test",
        body: "Test notification from your Self-Hosted Kagelin instance.",
        url: "/",
      },
      { fetchFn: externalPushFetch },
    );

    if (result.ok) {
      pushTargetsRepo.recordPushTargetResult(auth.userId, { ok: true });
    } else {
      pushTargetsRepo.recordPushTargetResult(auth.userId, {
        ok: false,
        error: result.error ?? "Push target delivery failed",
      });
    }

    return c.json(result);
  });

  router.post("/notifications/snooze", async (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const body = (await readJsonBody(c.req.raw)) as {
      type?: string;
      referenceId?: string;
      notificationId?: string;
      minutes?: number;
    };

    if (body.type && body.referenceId) {
      if (!VALID_SNOOZE_TYPES.has(body.type as SnoozeReminderType)) {
        return apiError(400, "BAD_REQUEST", "Invalid reminder type");
      }
      const outcome = snoozeReminder(
        db,
        auth.userId,
        body.type as SnoozeReminderType,
        body.referenceId,
        Number(body.minutes ?? 10),
      );
      if (outcome === "not_found") {
        return apiError(400, "NOT_FOUND", "Reminder not found");
      }
      return c.json({ success: true, ok: true, outcome });
    }

    if (body.notificationId) {
      const ok = snoozeNotification(
        db,
        auth.userId,
        body.notificationId,
        Number(body.minutes ?? 10),
      );
      return c.json({ success: ok, ok });
    }

    return apiError(
      400,
      "BAD_REQUEST",
      "type and referenceId (or notificationId) required",
    );
  });

  router.all("/webdav/*", (c) => {
    const auth = requireUser(c.req.raw);
    if (auth instanceof Response) return auth;
    const reqUrl = new URL(c.req.raw.url);
    const prefix = "/api/v1/webdav/";
    const rest = reqUrl.pathname.startsWith(prefix)
      ? reqUrl.pathname.slice(prefix.length)
      : "";
    const segments = rest ? rest.split("/").filter(Boolean) : [];
    return handleWebDavProxy(c.req.raw, segments, {
      trustProxy,
      clientIp: getRequestClientIp(c),
    });
  });

  return router;
}
