"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Download,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DeleteConfirmationDialog } from "@/components/ui/DeleteConfirmationDialog";
import { SETTINGS_CARD_CLASS } from "@/components/settings/settingsCardClass";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { notify } from "@/lib/notify";
import { useOptionalVault } from "@/lib/vault/provider";
import { parseDailyNoteDate } from "@/lib/vault/paths";
import {
  exportVaultZip,
  importVaultZip,
  type VaultZipImportMode,
} from "@/lib/vault/zip";

const SAFARI_NOTICE_DISMISSED_KEY = "kanso_vault_safari_notice_dismissed";

export function VaultBackupCard() {
  const { trigger } = useHaptic();
  const vault = useOptionalVault();
  const adapter = vault?.adapter ?? null;
  const status = vault?.status ?? "unavailable";
  const replaceSavedDailyNoteDates = vault?.replaceSavedDailyNoteDates;
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [noticeDismissed, setNoticeDismissed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(SAFARI_NOTICE_DISMISSED_KEY) === "true";
  });
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importMode, setImportMode] = useState<VaultZipImportMode>("merge");
  const [pendingReplaceFile, setPendingReplaceFile] = useState<File | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (
      typeof navigator === "undefined" ||
      typeof navigator.storage?.persisted !== "function"
    ) {
      return;
    }
    let cancelled = false;
    void navigator.storage
      .persisted()
      .then((value) => {
        if (!cancelled) setPersisted(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const isLocalUnsynced =
    adapter !== null &&
    !adapter.capabilities.userOwnedDisk &&
    !adapter.capabilities.cloudSynced;

  const handleExport = async () => {
    if (!adapter) return;
    trigger("tick");
    setIsExporting(true);
    try {
      const { fileCount } = await exportVaultZip(adapter, { download: true });
      trigger("success");
      notify.success(
        fileCount === 0
          ? "Exported empty Vault ZIP"
          : `Exported ${fileCount} ${fileCount === 1 ? "note" : "notes"} to Vault ZIP`,
      );
    } catch (err) {
      notify.error(
        err instanceof Error ? err.message : "Failed to export Vault ZIP",
      );
    } finally {
      setIsExporting(false);
    }
  };

  const runImport = async (file: File, mode: VaultZipImportMode) => {
    if (!adapter) return;
    setIsImporting(true);
    try {
      const result = await importVaultZip(adapter, file, mode);
      const allFiles = await adapter.listFiles();
      const dailyDates = allFiles
        .map((f) => parseDailyNoteDate(f.path))
        .filter((d): d is string => d !== null);
      replaceSavedDailyNoteDates?.(dailyDates);
      trigger("success");
      notify.success(
        mode === "replace"
          ? `Replaced Vault (${result.imported} imported, ${result.deleted} removed)`
          : `Merged Vault (${result.imported} imported, ${result.skipped} unchanged)`,
      );
    } catch (err) {
      notify.error(
        err instanceof Error ? err.message : "Failed to import Vault ZIP",
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !adapter) return;

    if (importMode === "replace") {
      setPendingReplaceFile(file);
      return;
    }
    await runImport(file, "merge");
  };

  const dismissNotice = () => {
    trigger("tick");
    setNoticeDismissed(true);
    if (typeof window !== "undefined") {
      localStorage.setItem(SAFARI_NOTICE_DISMISSED_KEY, "true");
    }
  };

  return (
    <Card className={SETTINGS_CARD_CLASS}>
      <CardHeader className="p-4 pb-2">
        <CardTitle className="flex items-center gap-2 text-base font-medium">
          <BookOpen
            className="h-4 w-4 text-brand"
            aria-hidden
            strokeWidth={2.25}
          />
          Notes Vault (Markdown ZIP)
        </CardTitle>
        <CardDescription className="text-xs">
          Export or import your Markdown notes separately from structured
          backups.
          {persisted !== null && (
            <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">
              (
              {persisted
                ? "Persistent storage granted"
                : "Best-effort browser storage"}
              )
            </span>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="p-4 pt-2 space-y-3">
        {isLocalUnsynced && !noticeDismissed && (
          <div
            role="status"
            className="flex items-start justify-between gap-2.5 text-xs text-muted-foreground bg-secondary/40 border border-border/60 rounded-lg p-3"
          >
            <div className="flex gap-2">
              <AlertTriangle
                className="h-4 w-4 shrink-0 mt-0.5 text-destructive"
                aria-hidden
                strokeWidth={2.25}
              />
              <p>
                Local notes live in browser storage (OPFS). On Safari / iOS,
                non-installed tabs may evict browser storage after 7 days of
                inactivity — install Kagelin or export a Vault ZIP regularly.
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="relative before:absolute before:-inset-2.5 sm:before:hidden before:content-[''] h-6 w-6 shrink-0"
              aria-label="Dismiss storage notice"
              onClick={dismissNotice}
            >
              <X className="h-3.5 w-3.5" aria-hidden strokeWidth={2.25} />
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="relative before:absolute before:-inset-y-1.5 before:inset-x-0 sm:before:hidden before:content-['']"
            disabled={status !== "ready" || !adapter || isExporting}
            onClick={() => void handleExport()}
          >
            {isExporting ? (
              <Loader2
                className="h-4 w-4 animate-spin"
                aria-hidden
                strokeWidth={2.25}
              />
            ) : (
              <Download className="h-4 w-4" aria-hidden strokeWidth={2.25} />
            )}
            Export Vault (ZIP)
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="relative before:absolute before:-inset-y-1.5 before:inset-x-0 sm:before:hidden before:content-['']"
            disabled={status !== "ready" || !adapter || isImporting}
            onClick={() => {
              trigger("tick");
              setImportMode("merge");
              fileInputRef.current?.click();
            }}
          >
            {isImporting && importMode === "merge" ? (
              <Loader2
                className="h-4 w-4 animate-spin"
                aria-hidden
                strokeWidth={2.25}
              />
            ) : (
              <Upload className="h-4 w-4" aria-hidden strokeWidth={2.25} />
            )}
            Import (Merge)
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="relative before:absolute before:-inset-y-1.5 before:inset-x-0 sm:before:hidden before:content-['']"
            disabled={status !== "ready" || !adapter || isImporting}
            onClick={() => {
              trigger("tick");
              setImportMode("replace");
              fileInputRef.current?.click();
            }}
          >
            {isImporting && importMode === "replace" ? (
              <Loader2
                className="h-4 w-4 animate-spin"
                aria-hidden
                strokeWidth={2.25}
              />
            ) : (
              <Upload className="h-4 w-4" aria-hidden strokeWidth={2.25} />
            )}
            Import (Replace)
          </Button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            aria-label="Import Vault ZIP file"
            onChange={(e) => void handleFileChange(e)}
          />
        </div>
      </CardContent>

      <DeleteConfirmationDialog
        isOpen={pendingReplaceFile !== null}
        onClose={() => setPendingReplaceFile(null)}
        onConfirm={() => {
          trigger("thud");
          const file = pendingReplaceFile;
          setPendingReplaceFile(null);
          if (file) void runImport(file, "replace");
        }}
        title="Replace local Notes Vault?"
        description="This will overwrite your existing local notes with the contents of this ZIP archive and remove any notes not in the archive. This cannot be undone."
        confirmLabel="Replace Vault"
      />
    </Card>
  );
}
