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
        taskId: task.id,
        url: "/",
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
        taskId: task.id,
        url: "/",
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
      eventId: event.id,
      url: "/calendar",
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

export function snoozeNotification(
  db: DatabaseSync,
  userId: string,
  notificationId: string,
  minutes: number,
): boolean {
  const safeMinutes = Math.min(Math.max(minutes, 1), 1440);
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
