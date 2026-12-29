"use client";
import React, { useEffect, useState } from "react";

import {
  MoreVertical,
  Timer,
  CheckCircle2,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  FileText,
} from "lucide-react";
import Link from "next/link";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useRouter, usePathname } from "next/navigation";
import { useTimerStore } from "@/lib/store/timerStore";
import { useCompletedTasks } from "@/components/CompletedTasksProvider";
import { useActiveTask } from "@/lib/hooks/useActiveTask";
import { useHabit } from "@/lib/hooks/useHabits";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useShortcutTips } from "@/lib/hooks/useShortcutTips";
import {
  prefetchChangelog,
  isNewerThan,
  fetchLatestVersion,
  RELEASE_CHANNEL,
} from "@/lib/changelog-cache";
import { useUiStore } from "@/lib/store/uiStore";
import { SyncIndicator } from "@/components/ui/SyncIndicator";
import { ReadableText } from "@/components/encryption/ReadableText";
import { isSelfHostedMode } from "@/lib/data";

const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "0.0.0";
const LINK_PREFETCH =
  isSelfHostedMode() || process.env.NEXT_PUBLIC_IS_CAPACITOR === "true"
    ? undefined
    : true;

const HeaderTimer = React.memo(function HeaderTimer() {
  const remainingSeconds = useTimerStore((s) => s.state.remainingSeconds);
  const isRunning = useTimerStore((s) => s.state.isRunning);
  const activeTaskId = useTimerStore((s) => s.state.activeTaskId);
  const activeHabitId = useTimerStore((s) => s.state.activeHabitId);
  const { trigger } = useHaptic();
  const router = useRouter();
  const { data: activeTask } = useActiveTask(activeTaskId);
  const { data: activeHabit } = useHabit(activeHabitId ?? null);

  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  const displayTime = `${minutes}:${seconds.toString().padStart(2, "0")}`;

  return (
    <button
      onPointerDown={() => trigger("toggle")}
      onClick={() => {
        router.push("/focus");
      }}
      className="flex items-center gap-2 px-3 py-2 min-h-[40px] rounded-lg bg-transparent hover:bg-accent/40 active:scale-95 transition-[color,background-color,border-color,transform] duration-150 outline-none min-w-0"
    >
      <Timer
        strokeWidth={2.25}
        className={`h-5 w-5 shrink-0 ${
          isRunning
            ? "text-primary animate-pulse motion-reduce:animate-none"
            : "text-muted-foreground"
        }`}
      />
      <div className="flex flex-col items-start text-left min-w-0">
        <span
          className={`text-base font-mono font-semibold tabular-nums leading-none ${
            isRunning ? "text-primary" : "text-muted-foreground"
          }`}
        >
          {displayTime}
        </span>
        {activeTask ? (
          <span className="text-xs text-muted-foreground truncate max-w-full">
            <ReadableText text={activeTask.content} />
          </span>
        ) : activeHabit ? (
          <span className="text-xs text-muted-foreground truncate max-w-full">
            <ReadableText text={activeHabit.name} />
          </span>
        ) : null}
      </div>
    </button>
  );
});

interface HeaderProps {
  setCommandOpen: (open: boolean) => void;
}

export const Header = React.memo(function Header({
  setCommandOpen,
}: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { openSheet } = useCompletedTasks();
  const { trigger } = useHaptic();
  const { recordMouseAction } = useShortcutTips();
  const lastDismissedVersion = useUiStore((s) => s.lastDismissedVersion);
  const setChangelogOpen = useUiStore((s) => s.setChangelogOpen);
  const [serverVersion, setServerVersion] = useState<string | null>(null);

  const isTasksPage = pathname === "/";

  useEffect(() => {
    prefetchChangelog();
    const check = async () => {
      try {
        const info = await fetchLatestVersion();
        if (!info) return;
        // Stable builds should not react to preview-only releases.
        if (RELEASE_CHANNEL === "stable" && info.channel !== "stable") return;
        setServerVersion((prev) => {
          if (prev !== info.version) return info.version;
          return prev;
        });
      } catch {
        // ignore
      }
    };
    check();
    const interval = setInterval(check, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  const effectiveVersion = serverVersion || APP_VERSION;
  const hasNewVersion = isNewerThan(effectiveVersion, lastDismissedVersion);

  return (
    <header className="fixed top-0 left-0 right-0 z-40 flex items-center justify-between h-[var(--mobile-header-height)] px-4 pt-[env(safe-area-inset-top,0px)] border-b bg-sidebar md:hidden">
      <div className="flex items-center gap-1.5 shrink-0">
        <SidebarTrigger className="relative h-9 w-9 before:absolute before:-inset-1 md:before:hidden before:content-[''] active:scale-95 transition-[color,background-color,border-color,transform] duration-150 [&_svg]:stroke-[2.25px]" />
        <SyncIndicator />
        {hasNewVersion && (
          <button
            type="button"
            onClick={() => setChangelogOpen(true)}
            className="relative flex items-center justify-center gap-1 min-h-9 min-w-9 rounded-lg px-2 py-1.5 text-foreground/70 hover:bg-accent before:absolute before:-inset-1 md:before:hidden before:content-[''] active:scale-95 transition-colors duration-150"
            aria-label="What's New — new version available"
          >
            <Sparkles className="h-4 w-4 shrink-0" strokeWidth={2.25} />
            <span className="h-1.5 w-1.5 rounded-full bg-brand animate-pulse motion-reduce:animate-none" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 flex-1 min-w-0 justify-end">
        <HeaderTimer />

        <div className="flex items-center gap-2 shrink-0">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="relative h-9 w-9 bg-transparent hover:bg-accent/40 before:absolute before:-inset-1 md:before:hidden before:content-[''] active:scale-95 transition-[color,background-color,border-color,transform] duration-150"
                onPointerDown={() => trigger("toggle")}
              >
                <MoreVertical className="h-5 w-5" strokeWidth={2.25} />
                <span className="sr-only">More options</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => {
                  trigger("toggle");
                  setCommandOpen(true);
                }}
              >
                <Search
                  className="h-4 w-4 mr-2 text-foreground/70"
                  strokeWidth={2.25}
                />
                Search
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link
                  href="/notes"
                  prefetch={LINK_PREFETCH}
                  onClick={() => trigger("toggle")}
                >
                  <FileText
                    className="h-4 w-4 mr-2 text-foreground/70"
                    strokeWidth={2.25}
                  />
                  Notes
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {isTasksPage && (
                <>
                  <DropdownMenuItem
                    onClick={() => {
                      trigger("toggle");
                      recordMouseAction("logbook");
                      openSheet();
                    }}
                  >
                    <CheckCircle2
                      className="h-4 w-4 mr-2 text-foreground/70"
                      strokeWidth={2.25}
                    />
                    Completed Tasks
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem
                onClick={() => {
                  trigger("toggle");
                  router.push("/settings");
                }}
              >
                <SettingsIcon className="h-4 w-4 mr-2" strokeWidth={2.25} />
                Settings
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
});
