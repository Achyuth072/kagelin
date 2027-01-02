"use client";

import React, { useEffect } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { ProjectActionsProvider } from "@/components/ProjectActionsProvider";
import { TaskActionsProvider } from "@/components/TaskActionsProvider";
import { HabitActionsProvider } from "@/components/habits/HabitActionsProvider";
import { PiPProvider } from "@/components/providers/PiPProvider";
import { VaultProvider } from "@/lib/vault/provider";
import { useBackAnchor } from "@/lib/hooks/useBackAnchor";
import { AUTH_STANDALONE_ROUTES, isAdminRoute } from "@/lib/auth/auth-routes";
import { purgeLegacyStorage } from "@/lib/storage-cleanup";

// Keep authenticated chrome out of bare/unauthenticated route graphs (e.g. /login).
const AuthenticatedAppShell = dynamic(
  () =>
    import("@/components/layout/AppShell").then(
      (mod) => mod.AuthenticatedAppShell,
    ),
  { ssr: false },
);

export function AppShellGate({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const isBareRoute =
    AUTH_STANDALONE_ROUTES.includes(pathname) || isAdminRoute(pathname);

  useBackAnchor();

  useEffect(() => {
    purgeLegacyStorage();
  }, []);

  return (
    <ProjectActionsProvider>
      <TaskActionsProvider>
        <HabitActionsProvider>
          <PiPProvider>
            <VaultProvider>
              {loading || !user || isBareRoute ? (
                <>{children}</>
              ) : (
                <AuthenticatedAppShell>{children}</AuthenticatedAppShell>
              )}
            </VaultProvider>
          </PiPProvider>
        </HabitActionsProvider>
      </TaskActionsProvider>
    </ProjectActionsProvider>
  );
}
