import type { MaybeUnreadable } from "@/lib/crypto/unreadable";
import type {
  CalDavPendingDelete,
  Project,
  SubtaskSummary,
  Task,
} from "@/lib/types/task";
import type { Habit, HabitEntry } from "@/lib/types/habit";
import type { CalendarEvent } from "@/lib/types/calendar-event";
import type {
  ExternalCalendar,
  UpdateExternalCalendarInput,
} from "@/lib/types/external-calendar";
import type { FocusLog } from "@/lib/types/focus";
import type { Profile } from "@/lib/types/profile";
import type { BackupData } from "@/lib/backup/types";
import type { OAuthProviderId } from "@/lib/auth/providers";

export interface SendPushParams {
  endpoint?: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface LabelRecord extends MaybeUnreadable {
  id: string;
  user_id?: string;
  name: string | null;
  color?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface UserTimerStateRow {
  id?: string;
  user_id?: string;
  mode?: string;
  remaining_seconds?: number;
  is_running?: boolean;
  active_task_id?: string | null;
  active_habit_id?: string | null;
  ends_at?: string | null;
  source_device_id?: string | null;
  completed_sessions?: number;
  settings?: unknown;
  updated_at?: string;
  [key: string]: unknown;
}

export type TaskListFilter = "today" | "p1";

export type DeploymentMode = "cloud" | "self-hosted";

export interface DeploymentCapabilities {
  mode: DeploymentMode;
  version: string;
  setupComplete: boolean;
  registrationOpen: boolean;
  e2eeEnabled: boolean;
  vapidPublicKey: string | null;
  resetPasswordEnvActive: boolean;
  requestIsHttps: boolean;
  diagnostics?: {
    schemaVersion: number;
    walMode: string;
    pushSubscriptions: number;
    lastPushTickAt: string | null;
  };
}

export interface AuthErrorLike {
  message: string;
  code?: string;
  status?: number;
}

export interface PasswordReauth {
  nonce?: string;
  currentPassword?: string;
}

export interface AuthSession {
  access_token?: string;
  user: {
    id: string;
    email?: string;
    identities?: Array<{
      id: string;
      provider: string;
      [key: string]: unknown;
    }>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface TaskLabelLink {
  task_id: string;
  label_id: string;
}

export interface UpdateConcurrencyOptions {
  expectedVersion?: number;
}

export interface TasksRepository {
  listProjects(options?: { isArchived?: boolean }): Promise<Project[]>;
  getProject(id: string): Promise<Project | null>;
  getInboxProject(): Promise<Project | null>;
  createProject(input: Record<string, unknown>): Promise<Project>;
  updateProject(
    id: string,
    updates: Record<string, unknown>,
    options?: UpdateConcurrencyOptions,
  ): Promise<Project>;
  deleteProject(id: string): Promise<void>;
  deleteProjects(ids: string[]): Promise<void>;

  listTasks(options?: {
    projectId?: string | null;
    filter?: TaskListFilter;
    showCompleted?: boolean;
    includeSubtasks?: boolean;
    seriesId?: string;
    focusPicker?: { startISO: string; endISO: string };
  }): Promise<Array<Task & { projects?: { is_archived: boolean } | null }>>;
  listSubtaskSummaries(): Promise<
    Array<SubtaskSummary & { parent_id: string }>
  >;
  getTask(id: string): Promise<Task | null>;
  listSubtasks(
    parentId: string,
    options?: { ordered?: boolean },
  ): Promise<Task[]>;
  getMaxDayOrder(userId: string): Promise<number>;
  findOpenRecurringDuplicates(params: {
    userId: string;
    projectId: string | null;
    dueDateIso: string;
  }): Promise<Array<{ id: string; content: string | null }>>;
  createTask(
    input: Record<string, unknown>,
    options: { returning: false },
  ): Promise<void>;
  createTask(
    input: Record<string, unknown>,
    options?: { returning?: true },
  ): Promise<Task>;
  createTasks(
    inputs: Record<string, unknown>[],
    options: { returning: false },
  ): Promise<void>;
  createTasks(
    inputs: Record<string, unknown>[],
    options?: { returning?: true },
  ): Promise<Task[]>;
  updateTask(
    id: string,
    updates: Record<string, unknown>,
    options?: UpdateConcurrencyOptions,
  ): Promise<Task>;
  updateTasks(ids: string[], updates: Record<string, unknown>): Promise<void>;
  moveTasksToInbox(projectId: string): Promise<void>;
  deleteTasksForProject(projectId: string): Promise<void>;
  deleteCompletedTasks(userId: string): Promise<void>;
  deleteTask(id: string): Promise<void>;
  deleteTasks(ids: string[]): Promise<void>;

  listLabels(): Promise<LabelRecord[]>;
  createLabel(input: Record<string, unknown>): Promise<LabelRecord>;
  listTaskLabels(): Promise<TaskLabelLink[]>;
  upsertTaskLabels(rows: TaskLabelLink[]): Promise<void>;
  deleteTaskLabelsForTask(taskId: string): Promise<void>;

  listTasksByRemoteCalendar(calendarId: string): Promise<Task[]>;
  listPendingTasks(calendarId: string): Promise<Task[]>;
  batchUpsertSyncedTasks(rows: Record<string, unknown>[]): Promise<void>;
  compareAndClearTaskSyncState(
    id: string,
    expectedUpdatedAt: string,
    updates: { remote_id?: string; etag?: string; sync_state: null },
  ): Promise<boolean>;
  listPendingDeletes(calendarId: string): Promise<CalDavPendingDelete[]>;
  enqueuePendingDeletes(
    rows: Array<{
      remote_calendar_id: string;
      remote_id: string;
      etag: string | null;
    }>,
  ): Promise<void>;
  removePendingDelete(id: string): Promise<void>;
  unlinkProjectTasks(projectId: string): Promise<void>;
}

export interface HabitsRepository {
  listHabits(options?: {
    includeArchived?: boolean;
    ordered?: boolean;
  }): Promise<Habit[]>;
  listHabitEntries(habitIds: string[]): Promise<HabitEntry[]>;
  getMaxSortOrder(userId: string): Promise<number>;
  createHabit(input: Record<string, unknown>): Promise<Habit>;
  updateHabit(
    id: string,
    updates: Record<string, unknown>,
    options?: UpdateConcurrencyOptions,
  ): Promise<Habit>;
  deleteHabit(id: string): Promise<void>;
  reorderHabits(
    updates: Array<{ id: string; sort_order: number }>,
  ): Promise<void>;
  findHabitEntryId(habitId: string, date: string): Promise<string | null>;
  findHabitEntryIds(
    habitIds: string[],
    dates: string[],
  ): Promise<Array<{ id: string; habit_id: string; date: string }>>;
  upsertHabitEntry(input: Record<string, unknown>): Promise<HabitEntry>;
  insertHabitEntries(inputs: Record<string, unknown>[]): Promise<void>;
  upsertHabitEntries(inputs: Record<string, unknown>[]): Promise<void>;
  deleteHabitEntry(habitId: string, date: string): Promise<void>;
  deleteRestHabitEntries(
    habitIds: string[],
    dates: string[],
    restValue: number,
  ): Promise<void>;
  createHabitImport(input: Record<string, unknown>): Promise<void>;
}

export interface CalendarTaskRow {
  id: string;
  content: string | null;
  do_date: string | null;
  due_date: string | null;
  project_id: string | null;
  projects: { color: string } | { color: string }[] | null;
}

export interface CalendarRepository {
  listEvents(options?: {
    startIso?: string;
    endIso?: string;
    isArchived?: boolean;
  }): Promise<CalendarEvent[]>;
  listCalendarTasks(): Promise<CalendarTaskRow[]>;
  listIcsUids(userId: string): Promise<string[]>;
  getEvent(id: string): Promise<CalendarEvent | null>;
  createEvent(input: Record<string, unknown>): Promise<CalendarEvent>;
  updateEvent(
    id: string,
    updates: Record<string, unknown>,
    options?: UpdateConcurrencyOptions,
  ): Promise<CalendarEvent>;
  deleteEvent(id: string): Promise<void>;
  findFirstBidirectionalCalendarId(userId: string): Promise<string | null>;
  listExternalCalendars(): Promise<ExternalCalendar[]>;
  getExternalCalendar(id: string): Promise<ExternalCalendar | null>;
  updateExternalCalendar(
    id: string,
    patch: Partial<UpdateExternalCalendarInput>,
  ): Promise<void>;
  upsertExternalCalendar(input: Record<string, unknown>): Promise<void>;
  deleteExternalCalendar(id: string): Promise<void>;
  listEventsByRemoteCalendar(calendarId: string): Promise<CalendarEvent[]>;
  listPendingEvents(calendarId: string): Promise<CalendarEvent[]>;
  batchUpsertEvents(rows: Record<string, unknown>[]): Promise<void>;
  compareAndClearEventSyncState(
    id: string,
    expectedUpdatedAt: string,
    updates: { remote_id?: string; etag?: string; sync_state: null },
  ): Promise<boolean>;
}

export interface FocusRepository {
  listFocusLogs(options?: {
    startIso?: string;
    endIso?: string;
    limit?: number;
    ascending?: boolean;
  }): Promise<FocusLog[]>;
  hasFocusLog(): Promise<boolean>;
  countFocusLogsSince(startIso: string): Promise<number>;
  getFocusTotalSecondsSince(startIso: string): Promise<number>;
  listCompletedTaskTimestamps(options: {
    startIso: string;
    userId?: string;
  }): Promise<Array<{ completed_at: string | null }>>;
  listStatsTasks(userId: string): Promise<
    Array<{
      is_completed: boolean;
      completed_at: string | null;
      project_id: string | null;
      priority: 1 | 2 | 3 | 4;
    }>
  >;
  listStatsHabitEntries(
    startDate?: string,
  ): Promise<Array<{ habit_id: string; date: string; value: number }>>;
  listStatsHabits(): Promise<
    Array<{
      id: string;
      habit_type: Habit["habit_type"];
      target_type: Habit["target_type"];
      target_value: number | null;
    }>
  >;
  createFocusLog(input: Record<string, unknown>): Promise<void>;
  getTimerState(userId: string): Promise<UserTimerStateRow | null>;
  upsertTimerState(row: Record<string, unknown>): Promise<void>;
  updateTimerState(
    userId: string,
    updates: Record<string, unknown>,
  ): Promise<void>;
  getServerNowMs(): Promise<number | null>;
  claimTimerCompletion(
    userId: string,
    expectedEndsAt: string,
    nextState?: Record<string, unknown>,
  ): Promise<boolean>;
  subscribeTimerUpdates(
    userId: string,
    onRemoteRow: (row: Record<string, unknown>) => void,
    onSubscribed?: () => void,
  ): () => void;
}

export interface SendPushResult {
  success: boolean;
  sentCount: number;
  failedCount: number;
  endpointMatched?: boolean;
}

export interface ProfileRepository {
  getProfile(userId: string): Promise<Profile | null>;
  updateProfile(
    userId: string,
    updates: Record<string, unknown>,
  ): Promise<void>;
  collectBackup(): Promise<BackupData>;
  replaceBackup(userId: string, data: BackupData): Promise<number>;
  upsertBackupProfile(profile: Record<string, unknown>): Promise<void>;
  insertBackupRows(
    table: string,
    rows: Record<string, unknown>[],
    options?: { ignoreDuplicateConflict?: boolean },
  ): Promise<void>;
  clearAccountData(userId: string): Promise<void>;
  syncPushSubscription(subscription: PushSubscription): Promise<unknown>;
  removePushSubscription(endpoint: string): Promise<unknown>;
  sendPushNotification(params: SendPushParams): Promise<SendPushResult>;
  getWebDavProxyPath(path?: string): string;
  getCalDavProxyBasePath(): string;
}

export interface AuthRepository {
  getSession(): Promise<AuthSession | null>;
  getUserId(): Promise<string | null>;
  onAuthStateChange(
    cb: (event: string, session: AuthSession | null) => void,
  ): () => void;
  signInWithPassword(
    email: string,
    password: string,
    captchaToken?: string,
  ): Promise<{ error: AuthErrorLike | null }>;
  signUpWithPassword(
    email: string,
    password: string,
    options?: { emailRedirectTo?: string; captchaToken?: string },
  ): Promise<{ error: AuthErrorLike | null }>;
  signOut(options?: {
    scope?: "local" | "global";
  }): Promise<{ error: AuthErrorLike | null }>;
  updatePassword(
    password: string,
    reauth?: PasswordReauth,
  ): Promise<{ error: AuthErrorLike | null }>;
  hasPassword(): Promise<boolean>;
  setupOwner?(
    email: string,
    password: string,
  ): Promise<{ error: AuthErrorLike | null }>;
  signInWithOAuth?(
    provider: OAuthProviderId,
    redirectTo: string,
  ): Promise<void>;
  signInWithMagicLink?(
    email: string,
    options: { emailRedirectTo: string; captchaToken: string },
  ): Promise<{ error: AuthErrorLike | null }>;
  resendSignupConfirmation?(
    email: string,
    options: { emailRedirectTo: string; captchaToken?: string },
  ): Promise<{ error: AuthErrorLike | null }>;
  resetPasswordForEmail?(
    email: string,
    options: { redirectTo: string; captchaToken: string },
  ): Promise<{ error: AuthErrorLike | null }>;
  reauthenticate?(): Promise<{ error: AuthErrorLike | null }>;
  linkIdentity?(options: {
    provider: OAuthProviderId;
    redirectTo: string;
    queryParams?: Record<string, string>;
  }): Promise<{ error: AuthErrorLike | null }>;
  unlinkIdentity?(identity: unknown): Promise<{ error: AuthErrorLike | null }>;
  refreshSession?(): Promise<AuthSession | null>;
}

export interface DataAdapter {
  tasks: TasksRepository;
  habits: HabitsRepository;
  calendar: CalendarRepository;
  focus: FocusRepository;
  profile: ProfileRepository;
  auth: AuthRepository;
  getCapabilities(): Promise<DeploymentCapabilities>;
}
