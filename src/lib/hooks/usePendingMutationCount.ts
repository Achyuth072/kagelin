"use client";

import { useMutationState } from "@tanstack/react-query";

/**
 * Returns the count of pending/paused mutations in the hydrated MutationCache.
 * Updates reactively as mutations enqueue, hydrate after reload, restore from
 * a Parked queue, or drain on reconnect.
 */
export function usePendingMutationCount(): number {
  const pendingMutations = useMutationState({
    filters: { status: "pending" },
  });
  return pendingMutations.length;
}
