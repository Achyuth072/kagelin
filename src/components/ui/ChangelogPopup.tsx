"use client";

import { useRouter } from "next/navigation";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
} from "@/components/ui/responsive-dialog";
import { ArrowUpRight, MessageSquare, Sparkles, Loader2 } from "lucide-react";
import { DISCUSSIONS_URL, FEEDBACK_DISCUSSION_URL } from "@/lib/links";
import {
  useChangelogEntries,
  isNewerThan,
  SECTION_ORDER,
  type ChangelogEntry,
} from "@/lib/changelog-cache";

export interface ChangelogItemAction {
  label: string;
  href: string;
  destination: string;
}

const CHANGELOG_ACTION_RULES: {
  keywords: readonly string[];
  href: string;
  destination: string;
}[] = [
  {
    keywords: ["focus timer", "pomodoro"],
    href: "/focus",
    destination: "Focus",
  },
  {
    keywords: ["calendar", "scheduleview", ">e", "event nlp"],
    href: "/calendar",
    destination: "Calendar",
  },
  {
    keywords: ["habit", ">h"],
    href: "/habits",
    destination: "Habits",
  },
  {
    keywords: ["stats"],
    href: "/stats",
    destination: "Stats",
  },
  {
    keywords: [
      "notes",
      "daily note",
      "periodic note",
      "day ledger",
      ">n",
      "n:",
      "vault",
    ],
    href: "/notes",
    destination: "Notes",
  },
  {
    keywords: ["conflict", "sync queue", "parked", "offline", "settings"],
    href: "/settings",
    destination: "Settings",
  },
  {
    keywords: [
      "task nlp",
      "daycutdialog",
      "close the day",
      "day parts",
      "today limit",
      "log a win",
      "postponement",
    ],
    href: "/",
    destination: "Tasks",
  },
];

export function resolveChangelogAction(
  item: string,
): ChangelogItemAction | null {
  const normalized = item.toLowerCase();
  for (const rule of CHANGELOG_ACTION_RULES) {
    if (rule.keywords.some((kw) => normalized.includes(kw))) {
      return {
        label: rule.destination,
        href: rule.href,
        destination: rule.destination,
      };
    }
  }
  return null;
}

interface ChangelogPopupProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function EntryView({
  entry,
  onTryAction,
}: {
  entry: ChangelogEntry;
  onTryAction: (href: string) => void;
}) {
  const visibleSections = SECTION_ORDER.filter(
    (k) => (entry.sections[k]?.length ?? 0) > 0,
  );

  return (
    <div>
      <div className="flex items-baseline justify-between mb-3">
        <h3 className="text-[18px] font-semibold tracking-[-0.01em] text-foreground">
          v{entry.version}
        </h3>
        <span className="text-[11px] font-medium text-muted-foreground">
          {entry.date}
        </span>
      </div>
      {visibleSections.length > 0 ? (
        <div className="space-y-3">
          {visibleSections.map((key) => (
            <div key={key}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground mb-1.5">
                {key}
              </p>
              <ul className="space-y-1">
                {entry.sections[key]!.map((item, i) => {
                  const action =
                    key === "Added" || key === "Improved"
                      ? resolveChangelogAction(item)
                      : null;
                  return (
                    <li
                      key={i}
                      className="text-[13px] leading-relaxed text-foreground/90 font-medium pl-3 relative before:content-[''] before:absolute before:left-0 before:top-2 before:h-0.5 before:w-0.5 before:rounded-full before:bg-muted-foreground"
                    >
                      <span>{item}</span>
                      {action && (
                        <button
                          type="button"
                          onClick={() => onTryAction(action.href)}
                          aria-label={`Open ${action.destination}`}
                          className="flex sm:inline-flex w-fit items-center gap-0.5 min-h-[44px] sm:min-h-0 pr-2 sm:pr-0 sm:ml-1.5 -mt-1 sm:mt-0 -mb-1 sm:mb-0 text-[12px] font-medium text-brand-text underline-offset-2 hover:underline hover:decoration-brand-text active:opacity-70 transition-colors cursor-pointer touch-manipulation select-none whitespace-nowrap align-baseline outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                        >
                          <span>{action.label}</span>
                          <ArrowUpRight
                            className="h-3 w-3 shrink-0"
                            strokeWidth={2.25}
                            aria-hidden="true"
                          />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[13px] leading-relaxed text-foreground/90 font-medium italic">
          No user-facing changes in this build.
        </p>
      )}
    </div>
  );
}

export function ChangelogPopup({ open, onOpenChange }: ChangelogPopupProps) {
  const router = useRouter();
  const { entries: displayEntries, loading } = useChangelogEntries(open);
  const releaseDiscussionUrl =
    displayEntries[0]?.discussionUrl || DISCUSSIONS_URL;

  const handleTryAction = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="sm:max-w-130 border-border/80 shadow-none p-0 overflow-hidden flex flex-col max-h-[85dvh] sm:max-h-[90dvh]">
        <ResponsiveDialogHeader className="p-6 pb-3 border-b border-border/80 shrink-0">
          <ResponsiveDialogTitle className="flex items-center gap-2.5 text-[24px] font-semibold tracking-[-0.02em] text-foreground">
            <Sparkles
              className="h-5 w-5 text-muted-foreground"
              strokeWidth={2.25}
            />
            What&apos;s New
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription className="text-[11px] font-semibold tracking-[0.01em] text-foreground pt-1">
            {displayEntries.length > 0
              ? `Kagelin v${displayEntries[0].version}`
              : "Recent changes"}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide p-6 space-y-6 max-h-[60vh] sm:max-h-[55vh]">
          {loading && (
            <div className="flex items-center justify-center py-8">
              <Loader2
                className="h-5 w-5 animate-spin text-muted-foreground"
                strokeWidth={2.25}
              />
            </div>
          )}
          {!loading &&
            displayEntries.map((entry) => (
              <EntryView
                key={entry.version}
                entry={entry}
                onTryAction={handleTryAction}
              />
            ))}
          {!loading && displayEntries.length === 0 && (
            <p className="text-[13px] text-muted-foreground text-center py-8 font-medium">
              No changelog entries found.
            </p>
          )}
        </div>

        <div className="border-t border-border/80 px-6 py-3 shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <a
            href={releaseDiscussionUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-[13px] font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <MessageSquare className="h-4 w-4 shrink-0" strokeWidth={2.25} />
            Discuss this release on GitHub
          </a>
          <a
            href={FEEDBACK_DISCUSSION_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center text-[12px] font-medium text-muted-foreground/80 hover:text-foreground transition-colors"
          >
            Switching from another app? (#197)
          </a>
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

export { isNewerThan };
