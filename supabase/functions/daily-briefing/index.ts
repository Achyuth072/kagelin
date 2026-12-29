import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  composeBriefing,
  type BriefingInput,
} from "../_shared/compose-briefing.ts";
import { describeError, toErrorMessage } from "../_shared/errors.ts";
import { requireServiceRole } from "../_shared/auth.ts";

serve(async (req: Request) => {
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

    const { data: morningUsers, error: morningError } = await supabaseAdmin.rpc(
      "get_users_for_morning_briefing",
    );
    const { data: eveningUsers, error: eveningError } = await supabaseAdmin.rpc(
      "get_users_for_evening_plan",
    );

    const results = { morning_scheduled: 0, evening_scheduled: 0 };
    const failures: unknown[] = [];

    if (morningError) {
      console.error("Morning Briefing RPC error:", morningError);
      failures.push(morningError);
    }
    if (eveningError) {
      console.error("Evening Plan RPC error:", eveningError);
      failures.push(eveningError);
    }

    const schedule = async (
      kind: "morning" | "evening",
      users: Array<{ id: string }> | null,
      queueType: "briefing" | "evening",
    ) => {
      const queuedRows: Array<{
        user_id: string;
        type: "briefing" | "evening";
        scheduled_at: string;
        payload: unknown;
      }> = [];

      for (const user of users ?? []) {
        try {
          const { data: facts, error: factsError } = await supabaseAdmin.rpc(
            "get_briefing_facts",
            { p_user_id: user.id, p_kind: kind },
          );
          if (factsError) {
            failures.push(factsError);
            continue;
          }
          if (!facts) continue;

          const brief = composeBriefing({
            kind,
            counts: facts.counts,
            nextUp: facts.nextUp,
          } as BriefingInput);
          if (!brief) continue;

          queuedRows.push({
            user_id: user.id,
            type: queueType,
            scheduled_at: new Date().toISOString(),
            payload: brief,
          });
        } catch (err) {
          failures.push(err);
        }
      }

      if (queuedRows.length === 0) return;

      const { error: insertError } = await supabaseAdmin
        .from("notification_queue")
        .insert(queuedRows);
      if (insertError) {
        failures.push(insertError);
        return;
      }

      results[`${kind}_scheduled`] += queuedRows.length;
    };

    await schedule("morning", morningUsers, "briefing");
    await schedule("evening", eveningUsers, "evening");

    if (failures.length > 0) {
      throw new Error(
        `daily-briefing encountered ${failures.length} failure(s): ${failures.map(toErrorMessage).join("; ")}`,
      );
    }

    return new Response(JSON.stringify(results), {
      headers: { "Content-Type": "application/json" },
      status: 200,
    });
  } catch (error) {
    console.error("Critical error in daily-briefing:", error);
    return new Response(JSON.stringify({ error: describeError(error) }), {
      headers: { "Content-Type": "application/json" },
      status: 500,
    });
  }
});
