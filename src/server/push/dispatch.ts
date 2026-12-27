import webPush from "web-push";
import { assertSafePushEndpointResolved } from "@/lib/webdav/ssrf-guard";
import type { ServerSecrets } from "../auth/secrets";

export const DEFAULT_PUSH_TIMEOUT_MS = 10_000;
const VAPID_SUBJECT = "mailto:selfhosted@kagelin.local";

export type PushDispatcher = (
  subscription: webPush.PushSubscription,
  payload: string,
  signal: AbortSignal,
) => Promise<{ statusCode: number }>;

export function createWebPushDispatcher(
  secrets: ServerSecrets,
  timeoutMs = DEFAULT_PUSH_TIMEOUT_MS,
): PushDispatcher {
  webPush.setVapidDetails(
    VAPID_SUBJECT,
    secrets.vapidPublicKey,
    secrets.vapidPrivateKey,
  );

  return async (subscription, payload, signal) => {
    const sendPromise = webPush.sendNotification(subscription, payload, {
      timeout: timeoutMs,
    });
    sendPromise.catch(() => {});
    const abortPromise = new Promise<never>((_, reject) => {
      if (signal.aborted) {
        reject(new Error("Push dispatch timed out"));
        return;
      }
      signal.addEventListener(
        "abort",
        () => reject(new Error("Push dispatch timed out")),
        { once: true },
      );
    });
    const res = await Promise.race([sendPromise, abortPromise]);
    return { statusCode: res.statusCode };
  };
}

export interface PushTarget {
  id?: string;
  endpoint: string;
  subscription: webPush.PushSubscription;
}

export interface DispatchSummary {
  sentCount: number;
  failedCount: number;
  lastErrorMessage: string;
}

export async function dispatchToSubscriptions(
  targets: PushTarget[],
  payload: string,
  dispatcher: PushDispatcher,
  options: {
    timeoutMs?: number;
    onExpired: (target: PushTarget) => void;
  },
): Promise<DispatchSummary> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_PUSH_TIMEOUT_MS;
  let sentCount = 0;
  let failedCount = 0;
  let lastErrorMessage = "Push delivery failed";

  for (const target of targets) {
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      await assertSafePushEndpointResolved(target.endpoint);
      await dispatcher(target.subscription, payload, controller.signal);
      sentCount++;
    } catch (err) {
      failedCount++;
      const statusCode =
        typeof err === "object" && err !== null && "statusCode" in err
          ? Number((err as { statusCode: unknown }).statusCode)
          : 0;
      if (statusCode === 404 || statusCode === 410) {
        options.onExpired(target);
      }
      lastErrorMessage =
        err instanceof Error ? err.message.slice(0, 200) : "Push error";
    } finally {
      clearTimeout(timerId);
    }
  }

  return { sentCount, failedCount, lastErrorMessage };
}
