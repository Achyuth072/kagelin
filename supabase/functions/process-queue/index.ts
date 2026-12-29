import { createClient } from "@supabase/supabase-js";
import webpush from "npm:web-push@3.6.7";
import {
  buildSendOptions,
  isExpired,
  isGoneStatus,
  mapWithConcurrency,
  pushStatusCode,
  resolveFailure,
  resolveTransientFailure,
  type FailureResolution,
  type NotificationType,
} from "../_shared/push-delivery.ts";
import { describeError } from "../_shared/errors.ts";
import { isAllowedPushEndpoint, requireServiceRole } from "../_shared/auth.ts";

interface QueueRow {
  id: string;
  user_id: string;
  type: NotificationType;
  reference_id: string | null;
  retry_count: number;
  scheduled_at: string;
  payload: {
    title?: string;
    body?: string;
    encrypted?: { template: string; ciphertext: string };
    encryptedTitle?: { template: string; ciphertext: string };
    data?: Record<string, unknown>;
  } | null;
}

interface Subscription {
  id: string;
  user_id: string;
  subscription: unknown;
}

Deno.serve(async (req: Request) => {
  try {
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const unauthorized = requireServiceRole(
      req,
      serviceRoleKey,
      Deno.env.get("SUPABASE_SECRET_KEYS"),
    );
    if (unauthorized) return unauthorized;

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      serviceRoleKey,
    );

    const publicVapidKey = Deno.env.get("VAPID_PUBLIC_KEY");
    const privateVapidKey = Deno.env.get("VAPID_PRIVATE_KEY");
    const vapidSubject = Deno.env.get("VAPID_SUBJECT");

    if (!publicVapidKey || !privateVapidKey || !vapidSubject) {
      throw new Error("VAPID configuration missing in environment variables");
    }

    webpush.setVapidDetails(vapidSubject, publicVapidKey, privateVapidKey);

    const results = {
      sent: 0,
      failed: 0,
      retried: 0,
      skipped: 0,
      expired: 0,
      polls: 0,
    };
    const startTime = Date.now();
    // Leave 12s headroom under pg_net's 60s timeout so in-flight batches finish cleanly.
    const MAX_RUNTIME = 48000;
    const POLL_INTERVAL = 1500;
    const BATCH_CONCURRENCY = 8;
    const SUBSCRIPTION_CONCURRENCY = 5;

    const queue = supabaseAdmin.from("notification_queue");

    const markFailed = async (id: string, message: string) => {
      const { error } = await queue
        .update({ status: "failed", error_message: message })
        .eq("id", id);
      if (error) {
        console.error(`Failed to mark notification ${id} failed:`, error);
      }
    };

    const settle = async (
      id: string,
      resolution: FailureResolution,
      failMessage?: string,
    ) => {
      if (resolution.action === "retry") {
        const { error } = await queue
          .update({
            status: "pending",
            retry_count: resolution.retryCount,
            next_attempt_at: resolution.nextAttemptAt,
            claimed_at: null,
          })
          .eq("id", id);
        if (error) {
          console.error(
            `Failed to schedule retry for notification ${id}:`,
            error,
          );
          return;
        }
        results.retried++;
        return;
      }
      await markFailed(id, failMessage ?? resolution.errorMessage);
      results.failed++;
    };

    while (Date.now() - startTime < MAX_RUNTIME) {
      results.polls++;

      // Atomic claim so concurrent runs take disjoint batches.
      const { data: claimed, error: queueError } = await supabaseAdmin.rpc(
        "claim_due_notifications",
        { p_limit: 50 },
      );

      if (queueError) throw queueError;
      const batch = (claimed ?? []) as QueueRow[];

      // Exit early when nothing is pending within this cron minute and no processing rows need reclaim.
      if (batch.length === 0) {
        const { data: hasUpcoming, error: upcomingError } =
          await supabaseAdmin.rpc("has_upcoming_notifications", {
            p_window_seconds: 60,
          });
        if (!upcomingError && hasUpcoming === false) {
          break;
        }
      }

      // One lookup for the whole batch instead of one per row.
      const subsByUser = new Map<string, Subscription[]>();
      let batchSubsFailed = false;
      if (batch.length > 0) {
        // eslint-disable-next-line local/no-unbounded-supabase-select -- at most 50 claimed users x their devices
        const { data: subs, error: subsError } = await supabaseAdmin
          .from("push_subscriptions")
          .select("id, user_id, subscription")
          .in("user_id", [...new Set(batch.map((row) => row.user_id))]);

        if (subsError) {
          console.error(
            "Failed to load push_subscriptions for batch:",
            subsError,
          );
          const errMessage = describeError(subsError);
          await mapWithConcurrency(batch, BATCH_CONCURRENCY, (item) =>
            settle(
              item.id,
              resolveTransientFailure(item.retry_count),
              errMessage,
            ),
          );
          batchSubsFailed = true;
        } else {
          for (const sub of (subs ?? []) as Subscription[]) {
            const existing = subsByUser.get(sub.user_id);
            if (existing) existing.push(sub);
            else subsByUser.set(sub.user_id, [sub]);
          }
        }
      }

      if (!batchSubsFailed) {
        await mapWithConcurrency(batch, BATCH_CONCURRENCY, async (item) => {
          try {
            if (isExpired(item.type, item.scheduled_at)) {
              await markFailed(item.id, "expired before delivery");
              results.expired++;
              return;
            }

            const subscriptions = subsByUser.get(item.user_id) ?? [];
            if (subscriptions.length === 0) {
              await markFailed(item.id, "User subscription not found");
              results.skipped++;
              return;
            }

            const sendOptions = buildSendOptions(item.type, item.reference_id);
            const payload = JSON.stringify({
              title: item.payload?.title || "Kagelin",
              body: item.payload?.body || "Notification",
              encrypted: item.payload?.encrypted,
              encryptedTitle: item.payload?.encryptedTitle,
              data: item.payload?.data || {},
              // Reuse the Topic: what collapses in transit collapses in the tray.
              tag: sendOptions.topic,
            });

            const outcomes = await mapWithConcurrency(
              subscriptions,
              SUBSCRIPTION_CONCURRENCY,
              async (sub) => {
                if (!isAllowedPushEndpoint(sub.subscription)) {
                  return {
                    ok: false as const,
                    id: sub.id,
                    statusCode: 400,
                  };
                }
                try {
                  await webpush.sendNotification(
                    sub.subscription,
                    payload,
                    sendOptions,
                  );
                  return { ok: true as const };
                } catch (error) {
                  console.error(
                    `Error sending notification ${item.id} to subscription ${sub.id}:`,
                    error,
                  );
                  return {
                    ok: false as const,
                    id: sub.id,
                    statusCode: pushStatusCode(error),
                  };
                }
              },
            );

            const failures = outcomes.filter((o) => !o.ok);
            const goneIds = failures
              .filter((f) => isGoneStatus(f.statusCode))
              .map((f) => f.id);

            if (goneIds.length > 0) {
              const { error: deleteError } = await supabaseAdmin
                .from("push_subscriptions")
                .delete()
                .in("id", goneIds);
              if (deleteError) {
                console.error(
                  `Failed to prune gone push_subscriptions for ${item.id}:`,
                  deleteError,
                );
              }
            }

            if (outcomes.length > failures.length) {
              const { error: sentError } = await queue
                .update({ status: "sent", sent_at: new Date().toISOString() })
                .eq("id", item.id);
              if (sentError) {
                console.error(
                  `Failed to mark notification ${item.id} sent:`,
                  sentError,
                );
                return;
              }
              results.sent++;
              return;
            }

            await settle(
              item.id,
              resolveFailure(
                item.retry_count,
                failures.map((f) => f.statusCode),
              ),
            );
          } catch (error) {
            console.error(`Error sending notification ${item.id}:`, error);

            await settle(
              item.id,
              resolveTransientFailure(item.retry_count),
              describeError(error),
            );
          }
        });
      }

      const timeElapsed = Date.now() - startTime;
      if (timeElapsed + POLL_INTERVAL < MAX_RUNTIME) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL));
      } else {
        break;
      }
    }

    return new Response(JSON.stringify(results), {
      headers: { "Content-Type": "application/json" },
      status: 200,
    });
  } catch (error) {
    console.error("Critical error in process-queue:", error);
    return new Response(JSON.stringify({ error: describeError(error) }), {
      headers: { "Content-Type": "application/json" },
      status: 500,
    });
  }
});
