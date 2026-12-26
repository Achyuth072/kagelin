import type { DatabaseSync } from "node:sqlite";
import type webPush from "web-push";
import { DEFAULT_USER_SETTINGS, type UserSettings } from "@/lib/types/profile";
import type { ServerSecrets } from "../auth/secrets";
import { newId, parseJson, withImmediateTx } from "../db/repositories/shared";
import { createPushTargetsRepo } from "../db/repositories/pushTargets";
import {
  createWebPushDispatcher,
  DEFAULT_PUSH_TIMEOUT_MS,
  dispatchToSubscriptions,
  type PushDispatcher,
} from "../push/dispatch";
import {
  dispatchToExternalTarget,
  type ExternalPushFetch,
} from "../push/externalDispatch";

export type { PushDispatcher };

const TICK_INTERVAL_MS = 60_000;
const BATCH_SIZE = 25;
const MAX_RETRIES = 3;
const TERMINAL_RETENTION_DAYS = 7;
const HABIT_REMINDER_WINDOW_MINUTES = 10;
const HABIT_REMINDER_DEDUPE_HOURS = 20;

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

interface ProfileRow {
  id: string;
  timezone: string | null;
  settings: string | null;
}

interface HabitReminderRow {
  id: string;
  user_id: string;
  name: string;
  question: string | null;
  habit_type: string;
  reminder_time: string;
  reminder_days: number;
  frequency_count: number | null;
  frequency_days: number | null;
  frequency_period: string | null;
  target_type: string | null;
  target_value: number | null;
  timezone: string | null;
  settings: string | null;
}

interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateStr: string;
  dayOfWeek: number;
}

const REMINDER_TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatYmd(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function shiftDateYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return formatYmd(
    utc.getUTCFullYear(),
    utc.getUTCMonth() + 1,
    utc.getUTCDate(),
  );
}

function dayOfWeekFromYmd(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function getLocalParts(
  date: Date,
  timeZone: string,
): LocalDateTimeParts | null {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    const parts = formatter.formatToParts(date);
    const num = (type: string) =>
      Number(parts.find((p) => p.type === type)?.value ?? 0);
    const year = num("year");
    const month = num("month");
    const day = num("day");
    const hour = num("hour") % 24;
    const minute = num("minute");
    const second = num("second");
    const dateStr = formatYmd(year, month, day);
    return {
      year,
      month,
      day,
      hour,
      minute,
      second,
      dateStr,
      dayOfWeek: dayOfWeekFromYmd(dateStr),
    };
  } catch {
    return null;
  }
}

/**
 * Resolves local midnight (`YYYY-MM-DD 00:00:00`) in `timeZone` to a UTC Date.
 */
function localMidnightToUtc(ymd: string, timeZone: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  const utcGuess = Date.UTC(y, m - 1, d, 0, 0, 0);
  const partsAtGuess = getLocalParts(new Date(utcGuess), timeZone);
  if (!partsAtGuess) return new Date(utcGuess);
  const localAsUtc = Date.UTC(
    partsAtGuess.year,
    partsAtGuess.month - 1,
    partsAtGuess.day,
    partsAtGuess.hour,
    partsAtGuess.minute,
    partsAtGuess.second,
  );
  const offsetMs = localAsUtc - utcGuess;
  return new Date(utcGuess - offsetMs);
}

function habitWindowUnsatisfied(
  db: DatabaseSync,
  habit: {
    id: string;
    habit_type: string;
    frequency_count: number | null;
    frequency_days: number | null;
    frequency_period: string | null;
    target_type: string | null;
    target_value: number | null;
  },
  dateYmd: string,
): boolean {
  const windowDays =
    habit.frequency_days ??
    (habit.frequency_period === "week"
      ? 7
      : habit.frequency_period === "month"
        ? 30
        : 1);
  const startDate = shiftDateYmd(dateYmd, -(windowDays - 1));
  const entries = db
    .prepare(
      `SELECT value FROM habit_entries
       WHERE habit_id = ? AND date >= ? AND date <= ? AND value >= 0`,
    )
    .all(habit.id, startDate, dateYmd) as Array<{ value: number }>;

  let satisfiedCount = 0;
  for (const { value } of entries) {
    let ok = false;
    if (habit.habit_type === "measurable") {
      if (habit.target_value !== null && habit.target_value > 0) {
        if (habit.target_type === "at_least") ok = value >= habit.target_value;
        else if (habit.target_type === "at_most")
          ok = value <= habit.target_value;
        else ok = value >= 1;
      } else if (
        habit.target_value !== null &&
        habit.target_type === "at_most"
      ) {
        ok = value <= 0;
      } else {
        ok = value >= 1;
      }
    } else {
      ok = value === 1;
    }
    if (ok) satisfiedCount++;
  }

  return satisfiedCount < (habit.frequency_count ?? 1);
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function composeSelfHostedBriefing(
  kind: "morning" | "evening",
  counts: Record<string, number>,
  nextUp: {
    title: string;
    time?: string | null;
    taskId?: string;
    eventId?: string;
  } | null,
): {
  title: string;
  body: string;
  data: { url: string; taskId?: string; eventId?: string };
} | null {
  let body: string | null = null;
  if (kind === "morning") {
    const parts = [
      counts.tasksToday > 0 && plural(counts.tasksToday, "task", "tasks"),
      counts.overdue > 0 && `${counts.overdue} overdue`,
      counts.dueToday > 0 && `${counts.dueToday} due today`,
      counts.eventsToday > 0 && plural(counts.eventsToday, "event", "events"),
      counts.habitsPending > 0 &&
        `${plural(counts.habitsPending, "habit", "habits")} pending`,
    ].filter((p): p is string => Boolean(p));
    body = parts.length > 0 ? `You have ${parts.join(", ")}.` : null;
  } else {
    const finished = [
      counts.tasksFinished > 0 && plural(counts.tasksFinished, "task", "tasks"),
      counts.habitsFinished > 0 &&
        plural(counts.habitsFinished, "habit", "habits"),
    ].filter((p): p is string => Boolean(p));
    const tomorrow = [
      counts.tasksTomorrow > 0 && plural(counts.tasksTomorrow, "task", "tasks"),
      counts.eventsTomorrow > 0 &&
        plural(counts.eventsTomorrow, "event", "events"),
    ].filter((p): p is string => Boolean(p));
    const sentences = [
      finished.length > 0 && `Finished today: ${finished.join(", ")}.`,
      tomorrow.length > 0 && `Tomorrow: ${tomorrow.join(", ")}.`,
    ].filter((s): s is string => Boolean(s));
    body = sentences.length > 0 ? sentences.join(" ") : null;
  }

  if (!body) return null;

  const data: { url: string; taskId?: string; eventId?: string } = {
    url: "/",
  };
  let finalBody = body;
  if (nextUp?.title) {
    const timePrefix = nextUp.time ? `${nextUp.time} ` : "";
    finalBody = `${body} Next: ${timePrefix}${nextUp.title}`;
    if (nextUp.taskId) data.taskId = nextUp.taskId;
    if (nextUp.eventId) data.eventId = nextUp.eventId;
  }

  return {
    title: kind === "morning" ? "Morning Briefing" : "Evening Plan",
    body: finalBody,
    data,
  };
}

export function enqueueDailyBriefings(db: DatabaseSync, now: Date): number {
  const profiles = db
    .prepare("SELECT id, timezone, settings FROM profiles")
    .all() as unknown as ProfileRow[];

  const nowIso = now.toISOString();
  let enqueued = 0;

  for (const profile of profiles) {
    const tz = profile.timezone || "UTC";
    const local = getLocalParts(now, tz);
    if (!local) continue;

    const parsedSettings = parseJson<UserSettings>(
      profile.settings,
      DEFAULT_USER_SETTINGS,
    );
    const notifSettings = {
      ...DEFAULT_USER_SETTINGS.notifications!,
      ...(parsedSettings.notifications ?? {}),
    };

    const kinds: Array<{
      kind: "morning" | "evening";
      queueType: "briefing" | "evening";
      enabled: boolean;
      inWindow: boolean;
    }> = [
      {
        kind: "morning",
        queueType: "briefing",
        enabled: notifSettings.morning_briefing !== false,
        inWindow: local.hour === 8,
      },
      {
        kind: "evening",
        queueType: "evening",
        enabled: notifSettings.evening_plan !== false,
        inWindow: local.hour === 18,
      },
    ];

    for (const { kind, queueType, enabled, inWindow } of kinds) {
      if (!enabled || !inWindow) continue;

      const metaKey = `briefing_sent:${profile.id}:${kind}:${local.dateStr}`;
      const alreadySent = db
        .prepare("SELECT 1 FROM system_meta WHERE key = ?")
        .get(metaKey);
      if (alreadySent) continue;

      const todayStart = localMidnightToUtc(local.dateStr, tz).toISOString();
      const tomorrowYmd = shiftDateYmd(local.dateStr, 1);
      const todayEnd = localMidnightToUtc(tomorrowYmd, tz).toISOString();
      const dayAfterTomorrowYmd = shiftDateYmd(local.dateStr, 2);
      const tomorrowEnd = localMidnightToUtc(
        dayAfterTomorrowYmd,
        tz,
      ).toISOString();

      const targetStart = kind === "morning" ? todayStart : todayEnd;
      const targetEnd = kind === "morning" ? todayEnd : tomorrowEnd;

      let counts: Record<string, number>;
      if (kind === "morning") {
        const taskCounts = db
          .prepare(
            `SELECT
               SUM(CASE WHEN do_date >= ? AND do_date < ? THEN 1 ELSE 0 END) AS tasks_today,
               SUM(CASE WHEN COALESCE(do_date, due_date) < ? THEN 1 ELSE 0 END) AS overdue,
               SUM(CASE WHEN due_date >= ? AND due_date < ? THEN 1 ELSE 0 END) AS due_today
             FROM tasks
             WHERE user_id = ? AND is_completed = 0`,
          )
          .get(
            todayStart,
            todayEnd,
            todayStart,
            todayStart,
            todayEnd,
            profile.id,
          ) as {
          tasks_today: number | null;
          overdue: number | null;
          due_today: number | null;
        };

        const eventsRow = db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM calendar_events
             WHERE user_id = ? AND is_archived = 0
               AND start_time < ? AND end_time > ?`,
          )
          .get(profile.id, todayEnd, todayStart) as { cnt: number };

        const activeHabits = db
          .prepare(
            `SELECT id, habit_type, frequency_count, frequency_days, frequency_period, target_type, target_value
             FROM habits
             WHERE user_id = ? AND archived_at IS NULL
               AND NOT EXISTS (
                 SELECT 1 FROM habit_entries e
                 WHERE e.habit_id = habits.id AND e.date = ?
               )`,
          )
          .all(profile.id, local.dateStr) as Array<{
          id: string;
          habit_type: string;
          frequency_count: number | null;
          frequency_days: number | null;
          frequency_period: string | null;
          target_type: string | null;
          target_value: number | null;
        }>;
        const habitsPending = activeHabits.filter((h) =>
          habitWindowUnsatisfied(db, h, local.dateStr),
        ).length;

        counts = {
          tasksToday: Number(taskCounts.tasks_today ?? 0),
          overdue: Number(taskCounts.overdue ?? 0),
          dueToday: Number(taskCounts.due_today ?? 0),
          eventsToday: eventsRow.cnt,
          habitsPending,
        };
      } else {
        const tasksFinished = (
          db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM tasks
               WHERE user_id = ? AND is_completed = 1
                 AND completed_at >= ? AND completed_at < ?`,
            )
            .get(profile.id, todayStart, todayEnd) as { cnt: number }
        ).cnt;

        const habitsFinished = (
          db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM habit_entries e
               JOIN habits h ON h.id = e.habit_id
               WHERE h.user_id = ? AND h.archived_at IS NULL
                 AND e.date = ? AND e.value > 0`,
            )
            .get(profile.id, local.dateStr) as { cnt: number }
        ).cnt;

        const tasksTomorrow = (
          db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM tasks
               WHERE user_id = ? AND is_completed = 0
                 AND do_date >= ? AND do_date < ?`,
            )
            .get(profile.id, targetStart, targetEnd) as { cnt: number }
        ).cnt;

        const eventsTomorrow = (
          db
            .prepare(
              `SELECT COUNT(*) AS cnt FROM calendar_events
               WHERE user_id = ? AND is_archived = 0
                 AND start_time < ? AND end_time > ?`,
            )
            .get(profile.id, targetEnd, targetStart) as { cnt: number }
        ).cnt;

        counts = {
          tasksFinished,
          habitsFinished,
          tasksTomorrow,
          eventsTomorrow,
        };
      }

      const nextMinStart = nowIso > targetStart ? nowIso : targetStart;
      const nextEvent = db
        .prepare(
          `SELECT id, title, start_time FROM calendar_events
           WHERE user_id = ? AND is_archived = 0 AND all_day = 0
             AND start_time >= ? AND start_time < ?
           ORDER BY start_time ASC LIMIT 1`,
        )
        .get(profile.id, nextMinStart, targetEnd) as
        { id: string; title: string; start_time: string } | undefined;

      let nextUp: {
        title: string;
        time?: string | null;
        taskId?: string;
        eventId?: string;
      } | null = null;

      if (nextEvent) {
        const evParts = getLocalParts(new Date(nextEvent.start_time), tz);
        nextUp = {
          title: nextEvent.title,
          time: evParts
            ? `${pad2(evParts.hour)}:${pad2(evParts.minute)}`
            : null,
          eventId: nextEvent.id,
        };
      } else {
        const nextTask = db
          .prepare(
            `SELECT id, content FROM tasks
             WHERE user_id = ? AND is_completed = 0
               AND do_date >= ? AND do_date < ?
             ORDER BY priority ASC, do_date ASC, created_at ASC LIMIT 1`,
          )
          .get(profile.id, targetStart, targetEnd) as
          { id: string; content: string } | undefined;
        if (nextTask) {
          nextUp = { title: nextTask.content, taskId: nextTask.id };
        }
      }

      const payload = composeSelfHostedBriefing(kind, counts, nextUp);

      withImmediateTx(db, () => {
        const existing = db
          .prepare("SELECT 1 FROM system_meta WHERE key = ?")
          .get(metaKey);
        if (existing) return;

        db.prepare(
          `INSERT INTO system_meta (key, value, updated_at) VALUES (?, ?, ?)`,
        ).run(metaKey, nowIso, nowIso);

        if (payload) {
          db.prepare(
            `INSERT INTO notification_queue (id, user_id, scheduled_at, type, payload, status, reference_id, created_at)
             VALUES (?, ?, ?, ?, ?, 'pending', NULL, ?)`,
          ).run(
            newId(),
            profile.id,
            nowIso,
            queueType,
            JSON.stringify(payload),
            nowIso,
          );
          enqueued++;
        }
      });
    }
  }

  return enqueued;
}

export function enqueueDueHabitReminders(db: DatabaseSync, now: Date): number {
  const rows = db
    .prepare(
      `SELECT
         h.id, h.user_id, h.name, h.question, h.habit_type,
         h.reminder_time, h.reminder_days, h.frequency_count,
         h.frequency_days, h.frequency_period, h.target_type, h.target_value,
         p.timezone, p.settings
       FROM habits h
       JOIN profiles p ON p.id = h.user_id
       WHERE h.archived_at IS NULL AND h.reminder_time IS NOT NULL`,
    )
    .all() as unknown as HabitReminderRow[];

  const nowIso = now.toISOString();
  const dedupeCutoff = new Date(
    now.getTime() - HABIT_REMINDER_DEDUPE_HOURS * 60 * 60 * 1000,
  ).toISOString();

  let enqueued = 0;

  for (const h of rows) {
    const match = REMINDER_TIME_RE.exec(h.reminder_time.trim());
    if (!match) continue;

    const parsedSettings = parseJson<UserSettings>(
      h.settings,
      DEFAULT_USER_SETTINGS,
    );
    const notifSettings = {
      ...DEFAULT_USER_SETTINGS.notifications!,
      ...(parsedSettings.notifications ?? {}),
    };
    if (notifSettings.habit_reminders === false) continue;

    const tz = h.timezone || "UTC";
    const local = getLocalParts(now, tz);
    if (!local) continue;

    const remindHour = Number(match[1]);
    const remindMinute = Number(match[2]);
    const remindMinutesOfDay = remindHour * 60 + remindMinute;
    const localMinutesOfDay = local.hour * 60 + local.minute;

    // Reminders due just before midnight belong to yesterday when evaluated past 00:00.
    let remindDateYmd = local.dateStr;
    let deltaMinutes = localMinutesOfDay - remindMinutesOfDay;
    if (deltaMinutes < 0) {
      remindDateYmd = shiftDateYmd(local.dateStr, -1);
      deltaMinutes += 24 * 60;
    }

    if (deltaMinutes < 0 || deltaMinutes >= HABIT_REMINDER_WINDOW_MINUTES) {
      continue;
    }

    const remindDow = dayOfWeekFromYmd(remindDateYmd);
    if (((h.reminder_days >> remindDow) & 1) !== 1) {
      continue;
    }

    const alreadyLogged = db
      .prepare(
        "SELECT 1 FROM habit_entries WHERE habit_id = ? AND date = ? LIMIT 1",
      )
      .get(h.id, remindDateYmd);
    if (alreadyLogged) continue;

    if (!habitWindowUnsatisfied(db, h, remindDateYmd)) continue;

    const recentlyQueued = db
      .prepare(
        `SELECT 1 FROM notification_queue
         WHERE reference_id = ? AND type = 'habit_reminder' AND created_at > ?
         LIMIT 1`,
      )
      .get(h.id, dedupeCutoff);
    if (recentlyQueued) continue;

    const payload = {
      title: h.name || "Habit reminder",
      body: h.question?.trim() || "Time to check in.",
      data: {
        url: "/habits",
        habitId: h.id,
        date: remindDateYmd,
        habitKind: h.habit_type,
      },
    };

    db.prepare(
      `INSERT INTO notification_queue (id, user_id, scheduled_at, type, payload, status, reference_id, created_at)
       VALUES (?, ?, ?, 'habit_reminder', ?, 'pending', ?, ?)`,
    ).run(newId(), h.user_id, nowIso, JSON.stringify(payload), h.id, nowIso);
    enqueued++;
  }

  return enqueued;
}

export function createPushScheduler(
  db: DatabaseSync,
  secrets: ServerSecrets,
  options?: {
    dispatcher?: PushDispatcher;
    externalPushFetch?: ExternalPushFetch;
    intervalMs?: number;
    dispatchTimeoutMs?: number;
    now?: () => Date;
  },
): PushScheduler {
  const timeoutMs = options?.dispatchTimeoutMs ?? DEFAULT_PUSH_TIMEOUT_MS;
  const dispatch =
    options?.dispatcher ?? createWebPushDispatcher(secrets, timeoutMs);
  const externalPushFetch = options?.externalPushFetch;
  const pushTargetsRepo = createPushTargetsRepo(db, secrets.credentialEncKey);
  const intervalMs = options?.intervalMs ?? TICK_INTERVAL_MS;
  const getNow = options?.now ?? (() => new Date());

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
      if (!hasSubs && !pushTargetsRepo.hasEnabledPushTarget()) {
        return;
      }

      const now = getNow();
      lastTickAt = now.toISOString();
      const nowIso = lastTickAt;

      enqueueDailyBriefings(db, now);
      enqueueDueHabitReminders(db, now);

      const staleClaimCutoff = new Date(
        now.getTime() - 5 * 60_000,
      ).toISOString();

      let dueRows: DueQueueRow[] = [];
      db.exec("BEGIN IMMEDIATE");
      try {
        // Reclaim rows stranded in 'processing' after an unclean shutdown.
        db.prepare(
          `UPDATE notification_queue
           SET status = CASE WHEN retry_count + 1 >= ? THEN 'failed' ELSE 'pending' END,
               retry_count = retry_count + 1,
               claimed_at = NULL
           WHERE status = 'processing' AND claimed_at < ?`,
        ).run(MAX_RETRIES, staleClaimCutoff);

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
        const storedTarget = pushTargetsRepo.getPushTarget(row.user_id);
        const enabledTarget = storedTarget?.enabled ? storedTarget : null;

        if (subs.length === 0 && !enabledTarget) {
          db.prepare(
            "UPDATE notification_queue SET status = 'cancelled' WHERE id = ?",
          ).run(row.id);
          continue;
        }

        let totalSent = 0;
        let lastErrorMessage: string | null = null;

        if (subs.length > 0) {
          const targets = subs.flatMap((sub) => {
            try {
              return [
                {
                  id: sub.id,
                  endpoint: sub.endpoint,
                  subscription: JSON.parse(
                    sub.subscription,
                  ) as webPush.PushSubscription,
                },
              ];
            } catch {
              return [];
            }
          });

          const summary = await dispatchToSubscriptions(
            targets,
            row.payload,
            dispatch,
            {
              timeoutMs,
              onExpired: (target) => {
                if (target.id) {
                  db.prepare("DELETE FROM push_subscriptions WHERE id = ?").run(
                    target.id,
                  );
                }
              },
            },
          );
          totalSent += summary.sentCount;
          if (summary.lastErrorMessage) {
            lastErrorMessage = summary.lastErrorMessage;
          }
        }

        if (enabledTarget) {
          const parsedPayload = parseJson<{
            title?: string;
            body?: string;
            url?: string;
            data?: Record<string, unknown>;
          }>(row.payload, {});
          const payloadUrl =
            typeof parsedPayload.url === "string"
              ? parsedPayload.url
              : typeof parsedPayload.data?.url === "string"
                ? parsedPayload.data.url
                : "/";

          const extResult = await dispatchToExternalTarget(
            enabledTarget,
            {
              event: row.type,
              title: parsedPayload.title ?? "Kagelin",
              body: parsedPayload.body ?? "",
              url: payloadUrl,
              data: parsedPayload.data ?? {},
              timestamp: getNow().toISOString(),
            },
            {
              fetchFn: externalPushFetch,
              timeoutMs,
            },
          );

          if (extResult.ok) {
            totalSent += 1;
            pushTargetsRepo.recordPushTargetResult(row.user_id, { ok: true });
          } else {
            const extError = extResult.error ?? "Push target delivery failed";
            lastErrorMessage = extError;
            pushTargetsRepo.recordPushTargetResult(row.user_id, {
              ok: false,
              error: extError,
            });
          }
        }

        if (totalSent > 0) {
          db.prepare(
            "UPDATE notification_queue SET status = 'sent', sent_at = ? WHERE id = ?",
          ).run(getNow().toISOString(), row.id);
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
              getNow().getTime() + nextRetry * 60_000,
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
        getNow().getTime() - TERMINAL_RETENTION_DAYS * 24 * 60 * 60 * 1000,
      ).toISOString();
      db.prepare(
        `DELETE FROM notification_queue
         WHERE status IN ('sent', 'failed', 'cancelled') AND created_at < ?`,
      ).run(cutoff);
      db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(nowIso);
    } finally {
      running = false;
    }
  };

  return {
    tick,
    start() {
      if (timer) return;
      timer = setInterval(() => {
        tick().catch((err) => {
          console.error("[pushScheduler] tick failed:", err);
        });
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
