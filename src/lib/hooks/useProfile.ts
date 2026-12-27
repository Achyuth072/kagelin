"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getDataAdapter } from "@/lib/data";
import { useAuth } from "@/components/AuthProvider";
import {
  Profile,
  UserSettings,
  DEFAULT_USER_SETTINGS,
  type EditableProfileFields,
} from "../types/profile";

export function useProfile(options?: { enabled?: boolean }) {
  const { user, isGuestMode } = useAuth();
  const queryClient = useQueryClient();
  const enabled = options?.enabled ?? true;

  const query = useQuery({
    queryKey: ["profile", user?.id],
    queryFn: async (): Promise<Profile | null> => {
      if (!user || isGuestMode) return null;

      const data = await getDataAdapter().profile.getProfile(user.id);
      if (!data) return null;

      // Ensure settings has defaults (deep merge notifications)
      const profile = data;
      return {
        ...profile,
        settings: {
          ...DEFAULT_USER_SETTINGS,
          ...profile.settings,
          notifications: {
            ...DEFAULT_USER_SETTINGS.notifications,
            ...(profile.settings?.notifications || {}),
          } as UserSettings["notifications"],
        },
      };
    },
    enabled: !!user && !isGuestMode && enabled,
  });

  const updateProfile = useMutation({
    mutationFn: async (updates: Partial<EditableProfileFields>) => {
      if (!user || isGuestMode) return;

      await getDataAdapter().profile.updateProfile(user.id, updates);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["profile", user?.id] });
    },
  });

  const updateSettings = useMutation({
    mutationFn: async (newSettings: Partial<UserSettings>) => {
      if (!user || isGuestMode) return;

      const cachedProfile = queryClient.getQueryData<Profile>([
        "profile",
        user?.id,
      ]);
      const baseProfile =
        cachedProfile ?? (await getDataAdapter().profile.getProfile(user.id));
      const currentSettings = baseProfile?.settings || DEFAULT_USER_SETTINGS;
      const mergedSettings: UserSettings = {
        ...DEFAULT_USER_SETTINGS,
        ...currentSettings,
        ...newSettings,
        notifications: {
          ...DEFAULT_USER_SETTINGS.notifications,
          ...(currentSettings.notifications || {}),
          ...(newSettings.notifications || {}),
        } as UserSettings["notifications"],
      };

      await getDataAdapter().profile.updateProfile(user.id, {
        settings: mergedSettings,
      });
      if (baseProfile) {
        queryClient.setQueryData<Profile>(["profile", user.id], {
          ...baseProfile,
          settings: mergedSettings,
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["profile", user?.id] });
    },
  });

  return {
    profile: query.data ?? null,
    isLoading: query.isLoading,
    updateProfile,
    updateSettings,
  };
}
