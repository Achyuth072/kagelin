"use client";

import { HardDrive } from "lucide-react";
import { cn } from "@/lib/utils";

export function VaultUnavailableNotice({ className }: { className?: string }) {
  return (
    <div
      role="status"
      data-testid="vault-unavailable-notice"
      className={cn(
        "flex flex-col items-start gap-2 rounded-xl border border-border bg-card p-4 text-sm text-foreground",
        className,
      )}
    >
      <div className="flex items-center gap-2 font-medium">
        <HardDrive
          className="h-4 w-4 shrink-0 text-muted-foreground"
          aria-hidden
          strokeWidth={2.25}
        />
        <span>Local note storage is unavailable</span>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Notes are stored locally as Markdown files in this browser. Private
        browsing or older browsers (such as Safari before 18.4) may disable OPFS
        storage.
      </p>
    </div>
  );
}
