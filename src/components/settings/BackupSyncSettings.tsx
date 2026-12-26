"use client";

import { useState, useRef, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { buildGuestBackupData } from "@/lib/backup/guest-data";
import { format } from "date-fns";
import {
  Download,
  Upload,
  Server,
  Check,
  X,
  Loader2,
  HardDrive,
  Cloud,
  Trash2,
  BellRing,
  AlertTriangle,
  ArrowLeftRight,
} from "lucide-react";
import { notify } from "@/lib/notify";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { ToggleRow } from "@/components/settings/ToggleRow";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useUiStore } from "@/lib/store/uiStore";
import {
  createBackupZip,
  parseBackupZip,
  downloadBackup,
} from "@/lib/backup/export-import";
import {
  testWebDavConnection,
  uploadWebDavBackup,
  downloadWebDavBackup,
  type WebDAVCredentials,
  type WebDavDownloadPhase,
  type WebDavUploadPhase,
} from "@/lib/backup/webdav-sync";

type WebDavSyncPhase =
  "packing" | WebDavUploadPhase | WebDavDownloadPhase | "restoring";

const WEBDAV_PHASE_LABELS: Record<WebDavSyncPhase, string> = {
  packing: "Packing backup...",
  uploading: "Uploading...",
  downloading: "Downloading...",
  parsing: "Parsing backup...",
  restoring: "Restoring data...",
  done: "Done",
};

const WEBDAV_PHASE_PROGRESS: Record<WebDavSyncPhase, number> = {
  packing: 25,
  uploading: 65,
  downloading: 35,
  parsing: 70,
  restoring: 85,
  done: 100,
};
import { mockStore } from "@/lib/mock/mock-store";
import { useLocationHistoryStore } from "@/lib/store/locationHistoryStore";
import type { BackupData } from "@/lib/backup/types";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/components/AuthProvider";
import { useAccountData } from "@/lib/hooks/useAccountData";
import { getDataAdapter } from "@/lib/data";
import { getDeploymentPolicy } from "@/lib/data/policy";
import { DeleteConfirmationDialog } from "@/components/ui/DeleteConfirmationDialog";
import { AppMigrationDialog } from "./AppMigrationDialog";
import { SETTINGS_CARD_CLASS } from "@/components/settings/settingsCardClass";

// Registered accounts with E2EE enabled have a content passphrase (EncryptionGate).
function EnvelopeWarning() {
  return (
    <div
      role="alert"
      className="flex gap-2.5 text-xs text-destructive-surface-foreground bg-destructive-surface border border-destructive-surface-border rounded-lg p-3.5"
    >
      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" strokeWidth={2.25} />
      <p>
        This file is not covered by your content passphrase; it&apos;s plain,
        readable data. Store or share it as carefully as you would the data
        itself.
      </p>
    </div>
  );
}

interface CloudSyncCardProps {
  credentials: WebDAVCredentials;
  onCredentialsChange: (
    updater: (prev: WebDAVCredentials) => WebDAVCredentials,
  ) => void;
  isTestingConnection: boolean;
  connectionStatus: "idle" | "success" | "error";
  isSyncing: boolean;
  syncPhase: WebDavSyncPhase | null;
  onTestConnection: () => void;
  onResetCredentials: () => void;
  onSyncUpload: () => void;
  onSyncDownload: () => void;
  showEnvelopeWarning: boolean;
}

function CloudSyncCard({
  credentials,
  onCredentialsChange,
  isTestingConnection,
  connectionStatus,
  isSyncing,
  syncPhase,
  onTestConnection,
  onResetCredentials,
  onSyncUpload,
  onSyncDownload,
  showEnvelopeWarning,
}: CloudSyncCardProps) {
  return (
    <TabsContent value="cloud" className="mt-0 outline-none">
      <Card className={SETTINGS_CARD_CLASS}>
        <CardHeader className="pb-3 px-4 pt-5">
          <CardTitle className="flex items-center gap-2 text-base font-medium tracking-tight">
            <Cloud className="h-4 w-4 text-brand" strokeWidth={2.25} />
            WebDAV Backup
          </CardTitle>
          <CardDescription className="text-xs text-muted-foreground">
            Keep a copy on a WebDAV server you control.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 px-4 pb-5 pt-0">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label
                htmlFor="webdav-url"
                className="text-[11px] uppercase tracking-wider text-muted-foreground"
              >
                Server URL
              </Label>
              <Input
                id="webdav-url"
                placeholder="https://cloud.example.com/remote.php/dav/files/..."
                value={credentials.serverUrl}
                onChange={(e) =>
                  onCredentialsChange((prev) => ({
                    ...prev,
                    serverUrl: e.target.value,
                  }))
                }
                className="h-10 bg-background border-border focus:border-brand focus:ring-0 transition-all"
              />
            </div>
            <div className="grid grid-cols-1 gap-4">
              <div className="space-y-1.5">
                <Label
                  htmlFor="webdav-user"
                  className="text-[11px] uppercase tracking-wider text-muted-foreground"
                >
                  Username
                </Label>
                <Input
                  id="webdav-user"
                  placeholder="name"
                  value={credentials.username}
                  onChange={(e) =>
                    onCredentialsChange((prev) => ({
                      ...prev,
                      username: e.target.value,
                    }))
                  }
                  className="h-10 bg-background border-border focus:border-brand focus:ring-0 transition-all"
                />
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor="webdav-pass"
                  className="text-[11px] uppercase tracking-wider text-muted-foreground"
                >
                  Password
                </Label>
                <Input
                  id="webdav-pass"
                  type="password"
                  placeholder="••••••••"
                  value={credentials.password}
                  onChange={(e) =>
                    onCredentialsChange((prev) => ({
                      ...prev,
                      password: e.target.value,
                    }))
                  }
                  className="h-10 bg-background border-border focus:border-brand focus:ring-0 transition-all"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              onClick={onTestConnection}
              disabled={isTestingConnection}
              className="gap-2 h-9 text-xs border-border/50 hover:bg-secondary/30 transition-all"
            >
              {isTestingConnection ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  strokeWidth={2.25}
                />
              ) : connectionStatus === "success" ? (
                <Check
                  className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400"
                  strokeWidth={2.25}
                />
              ) : connectionStatus === "error" ? (
                <X
                  className="h-3.5 w-3.5 text-destructive"
                  strokeWidth={2.25}
                />
              ) : (
                <Server className="h-3.5 w-3.5" strokeWidth={2.25} />
              )}
              Test Connection
            </Button>
            {(credentials.serverUrl || credentials.username) && (
              <Button
                variant="destructive"
                size="icon"
                onClick={onResetCredentials}
                className="h-9 w-9 shrink-0 ml-1.5"
                title="Forget credentials"
                aria-label="Forget credentials"
              >
                <Trash2 className="h-4 w-4" strokeWidth={2.25} />
              </Button>
            )}
          </div>

          <Separator className="bg-border/30" />

          <div className="flex gap-3">
            <Button
              variant="default"
              onClick={onSyncUpload}
              disabled={isSyncing || !credentials.serverUrl}
              className="flex-1 gap-2 h-10 bg-brand hover:bg-brand/90 text-white transition-all active:scale-[0.98] font-semibold"
            >
              {isSyncing ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.25} />
              ) : (
                <Upload className="h-4 w-4" strokeWidth={2.25} />
              )}
              Back Up
            </Button>
            <Button
              variant="outline"
              onClick={onSyncDownload}
              disabled={isSyncing || !credentials.serverUrl}
              className="flex-1 gap-2 h-10 border-border/60 hover:bg-secondary/40 transition-all font-medium"
            >
              {isSyncing ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.25} />
              ) : (
                <Download className="h-4 w-4" strokeWidth={2.25} />
              )}
              Restore
            </Button>
          </div>

          {isSyncing && syncPhase && (
            <div role="status" aria-live="polite" className="space-y-1.5">
              <p className="text-xs text-muted-foreground text-center">
                {WEBDAV_PHASE_LABELS[syncPhase]}
              </p>
              <Progress
                value={WEBDAV_PHASE_PROGRESS[syncPhase]}
                className="h-1.5"
              />
            </div>
          )}

          <p className="text-[11px] text-muted-foreground text-center leading-relaxed">
            Your credentials are used only for this session — they aren&apos;t
            stored, and re-entering them is required after a reload.
          </p>

          {showEnvelopeWarning && <EnvelopeWarning />}
        </CardContent>
      </Card>
    </TabsContent>
  );
}

const BACKUP_REMINDER_FREQUENCY_OPTIONS = [
  { value: "7", label: "Weekly" },
  { value: "14", label: "Biweekly" },
  { value: "30", label: "Monthly" },
];

function BackupRemindersCard() {
  const { trigger } = useHaptic();
  const backupReminderEnabled = useUiStore((s) => s.backupReminderEnabled);
  const setBackupReminderEnabled = useUiStore(
    (s) => s.setBackupReminderEnabled,
  );
  const backupReminderFrequencyDays = useUiStore(
    (s) => s.backupReminderFrequencyDays,
  );
  const setBackupReminderFrequencyDays = useUiStore(
    (s) => s.setBackupReminderFrequencyDays,
  );

  return (
    <Card className={SETTINGS_CARD_CLASS}>
      <CardHeader className="pb-3 px-4 pt-5">
        <CardTitle className="flex items-center gap-2 text-base font-medium tracking-tight">
          <BellRing className="h-4 w-4 text-brand" strokeWidth={2.25} />
          Backup Reminders
        </CardTitle>
        <CardDescription className="text-xs text-muted-foreground lowercase">
          Get nudged to export a backup, since your data is stored on this
          device only.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 px-4 pb-5 pt-0">
        <ToggleRow
          icon={BellRing}
          title="Remind me to back up"
          description="Periodic nudge to export your local data"
          checked={backupReminderEnabled}
          onChange={(checked) => {
            trigger("toggle");
            setBackupReminderEnabled(checked);
          }}
        />
        <Select
          value={String(backupReminderFrequencyDays)}
          onValueChange={(val) => {
            trigger("toggle");
            setBackupReminderFrequencyDays(Number(val));
          }}
          disabled={!backupReminderEnabled}
        >
          <SelectTrigger
            className="w-full h-10 bg-background/30 border-border/40"
            aria-label="Reminder frequency"
          >
            <SelectValue placeholder="Frequency" />
          </SelectTrigger>
          <SelectContent>
            {BACKUP_REMINDER_FREQUENCY_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  );
}

export { buildGuestBackupData } from "@/lib/backup/guest-data";

function formatBackupDate(exportedAt: string): string {
  const date = new Date(exportedAt);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return format(date, "MMM d, yyyy 'at' h:mm a");
}

function formatOAuthError(code: string): string {
  switch (code) {
    case "access_denied":
      return "Access was denied by the provider.";
    case "invalid_state":
    case "state_mismatch":
      return "Session expired. Please try connecting again.";
    case "unauthorized":
      return "Please sign in and try again.";
    default:
      return "Please try connecting again.";
  }
}

export function BackupSyncSettings() {
  const { trigger } = useHaptic();
  const { isGuestMode, user } = useAuth();
  const { exportData, importData } = useAccountData();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [showMigrationDialog, setShowMigrationDialog] = useState(() => {
    if (typeof window === "undefined") return false;
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("connected");
    return connected === "google_tasks" || connected === "microsoft_tasks";
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get("oauth_error");
    if (oauthError) {
      notify.error(
        `Task migration connection failed: ${formatOAuthError(oauthError)}`,
      );
      params.delete("oauth_error");
      const nextSearch = params.toString();
      window.history.replaceState(
        {},
        "",
        window.location.pathname + (nextSearch ? `?${nextSearch}` : ""),
      );
    }
  }, []);

  // Kept in memory only to avoid persisting credentials locally.
  const [webdavCredentials, setWebdavCredentials] = useState<WebDAVCredentials>(
    { serverUrl: "", username: "", password: "" },
  );
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<
    "idle" | "success" | "error"
  >("idle");
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncPhase, setSyncPhase] = useState<WebDavSyncPhase | null>(null);
  const [pendingRestore, setPendingRestore] = useState<BackupData | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const invalidateDataQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["tasks"] }),
      queryClient.invalidateQueries({ queryKey: ["task"] }),
      queryClient.invalidateQueries({ queryKey: ["projects"] }),
      queryClient.invalidateQueries({ queryKey: ["project"] }),
      queryClient.invalidateQueries({ queryKey: ["habits"] }),
      queryClient.invalidateQueries({ queryKey: ["habit"] }),
      queryClient.invalidateQueries({ queryKey: ["subtasks"] }),
      queryClient.invalidateQueries({ queryKey: ["inbox-project"] }),
      queryClient.invalidateQueries({ queryKey: ["stats-dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] }),
      queryClient.invalidateQueries({ queryKey: ["calendar-tasks"] }),
      queryClient.invalidateQueries({ queryKey: ["heatmap-data"] }),
    ]);
  };

  const handleExport = async () => {
    trigger("toggle");

    if (!isGuestMode) {
      await exportData();
      return;
    }

    setIsExporting(true);
    try {
      const blob = await createBackupZip(buildGuestBackupData());
      downloadBackup(blob);

      localStorage.setItem("kanso_last_backup_date", new Date().toISOString());

      notify.success("Backup downloaded successfully");
      trigger("success");
    } catch (err) {
      console.error("Export failed:", err);
      notify.error("Failed to create backup");
      trigger("thud");
    } finally {
      setIsExporting(false);
    }
  };

  const handleImportClick = () => {
    trigger("toggle");
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!isGuestMode) {
      await importData(file);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return;
    }

    setIsImporting(true);
    trigger("toggle");
    const loadingToastId = notify.loading(`Importing ${file.name}...`);

    try {
      const backupData = await parseBackupZip(file);

      mockStore.restoreBackup(backupData);
      useLocationHistoryStore.setState({
        locations: backupData.location_history ?? [],
      });

      await invalidateDataQueries();

      notify.success(
        `Restored ${backupData.tasks.length} tasks, ${backupData.projects.length} projects`,
        {
          id: loadingToastId,
        },
      );
      trigger("success");
    } catch (err) {
      console.error("Import failed:", err);
      notify.error("Failed to import backup", { id: loadingToastId });
      trigger("thud");
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const resetCredentials = () => {
    setWebdavCredentials({ serverUrl: "", username: "", password: "" });
    setConnectionStatus("idle");
    notify.success("Credentials cleared");
  };

  const handleTestConnection = async () => {
    if (
      !webdavCredentials.serverUrl ||
      !webdavCredentials.username ||
      !webdavCredentials.password
    ) {
      notify.error("Please fill in all WebDAV fields");
      return;
    }

    setIsTestingConnection(true);
    setConnectionStatus("idle");
    trigger("toggle");

    try {
      const result = await testWebDavConnection(webdavCredentials);

      if (result.success) {
        setConnectionStatus("success");
        notify.success("Connected successfully");
        trigger("success");
      } else {
        setConnectionStatus("error");
        notify.error(result.error || "Connection failed");
        trigger("thud");
      }
    } catch {
      setConnectionStatus("error");
      notify.error("Connection test failed");
      trigger("thud");
    } finally {
      setIsTestingConnection(false);
    }
  };

  const handleSyncUpload = async () => {
    if (!webdavCredentials.serverUrl) {
      notify.error("Configure WebDAV settings first");
      return;
    }

    setIsSyncing(true);
    setSyncPhase("packing");
    trigger("toggle");

    try {
      const backupData: BackupData = isGuestMode
        ? buildGuestBackupData()
        : await getDataAdapter().profile.collectBackup();

      const blob = await createBackupZip(backupData);
      const result = await uploadWebDavBackup(
        webdavCredentials,
        blob,
        undefined,
        setSyncPhase,
      );

      if (result.success) {
        localStorage.setItem(
          "kanso_last_backup_date",
          new Date().toISOString(),
        );
        notify.success("Backed up to server");
        trigger("success");
      } else {
        notify.error(result.error || "Back up failed");
        trigger("thud");
      }
    } catch {
      notify.error("Back up failed");
      trigger("thud");
    } finally {
      setIsSyncing(false);
      setSyncPhase(null);
    }
  };

  const handleSyncDownload = async () => {
    if (!webdavCredentials.serverUrl) {
      notify.error("Configure WebDAV settings first");
      return;
    }

    trigger("toggle");
    setIsSyncing(true);
    setSyncPhase("downloading");

    try {
      const result = await downloadWebDavBackup(
        webdavCredentials,
        undefined,
        setSyncPhase,
      );

      if (result.success && result.data) {
        setPendingRestore(result.data);
      } else {
        notify.error(result.error || "Download failed");
        trigger("thud");
      }
    } catch {
      notify.error("Download failed");
      trigger("thud");
    } finally {
      setIsSyncing(false);
      setSyncPhase(null);
    }
  };

  const runSyncDownload = async () => {
    const data = pendingRestore;
    if (!data) return;
    setPendingRestore(null);

    setIsSyncing(true);
    setSyncPhase("restoring");

    try {
      let skipped = 0;
      if (isGuestMode) {
        mockStore.restoreBackup(data);
      } else {
        if (!user) return;
        skipped = await getDataAdapter().profile.replaceBackup(user.id, data);
      }
      useLocationHistoryStore.setState({
        locations: data.location_history ?? [],
      });

      await invalidateDataQueries();
      setSyncPhase("done");

      notify.success(
        skipped === 0
          ? "Data restored from server"
          : `Data restored from server. ${skipped === 1 ? "1 item" : `${skipped} items`} that can't be read kept the version already in your account.`,
      );
      trigger("success");
    } catch {
      notify.error("Restore failed");
      trigger("thud");
    } finally {
      setIsSyncing(false);
      setSyncPhase(null);
    }
  };

  return (
    <div className="space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept=".zip,application/zip"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Import backup file"
      />

      <Tabs defaultValue="local" className="space-y-4">
        <TabsList size="lg" className="grid grid-cols-2 w-full">
          <TabsTrigger
            value="local"
            onClick={() => trigger("toggle")}
            className="h-full px-2"
          >
            <HardDrive aria-hidden="true" strokeWidth={2.25} />
            <span className="truncate">Local Storage</span>
          </TabsTrigger>
          <TabsTrigger
            value="cloud"
            onClick={() => trigger("toggle")}
            className="h-full px-2"
          >
            <Cloud aria-hidden="true" strokeWidth={2.25} />
            <span className="truncate">WebDAV</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="local" className="mt-0 outline-none">
          <div className={cn(isGuestMode && "flex flex-col gap-4")}>
            <Card className={SETTINGS_CARD_CLASS}>
              <CardHeader className="pb-3 px-4 pt-5">
                <CardTitle className="flex items-center gap-2 text-base font-medium tracking-tight">
                  <HardDrive
                    className="h-4 w-4 text-brand"
                    strokeWidth={2.25}
                  />
                  Local Backup
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  Export your {isGuestMode ? "local" : "cloud"} data to a ZIP
                  file or restore from a backup.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex gap-3 px-4 pb-5 pt-0">
                <Button
                  variant="outline"
                  onClick={handleExport}
                  disabled={isExporting}
                  className="flex-1 gap-2 h-10 border-border/60 hover:bg-secondary/40 transition-all font-medium"
                >
                  {isExporting ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      strokeWidth={2.25}
                    />
                  ) : (
                    <Download className="h-4 w-4" strokeWidth={2.25} />
                  )}
                  Export
                </Button>
                <Button
                  variant="outline"
                  onClick={handleImportClick}
                  disabled={isImporting}
                  className="flex-1 gap-2 h-10 border-border/60 hover:bg-secondary/40 transition-all font-medium"
                >
                  {isImporting ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      strokeWidth={2.25}
                    />
                  ) : (
                    <Upload className="h-4 w-4" strokeWidth={2.25} />
                  )}
                  Import
                </Button>
              </CardContent>
              {!isGuestMode && getDeploymentPolicy().e2eeEnabled && (
                <div className="px-4 pb-4">
                  <EnvelopeWarning />
                </div>
              )}
              <Separator className="bg-border/20 mx-4" />
              <div className="p-4">
                <button
                  type="button"
                  aria-label="Third-party app migration: Import and export with Loop Habit Tracker, Todoist, and Calendar"
                  onClick={() => {
                    trigger("toggle");
                    setShowMigrationDialog(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      trigger("toggle");
                      setShowMigrationDialog(true);
                    }
                  }}
                  className="w-full flex items-center gap-3 p-3 rounded-md border border-border/40 hover:bg-secondary/20 transition-all cursor-pointer select-none min-h-[44px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background text-left"
                >
                  <ArrowLeftRight
                    className="h-5 w-5 text-brand shrink-0"
                    strokeWidth={2.25}
                  />
                  <div className="flex flex-col text-left">
                    <span className="font-medium text-sm text-foreground">
                      Third-party app migration
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Import and export with Loop Habit Tracker, Todoist, and
                      Calendar
                    </span>
                  </div>
                </button>
              </div>
            </Card>
            {isGuestMode && <BackupRemindersCard />}
          </div>
        </TabsContent>

        <CloudSyncCard
          credentials={webdavCredentials}
          onCredentialsChange={setWebdavCredentials}
          isTestingConnection={isTestingConnection}
          connectionStatus={connectionStatus}
          isSyncing={isSyncing}
          syncPhase={syncPhase}
          onTestConnection={handleTestConnection}
          onResetCredentials={() => setShowResetConfirm(true)}
          onSyncUpload={handleSyncUpload}
          onSyncDownload={handleSyncDownload}
          showEnvelopeWarning={
            !isGuestMode && getDeploymentPolicy().e2eeEnabled
          }
        />
      </Tabs>

      <AppMigrationDialog
        open={showMigrationDialog}
        onOpenChange={setShowMigrationDialog}
      />

      <DeleteConfirmationDialog
        isOpen={showResetConfirm}
        onClose={() => setShowResetConfirm(false)}
        onConfirm={resetCredentials}
        title="Forget WebDAV credentials?"
        description="You will need to re-enter your server details to sync."
        confirmLabel="Forget"
      />

      <DeleteConfirmationDialog
        isOpen={pendingRestore !== null}
        onClose={() => setPendingRestore(null)}
        onConfirm={runSyncDownload}
        title="Replace your data?"
        description={
          pendingRestore
            ? `This backup was taken ${formatBackupDate(pendingRestore.metadata.exportedAt)}. Restoring overwrites everything in your account with it — anything not in that backup is lost. This cannot be undone.`
            : "Restoring overwrites everything in your account with the backup on the server. Anything not in that backup is lost. This cannot be undone."
        }
        confirmLabel="Replace"
      />
    </div>
  );
}
