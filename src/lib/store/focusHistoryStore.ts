"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { randomUuid } from "@/lib/utils/uuid";

interface FocusSession {
  id: string;
  taskId: string | null;
  habitId?: string | null;
  duration: number; // in seconds
  completedAt: string; // ISO date string
}

interface FocusHistoryState {
  sessions: FocusSession[];
  addSession: (session: Omit<FocusSession, "id">) => void;
  clearHistory: () => void;
}

export const useFocusHistoryStore = create<FocusHistoryState>()(
  persist(
    (set) => ({
      sessions: [],
      addSession: (session) =>
        set((state) => ({
          sessions: [
            ...state.sessions,
            {
              ...session,
              id: randomUuid(),
            },
          ],
        })),
      clearHistory: () => set({ sessions: [] }),
    }),
    {
      name: "kanso-focus-history",
    },
  ),
);
