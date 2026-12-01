"use client";

import { useState } from "react";
import { Download, FileDown, FileJson, Loader2 } from "lucide-react";
import { notify } from "@/lib/notify";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useHaptic } from "@/lib/hooks/useHaptic";
import type { StatsData } from "@/lib/hooks/useStats";
import type { StatsPeriod } from "@/lib/types/stats";
import {
  analyticsFilename,
  dailyRollupToCsv,
  statsToExportJson,
  triggerDownload,
} from "@/lib/utils/stats-export";

interface StatsExportMenuProps {
  stats: StatsData | undefined;
  period: StatsPeriod;
}

export function StatsExportMenu({ stats, period }: StatsExportMenuProps) {
  const { trigger } = useHaptic();
  const [isExporting, setIsExporting] = useState<null | "csv" | "json">(null);

  const noData = !stats || stats.dailyTrend.length === 0;

  const handleExport = (format: "csv" | "json") => {
    if (!stats) return;
    trigger("toggle");
    setIsExporting(format);
    try {
      const content =
        format === "csv"
          ? dailyRollupToCsv(stats.dailyTrend)
          : JSON.stringify(statsToExportJson(stats, { period }), null, 2);
      const mime = format === "csv" ? "text/csv" : "application/json";
      triggerDownload(
        analyticsFilename("stats", format, { period }),
        content,
        mime,
      );
      notify.success(`Stats exported as ${format.toUpperCase()}`);
      trigger("success");
    } catch (err) {
      console.error(`${format.toUpperCase()} export failed:`, err);
      notify.error(`Failed to export ${format.toUpperCase()}`);
      trigger("thud");
    } finally {
      setIsExporting(null);
    }
  };

  const busy = isExporting !== null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={noData || busy}
          className="h-9 inline-flex items-center gap-2 rounded-lg bg-secondary hover:bg-secondary/80 border border-border px-2.5 sm:px-3 text-[13px] font-medium text-foreground"
        >
          {busy ? (
            <Loader2
              className="h-4 w-4 animate-spin text-foreground/70"
              strokeWidth={2.25}
            />
          ) : (
            <Download
              className="h-4 w-4 text-foreground/70"
              strokeWidth={2.25}
            />
          )}
          <span className="hidden sm:inline">Export</span>
          <span className="sr-only">Export statistics</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52 border-border/40">
        <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          Export analytics
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => handleExport("csv")}
          disabled={isExporting === "csv"}
          className="cursor-pointer gap-2 py-2"
        >
          <FileDown className="h-4 w-4 text-brand" strokeWidth={2.25} />
          <span>
            {isExporting === "csv" ? "Exporting…" : "Daily rollup (CSV)"}
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => handleExport("json")}
          disabled={isExporting === "json"}
          className="cursor-pointer gap-2 py-2"
        >
          <FileJson className="h-4 w-4 text-brand" strokeWidth={2.25} />
          <span>
            {isExporting === "json" ? "Exporting…" : "Full stats (JSON)"}
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
