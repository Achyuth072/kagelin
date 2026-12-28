"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CheckSquare,
  Layers,
  Calendar,
  BarChart3,
  FileText,
  Plus,
} from "lucide-react";
import { useTaskActions } from "@/components/TaskActionsProvider";
import { useHabitActions } from "@/components/habits/HabitActionsProvider";
import { useCalendarStore } from "@/lib/calendar/store";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { isSelfHostedMode } from "@/lib/data";
import { notify } from "@/lib/notify";
import { useOptionalVault } from "@/lib/vault/provider";
import { createStandaloneNote } from "@/lib/vault/standalone";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const LINK_PREFETCH =
  isSelfHostedMode() || process.env.NEXT_PUBLIC_IS_CAPACITOR === "true"
    ? undefined
    : true;

const leftNavItems = [
  { label: "Tasks", icon: CheckSquare, path: "/" },
  { label: "Habits", icon: Layers, path: "/habits" },
];

const rightNavItems = [
  { label: "Calendar", icon: Calendar, path: "/calendar" },
  { label: "Stats", icon: BarChart3, path: "/stats" },
];

export function MobileNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { trigger, isPhone } = useHaptic();
  const { openAddTask } = useTaskActions();
  const { openAddHabit } = useHabitActions();
  const { openCreateEvent } = useCalendarStore();
  const vault = useOptionalVault();

  const [pickerOpen, setPickerOpen] = useState(false);

  const handleCreateNote = async () => {
    const adapter = vault?.adapter;
    if (!adapter || vault.status !== "ready") {
      notify.error("Local note storage is unavailable");
      return;
    }
    try {
      const { meta } = await createStandaloneNote(adapter);
      router.push(`/notes?path=${encodeURIComponent(meta.path)}`);
    } catch (err) {
      notify.error(
        err instanceof Error ? err.message : "Failed to create note",
      );
    }
  };

  const isHabitsPage = pathname === "/habits";
  const isCalendarPage = pathname === "/calendar";
  const isNotesPage = pathname === "/notes" || pathname.startsWith("/notes/");
  const isStatsPage = pathname === "/stats";

  const addAction = isHabitsPage
    ? { label: "New habit", onTrigger: () => openAddHabit() }
    : isCalendarPage
      ? { label: "New event", onTrigger: () => openCreateEvent() }
      : isNotesPage
        ? { label: "New note", onTrigger: () => void handleCreateNote() }
        : { label: "New task", onTrigger: () => openAddTask() };

  const quickPickerItems = [
    { label: "New task", icon: CheckSquare, onTrigger: () => openAddTask() },
    { label: "New habit", icon: Layers, onTrigger: () => openAddHabit() },
    { label: "New event", icon: Calendar, onTrigger: () => openCreateEvent() },
    {
      label: "New note",
      icon: FileText,
      onTrigger: () => void handleCreateNote(),
    },
  ];

  const addButtonClass = cn(
    "flex items-center justify-center h-11 w-11 rounded-lg bg-brand text-brand-foreground shadow-xs transition-transform duration-150 cursor-pointer outline-none touch-manipulation select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
    isPhone && "active:scale-95",
  );

  const renderNavLink = (item: (typeof leftNavItems)[number]) => {
    const Icon = item.icon;
    const isActive = pathname === item.path;

    return (
      <Link
        key={item.path}
        href={item.path}
        prefetch={LINK_PREFETCH}
        onPointerDown={() => trigger("toggle")} // Subtle vibration for nav
        aria-current={isActive ? "page" : undefined}
        className={cn(
          "flex flex-col items-center justify-center flex-1 gap-1 py-[var(--mobile-nav-item-pad)] transition-[color,transform] duration-150 cursor-pointer outline-none touch-manipulation select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          isPhone && "active:scale-95",
          isActive
            ? "text-brand-text"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <Icon className="h-5 w-5" strokeWidth={2.25} />
        <span
          className={cn(
            "text-xs leading-4",
            isActive ? "font-semibold" : "font-medium",
          )}
        >
          {item.label}
        </span>
      </Link>
    );
  };

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-sidebar md:hidden nav-safe-bottom"
    >
      <div className="flex items-stretch justify-around h-[var(--mobile-nav-content-height)]">
        {leftNavItems.map(renderNavLink)}

        <div className="flex items-center justify-center flex-1">
          {isStatsPage ? (
            <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  data-testid="mobile-add-action"
                  aria-label="Quick add"
                  aria-expanded={pickerOpen}
                  onPointerDown={() => trigger("thud")}
                  className={addButtonClass}
                >
                  <Plus
                    className="h-5 w-5"
                    strokeWidth={2.25}
                    aria-hidden="true"
                  />
                </button>
              </PopoverTrigger>
              <PopoverContent
                side="top"
                align="center"
                sideOffset={12}
                aria-label="Create new item"
                className="w-44 p-1.5 rounded-lg border border-border-strong bg-popover shadow-sm"
              >
                <div className="flex flex-col gap-0.5">
                  {quickPickerItems.map((item) => {
                    const ItemIcon = item.icon;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onPointerDown={() => trigger("thud")}
                        onClick={() => {
                          setPickerOpen(false);
                          item.onTrigger();
                        }}
                        className="flex items-center gap-2.5 w-full min-h-11 px-3 rounded-md text-sm font-medium text-foreground text-left transition-seijaku-fast hover:bg-accent active:bg-accent cursor-pointer touch-manipulation select-none outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                      >
                        <ItemIcon
                          className="h-4 w-4 text-muted-foreground shrink-0"
                          strokeWidth={2.25}
                          aria-hidden="true"
                        />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
          ) : (
            <button
              type="button"
              data-testid="mobile-add-action"
              aria-label={addAction.label}
              onPointerDown={() => trigger("thud")}
              onClick={addAction.onTrigger}
              className={addButtonClass}
            >
              <Plus className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
            </button>
          )}
        </div>

        {rightNavItems.map(renderNavLink)}
      </div>
    </nav>
  );
}
