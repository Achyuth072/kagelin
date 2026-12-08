import { mockStore } from "@/lib/mock/mock-store";
import { useLocationHistoryStore } from "@/lib/store/locationHistoryStore";
import { pickBackupProfile, type BackupData } from "./types";

export function buildGuestBackupData(): BackupData {
  return {
    metadata: {
      version: 2,
      appVersion: process.env.NEXT_PUBLIC_APP_VERSION || "1.0.0",
      exportedAt: new Date().toISOString(),
    },
    tasks: mockStore.getTasks(),
    projects: mockStore.getProjects(),
    habits: mockStore.getHabits(),
    habit_entries: mockStore.getHabitEntries(),
    focus_logs: mockStore.getFocusLogs(),
    events: mockStore.getEvents(),
    labels: mockStore.getLabels?.() ?? [],
    task_labels: mockStore.getTaskLabels?.() ?? [],
    profiles: (mockStore.getProfiles?.() ?? []).map(pickBackupProfile),
    location_history: useLocationHistoryStore.getState().locations,
  };
}
