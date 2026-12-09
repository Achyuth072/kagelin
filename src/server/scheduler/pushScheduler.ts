import type { DatabaseSync } from "node:sqlite";
import webPush from "web-push";
import type { ServerSecrets } from "../auth/secrets";

const TICK_INTERVAL_MS = 60_000;
const BATCH_SIZE = 25;
const DISPATCH_TIMEOUT_MS = 10_000;
const MAX_RETRIES = 3;
const TERMINAL_RETENTION_DAYS = 7;

export type PushDispatcher = (
  subscription: webPush.PushSubscription,
  payload: string,
  signal: AbortSignal,
) => Promise<{ statusCode: number }>;

export interface PushScheduler {
  tick: () => Promise<void>;
  start: () => void;
  stop: () => void;
  getLastTickAt: () => string | null;
}

interface DueQueueRow {
  id: string;
  user_id: string;
  type: string;
  payload: string;
  retry_count: number;
}

interface SubRow {
  id: string;
  endpoint: string;
  subscription: string;
}

function defaultSendPush(secrets: ServerSecrets): PushDispatcher {
  webPush.setVapidDetails(
    "mailto:selfhosted@kagelin.local",
    secrets.vapidPublicKey,
    secrets.vapidPrivateKey,
  );

  return async (subscription, payload, signal) => {
    const sendPromise = webPush.sendNotification(subscription, payload, {
      timeout: DISPATCH_TIMEOUT_MS,
    });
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

export function createPushScheduler(
  db: DatabaseSync,
  secrets: ServerSecrets,
  options?: {
    dispatcher?: PushDispatcher;
    intervalMs?: number;
    dispatchTimeoutMs?: number;
  },
): PushScheduler {
  const dispatch = options?.dispatcher ?? defaultSendPush(secrets);
  const intervalMs = options?.intervalMs ?? TICK_INTERVAL_MS;
  const timeoutMs = options?.dispatchTimeoutMs ?? DISPATCH_TIMEOUT_MS;

  let running = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let lastTickAt: string | null = null;

  const tick = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      const hasSubs = db
        .prepare("SELECT 1 FROM push_subscriptions LIMIT 1")
        .get();
      if (!hasSubs) {
        return;
      }

      lastTickAt = new Date().toISOString();
      const nowIso = lastTickAt;

      let dueRows: DueQueueRow[] = [];
      db.exec("BEGIN IMMEDIATE");
      try {
        dueRows = db
          .prepare(
            `SELECT id, user_id, type, payload, retry_count
             FROM notification_queue
             WHERE status = 'pending' AND COALESCE(next_attempt_at, scheduled_at) <= ?
             ORDER BY COALESCE(next_attempt_at, scheduled_at) ASC
             LIMIT ?`,
          )
          .all(nowIso, BATCH_SIZE) as unknown as DueQueueRow[];

        if (dueRows.length > 0) {
          const ids = dueRows.map((r) => r.id);
          const ph = ids.map(() => "?").join(", ");
          db.prepare(
            `UPDATE notification_queue
             SET status = 'processing', claimed_at = ?
             WHERE id IN (${ph})`,
          ).run(nowIso, ...ids);
        }
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }

      for (const row of dueRows) {
        const subs = db
          .prepare(
            "SELECT id, endpoint, subscription FROM push_subscriptions WHERE user_id = ?",
          )
          .all(row.user_id) as unknown as SubRow[];

        if (subs.length === 0) {
          db.prepare(
            "UPDATE notification_queue SET status = 'cancelled' WHERE id = ?",
          ).run(row.id);
          continue;
        }

        let anySuccess = false;
        let lastErrorMessage = "Push delivery failed";

        for (const sub of subs) {
          const controller = new AbortController();
          const timerId = setTimeout(() => controller.abort(), timeoutMs);
          try {
            const parsedSub = JSON.parse(
              sub.subscription,
            ) as webPush.PushSubscription;
            await dispatch(parsedSub, row.payload, controller.signal);
            anySuccess = true;
          } catch (err) {
            const statusCode =
              typeof err === "object" && err !== null && "statusCode" in err
                ? Number((err as { statusCode: unknown }).statusCode)
                : 0;
            if (statusCode === 404 || statusCode === 410) {
              db.prepare("DELETE FROM push_subscriptions WHERE id = ?").run(
                sub.id,
              );
            }
            lastErrorMessage =
              err instanceof Error ? err.message.slice(0, 200) : "Push error";
          } finally {
            clearTimeout(timerId);
          }
        }

        if (anySuccess) {
          db.prepare(
            "UPDATE notification_queue SET status = 'sent', sent_at = ? WHERE id = ?",
          ).run(new Date().toISOString(), row.id);
        } else {
          const nextRetry = row.retry_count + 1;
          if (nextRetry >= MAX_RETRIES) {
            db.prepare(
              `UPDATE notification_queue
               SET status = 'failed', retry_count = ?, error_message = ?
               WHERE id = ?`,
            ).run(nextRetry, lastErrorMessage, row.id);
          } else {
            const nextAttempt = new Date(
              Date.now() + nextRetry * 60_000,
            ).toISOString();
            db.prepare(
              `UPDATE notification_queue
               SET status = 'pending', retry_count = ?, next_attempt_at = ?, error_message = ?
               WHERE id = ?`,
            ).run(nextRetry, nextAttempt, lastErrorMessage, row.id);
          }
        }
      }

      const cutoff = new Date(
        Date.now() - TERMINAL_RETENTION_DAYS * 24 * 60 * 60 * 1000,
      ).toISOString();
      db.prepare(
        `DELETE FROM notification_queue
         WHERE status IN ('sent', 'failed', 'cancelled') AND created_at < ?`,
      ).run(cutoff);
    } finally {
      running = false;
    }
  };

  return {
    tick,
    start() {
      if (timer) return;
      timer = setInterval(() => {
        void tick();
      }, intervalMs);
      timer.unref();
    },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    getLastTickAt() {
      return lastTickAt;
    },
  };
}
