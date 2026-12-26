import type { DatabaseSync } from "node:sqlite";
import { newId, nowIso, parseJson } from "./shared";
import { DEFAULT_USER_SETTINGS, type UserSettings } from "@/lib/types/profile";

function getUserNotificationSettings(
  db: DatabaseSync,
  userId: string,
): NonNullable<UserSettings["notifications"]> {
  const row = db
    .prepare("SELECT settings FROM profiles WHERE id = ?")
    .get(userId) as { settings?: string } | undefined;
  const parsed = parseJson<UserSettings>(row?.settings, DEFAULT_USER_SETTINGS);
  return {
    ...DEFAULT_USER_SETTINGS.notifications!,
    ...(parsed.notifications ?? {}),
  };
}

export function syncTaskNotifications(
  db: DatabaseSync,
  userId: string,
  task: {
    id: string;
    content: string;
    due_date: string | null;
    do_date: string | null;
    is_completed: boolean;
  },
): void {
  db.prepare(
    `UPDATE notification_queue
     SET status = 'cancelled'
     WHERE user_id = ? AND reference_id = ? AND status = 'pending' AND type IN ('due_date', 'do_date')`,
  ).run(userId, task.id);

  if (task.is_completed) return;

  const settings = getUserNotificationSettings(db, userId);
  const now = nowIso();
  const insert = db.prepare(
    `INSERT INTO notification_queue (id, user_id, scheduled_at, type, payload, status, reference_id, created_at)
     VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
  );

  if (task.due_date && settings.due_date_alerts) {
    insert.run(
      newId(),
      userId,
      task.due_date,
      "due_date",
      JSON.stringify({
        title: "Task due",
        body: task.content,
        data: { taskId: task.id, reminderType: "due_date", url: "/" },
      }),
      task.id,
      now,
    );
  }

  if (task.do_date && settings.do_date_alerts) {
    insert.run(
      newId(),
      userId,
      task.do_date,
      "do_date",
      JSON.stringify({
        title: "Scheduled task",
        body: task.content,
        data: { taskId: task.id, reminderType: "do_date", url: "/" },
      }),
      task.id,
      now,
    );
  }
}

export function cancelTaskNotifications(
  db: DatabaseSync,
  userId: string,
  taskId: string,
): void {
  db.prepare(
    `UPDATE notification_queue
     SET status = 'cancelled'
     WHERE user_id = ? AND reference_id = ? AND status = 'pending' AND type IN ('due_date', 'do_date')`,
  ).run(userId, taskId);
}

export function syncEventNotifications(
  db: DatabaseSync,
  userId: string,
  event: {
    id: string;
    title: string;
    start_time: string;
    reminder_minutes: number | null;
    recurrence_rule: string | null;
    is_archived: boolean;
  },
): void {
  db.prepare(
    `UPDATE notification_queue
     SET status = 'cancelled'
     WHERE user_id = ? AND reference_id = ? AND status = 'pending' AND type = 'event_reminder'`,
  ).run(userId, event.id);

  if (event.is_archived || event.recurrence_rule) return;

  const settings = getUserNotificationSettings(db, userId);
  if (!settings.event_reminders) return;

  const leadMinutes =
    event.reminder_minutes !== null && event.reminder_minutes !== undefined
      ? event.reminder_minutes
      : settings.event_reminder_minutes;

  if (leadMinutes === null || leadMinutes === undefined || leadMinutes < 0) {
    return;
  }

  const startMs = Date.parse(event.start_time);
  if (!Number.isFinite(startMs)) return;

  const scheduledAt = new Date(startMs - leadMinutes * 60_000).toISOString();
  db.prepare(
    `INSERT INTO notification_queue (id, user_id, scheduled_at, type, payload, status, reference_id, created_at)
     VALUES (?, ?, ?, 'event_reminder', ?, 'pending', ?, ?)`,
  ).run(
    newId(),
    userId,
    scheduledAt,
    JSON.stringify({
      title: "Upcoming event",
      body: event.title,
      data: {
        eventId: event.id,
        reminderType: "event_reminder",
        url: "/calendar",
      },
    }),
    event.id,
    nowIso(),
  );
}

export function cancelEventNotifications(
  db: DatabaseSync,
  userId: string,
  eventId: string,
): void {
  db.prepare(
    `UPDATE notification_queue
     SET status = 'cancelled'
     WHERE user_id = ? AND reference_id = ? AND status = 'pending' AND type = 'event_reminder'`,
  ).run(userId, eventId);
}

export function syncTimerNotifications(
  db: DatabaseSync,
  userId: string,
  timerState: {
    is_running: boolean;
    ends_at: string | null;
    mode?: string;
  },
): void {
  db.prepare(
    `UPDATE notification_queue
     SET status = 'cancelled'
     WHERE user_id = ? AND status = 'pending' AND type = 'timer_end'`,
  ).run(userId);

  if (!timerState.is_running || !timerState.ends_at) return;

  const settings = getUserNotificationSettings(db, userId);
  if (!settings.timer_alerts) return;

  const label =
    timerState.mode === "shortBreak" || timerState.mode === "longBreak"
      ? "Break complete"
      : "Focus session complete";

  db.prepare(
    `INSERT INTO notification_queue (id, user_id, scheduled_at, type, payload, status, reference_id, created_at)
     VALUES (?, ?, ?, 'timer_end', ?, 'pending', NULL, ?)`,
  ).run(
    newId(),
    userId,
    timerState.ends_at,
    JSON.stringify({
      title: label,
      body: "Timer finished",
      url: "/focus",
    }),
    nowIso(),
  );
}

export type SnoozeReminderType = "due_date" | "do_date" | "event_reminder";

function clampSnoozeMinutes(minutes: number): number {
  return Math.min(Math.max(Number.isFinite(minutes) ? minutes : 10, 1), 1440);
}

export function snoozeReminder(
  db: DatabaseSync,
  userId: string,
  type: SnoozeReminderType,
  referenceId: string,
  minutes = 10,
): "not_found" | "dropped" | "snoozed" {
  const sentRow = db
    .prepare(
      `SELECT id, user_id, type, payload, scheduled_at, reference_id
       FROM notification_queue
       WHERE user_id = ? AND type = ? AND reference_id = ? AND status = 'sent'
       ORDER BY scheduled_at DESC
       LIMIT 1`,
    )
    .get(userId, type, referenceId) as
    | {
        id: string;
        user_id: string;
        type: string;
        payload: string;
        scheduled_at: string;
        reference_id: string | null;
      }
    | undefined;

  if (!sentRow) return "not_found";

  const settings = getUserNotificationSettings(db, userId);
  const enabled =
    type === "due_date"
      ? settings.due_date_alerts
      : type === "do_date"
        ? settings.do_date_alerts
        : settings.event_reminders;
  if (enabled === false) return "dropped";

  const safeMinutes = clampSnoozeMinutes(minutes);
  const nowMs = Date.now();
  const nowStr = new Date(nowMs).toISOString();
  const snoozeUntilMs = nowMs + safeMinutes * 60_000;
  const snoozeUntil = new Date(snoozeUntilMs).toISOString();

  const payload = parseJson<Record<string, unknown>>(sentRow.payload, {});

  if (type === "event_reminder") {
    const ev = db
      .prepare(
        `SELECT id, title, start_time, all_day, reminder_minutes, is_archived, sync_state
         FROM calendar_events
         WHERE id = ? AND user_id = ?`,
      )
      .get(referenceId, userId) as
      | {
          id: string;
          title: string;
          start_time: string;
          all_day: number;
          reminder_minutes: number | null;
          is_archived: number;
          sync_state: string | null;
        }
      | undefined;

    if (!ev || ev.is_archived || ev.sync_state === "pending_delete") {
      return "dropped";
    }

    if (!ev.all_day) {
      const startMs = Date.parse(ev.start_time);
      if (!Number.isFinite(startMs) || startMs <= snoozeUntilMs) {
        return "dropped";
      }
      const mins = Math.ceil((startMs - snoozeUntilMs) / 60_000);
      const hours = Math.round(mins / 60);
      payload.body =
        mins === 1
          ? `"${ev.title}" starts in 1 minute`
          : mins < 60
            ? `"${ev.title}" starts in ${mins} minutes`
            : hours === 1
              ? `"${ev.title}" starts in 1 hour`
              : `"${ev.title}" starts in ${hours} hours`;
    } else {
      const sentDay = sentRow.scheduled_at.slice(0, 10);
      const snoozeDay = snoozeUntil.slice(0, 10);
      if (sentDay !== snoozeDay) return "dropped";
      payload.body =
        (ev.reminder_minutes ?? 0) >= 1440
          ? `"${ev.title}" is tomorrow`
          : `"${ev.title}" is today`;
    }
  } else {
    const task = db
      .prepare(
        `SELECT id, content, is_completed FROM tasks WHERE id = ? AND user_id = ?`,
      )
      .get(referenceId, userId) as
      { id: string; content: string; is_completed: number } | undefined;
    if (!task || task.is_completed) return "dropped";
    payload.body =
      type === "due_date"
        ? `Your task "${task.content}" is due now.`
        : `Scheduled: ${task.content}`;
  }

  // Dedupe double-taps / second device snoozes.
  const existingPending = db
    .prepare(
      `SELECT 1 FROM notification_queue
       WHERE user_id = ? AND type = ? AND reference_id = ? AND status = 'pending' AND scheduled_at > ?
       LIMIT 1`,
    )
    .get(userId, type, referenceId, nowStr);
  if (existingPending) return "snoozed";

  db.prepare(
    `INSERT INTO notification_queue (id, user_id, scheduled_at, type, payload, status, reference_id, created_at)
     VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
  ).run(
    newId(),
    userId,
    snoozeUntil,
    type,
    JSON.stringify(payload),
    referenceId,
    nowStr,
  );

  return "snoozed";
}

export function snoozeNotification(
  db: DatabaseSync,
  userId: string,
  notificationId: string,
  minutes: number,
): boolean {
  const safeMinutes = clampSnoozeMinutes(minutes);
  const nextAt = new Date(Date.now() + safeMinutes * 60_000).toISOString();
  const result = db
    .prepare(
      `UPDATE notification_queue
       SET status = 'pending', scheduled_at = ?, next_attempt_at = NULL, retry_count = 0
       WHERE id = ? AND user_id = ?`,
    )
    .run(nextAt, notificationId, userId);
  return Number(result.changes) > 0;
}
