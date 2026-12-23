"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useOptionalAuth } from "@/components/AuthProvider";
import { getDeploymentPolicy } from "@/lib/data";

export interface ConnectedCalendarState {
  providers: string[];
  // Opted-in providers whose token was revoked.
  needsReconnect: string[];
}

async function fetchConnectedProviders(): Promise<ConnectedCalendarState> {
  const res = await fetch("/api/calendar/connected");
  if (!res.ok) return { providers: [], needsReconnect: [] };
  const data = await res.json();
  return {
    providers: data.providers ?? [],
    needsReconnect: data.needsReconnect ?? [],
  };
}

export function useConnectedCalendarProviders() {
  const isGuestMode = useOptionalAuth()?.isGuestMode ?? false;
  const { oauthCalendarEnabled } = getDeploymentPolicy(isGuestMode);

  return useQuery({
    queryKey: ["calendar-connected-providers"],
    queryFn: fetchConnectedProviders,
    staleTime: 30_000,
    enabled: oauthCalendarEnabled,
  });
}

export function useDisconnectCalendarProvider() {
  const queryClient = useQueryClient();

  return async (provider: string) => {
    await fetch(`/api/calendar/disconnect?provider=${provider}`, {
      method: "DELETE",
    });
    queryClient.invalidateQueries({
      queryKey: ["calendar-connected-providers"],
    });
    queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
  };
}
