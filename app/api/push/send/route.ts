import { requireUser } from "@/lib/api/require-user";
import { webpush } from "@/lib/push";
import { assertSafePushEndpointResolved } from "@/lib/webdav/ssrf-guard";
import { NextResponse } from "next/server";
import { enforceRateLimit } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    const { user, supabase, error: authError } = await requireUser();
    if (authError) return authError;

    // H-5 / N-3: authenticated route — rate limit per user.
    const limited = await enforceRateLimit("push-send", user.id);
    if (limited) return limited;

    if (!process.env.VAPID_PRIVATE_KEY || !process.env.VAPID_SUBJECT) {
      throw new Error("VAPID configuration missing");
    }

    const { endpoint, title, body, data } = await request.json();

    // eslint-disable-next-line local/no-unbounded-supabase-select -- one row per device for this user
    let subscriptionsQuery = supabase
      .from("push_subscriptions")
      .select("id, subscription")
      .eq("user_id", user.id);

    if (endpoint) {
      subscriptionsQuery = subscriptionsQuery.eq("endpoint", endpoint);
    }

    const { data: subscriptions, error: subError } = await subscriptionsQuery;

    if (subError || !subscriptions || subscriptions.length === 0) {
      return NextResponse.json(
        {
          error: endpoint
            ? "Requested subscription not found"
            : "User not subscribed or subscription not found",
        },
        { status: 404 },
      );
    }

    const payload = JSON.stringify({
      title: title || "Kagelin",
      body: body || "New notification",
      data: data || {},
    });

    let sentCount = 0;
    let failedCount = 0;
    let failedStatusCode: number | null = null;

    for (const sub of subscriptions) {
      try {
        const subObj = sub.subscription as
          (webpush.PushSubscription & { endpoint?: unknown }) | null;
        if (!subObj || typeof subObj.endpoint !== "string") {
          failedCount++;
          continue;
        }
        await assertSafePushEndpointResolved(subObj.endpoint);
        await webpush.sendNotification(
          subObj as unknown as webpush.PushSubscription,
          payload,
          {
            TTL: 60,
            urgency: "high",
          },
        );
        sentCount++;
      } catch (error: unknown) {
        failedCount++;
        console.error("[Push Send] Web Push Error:", error);

        const pushError = error as { statusCode?: number };
        if (
          pushError.statusCode === 410 ||
          pushError.statusCode === 404 ||
          failedStatusCode === null
        ) {
          failedStatusCode = pushError.statusCode ?? 500;
        }

        if (pushError.statusCode === 410 || pushError.statusCode === 404) {
          const { error: deleteError } = await supabase
            .from("push_subscriptions")
            .delete()
            .eq("id", sub.id);

          if (deleteError) {
            console.error("Error deleting expired subscription:", deleteError);
          }
        }
      }
    }

    if (sentCount === 0) {
      const status =
        failedStatusCode === 404 || failedStatusCode === 410
          ? failedStatusCode
          : failedCount > 0
            ? 500
            : 404;

      return NextResponse.json(
        {
          error:
            status === 404 || status === 410
              ? "Subscription expired or not found. Re-enable notifications on this device."
              : "Failed to send push notification",
        },
        { status },
      );
    }

    return NextResponse.json({
      success: true,
      sentCount,
      failedCount,
      endpointMatched: Boolean(endpoint),
    });
  } catch (error: unknown) {
    console.error("Internal Server Error:", error);

    let message = "Internal Server Error";
    if (
      error instanceof Error &&
      error.message === "VAPID configuration missing"
    ) {
      message = error.message;
    }

    return NextResponse.json({ error: message }, { status: 500 });
  }
}
