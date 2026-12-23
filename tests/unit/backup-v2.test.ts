import { describe, it, expect, vi, beforeEach } from "vitest";
import { createBackupZip, parseBackupZip } from "@/lib/backup/export-import";
import { pickBackupProfile, type BackupData } from "@/lib/backup/types";
import {
  collectCloudBackup,
  replaceCloudBackup,
} from "@/lib/backup/cloud-data";
import { mockStore } from "@/lib/mock/mock-store";
import { buildGuestBackupData } from "@/lib/backup/guest-data";

describe("BackupData v2 portability", () => {
  describe("pickBackupProfile allowlist", () => {
    it("retains only id, display_name, settings, and timezone while stripping privileged fields", () => {
      const raw = {
        id: "user-1",
        display_name: "Achyuth",
        timezone: "Asia/Kolkata",
        settings: {
          notifications: {
            morning_briefing: true,
            evening_plan: false,
            due_date_alerts: true,
            do_date_alerts: true,
            timer_alerts: true,
            habit_reminders: true,
            event_reminders: true,
            event_reminder_minutes: 15,
          },
        },
        is_premium: true,
        is_admin: true,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-02T00:00:00.000Z",
      };

      const safe = pickBackupProfile(raw);

      expect(safe).toEqual({
        id: "user-1",
        display_name: "Achyuth",
        timezone: "Asia/Kolkata",
        settings: raw.settings,
      });
      expect(safe).not.toHaveProperty("is_premium");
      expect(safe).not.toHaveProperty("is_admin");
      expect(safe).not.toHaveProperty("created_at");
      expect(safe).not.toHaveProperty("updated_at");
    });
  });

  describe("ZIP round-trip & v1 backward compatibility", () => {
    it("round-trips a version 2 archive with labels, task_labels, profiles, and location_history", async () => {
      const v2: BackupData = {
        metadata: {
          version: 2,
          appVersion: "2.0.0",
          exportedAt: "2026-12-08T00:00:00.000Z",
        },
        tasks: [],
        projects: [],
        habits: [],
        habit_entries: [],
        focus_logs: [],
        events: [],
        labels: [
          {
            id: "lbl-1",
            user_id: "user-1",
            name: "Deep Work",
            color: "#D0BCFF",
            created_at: "2026-12-08T00:00:00.000Z",
          },
        ],
        task_labels: [
          {
            task_id: "task-1",
            label_id: "lbl-1",
            created_at: "2026-12-08T00:00:00.000Z",
          },
        ],
        profiles: [
          {
            id: "user-1",
            display_name: "Achyuth",
            timezone: "UTC",
            settings: {},
          },
        ],
        location_history: ["Home", "Office"],
      };

      const blob = await createBackupZip(v2);
      const parsed = await parseBackupZip(blob);

      expect(parsed.metadata.version).toBe(2);
      expect(parsed.labels).toEqual(v2.labels);
      expect(parsed.task_labels).toEqual(v2.task_labels);
      expect(parsed.profiles).toEqual(v2.profiles);
      expect(parsed.location_history).toEqual(["Home", "Office"]);
    });

    it("defaults omitted v2 fields safely when importing a version 1 archive", async () => {
      const v1 = {
        metadata: {
          version: 1,
          appVersion: "1.14.3",
          exportedAt: "2026-01-01T00:00:00.000Z",
        },
        tasks: [],
        projects: [],
        habits: [],
        habit_entries: [],
        focus_logs: [],
        events: [],
      } as BackupData;

      const blob = await createBackupZip(v1);
      const parsed = await parseBackupZip(blob);

      expect(parsed.metadata.version).toBe(1);
      expect(parsed.labels).toEqual([]);
      expect(parsed.task_labels).toEqual([]);
      expect(parsed.profiles).toEqual([]);
      expect(parsed.location_history).toEqual([]);
    });
  });

  describe("Cloud backup v2 collect & replace", () => {
    function createCloudStub(
      rowsByTable: Record<string, Record<string, unknown>[]> = {},
    ) {
      const ops: Array<{
        op: "select" | "upsert" | "delete";
        table: string;
        columns?: string;
        orderCols?: string[];
        rows?: Record<string, unknown>[];
        options?: unknown;
        deletedMatch?: Record<string, unknown>;
      }> = [];

      const from = vi.fn((table: string) => {
        const orderCols: string[] = [];
        let selectedCols = "*";

        const builder = {
          select: vi.fn((cols = "*") => {
            selectedCols = cols;
            ops.push({ op: "select", table, columns: cols });
            return builder;
          }),
          order: vi.fn((col: string) => {
            orderCols.push(col);
            return builder;
          }),
          range: vi.fn(async (start: number) => {
            if (table === "task_labels" && orderCols.includes("id")) {
              return {
                data: null,
                error: new Error("column task_labels.id does not exist"),
              };
            }
            if (table === "task_labels" && selectedCols === "id") {
              return {
                data: null,
                error: new Error("column task_labels.id does not exist"),
              };
            }
            return {
              data: start === 0 ? (rowsByTable[table] ?? []) : [],
              error: null,
            };
          }),
          upsert: vi.fn(
            async (rows: Record<string, unknown>[], options?: unknown) => {
              ops.push({ op: "upsert", table, rows, options });
              return { error: null };
            },
          ),
          delete: vi.fn(() => {
            const match: Record<string, unknown> = {};
            const delBuilder = {
              in: vi.fn(async (col: string, ids: string[]) => {
                match[col] = ids;
                ops.push({ op: "delete", table, deletedMatch: { ...match } });
                return { error: null };
              }),
              eq: vi.fn((col: string, val: unknown) => {
                match[col] = val;
                if (
                  table === "task_labels" &&
                  "task_id" in match &&
                  "label_id" in match
                ) {
                  ops.push({
                    op: "delete",
                    table,
                    deletedMatch: { ...match },
                  });
                  return Promise.resolve({ error: null });
                }
                return delBuilder;
              }),
            };
            return delBuilder;
          }),
        };

        return builder;
      });

      return { supabase: { from }, ops };
    }

    beforeEach(() => {
      vi.clearAllMocks();
    });

    it("collectCloudBackup emits version 2 with labels, task_labels, allowlisted profiles, and excludes external_calendars & habit_imports", async () => {
      const { supabase } = createCloudStub({
        profiles: [
          {
            id: "user-1",
            display_name: "Achyuth",
            timezone: "UTC",
            settings: { notifications: { morning_briefing: true } },
            is_premium: true,
            is_admin: true,
          },
        ],
        labels: [
          {
            id: "lbl-1",
            user_id: "user-1",
            name: "Errands",
            color: "#D0BCFF",
            created_at: "2026-12-08T00:00:00.000Z",
          },
        ],
        task_labels: [
          {
            task_id: "task-1",
            label_id: "lbl-1",
            created_at: "2026-12-08T00:00:00.000Z",
          },
        ],
        external_calendars: [{ id: "ext-1" }],
        habit_imports: [{ id: "imp-1" }],
      });

      const backup = await collectCloudBackup(
        supabase as unknown as Parameters<typeof collectCloudBackup>[0],
      );

      expect(backup.metadata.version).toBe(2);
      expect(backup.labels).toHaveLength(1);
      expect(backup.task_labels).toEqual([
        {
          task_id: "task-1",
          label_id: "lbl-1",
          created_at: "2026-12-08T00:00:00.000Z",
        },
      ]);
      expect(backup.profiles).toEqual([
        {
          id: "user-1",
          display_name: "Achyuth",
          timezone: "UTC",
          settings: { notifications: { morning_briefing: true } },
        },
      ]);
      expect(supabase.from).not.toHaveBeenCalledWith("external_calendars");
      expect(supabase.from).not.toHaveBeenCalledWith("habit_imports");
    });

    it("replaceCloudBackup restores in deterministic FK order with user_id/profile.id remapping and composite PK task_labels", async () => {
      const { supabase, ops } = createCloudStub({
        task_labels: [{ task_id: "task-1", label_id: "stale-lbl" }],
      });

      const v2: BackupData = {
        metadata: {
          version: 2,
          appVersion: "2.0.0",
          exportedAt: "2026-12-08T00:00:00.000Z",
        },
        profiles: [
          {
            id: "old-user",
            display_name: "Achyuth",
            timezone: "America/New_York",
            settings: {},
            is_premium: true,
          } as unknown as NonNullable<BackupData["profiles"]>[number],
        ],
        projects: [
          { id: "proj-1", user_id: "old-user", name: "Work" } as never,
        ],
        labels: [{ id: "lbl-1", user_id: "old-user", name: "Urgent" } as never],
        tasks: [
          {
            id: "task-1",
            user_id: "old-user",
            project_id: "proj-1",
            content: "Ship v2",
          } as never,
        ],
        task_labels: [
          {
            task_id: "task-1",
            label_id: "lbl-1",
            created_at: "2026-12-08T00:00:00.000Z",
          },
        ],
        habits: [{ id: "hab-1", user_id: "old-user", name: "Walk" } as never],
        habit_entries: [{ id: "ent-1", habit_id: "hab-1" } as never],
        focus_logs: [{ id: "log-1", user_id: "old-user" } as never],
        events: [{ id: "evt-1", user_id: "old-user" } as never],
      };

      await replaceCloudBackup(
        supabase as unknown as Parameters<typeof replaceCloudBackup>[0],
        "active-user",
        v2,
      );

      const upsertTables = ops
        .filter((o) => o.op === "upsert")
        .map((o) => o.table);
      expect(upsertTables).toEqual([
        "profiles",
        "projects",
        "labels",
        "tasks",
        "task_labels",
        "habits",
        "habit_entries",
        "focus_logs",
        "calendar_events",
      ]);

      const profileUpsert = ops.find(
        (o) => o.op === "upsert" && o.table === "profiles",
      );
      expect(profileUpsert?.rows).toEqual([
        {
          id: "active-user",
          display_name: "Achyuth",
          timezone: "America/New_York",
          settings: {},
        },
      ]);

      const labelUpsert = ops.find(
        (o) => o.op === "upsert" && o.table === "labels",
      );
      expect(labelUpsert?.rows?.[0].user_id).toBe("active-user");

      const taskLabelUpsert = ops.find(
        (o) => o.op === "upsert" && o.table === "task_labels",
      );
      expect(taskLabelUpsert?.rows?.[0]).not.toHaveProperty("user_id");
      expect(taskLabelUpsert?.options).toEqual({
        onConflict: "task_id,label_id",
      });

      const taskLabelDelete = ops.find(
        (o) => o.op === "delete" && o.table === "task_labels",
      );
      expect(taskLabelDelete?.deletedMatch).toEqual({
        task_id: "task-1",
        label_id: "stale-lbl",
      });

      // profiles must never be pruned
      expect(
        ops.find((o) => o.op === "delete" && o.table === "profiles"),
      ).toBeUndefined();
    });

    it("skips unreadable labels and task_labels referencing unreadable tasks or labels", async () => {
      const { supabase, ops } = createCloudStub();

      const skipped = await replaceCloudBackup(
        supabase as unknown as Parameters<typeof replaceCloudBackup>[0],
        "active-user",
        {
          metadata: {
            version: 2,
            appVersion: "2.0.0",
            exportedAt: "2026-12-08T00:00:00.000Z",
          },
          projects: [],
          labels: [
            { id: "lbl-bad", user_id: "u", name: null, unreadable: ["name"] },
            {
              id: "lbl-ok",
              user_id: "u",
              name: "Ok",
              color: "#fff",
              created_at: "2026-12-08T00:00:00.000Z",
            },
          ],
          tasks: [
            {
              id: "task-ok",
              user_id: "u",
              project_id: null,
              parent_id: null,
              content: "Ok",
            },
          ],
          task_labels: [
            {
              task_id: "task-ok",
              label_id: "lbl-bad",
              created_at: "2026-12-08T00:00:00.000Z",
            },
            {
              task_id: "task-ok",
              label_id: "lbl-ok",
              created_at: "2026-12-08T00:00:00.000Z",
            },
          ],
          habits: [],
          habit_entries: [],
          focus_logs: [],
          events: [],
        } as unknown as BackupData,
      );

      expect(skipped).toBe(2);
      const taskLabelUpsert = ops.find(
        (o) => o.op === "upsert" && o.table === "task_labels",
      );
      expect(taskLabelUpsert?.rows).toEqual([
        {
          task_id: "task-ok",
          label_id: "lbl-ok",
          created_at: "2026-12-08T00:00:00.000Z",
        },
      ]);
    });
  });

  describe("Guest Mode v2 round-trip", () => {
    it("buildGuestBackupData emits v2 and mockStore.restoreBackup round-trips labels, task_labels, and allowlisted profiles", async () => {
      mockStore.clearData();

      const v2Input: BackupData = {
        metadata: {
          version: 2,
          appVersion: "2.0.0",
          exportedAt: "2026-12-08T00:00:00.000Z",
        },
        tasks: [],
        projects: [],
        habits: [],
        habit_entries: [],
        focus_logs: [],
        events: [],
        labels: [
          {
            id: "lbl-g1",
            user_id: "guest",
            name: "Focus",
            color: "#D0BCFF",
            created_at: "2026-12-08T00:00:00.000Z",
          },
        ],
        task_labels: [
          {
            task_id: "task-g1",
            label_id: "lbl-g1",
            created_at: "2026-12-08T00:00:00.000Z",
          },
        ],
        profiles: [
          {
            id: "guest",
            display_name: "Guest User",
            timezone: "Europe/Berlin",
            settings: {},
            is_admin: true,
          } as unknown as NonNullable<BackupData["profiles"]>[number],
        ],
        location_history: ["Studio"],
      };

      mockStore.restoreBackup(v2Input);
      const exported = buildGuestBackupData();

      expect(exported.metadata.version).toBe(2);
      expect(exported.labels).toEqual(v2Input.labels);
      expect(exported.task_labels).toEqual(v2Input.task_labels);
      expect(exported.profiles).toEqual([
        {
          id: "guest",
          display_name: "Guest User",
          timezone: "Europe/Berlin",
          settings: {},
        },
      ]);
      expect(exported.profiles?.[0]).not.toHaveProperty("is_admin");
    });

    it("round-trips postponement metadata and defaults missing fields on older v2 backups", async () => {
      mockStore.clearData();

      const legacyAndTracked: BackupData = {
        metadata: {
          version: 2,
          appVersion: "1.60.0",
          exportedAt: "2026-12-17T00:00:00.000Z",
        },
        tasks: [
          {
            id: "task-legacy",
            user_id: "guest",
            project_id: null,
            parent_id: null,
            content: "Legacy task without postponement fields",
            description: null,
            priority: 4,
            due_date: null,
            do_date: "2026-12-17",
            is_evening: false,
            is_completed: false,
            completed_at: null,
            day_order: 0,
            recurrence: null,
            recurring_series_id: null,
            google_event_id: null,
            google_etag: null,
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
          },
          {
            id: "task-tracked",
            user_id: "guest",
            project_id: null,
            parent_id: null,
            content: "Postponed task",
            description: null,
            priority: 2,
            due_date: null,
            do_date: "2026-12-20",
            postpone_count: 2,
            original_do_date: "2026-12-15",
            is_evening: false,
            day_part: "morning",
            is_completed: false,
            completed_at: null,
            day_order: 1,
            recurrence: null,
            recurring_series_id: null,
            google_event_id: null,
            google_etag: null,
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-17T00:00:00.000Z",
          },
        ],
        projects: [],
        habits: [],
        habit_entries: [],
        focus_logs: [],
        events: [],
      };

      const zip = await createBackupZip(legacyAndTracked);
      const parsed = await parseBackupZip(zip);
      expect(parsed.tasks[0].postpone_count).toBe(0);
      expect(parsed.tasks[0].original_do_date).toBeNull();
      expect(parsed.tasks[0].day_part).toBeNull();
      expect(parsed.tasks[1].postpone_count).toBe(2);
      expect(parsed.tasks[1].original_do_date).toBe("2026-12-15");

      mockStore.restoreBackup(parsed);
      const exported = buildGuestBackupData();
      expect(exported.tasks[0].postpone_count).toBe(0);
      expect(exported.tasks[0].original_do_date).toBeNull();
      expect(exported.tasks[0].day_part).toBeNull();
      expect(exported.tasks[1].postpone_count).toBe(2);
      expect(exported.tasks[1].original_do_date).toBe("2026-12-15");
      expect(exported.tasks[1].day_part).toBe("morning");
    });

    it("restores older v2 backups with only is_evening: true into day_part: 'evening'", async () => {
      const legacyEveningBackup = {
        metadata: {
          version: 2 as const,
          appVersion: "1.55.0",
          exportedAt: "2026-11-01T00:00:00.000Z",
        },
        tasks: [
          {
            id: "task-legacy-evening",
            user_id: "guest",
            project_id: null,
            parent_id: null,
            content: "Evening unwind",
            description: null,
            priority: 4 as const,
            due_date: null,
            do_date: "2026-12-17",
            is_evening: true,
            is_completed: false,
            completed_at: null,
            day_order: 0,
            recurrence: null,
            recurring_series_id: null,
            google_event_id: null,
            google_etag: null,
            created_at: "2026-11-01T00:00:00.000Z",
            updated_at: "2026-11-01T00:00:00.000Z",
          },
        ],
        projects: [],
        habits: [],
        habit_entries: [],
        focus_logs: [],
        events: [],
      };

      const zip = await createBackupZip(legacyEveningBackup);
      const parsed = await parseBackupZip(zip);
      mockStore.restoreBackup(parsed);
      const exported = buildGuestBackupData();

      expect(exported.tasks[0].day_part).toBe("evening");
      expect(exported.tasks[0].is_evening).toBe(true);
    });

    it("normalizes and preserves show_on_calendar and default_duration_minutes on habits in v2 backups", async () => {
      const backup = {
        metadata: {
          version: 2 as const,
          appVersion: "1.60.0",
          exportedAt: "2026-12-18T00:00:00.000Z",
        },
        tasks: [],
        projects: [],
        habits: [
          {
            id: "habit-legacy",
            user_id: "guest",
            name: "Legacy habit",
            description: null,
            color: "#4B6CB7",
            icon: null,
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
            archived_at: null,
            start_date: "2026-12-01",
            sort_order: 0,
            reminder_time: "07:30",
            reminder_days: 127,
          },
          {
            id: "habit-calendar",
            user_id: "guest",
            name: "Morning walk",
            description: null,
            color: "#4B6CB7",
            icon: null,
            created_at: "2026-12-01T00:00:00.000Z",
            updated_at: "2026-12-01T00:00:00.000Z",
            archived_at: null,
            start_date: "2026-12-01",
            sort_order: 1,
            reminder_time: "08:00",
            reminder_days: 127,
            show_on_calendar: true,
            default_duration_minutes: 45,
          },
        ],
        habit_entries: [],
        focus_logs: [],
        events: [],
      };

      const zip = await createBackupZip(backup);
      const parsed = await parseBackupZip(zip);
      expect(parsed.habits[0].show_on_calendar).toBe(false);
      expect(parsed.habits[0].default_duration_minutes).toBeNull();
      mockStore.restoreBackup(parsed);
      const exported = buildGuestBackupData();

      expect(exported.habits[0].show_on_calendar).toBe(false);
      expect(exported.habits[0].default_duration_minutes).toBeNull();
      expect(exported.habits[1].show_on_calendar).toBe(true);
      expect(exported.habits[1].default_duration_minutes).toBe(45);
    });
  });
});
