"use client";

import React, { useState, useRef, useLayoutEffect, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { useAuth } from "@/components/AuthProvider";
import { CompletedTasksProvider } from "@/components/CompletedTasksProvider";
import {
  TaskActionsProvider,
  useTaskActions,
} from "@/components/TaskActionsProvider";
import {
  ProjectActionsProvider,
  useProjectActions,
} from "@/components/ProjectActionsProvider";
import { useBackAnchor } from "@/lib/hooks/useBackAnchor";
import { AUTH_STANDALONE_ROUTES, isAdminRoute } from "@/lib/auth/auth-routes";
import { PiPProvider } from "@/components/providers/PiPProvider";
import {
  SidebarProvider,
  SidebarInset,
  useSidebar,
} from "@/components/ui/sidebar";
import { AppSidebar as SidebarComponent } from "@/components/layout/AppSidebar";
import { MobileNav as MobileNavComponent } from "@/components/layout/MobileNav";
import { Header as HeaderComponent } from "@/components/layout/Header";

// Memoize core UI shells to prevent re-renders when global modal state changes (PERF-01)
const AppSidebar = React.memo(SidebarComponent);
const MobileNav = React.memo(MobileNavComponent);
const Header = React.memo(HeaderComponent);
import {
  HabitActionsProvider,
  useHabitActions,
} from "@/components/habits/HabitActionsProvider";
import { GlobalHotkeys } from "@/components/layout/GlobalHotkeys";
import { useMigrationStrategy } from "@/lib/hooks/useMigrationStrategy";
import { LoaderOverlay } from "@/components/ui/loader-overlay";
import { MigrationStuckBanner } from "@/components/onboarding/MigrationStuckBanner";
import { SelfHostedBanners } from "@/components/SelfHostedBanners";
import { EncryptionGate } from "@/components/encryption/EncryptionGate";
import { VaultProvider } from "@/lib/vault/provider";

import { cn } from "@/lib/utils";
import { useUiStore } from "@/lib/store/uiStore";
import { purgeLegacyStorage } from "@/lib/storage-cleanup";
import {
  prefetchChangelog,
  invalidateChangelogCache,
  isNewerThan,
  fetchLatestVersion,
  RELEASE_CHANNEL,
} from "@/lib/changelog-cache";
import { useCalendarStore } from "@/lib/calendar/store";
import { useWeeklyBackup } from "@/lib/hooks/useWeeklyBackup";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { Toaster } from "@/components/ui/toaster";
import { useIsBoardViewOnTasks } from "@/lib/hooks/useIsBoardViewOnTasks";
import { useActiveBanner } from "@/components/bannerSlot";
import { trackSignupCompleted, trackAppOpened } from "@/lib/telemetry/client";

const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "0.0.0";

const TaskSheet = dynamic(() => import("@/components/tasks/TaskSheet"), {
  ssr: false,
});
const ThreeStrikePrompt = dynamic(
  () =>
    import("@/components/tasks/ThreeStrikePrompt").then(
      (mod) => mod.ThreeStrikePrompt,
    ),
  { ssr: false },
);
const HabitSheet = dynamic(
  () => import("@/components/habits/HabitSheet").then((mod) => mod.HabitSheet),
  { ssr: false },
);
const CommandMenu = dynamic(
  () => import("@/components/command-menu").then((mod) => mod.CommandMenu),
  { ssr: false },
);
const OfflineIndicator = dynamic(
  () =>
    import("@/components/OfflineIndicator").then((mod) => mod.OfflineIndicator),
  { ssr: false },
);
const DemoBar = dynamic(
  () => import("@/components/DemoBar").then((mod) => mod.DemoBar),
  { ssr: false },
);
const ShortcutsHelp = dynamic(
  () =>
    import("@/components/ui/ShortcutsHelp").then((mod) => mod.ShortcutsHelp),
  { ssr: false },
);
const CreateProjectDialog = dynamic(
  () =>
    import("@/components/projects/CreateProjectDialog").then(
      (mod) => mod.CreateProjectDialog,
    ),
  { ssr: false },
);
const FloatingTimer = dynamic(
  () => import("@/components/FloatingTimer").then((mod) => mod.FloatingTimer),
  { ssr: false },
);
const ChangelogPopup = dynamic(
  () =>
    import("@/components/ui/ChangelogPopup").then((mod) => mod.ChangelogPopup),
  { ssr: false },
);
const CreateEventDialog = dynamic(
  () =>
    import("@/components/calendar/CreateEventDialog").then(
      (mod) => mod.CreateEventDialog,
    ),
  { ssr: false },
);

const ProjectDialogs = dynamic(
  () =>
    import("@/components/projects/ProjectDialogs").then(
      (mod) => mod.ProjectDialogs,
    ),
  { ssr: false },
);
const ArchivedProjectsDialog = dynamic(
  () =>
    import("@/components/projects/ArchivedProjectsDialog").then(
      (mod) => mod.ArchivedProjectsDialog,
    ),
  { ssr: false },
);
const TelemetryConsentPrompt = dynamic(
  () =>
    import("@/components/telemetry/TelemetryConsentPrompt").then(
      (mod) => mod.TelemetryConsentPrompt,
    ),
  { ssr: false },
);
const ConflictReviewDialog = dynamic(
  () =>
    import("@/components/sync/ConflictReviewDialog").then(
      (mod) => mod.ConflictReviewDialog,
    ),
  { ssr: false },
);

interface AppShellProps {
  children: React.ReactNode;
}

function ChangelogPopupWatcher() {
  const lastDismissedVersion = useUiStore(
    (state) => state.lastDismissedVersion,
  );
  const setLastDismissedVersion = useUiStore(
    (state) => state.setLastDismissedVersion,
  );
  const isChangelogOpen = useUiStore((state) => state.isChangelogOpen);
  const setChangelogOpen = useUiStore((state) => state.setChangelogOpen);
  const setHasChangelogUpdate = useUiStore(
    (state) => state.setHasChangelogUpdate,
  );
  const [serverVersion, setServerVersion] = useState<string | null>(null);

  useEffect(() => {
    prefetchChangelog();
  }, []);

  useEffect(() => {
    const checkForUpdates = async () => {
      try {
        const info = await fetchLatestVersion();
        if (!info) return;
        if (RELEASE_CHANNEL === "stable" && info.channel !== "stable") return;
        setServerVersion((prev) => {
          if (prev !== info.version) {
            invalidateChangelogCache();
          }
          return info.version;
        });
      } catch {}
    };

    checkForUpdates();
    const interval = setInterval(checkForUpdates, 5 * 60 * 1000);
    const onVisible = () => {
      if (!document.hidden) checkForUpdates();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const effectiveVersion = serverVersion || APP_VERSION;
  const hasNewVersion = isNewerThan(effectiveVersion, lastDismissedVersion);

  useEffect(() => {
    setHasChangelogUpdate(hasNewVersion);
  }, [hasNewVersion, setHasChangelogUpdate]);

  return (
    <ChangelogPopup
      open={isChangelogOpen}
      onOpenChange={(val) => {
        if (!val) {
          setChangelogOpen(false);
          setLastDismissedVersion(effectiveVersion);
        }
      }}
    />
  );
}

const GlobalOverlays = React.memo(function GlobalOverlays({
  commandOpen,
  onCommandOpenChange,
  isFocus,
}: {
  commandOpen: boolean;
  onCommandOpenChange: (open: boolean) => void;
  isFocus: boolean;
}) {
  const { isAddTaskOpen, closeAddTask } = useTaskActions();
  const { isHabitSheetOpen, editingHabit, initialTab, closeHabitSheet } =
    useHabitActions();
  const { isCreateEventOpen, closeCreateEvent, defaultDate, selectedEvent } =
    useCalendarStore();
  const { isCreateProjectOpen, closeCreateProject } = useProjectActions();
  const isShortcutsHelpOpen = useUiStore((state) => state.isShortcutsHelpOpen);
  const setShortcutsHelpOpen = useUiStore(
    (state) => state.setShortcutsHelpOpen,
  );
  const isArchivedProjectsOpen = useUiStore(
    (state) => state.isArchivedProjectsOpen,
  );
  const setArchivedProjectsOpen = useUiStore(
    (state) => state.setArchivedProjectsOpen,
  );
  const isBoardViewOnTasks = useIsBoardViewOnTasks();

  return (
    <>
      <TaskSheet open={isAddTaskOpen} onClose={closeAddTask} />
      <ThreeStrikePrompt />
      <HabitSheet
        open={isHabitSheetOpen}
        onClose={closeHabitSheet}
        initialHabit={editingHabit}
        initialTab={initialTab}
      />
      <CreateProjectDialog
        open={isCreateProjectOpen}
        onOpenChange={closeCreateProject}
      />
      <ProjectDialogs />
      <CommandMenu open={commandOpen} onOpenChange={onCommandOpenChange} />
      <ShortcutsHelp
        open={isShortcutsHelpOpen}
        onOpenChange={setShortcutsHelpOpen}
        isBoardViewOnTasks={isBoardViewOnTasks}
      />
      <CreateEventDialog
        open={isCreateEventOpen}
        onOpenChange={(open) => {
          if (!open) closeCreateEvent();
        }}
        defaultDate={defaultDate}
        event={selectedEvent}
      />
      <ArchivedProjectsDialog
        open={isArchivedProjectsOpen}
        onOpenChange={setArchivedProjectsOpen}
      />
      <ConflictReviewDialog />
      <FloatingTimer />
      <ChangelogPopupWatcher />
      <ChangelogManualTrigger />
      {!isFocus && <TelemetryConsentPrompt />}
    </>
  );
});

function ChangelogManualTrigger() {
  const [forceVersion, setForceVersion] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    if (!params.has("changelog")) return null;
    return params.get("changelog") || APP_VERSION;
  });

  return (
    <ChangelogPopup
      open={forceVersion !== null}
      onOpenChange={(val) => {
        if (!val) setForceVersion(null);
      }}
    />
  );
}

function QuietChromeSync() {
  const { open, setOpen } = useSidebar();
  const quietChrome = useUiStore((s) => s.quietChrome);
  const setQuietChrome = useUiStore((s) => s.setQuietChrome);
  const prevOpenRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (quietChrome) {
      if (prevOpenRef.current === null) {
        prevOpenRef.current = open;
      }
      setOpen(false);
    } else if (prevOpenRef.current !== null) {
      setOpen(prevOpenRef.current);
      prevOpenRef.current = null;
    }
  }, [quietChrome, open, setOpen]);

  if (!quietChrome) return null;

  return (
    <button
      type="button"
      onClick={() => setQuietChrome(false)}
      className="hidden md:inline-flex fixed bottom-4 right-4 z-[var(--z-status)] items-center gap-1.5 h-7 px-2.5 rounded-lg bg-card border border-border text-[11px] font-mono text-muted-foreground hover:text-foreground hover:bg-accent"
      aria-label="Exit Quiet Chrome"
    >
      Quiet · [
    </button>
  );
}

function AppShellContent({ children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const isFocus = pathname === "/focus";
  const hideMobileNav = pathname === "/focus" || pathname === "/settings";
  const isFixedHeight =
    hideMobileNav ||
    pathname === "/" ||
    pathname === "/calendar" ||
    pathname === "/habits" ||
    pathname === "/notes";
  const hasTopBanner = useActiveBanner() !== null;

  // Must run inside EncryptionGate so converting guests set a passphrase
  // before local data is encrypted and uploaded.
  const { isMigrating, migrationStuck, exportSnapshot } =
    useMigrationStrategy();

  const setShortcutsHelpOpen = useUiStore(
    (state) => state.setShortcutsHelpOpen,
  );
  const setIsDesktop = useUiStore((state) => state.setIsDesktop);
  const [commandOpen, setCommandOpen] = useState(false);

  const isDesktop = useMediaQuery("(min-width: 768px)");
  useLayoutEffect(() => {
    setIsDesktop(isDesktop);
  }, [isDesktop, setIsDesktop]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.visualViewport) return;
    const vv = window.visualViewport;
    let frameId: number | null = null;
    const updateHeight = () => {
      frameId = null;
      if (vv.scale !== 1) return;
      document.documentElement.style.setProperty(
        "--visual-viewport-height",
        `${Math.round(vv.height)}px`,
      );
    };
    const scheduleUpdate = () => {
      if (frameId === null) {
        frameId = window.requestAnimationFrame(updateHeight);
      }
    };
    updateHeight();
    vv.addEventListener("resize", scheduleUpdate);
    vv.addEventListener("scroll", scheduleUpdate);
    window.addEventListener("orientationchange", scheduleUpdate);
    return () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      vv.removeEventListener("resize", scheduleUpdate);
      vv.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("orientationchange", scheduleUpdate);
      document.documentElement.style.removeProperty("--visual-viewport-height");
    };
  }, []);

  useWeeklyBackup();

  useEffect(() => {
    trackAppOpened();

    const routes = [
      "/",
      "/habits",
      "/calendar",
      "/stats",
      "/focus",
      "/settings",
      "/notes",
    ];
    const PREFETCH_COOLDOWN_MS = 5 * 60 * 1000;
    let lastPrefetchAt = 0;
    let cancelPrefetch: (() => void) | undefined;

    const prefetchRoutes = () => {
      lastPrefetchAt = Date.now();
      routes.forEach((route) => {
        try {
          router.prefetch(route);
        } catch {}
      });
    };

    const schedulePrefetch = () => {
      cancelPrefetch?.();
      if (typeof window !== "undefined" && "requestIdleCallback" in window) {
        const handle = (window as Window).requestIdleCallback(prefetchRoutes, {
          timeout: 1500,
        });
        cancelPrefetch = () => (window as Window).cancelIdleCallback(handle);
      } else {
        const timer = setTimeout(prefetchRoutes, 1500);
        cancelPrefetch = () => clearTimeout(timer);
      }
    };

    schedulePrefetch();

    const onVisibilityChange = () => {
      if (
        !document.hidden &&
        Date.now() - lastPrefetchAt >= PREFETCH_COOLDOWN_MS
      ) {
        schedulePrefetch();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    const params = new URLSearchParams(window.location.search);
    if (params.get("signup") === "1") {
      trackSignupCompleted();
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("signup");
      window.history.replaceState({}, "", cleanUrl.toString());
    }

    return () => {
      cancelPrefetch?.();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [router]);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el && el.scrollTop !== 0) {
      el.scrollTop = 0;
    }
  }, [pathname]);

  return (
    <CompletedTasksProvider>
      {isMigrating && <LoaderOverlay message="Migrating guest data..." />}
      {migrationStuck && (
        <MigrationStuckBanner onExport={() => void exportSnapshot()} />
      )}
      <SelfHostedBanners />
      <SidebarProvider defaultOpen={true}>
        <QuietChromeSync />
        <GlobalHotkeys
          setCommandOpen={setCommandOpen}
          setHelpOpen={setShortcutsHelpOpen}
          commandOpen={commandOpen}
        />
        {!hideMobileNav && <Header setCommandOpen={setCommandOpen} />}

        {!isFocus && <AppSidebar onOpenSearch={() => setCommandOpen(true)} />}

        <SidebarInset
          className="relative"
          style={
            {
              "--offline-banner-top": hideMobileNav
                ? "env(safe-area-inset-top, 0px)"
                : "var(--mobile-header-height)",
              "--mobile-page-height": `calc(var(--visual-viewport-height, 100dvh) - var(--mobile-header-height) - ${hasTopBanner ? "var(--offline-banner-height)" : "0px"} - var(--mobile-nav-height))`,
            } as React.CSSProperties
          }
        >
          <div
            ref={scrollContainerRef}
            data-testid="scroll-container"
            className={cn(
              "flex-1 w-full min-w-0 md:pt-0 md:pb-0",
              isFixedHeight
                ? "overflow-hidden"
                : "overflow-y-auto overflow-x-hidden scrollbar-hide",
              !hideMobileNav &&
                !hasTopBanner &&
                "pt-[var(--mobile-header-height)]",
              !hideMobileNav &&
                hasTopBanner &&
                "pt-[calc(var(--mobile-header-height)+var(--offline-banner-height))]",
              hideMobileNav &&
                hasTopBanner &&
                "pt-[var(--offline-banner-height)]",
            )}
          >
            {children}
            {!isFixedHeight && (
              <div
                className="h-[calc(var(--mobile-nav-height)+0.5rem)] w-full flex-none md:hidden"
                aria-hidden="true"
              />
            )}
          </div>
          <OfflineIndicator />
          {!isFocus && <DemoBar />}
        </SidebarInset>

        {!hideMobileNav && <MobileNav />}

        <GlobalOverlays
          commandOpen={commandOpen}
          onCommandOpenChange={setCommandOpen}
          isFocus={isFocus}
        />
        <Toaster />
      </SidebarProvider>
    </CompletedTasksProvider>
  );
}

export function AuthenticatedAppShell({ children }: AppShellProps) {
  return (
    <EncryptionGate>
      <AppShellContent>{children}</AppShellContent>
    </EncryptionGate>
  );
}

export default function AppShell({ children }: AppShellProps) {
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
