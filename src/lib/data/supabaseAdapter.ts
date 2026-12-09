import { createClient } from "@/lib/supabase/client";
import { fetchAllRows } from "@/lib/supabase/paginate";
import type { Project, Task } from "@/lib/types/task";
import type { Habit, HabitEntry } from "@/lib/types/habit";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import type { ExternalCalendar } from "@/lib/types/external-calendar";
import type { FocusLog } from "@/lib/types/focus";
import type { Profile } from "@/lib/types/profile";
import type {
  AuthSession,
  DataAdapter,
  DeploymentCapabilities,
  LabelRecord,
  SendPushResult,
  TaskLabelLink,
  UserTimerStateRow,
} from "./types";
import pkg from "../../../package.json";

const CLOUD_CAPABILITIES: DeploymentCapabilities = {
  mode: "cloud",
  version: pkg.version,
  setupComplete: true,
  registrationOpen: true,
  e2eeEnabled: true,
  vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null,
  resetPasswordEnvActive: false,
  requestIsHttps: true,
};

function unwrap<T>(result: {
  data: T | null;
  error: { message: string } | null;
}): T {
  if (result.error) throw new Error(result.error.message);
  return result.data as T;
}

function unwrapVoid(result: { error: { message: string } | null }): void {
  if (result.error) throw new Error(result.error.message);
}

export const supabaseAdapter: DataAdapter = {
  getCapabilities: async () => CLOUD_CAPABILITIES,

  tasks: {
    listProjects: () =>
      fetchAllRows<Project>((from, to) =>
        createClient()
          .from("projects")
          .select("*")
          .order("sort_order", { ascending: true })
          .range(from, to),
      ),

    async createProject(input) {
      const res = await createClient()
        .from("projects")
        .insert(input)
        .select()
        .single();
      return unwrap<Project>(res);
    },

    async updateProject(id, updates) {
      const res = await createClient()
        .from("projects")
        .update(updates)
        .eq("id", id);
      unwrapVoid(res);
    },

    async deleteProject(id) {
      const res = await createClient().from("projects").delete().eq("id", id);
      unwrapVoid(res);
    },

    async deleteProjects(ids) {
      if (ids.length === 0) return;
      const res = await createClient().from("projects").delete().in("id", ids);
      unwrapVoid(res);
    },

    listTasks: (options) =>
      fetchAllRows<Task>((from, to) => {
        let query = createClient().from("tasks").select("*");
        if (options?.projectId !== undefined) {
          query =
            options.projectId === null
              ? query.is("project_id", null)
              : query.eq("project_id", options.projectId);
        }
        if (options?.completed !== undefined) {
          query = query.eq("completed", options.completed);
        }
        if (options?.includeSubtasks === false) {
          query = query.is("parent_id", null);
        }
        return query.order("created_at", { ascending: true }).range(from, to);
      }),

    async getTask(id) {
      const res = await createClient()
        .from("tasks")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      return unwrap<Task | null>(res);
    },

    listSubtasks: (parentId) =>
      fetchAllRows<Task>((from, to) =>
        createClient()
          .from("tasks")
          .select("*")
          .eq("parent_id", parentId)
          .order("sort_order", { ascending: true })
          .range(from, to),
      ),

    async createTask(input) {
      const res = await createClient()
        .from("tasks")
        .insert(input)
        .select()
        .single();
      return unwrap<Task>(res);
    },

    async createTasks(inputs) {
      if (inputs.length === 0) return [];
      const res = await createClient().from("tasks").insert(inputs).select();
      return unwrap<Task[]>(res);
    },

    async updateTask(id, updates) {
      const res = await createClient()
        .from("tasks")
        .update(updates)
        .eq("id", id);
      unwrapVoid(res);
    },

    async updateTasks(ids, updates) {
      if (ids.length === 0) return;
      const res = await createClient()
        .from("tasks")
        .update(updates)
        .in("id", ids);
      unwrapVoid(res);
    },

    async deleteTask(id) {
      const res = await createClient().from("tasks").delete().eq("id", id);
      unwrapVoid(res);
    },

    async deleteTasks(ids) {
      if (ids.length === 0) return;
      const res = await createClient().from("tasks").delete().in("id", ids);
      unwrapVoid(res);
    },

    listLabels: () =>
      fetchAllRows<LabelRecord>((from, to) =>
        createClient()
          .from("labels")
          .select("*")
          .order("name", { ascending: true })
          .range(from, to),
      ),

    async createLabel(input) {
      const res = await createClient()
        .from("labels")
        .insert(input)
        .select()
        .single();
      return unwrap<LabelRecord>(res);
    },

    listTaskLabels: () =>
      fetchAllRows<TaskLabelLink>((from, to) =>
        createClient()
          .from("task_labels")
          .select("task_id, label_id")
          .order("task_id", { ascending: true })
          .order("label_id", { ascending: true })
          .range(from, to),
      ),

    async upsertTaskLabels(rows) {
      if (rows.length === 0) return;
      const res = await createClient()
        .from("task_labels")
        .upsert(rows, { onConflict: "task_id,label_id" });
      unwrapVoid(res);
    },

    async deleteTaskLabelsForTask(taskId) {
      const res = await createClient()
        .from("task_labels")
        .delete()
        .eq("task_id", taskId);
      unwrapVoid(res);
    },
  },

  habits: {
    listHabits: (options) =>
      fetchAllRows<Habit>((from, to) => {
        let query = createClient()
          .from("habits")
          .select("*")
          .order("sort_order", { ascending: true });
        if (!options?.includeArchived) {
          query = query.is("archived_at", null);
        }
        return query.range(from, to);
      }),

    listHabitEntries: (habitIds) => {
      if (habitIds.length === 0) return Promise.resolve([]);
      return fetchAllRows<HabitEntry>((from, to) =>
        createClient()
          .from("habit_entries")
          .select("*")
          .in("habit_id", habitIds)
          .order("date", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      );
    },

    async createHabit(input) {
      const res = await createClient()
        .from("habits")
        .insert(input)
        .select()
        .single();
      return unwrap<Habit>(res);
    },

    async updateHabit(id, updates) {
      const res = await createClient()
        .from("habits")
        .update(updates)
        .eq("id", id);
      unwrapVoid(res);
    },

    async deleteHabit(id) {
      const res = await createClient().from("habits").delete().eq("id", id);
      unwrapVoid(res);
    },

    async reorderHabits(updates) {
      const res = await createClient().rpc("reorder_habits", { updates });
      unwrapVoid(res);
    },

    async upsertHabitEntry(input) {
      const res = await createClient()
        .from("habit_entries")
        .upsert(input, { onConflict: "habit_id,date" })
        .select()
        .single();
      return unwrap<HabitEntry>(res);
    },

    async deleteHabitEntry(habitId, date) {
      const res = await createClient()
        .from("habit_entries")
        .delete()
        .eq("habit_id", habitId)
        .eq("date", date);
      unwrapVoid(res);
    },

    async createHabitImport(input) {
      const res = await createClient().from("habit_imports").insert(input);
      unwrapVoid(res);
    },
  },

  calendar: {
    listEvents: (options) =>
      fetchAllRows<CalendarEvent>((from, to) => {
        let query = createClient().from("calendar_events").select("*");
        if (options?.startIso) query = query.gte("end_time", options.startIso);
        if (options?.endIso) query = query.lte("start_time", options.endIso);
        return query.order("start_time", { ascending: true }).range(from, to);
      }),

    async createEvent(input) {
      const res = await createClient()
        .from("calendar_events")
        .insert(input)
        .select()
        .single();
      return unwrap<CalendarEvent>(res);
    },

    async updateEvent(id, updates) {
      const res = await createClient()
        .from("calendar_events")
        .update(updates)
        .eq("id", id);
      unwrapVoid(res);
    },

    async deleteEvent(id) {
      const res = await createClient()
        .from("calendar_events")
        .delete()
        .eq("id", id);
      unwrapVoid(res);
    },

    listExternalCalendars: () =>
      fetchAllRows<ExternalCalendar>((from, to) =>
        createClient()
          .from("external_calendars")
          .select("*")
          .order("created_at", { ascending: true })
          .range(from, to),
      ),

    async upsertExternalCalendar(input) {
      const res = await createClient().from("external_calendars").upsert(input);
      unwrapVoid(res);
    },

    async deleteExternalCalendar(id) {
      const res = await createClient()
        .from("external_calendars")
        .delete()
        .eq("id", id);
      unwrapVoid(res);
    },
  },

  focus: {
    listFocusLogs: (options) =>
      fetchAllRows<FocusLog>((from, to) => {
        let query = createClient().from("focus_logs").select("*");
        if (options?.startIso)
          query = query.gte("started_at", options.startIso);
        if (options?.endIso) query = query.lte("started_at", options.endIso);
        query = query.order("started_at", { ascending: false });
        if (options?.limit) {
          return query.range(from, Math.min(to, options.limit - 1));
        }
        return query.range(from, to);
      }),

    async hasFocusLog() {
      const res = await createClient().from("focus_logs").select("id").limit(1);
      const data = unwrap<Array<{ id: string }>>(res);
      return data.length > 0;
    },

    async createFocusLog(input) {
      const res = await createClient().from("focus_logs").insert(input);
      unwrapVoid(res);
    },

    async getTimerState(userId) {
      const res = await createClient()
        .from("user_timer_state")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();
      return unwrap<UserTimerStateRow | null>(res);
    },

    async upsertTimerState(row) {
      const res = await createClient()
        .from("user_timer_state")
        .upsert(row, { onConflict: "user_id" });
      unwrapVoid(res);
    },

    async updateTimerState(userId, updates) {
      const res = await createClient()
        .from("user_timer_state")
        .update(updates)
        .eq("user_id", userId);
      unwrapVoid(res);
    },

    async getServerNowMs() {
      const { data, error } = await createClient().rpc("server_now_ms");
      if (error) return null;
      const ms = Number(data);
      return Number.isFinite(ms) ? ms : null;
    },

    async claimTimerCompletion(userId, expectedEndsAt) {
      const res = await createClient()
        .from("user_timer_state")
        .update({ is_running: false, updated_at: new Date().toISOString() })
        .eq("user_id", userId)
        .eq("is_running", true)
        .eq("ends_at", expectedEndsAt)
        .select("user_id");
      const rows = unwrap<Array<{ user_id: string }>>(res);
      return rows.length > 0;
    },

    subscribeTimerUpdates(userId, onRemoteRow) {
      const supabase = createClient();
      const channel = supabase
        .channel(`timer-sync:${userId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "user_timer_state",
            filter: `user_id=eq.${userId}`,
          },
          (payload) => {
            if (payload.new && typeof payload.new === "object") {
              onRemoteRow(payload.new as Record<string, unknown>);
            }
          },
        )
        .subscribe();
      return () => {
        void supabase.removeChannel(channel);
      };
    },
  },

  profile: {
    async getProfile(userId) {
      const res = await createClient()
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .single();
      return unwrap<Profile | null>(res);
    },

    async updateProfile(userId, updates) {
      const res = await createClient()
        .from("profiles")
        .update(updates)
        .eq("id", userId);
      unwrapVoid(res);
    },

    async syncPushSubscription(subscription) {
      const response = await fetch("/api/push/subscribe", {
        method: "POST",
        body: JSON.stringify({ subscription }),
        headers: { "Content-Type": "application/json" },
        keepalive: true,
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to sync push subscription");
      }
      return response.json().catch(() => ({}));
    },

    async removePushSubscription(endpoint) {
      const response = await fetch(
        `/api/push/subscribe?endpoint=${encodeURIComponent(endpoint)}`,
        { method: "DELETE", keepalive: true },
      );
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.error || "Failed to remove push subscription",
        );
      }
      return response.json().catch(() => ({}));
    },

    async sendPushNotification(params) {
      const response = await fetch("/api/push/send", {
        method: "POST",
        body: JSON.stringify(params),
        headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.error ||
            `Failed to send push notification (${response.status})`,
        );
      }
      return (await response.json()) as SendPushResult;
    },

    getWebDavProxyPath(path = "") {
      const cleanPath = path.replace(/^\//, "");
      return cleanPath ? `/api/webdav/${cleanPath}` : "/api/webdav/";
    },
  },

  auth: {
    async getSession() {
      const { data } = await createClient().auth.getSession();
      return (data.session as AuthSession | null) ?? null;
    },

    async getUserId() {
      const { data } = await createClient().auth.getSession();
      return data.session?.user?.id ?? null;
    },

    onAuthStateChange(cb) {
      const {
        data: { subscription },
      } = createClient().auth.onAuthStateChange((event, session) => {
        cb(event, (session as AuthSession | null) ?? null);
      });
      return () => subscription.unsubscribe();
    },

    async signInWithPassword(email, password, captchaToken) {
      return createClient().auth.signInWithPassword({
        email,
        password,
        options: captchaToken ? { captchaToken } : undefined,
      });
    },

    async signUpWithPassword(email, password, options) {
      return createClient().auth.signUp({
        email,
        password,
        options,
      });
    },

    async signOut() {
      return createClient().auth.signOut();
    },

    async updatePassword(password, nonce) {
      return createClient().auth.updateUser({ password, nonce });
    },

    async hasPassword() {
      const { data, error } = await createClient().rpc("has_password");
      if (error) throw new Error(error.message);
      return Boolean(data);
    },

    async signInWithOAuth(provider, redirectTo) {
      await createClient().auth.signInWithOAuth({
        provider: provider as Parameters<
          ReturnType<typeof createClient>["auth"]["signInWithOAuth"]
        >[0]["provider"],
        options: { redirectTo },
      });
    },

    async signInWithMagicLink(email, options) {
      return createClient().auth.signInWithOtp({ email, options });
    },

    async resendSignupConfirmation(email, options) {
      return createClient().auth.resend({
        type: "signup",
        email,
        options,
      });
    },

    async resetPasswordForEmail(email, options) {
      return createClient().auth.resetPasswordForEmail(email, options);
    },

    async reauthenticate() {
      return createClient().auth.reauthenticate();
    },

    async linkIdentity(options) {
      return createClient().auth.linkIdentity({
        provider: options.provider as never,
        options: {
          redirectTo: options.redirectTo,
          queryParams: options.queryParams,
        },
      });
    },

    async unlinkIdentity(identity) {
      return createClient().auth.unlinkIdentity(
        identity as Parameters<
          ReturnType<typeof createClient>["auth"]["unlinkIdentity"]
        >[0],
      );
    },

    async refreshSession() {
      const { data } = await createClient().auth.refreshSession();
      return (data.session as AuthSession | null) ?? null;
    },
  },
};
