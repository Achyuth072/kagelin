"use client";

import { Lock } from "lucide-react";
import type { Task } from "@/lib/types/task";

export function RecurringCalDavBadge({
  syncState,
}: {
  syncState: Task["sync_state"];
}) {
  if (syncState !== "readonly_recurring") return null;

  return (
    <span
      title="Recurring CalDAV task (read-only in Kagelin)"
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium bg-secondary/70 text-muted-foreground"
    >
      <Lock className="h-3 w-3" strokeWidth={2.25} />
      <span>Recurring CalDAV</span>
    </span>
  );
}
