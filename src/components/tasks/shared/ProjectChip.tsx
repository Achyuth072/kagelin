"use client";

import { cn } from "@/lib/utils";
import type { Project } from "@/lib/types/task";

interface ProjectChipProps {
  project?: Pick<Project, "name" | "color"> | null;
  maxWidthClassName?: string;
  className?: string;
}

export function ProjectChip({
  project,
  maxWidthClassName = "max-w-[120px]",
  className,
}: ProjectChipProps) {
  if (!project) return null;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-[11px] font-mono font-medium px-1.5 py-0.5 rounded-[4px] border text-foreground/85 min-w-0",
        className,
      )}
      style={{
        backgroundColor: `color-mix(in srgb, ${project.color} 14%, var(--color-card))`,
        borderColor: `color-mix(in srgb, ${project.color} 30%, var(--color-card))`,
      }}
    >
      <span
        className="w-1.5 h-1.5 rounded-[2px] flex-shrink-0"
        style={{ backgroundColor: project.color }}
      />
      <span className={cn("truncate", maxWidthClassName)}>
        {project.name || "Inbox"}
      </span>
    </span>
  );
}
