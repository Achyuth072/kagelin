"use client";

import { ExternalLink } from "lucide-react";
import type { TaskLinkSummary } from "@/lib/utils/link-utils";

interface TaskLinkChipProps {
  link: TaskLinkSummary | null;
}

export function TaskLinkChip({ link }: TaskLinkChipProps) {
  if (!link) return null;

  return (
    <a
      href={link.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      title={link.url}
      data-testid="task-link-chip"
      className="inline-flex items-center gap-1 text-[11px] font-mono font-medium px-1.5 py-0.5 rounded-[4px] border border-border/80 bg-muted text-foreground/80 hover:text-foreground hover:border-border-strong transition-colors min-w-0 max-w-[160px]"
    >
      <ExternalLink
        className="h-3 w-3 shrink-0 text-muted-foreground"
        strokeWidth={2.25}
      />
      <span className="truncate">{link.label}</span>
      {link.extraCount > 0 && (
        <span className="shrink-0 text-muted-foreground tabular-nums">
          +{link.extraCount}
        </span>
      )}
    </a>
  );
}
