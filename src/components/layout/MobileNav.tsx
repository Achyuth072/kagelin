"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CheckSquare, Layers, Calendar, BarChart3, Plus } from "lucide-react";
import { useTaskActions } from "@/components/TaskActionsProvider";
import { useHabitActions } from "@/components/habits/HabitActionsProvider";
import { useCalendarStore } from "@/lib/calendar/store";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { isSelfHostedMode } from "@/lib/data";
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
  const { trigger, isPhone } = useHaptic();
  const { openAddTask } = useTaskActions();
  const { openAddHabit } = useHabitActions();
  const { openCreateEvent } = useCalendarStore();

  const isHabitsPage = pathname === "/habits";
  const isCalendarPage = pathname === "/calendar";

  const addAction = isHabitsPage
    ? { label: "New habit", onTrigger: () => openAddHabit() }
    : isCalendarPage
      ? { label: "New event", onTrigger: () => openCreateEvent() }
      : { label: "New task", onTrigger: () => openAddTask() };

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
          <button
            type="button"
            data-testid="mobile-add-action"
            aria-label={addAction.label}
            onPointerDown={() => trigger("thud")}
            onClick={addAction.onTrigger}
            className={cn(
              "flex items-center justify-center h-11 w-11 rounded-lg bg-brand text-brand-foreground shadow-xs transition-transform duration-150 cursor-pointer outline-none touch-manipulation select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
              isPhone && "active:scale-95",
            )}
          >
            <Plus className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
          </button>
        </div>

        {rightNavItems.map(renderNavLink)}
      </div>
    </nav>
  );
}
