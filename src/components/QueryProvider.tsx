"use client";

import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { useState, useEffect } from "react";
import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import { getDataAdapter, isSelfHostedMode, type AuthSession } from "@/lib/data";
import { taskMutations } from "@/lib/mutations/task";
import { habitMutations } from "@/lib/mutations/habit";
import { calendarEventMutations } from "@/lib/mutations/calendar-event";
import { projectMutations } from "@/lib/mutations/project";
import { focusMutations } from "@/lib/mutations/focus";
import { asyncStoragePersister } from "@/lib/query-cache-purge";
import { HABIT_ENTRY_UPDATED } from "@/lib/habit-links";
import {
  isContentKeyUnavailableError,
  onServerKeySignal,
} from "@/lib/supabase/wrapClient";
import {
  isRecordNotFoundError,
  isVersionConflictError,
} from "@/lib/data/errors";
import { createAppMutationCache } from "@/lib/query-mutation-cache";
import { conflictCopyStore } from "@/lib/sync/conflict-copies";
import { parkAndPurgeOnExpiredSession } from "@/lib/sync/parked-queue";
import { handleServerKeySignal } from "@/lib/utils/mutation-error";
import { TASKS_UPDATED } from "@/lib/sw/notificationClickHandler";

const startupSessionCache = new WeakMap<
  QueryClient,
  Promise<AuthSession | null>
>();

// Shares the initial auth.getSession() call between AuthProvider and QueryProvider.onSuccess
// so boot issues one session lookup instead of two. Scoped per QueryClient for test isolation.
export function getStartupSession(
  client: QueryClient,
): Promise<AuthSession | null> {
  const existing = startupSessionCache.get(client);
  if (existing) return existing;
  const promise = getDataAdapter().auth.getSession();
  startupSessionCache.set(client, promise);
  return promise;
}

export function setMutationNetworkMode(client: QueryClient, isGuest: boolean) {
  const current = client.getDefaultOptions();
  client.setDefaultOptions({
    ...current,
    mutations: {
      ...current.mutations,
      networkMode: isGuest ? "always" : "online",
    },
  });
}

export default function QueryProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [queryClient] = useState(() => {
    const initialIsGuest =
      typeof window !== "undefined" &&
      localStorage.getItem("kanso_guest_mode") === "true";

    const client: QueryClient = new QueryClient({
      mutationCache: createAppMutationCache(() => client),
      defaultOptions: {
        queries: {
          staleTime: 1000 * 60 * 5,
          gcTime: 1000 * 60 * 60 * 24 * 7,
          retry: 2,
          refetchOnWindowFocus: true,
          networkMode: "offlineFirst",
        },
        mutations: {
          networkMode: initialIsGuest ? "always" : "online",
          // A purge does not stop a pending retry, which would reseal a discarded change after unlock.
          retry: (failureCount, error) =>
            failureCount < 1 &&
            !isContentKeyUnavailableError(error) &&
            !isVersionConflictError(error) &&
            !isRecordNotFoundError(error),
        },
      },
    });

    client.setMutationDefaults(["createTask"], {
      mutationFn: taskMutations.create,
      scope: { id: "tasks" },
    });
    client.setMutationDefaults(["createTasks"], {
      mutationFn: taskMutations.createMany,
      scope: { id: "tasks" },
    });
    client.setMutationDefaults(["toggleTask"], {
      mutationFn: taskMutations.toggle,
      scope: { id: "tasks" },
    });
    client.setMutationDefaults(["updateTask"], {
      mutationFn: taskMutations.update,
      scope: { id: "tasks" },
    });
    client.setMutationDefaults(["deleteTask"], {
      mutationFn: taskMutations.delete,
      scope: { id: "tasks" },
    });
    client.setMutationDefaults(["reorderTasks"], {
      mutationFn: taskMutations.reorder,
      scope: { id: "tasks" },
    });
    client.setMutationDefaults(["clearCompletedTasks"], {
      mutationFn: taskMutations.clearCompleted,
      scope: { id: "tasks" },
    });

    client.setMutationDefaults(["createHabit"], {
      mutationFn: habitMutations.create,
      scope: { id: "habits" },
    });
    client.setMutationDefaults(["updateHabit"], {
      mutationFn: habitMutations.update,
      scope: { id: "habits" },
    });
    client.setMutationDefaults(["deleteHabit"], {
      mutationFn: habitMutations.delete,
      scope: { id: "habits" },
    });
    client.setMutationDefaults(["markHabitComplete"], {
      mutationFn: habitMutations.markComplete,
      scope: { id: "habits" },
    });

    client.setMutationDefaults(["createCalendarEvent"], {
      mutationFn: calendarEventMutations.create,
      scope: { id: "calendar-events" },
    });
    client.setMutationDefaults(["updateCalendarEvent"], {
      mutationFn: calendarEventMutations.update,
      scope: { id: "calendar-events" },
    });
    client.setMutationDefaults(["deleteCalendarEvent"], {
      mutationFn: calendarEventMutations.delete,
      scope: { id: "calendar-events" },
    });

    client.setMutationDefaults(["createProject"], {
      mutationFn: projectMutations.create,
      scope: { id: "projects" },
    });
    client.setMutationDefaults(["updateProject"], {
      mutationFn: projectMutations.update,
      scope: { id: "projects" },
    });
    client.setMutationDefaults(["archiveProject"], {
      mutationFn: projectMutations.archive,
      scope: { id: "projects" },
    });

    client.setMutationDefaults(["logFocusSession"], {
      mutationFn: focusMutations.logSession,
    });

    return client;
  });

  useEffect(() => onServerKeySignal(handleServerKeySignal), []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return;
    const handler = (event: MessageEvent) => {
      const type = (event.data as { type?: string } | null)?.type;
      if (type === HABIT_ENTRY_UPDATED) {
        queryClient.invalidateQueries({ queryKey: ["habits"] });
        queryClient.invalidateQueries({ queryKey: ["stats-dashboard"] });
      } else if (type === TASKS_UPDATED) {
        queryClient.invalidateQueries({ queryKey: ["tasks"] });
        queryClient.invalidateQueries({ queryKey: ["stats-dashboard"] });
        queryClient.invalidateQueries({ queryKey: ["goal-progress"] });
        queryClient.invalidateQueries({ queryKey: ["heatmap-data"] });
      }
    };
    navigator.serviceWorker.addEventListener("message", handler);
    return () =>
      navigator.serviceWorker.removeEventListener("message", handler);
  }, [queryClient]);

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister: asyncStoragePersister,
        maxAge: 1000 * 60 * 60 * 24 * 7,
      }}
      onSuccess={() => {
        const isGuest =
          typeof window !== "undefined" &&
          localStorage.getItem("kanso_guest_mode") === "true";

        getStartupSession(queryClient)
          .then((session) => {
            const user = session?.user;
            if (user) {
              void conflictCopyStore.hydrate();
              // Cloud E2EE gates restore/resume on EncryptionGate unlock; self-hosted is handled in AuthProvider.
              if (!isSelfHostedMode() && isGuest) {
                queryClient.resumePausedMutations();
              }
            } else if (isGuest) {
              queryClient.resumePausedMutations();
            } else {
              parkAndPurgeOnExpiredSession(queryClient).catch((err) =>
                recordDiagnosticError(err),
              );
            }
          })
          .catch((err) => {
            // Never purge cached data or parked queue when offline prevents verifying the session.
            if (typeof navigator !== "undefined" && !navigator.onLine) {
              return;
            }
            recordDiagnosticError(err);
          });
      }}
    >
      {children}
    </PersistQueryClientProvider>
  );
}
