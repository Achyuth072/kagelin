"use client";

import { useState } from "react";
import { recordDiagnosticError } from "@/lib/errors/diagnostics";
import { useQueryClient } from "@tanstack/react-query";
import { parseICSFile } from "@/lib/utils/ics-parser";
import { notify } from "@/lib/notify";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { calendarEventMutations } from "@/lib/mutations/calendar-event";
import { getDataAdapter } from "@/lib/data";
import { isContentKeyUnavailableError } from "@/lib/supabase/wrapClient";
import { notifyLocalEdit } from "@/lib/sync/sync-scheduler";
import {
  dedupeIcsEvents,
  isIcsUidConflict,
} from "@/lib/import/dedupeIcsEvents";
import type { CreateCalendarEventInput } from "@/lib/types/calendar-event";
import type { ImportProgress } from "@/lib/import/progress";

export const ICS_CONFIRM_THRESHOLD = 50;

export interface IcsImportPreview {
  toCreate: CreateCalendarEventInput[];
  totalParsed: number;
  duplicateCount: number;
  earliest: string | null;
  latest: string | null;
  parseErrors: unknown[];
}

// ics_uid is unencrypted (outside FIELD_MAP) for indexed lookup without full decryption.
async function loadExistingIcsUids(): Promise<Set<string>> {
  const isGuest =
    typeof window !== "undefined" &&
    localStorage.getItem("kanso_guest_mode") === "true";
  if (isGuest) return new Set();

  const adapter = getDataAdapter();
  const userId = await adapter.auth.getUserId();
  if (!userId) return new Set();

  const uids = await adapter.calendar.listIcsUids(userId);
  return new Set(uids);
}

function dateRangeOf(events: CreateCalendarEventInput[]): {
  earliest: string | null;
  latest: string | null;
} {
  if (events.length === 0) return { earliest: null, latest: null };
  let earliest = events[0].start_time;
  let latest = events[0].start_time;
  for (const event of events) {
    if (event.start_time < earliest) earliest = event.start_time;
    if (event.start_time > latest) latest = event.start_time;
  }
  return { earliest, latest };
}

export function useIcsImport() {
  const [isImporting, setIsImporting] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [preview, setPreview] = useState<IcsImportPreview | null>(null);
  const { trigger } = useHaptic();
  const queryClient = useQueryClient();

  const prepareImport = async (
    file: File,
  ): Promise<IcsImportPreview | null> => {
    setIsImporting(true);
    setProgress({ phase: "Parsing calendar file" });
    try {
      const { events: parsedEvents, errors } = await parseICSFile(file);

      if (parsedEvents.length === 0 && errors.length > 0) {
        notify.error("Failed to parse ICS file");
        trigger("thud");
        return null;
      }

      if (parsedEvents.length === 0) {
        notify.error("No valid events found in file");
        trigger("thud");
        return null;
      }

      const { toCreate, skipped } = dedupeIcsEvents(
        parsedEvents,
        await loadExistingIcsUids(),
      );

      const result: IcsImportPreview = {
        toCreate,
        totalParsed: parsedEvents.length,
        duplicateCount: skipped,
        ...dateRangeOf(toCreate),
        parseErrors: errors,
      };
      if (result.toCreate.length >= ICS_CONFIRM_THRESHOLD) {
        setPreview(result);
      }
      return result;
    } catch (err) {
      console.error("Failed to parse ICS:", err);
      notify.error("Critical error during import");
      trigger("thud");
      return null;
    } finally {
      setIsImporting(false);
      setProgress(null);
    }
  };

  const cancelImport = () => {
    setPreview(null);
    setProgress(null);
  };

  const commitImport = async (
    target: IcsImportPreview | null = preview,
    options?: { onProgress?: (progress: ImportProgress) => void },
  ): Promise<boolean> => {
    if (!target) return false;

    const reportProgress = (next: ImportProgress) => {
      setProgress(next);
      options?.onProgress?.(next);
    };

    setIsImporting(true);
    setProgress(null);
    trigger("toggle");
    const loadingToastId = notify.loading("Importing events...");

    try {
      if (target.toCreate.length === 0) {
        notify.success(
          target.duplicateCount > 0
            ? `Already imported — skipped ${target.duplicateCount} duplicate ${target.duplicateCount === 1 ? "event" : "events"}.`
            : "No new events to import",
          { id: loadingToastId },
        );
        trigger("success");
        return true;
      }

      let importedCount = 0;
      let conflictCount = 0;
      const failures: unknown[] = [];
      reportProgress({
        phase: "Importing events",
        done: 0,
        total: target.toCreate.length,
      });
      for (const eventInput of target.toCreate) {
        try {
          await calendarEventMutations.create(eventInput);
          importedCount++;
        } catch (err) {
          if (isIcsUidConflict(err)) {
            conflictCount++;
          } else {
            failures.push(err);
          }
        }
        reportProgress({
          phase: "Importing events",
          done: importedCount + conflictCount + failures.length,
          total: target.toCreate.length,
        });
      }

      // Invalidate once for the whole batch to avoid per-event refetch and decryption.
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
      queryClient.invalidateQueries({ queryKey: ["calendar-tasks"] });
      notifyLocalEdit();

      const skippedTotal = target.duplicateCount + conflictCount;
      const detail = [
        skippedTotal > 0 ? `skipped ${skippedTotal} duplicate` : null,
        failures.length > 0 ? `${failures.length} failed` : null,
      ].filter(Boolean);

      notify.success(
        detail.length > 0
          ? `Imported ${importedCount} events (${detail.join(", ")})`
          : `Successfully imported ${importedCount} events`,
        { id: loadingToastId },
      );
      trigger("success");

      // Locked keys are expected user state, not failures worth reporting.
      failures
        .filter((failure) => !isContentKeyUnavailableError(failure))
        .forEach((failure, index) => {
          void recordDiagnosticError(failure, {
            failureIndex: index,
            failedCount: failures.length,
          });
        });

      if (target.parseErrors.length > 0) {
        notify.warning(
          `${target.parseErrors.length} events had parsing warnings.`,
        );
      }

      return true;
    } catch (err) {
      console.error("Failed to import ICS:", err);
      notify.error("Critical error during import", { id: loadingToastId });
      trigger("thud");
      return false;
    } finally {
      setIsImporting(false);
      setProgress(null);
      setPreview(null);
    }
  };

  return {
    prepareImport,
    commitImport,
    cancelImport,
    preview,
    progress,
    isImporting,
  };
}
