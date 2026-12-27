"use client";

import { FolderKanban } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  StatsBarList,
  type StatsBarListItem,
} from "@/components/stats/StatsBarList";
import type { ProjectBreakdownCount } from "@/lib/hooks/useStats";
import type { Project } from "@/lib/types/task";
import { cn } from "@/lib/utils";

const TOP_N = 8;
const MUTED_COLOR = "hsl(var(--muted-foreground))";

export type ProjectBreakdownSelection =
  | { kind: "project"; projectId: string | null; label: string }
  | { kind: "other"; excludedProjectIds: Array<string | null> };

interface ProjectBreakdownCardProps {
  data: ProjectBreakdownCount[];
  projects: Project[];
  className?: string;
  onSelectProject?: (selection: ProjectBreakdownSelection) => void;
}

export function ProjectBreakdownCard({
  data,
  projects,
  className,
  onSelectProject,
}: ProjectBreakdownCardProps) {
  const projectById = new Map(projects.map((p) => [p.id, p]));

  const resolved = data
    .map((d) => ({
      key: d.projectId ?? "__none__",
      projectId: d.projectId,
      label: d.projectId
        ? (projectById.get(d.projectId)?.name ?? "Unknown project")
        : "No project",
      color: d.projectId
        ? (projectById.get(d.projectId)?.color ?? MUTED_COLOR)
        : MUTED_COLOR,
      count: d.count,
    }))
    .sort((a, b) => b.count - a.count);

  let rows = resolved;
  let excludedProjectIds: Array<string | null> = [];
  if (resolved.length > TOP_N) {
    const top = resolved.slice(0, TOP_N - 1);
    excludedProjectIds = top.map((r) => r.projectId);
    const otherCount = resolved
      .slice(TOP_N - 1)
      .reduce((sum, r) => sum + r.count, 0);
    rows = [
      ...top,
      {
        key: "__other__",
        projectId: null,
        label: "Other",
        color: MUTED_COLOR,
        count: otherCount,
      },
    ];
  }

  const max = rows.reduce((m, r) => Math.max(m, r.count), 0);
  const items: StatsBarListItem[] = rows.map((r) => ({
    key: r.key,
    label: r.label,
    displayValue: String(r.count),
    color: r.color,
    ratio: max > 0 ? r.count / max : 0,
  }));

  const handleItemClick = onSelectProject
    ? (item: StatsBarListItem) => {
        if (item.key === "__other__") {
          onSelectProject({ kind: "other", excludedProjectIds });
        } else {
          const projectId = item.key === "__none__" ? null : item.key;
          onSelectProject({
            kind: "project",
            projectId,
            label: item.label ?? "Unknown project",
          });
        }
      }
    : undefined;

  return (
    <Card className={cn("p-4 sm:p-6 border-border", className)}>
      <div className="space-y-4">
        <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
          By Project
        </h3>
        {items.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title="No completed tasks"
            description="Complete a task to see this breakdown."
            className="py-8 gap-3"
          />
        ) : (
          <StatsBarList items={items} onItemClick={handleItemClick} />
        )}
      </div>
    </Card>
  );
}
