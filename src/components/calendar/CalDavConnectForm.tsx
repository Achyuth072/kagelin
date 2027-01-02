"use client";

import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Calendar,
  CheckSquare,
  Info,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getDataAdapter, getDeploymentPolicy } from "@/lib/data";
import { useProjects } from "@/lib/hooks/useProjects";
import {
  useExternalCalendars,
  useUpsertExternalCalendar,
} from "@/lib/hooks/useExternalCalendars";
import { useCreateProject } from "@/lib/hooks/useProjectMutations";
import { notify } from "@/lib/notify";
import type {
  CalendarProvider,
  DiscoveredCalendar,
} from "@/lib/types/external-calendar";
import { cn } from "@/lib/utils";
import { randomUuid } from "@/lib/utils/uuid";

type PresetId = "icloud" | "fastmail" | "nextcloud" | "radicale" | "custom";

interface PresetConfig {
  id: PresetId;
  label: string;
  apiProvider: Extract<
    CalendarProvider,
    "caldav" | "icloud" | "fastmail" | "nextcloud"
  >;
  defaultUrl: string;
  urlPlaceholder: string;
  urlLocked?: boolean;
  guidance: string;
}

const PRESETS: PresetConfig[] = [
  {
    id: "icloud",
    label: "iCloud",
    apiProvider: "icloud",
    defaultUrl: "https://caldav.icloud.com",
    urlPlaceholder: "https://caldav.icloud.com",
    urlLocked: true,
    guidance:
      "Use your Apple Account email and an App-Specific Password from appleid.apple.com → Sign-In and Security → App-Specific Passwords.",
  },
  {
    id: "fastmail",
    label: "Fastmail",
    apiProvider: "fastmail",
    defaultUrl: "https://caldav.fastmail.com",
    urlPlaceholder: "https://caldav.fastmail.com",
    urlLocked: true,
    guidance:
      "Use your Fastmail email and an App Password from Settings → Privacy & Security → Integrations → App passwords.",
  },
  {
    id: "nextcloud",
    label: "Nextcloud",
    apiProvider: "nextcloud",
    defaultUrl: "https://",
    urlPlaceholder: "https://cloud.example.com/remote.php/dav",
    guidance:
      "Generate an App Password in Nextcloud Settings → Security → Devices & sessions.",
  },
  {
    id: "radicale",
    label: "Radicale",
    apiProvider: "caldav",
    defaultUrl: "http://localhost:5232",
    urlPlaceholder: "http://localhost:5232",
    guidance:
      "Enter your Radicale server URL and account credentials. Self-Hosted LAN HTTP requires KAGELIN_CALDAV_ALLOW_PRIVATE_IPS=true.",
  },
  {
    id: "custom",
    label: "Custom",
    apiProvider: "caldav",
    defaultUrl: "https://",
    urlPlaceholder: "https://dav.example.com",
    guidance:
      "Enter any RFC 4791 CalDAV server URL (Baikal, SabreDAV, Synology) and credentials.",
  },
];

interface CollectionSelection {
  syncEvents: boolean;
  syncTasks: boolean;
  /** "new" creates a new Project; otherwise an existing project_id */
  projectBinding: string;
}

interface CalDavConnectFormProps {
  initialPreset?: PresetId;
  onBack: () => void;
  onSuccess: () => void;
}

export function CalDavConnectForm({
  initialPreset = "icloud",
  onBack,
  onSuccess,
}: CalDavConnectFormProps) {
  const queryClient = useQueryClient();
  const { data: projects = [] } = useProjects();
  const { data: externalCalendars = [] } = useExternalCalendars();
  const upsertExternalCalendar = useUpsertExternalCalendar();
  const createProject = useCreateProject();
  const alreadyBoundProjectIds = new Set(
    externalCalendars
      .filter((c) => c.component_type === "vtodo" && c.linked_project_id)
      .map((c) => c.linked_project_id!),
  );
  const isSelfHosted = getDeploymentPolicy().isSelfHosted;

  const [presetId, setPresetId] = useState<PresetId>(initialPreset);
  const activePreset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];

  const [serverUrl, setServerUrl] = useState(activePreset.defaultUrl);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(isSelfHosted);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const [connectionId, setConnectionId] = useState<string | null>(null);
  const [collections, setCollections] = useState<DiscoveredCalendar[]>([]);
  const [selections, setSelections] = useState<
    Record<string, CollectionSelection>
  >({});
  const [saving, setSaving] = useState(false);

  const handlePresetChange = (nextId: PresetId) => {
    setPresetId(nextId);
    const nextPreset = PRESETS.find((p) => p.id === nextId) ?? PRESETS[0];
    setServerUrl(nextPreset.defaultUrl);
    setConnectError(null);
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSelfHosted && !consentAccepted) {
      setConnectError("Please acknowledge the Cloud transit notice first.");
      return;
    }

    setConnecting(true);
    setConnectError(null);
    try {
      const adapter = getDataAdapter();
      const proxyBase = adapter.profile.getCalDavProxyBasePath();
      const res = await fetch(`${proxyBase}/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: activePreset.apiProvider,
          serverUrl: serverUrl.trim(),
          username: username.trim(),
          password,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        connectionId?: string;
        collections?: DiscoveredCalendar[];
        error?: string | { code?: string; message?: string };
      };

      if (!res.ok || !payload.connectionId) {
        const errorMessage =
          typeof payload.error === "string"
            ? payload.error
            : payload.error?.message;
        throw new Error(errorMessage || "Failed to connect to CalDAV server");
      }

      const discovered = payload.collections ?? [];
      setConnectionId(payload.connectionId);
      setCollections(discovered);
      const initialSelections: Record<string, CollectionSelection> = {};
      for (const col of discovered) {
        const types = (col.componentTypes ?? ["VEVENT"]).map((t) =>
          t.toUpperCase(),
        );
        initialSelections[col.url] = {
          syncEvents: types.length === 0 || types.includes("VEVENT"),
          syncTasks: false,
          projectBinding: "new",
        };
      }
      setSelections(initialSelections);
      setPassword("");
    } catch (err) {
      setConnectError(
        err instanceof Error ? err.message : "CalDAV connection failed",
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleSaveCollections = async () => {
    if (!connectionId) return;
    setSaving(true);
    setConnectError(null);

    try {
      const adapter = getDataAdapter();
      const userId = await adapter.auth.getUserId();
      if (!userId) throw new Error("Not authenticated");

      // Prevent duplicate 1-to-1 Project bindings within this save batch.
      const usedProjects = new Set<string>();
      for (const col of collections) {
        const sel = selections[col.url];
        if (sel?.syncTasks && sel.projectBinding !== "new") {
          if (usedProjects.has(sel.projectBinding)) {
            throw new Error(
              "Each CalDAV task list must be bound to a distinct Project.",
            );
          }
          usedProjects.add(sel.projectBinding);
        }
      }

      for (const col of collections) {
        const sel = selections[col.url];
        if (!sel) continue;

        if (sel.syncEvents) {
          await upsertExternalCalendar.mutateAsync({
            id: randomUuid(),
            user_id: userId,
            provider: activePreset.apiProvider,
            name: col.displayName,
            color: col.color ?? "#4B6CB7",
            server_url: serverUrl.trim(),
            calendar_url: col.url,
            remote_calendar_id: col.url,
            connection_id: connectionId,
            component_type: "vevent",
            sync_enabled: true,
            sync_direction: "bidirectional",
          });
        }

        if (sel.syncTasks) {
          let linkedProjectId = sel.projectBinding;
          if (linkedProjectId === "new") {
            const created = await createProject.mutateAsync({
              name: col.displayName,
              color: col.color ?? "#4B6CB7",
            });
            linkedProjectId = created.id;
          }
          await upsertExternalCalendar.mutateAsync({
            id: randomUuid(),
            user_id: userId,
            provider: activePreset.apiProvider,
            name: col.displayName,
            color: col.color ?? "#4B6CB7",
            server_url: serverUrl.trim(),
            calendar_url: col.url,
            remote_calendar_id: col.url,
            connection_id: connectionId,
            component_type: "vtodo",
            linked_project_id: linkedProjectId,
            sync_enabled: true,
            sync_direction: "bidirectional",
          });
        }
      }

      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      notify.success("CalDAV collections saved — run Sync to pull items");
      onSuccess();
    } catch (err) {
      setConnectError(
        err instanceof Error ? err.message : "Failed to save collections",
      );
    } finally {
      setSaving(false);
    }
  };

  if (connectionId) {
    const selectedCount = collections.filter((c) => {
      const sel = selections[c.url];
      return sel?.syncEvents || sel?.syncTasks;
    }).length;

    return (
      <div className="flex flex-col flex-1 min-h-0">
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-5 sm:px-6 space-y-4">
          <p className="text-sm text-muted-foreground">
            Choose which calendars and task lists to sync. Each task list binds
            1-to-1 to a Kagelin Project.
          </p>

          {collections.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">
              No VEVENT or VTODO collections found on this account.
            </p>
          ) : (
            <div className="space-y-2.5">
              {collections.map((col) => {
                const types = (col.componentTypes ?? ["VEVENT"]).map((t) =>
                  t.toUpperCase(),
                );
                const supportsVevent =
                  types.length === 0 || types.includes("VEVENT");
                const supportsVtodo = types.includes("VTODO");
                const sel = selections[col.url] ?? {
                  syncEvents: false,
                  syncTasks: false,
                  projectBinding: "new",
                };

                return (
                  <div
                    key={col.url}
                    role="group"
                    aria-label={col.displayName}
                    className="rounded-lg border border-border/80 bg-secondary/20 p-3 space-y-2.5"
                  >
                    <div className="flex items-center gap-2">
                      {col.color && (
                        <span
                          aria-hidden="true"
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: col.color }}
                        />
                      )}
                      <span className="text-sm font-medium truncate">
                        {col.displayName}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-[13px]">
                      {supportsVevent && (
                        <label className="flex items-center gap-2 min-h-[36px] sm:min-h-0 cursor-pointer">
                          <Checkbox
                            checked={sel.syncEvents}
                            onCheckedChange={(checked) =>
                              setSelections((prev) => ({
                                ...prev,
                                [col.url]: {
                                  ...sel,
                                  syncEvents: checked === true,
                                },
                              }))
                            }
                          />
                          <Calendar
                            aria-hidden="true"
                            className="w-3.5 h-3.5 text-muted-foreground"
                            strokeWidth={2.25}
                          />
                          <span>Calendar Events (VEVENT)</span>
                        </label>
                      )}

                      {supportsVtodo && (
                        <label className="flex items-center gap-2 min-h-[36px] sm:min-h-0 cursor-pointer">
                          <Checkbox
                            checked={sel.syncTasks}
                            onCheckedChange={(checked) =>
                              setSelections((prev) => ({
                                ...prev,
                                [col.url]: {
                                  ...sel,
                                  syncTasks: checked === true,
                                },
                              }))
                            }
                          />
                          <CheckSquare
                            aria-hidden="true"
                            className="w-3.5 h-3.5 text-muted-foreground"
                            strokeWidth={2.25}
                          />
                          <span>Tasks (VTODO)</span>
                        </label>
                      )}
                    </div>

                    {supportsVtodo && sel.syncTasks && (
                      <div className="pt-1 flex items-center gap-2">
                        <Label
                          htmlFor={`project-bind-${col.url}`}
                          className="text-xs text-muted-foreground shrink-0"
                        >
                          Bind to Project:
                        </Label>
                        <Select
                          value={sel.projectBinding}
                          onValueChange={(value) =>
                            setSelections((prev) => ({
                              ...prev,
                              [col.url]: { ...sel, projectBinding: value },
                            }))
                          }
                        >
                          <SelectTrigger
                            id={`project-bind-${col.url}`}
                            className="h-9 sm:h-8 text-xs"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="new">
                              Create new Project ({col.displayName})
                            </SelectItem>
                            {projects
                              .filter(
                                (p) =>
                                  !p.is_archived &&
                                  !p.is_inbox &&
                                  !alreadyBoundProjectIds.has(p.id),
                              )
                              .map((p) => (
                                <SelectItem key={p.id} value={p.id}>
                                  {p.name ?? "Untitled Project"}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {connectError && (
            <p role="alert" className="text-sm text-destructive">
              {connectError}
            </p>
          )}
        </div>

        <div className="shrink-0 flex justify-between items-center gap-3 px-4 py-3 sm:px-6 border-t border-border/80 bg-background pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-11 w-11 sm:h-9 sm:w-9"
            onClick={() => setConnectionId(null)}
            aria-label="Back"
          >
            <ArrowLeft
              aria-hidden="true"
              className="h-4 w-4"
              strokeWidth={2.25}
            />
          </Button>
          <Button
            type="button"
            disabled={saving || selectedCount === 0}
            aria-busy={saving}
            onClick={handleSaveCollections}
            className="bg-brand text-brand-foreground shadow-brand/10 hover:bg-brand/90"
          >
            {saving ? (
              <>
                <Loader2
                  aria-hidden="true"
                  className="w-4 h-4 animate-spin mr-2"
                  strokeWidth={2.25}
                />
                Saving…
              </>
            ) : (
              `Save ${selectedCount || ""} collection${selectedCount === 1 ? "" : "s"}`.trim()
            )}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleConnect} className="flex flex-col flex-1 min-h-0">
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-5 sm:px-6 space-y-4">
        <div className="space-y-1.5">
          <Label
            htmlFor="caldav-preset-select"
            className="text-xs font-medium text-muted-foreground"
          >
            Provider Preset
          </Label>
          <div className="sm:hidden">
            <Select
              value={presetId}
              onValueChange={(value) => handlePresetChange(value as PresetId)}
            >
              <SelectTrigger id="caldav-preset-select" className="h-11 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRESETS.map((preset) => (
                  <SelectItem key={preset.id} value={preset.id}>
                    {preset.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div
            role="radiogroup"
            aria-label="Provider Preset"
            className="hidden sm:grid sm:grid-cols-5 gap-1 p-1 rounded-lg bg-secondary border border-border/80"
          >
            {PRESETS.map((preset, idx) => (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={presetId === preset.id}
                tabIndex={presetId === preset.id ? 0 : -1}
                onClick={() => handlePresetChange(preset.id)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                    e.preventDefault();
                    const next = PRESETS[(idx + 1) % PRESETS.length];
                    handlePresetChange(next.id);
                    (
                      e.currentTarget.parentElement?.children[
                        (idx + 1) % PRESETS.length
                      ] as HTMLElement | undefined
                    )?.focus();
                  } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                    e.preventDefault();
                    const prev =
                      PRESETS[(idx - 1 + PRESETS.length) % PRESETS.length];
                    handlePresetChange(prev.id);
                    (
                      e.currentTarget.parentElement?.children[
                        (idx - 1 + PRESETS.length) % PRESETS.length
                      ] as HTMLElement | undefined
                    )?.focus();
                  }
                }}
                className={cn(
                  "px-2 py-1.5 rounded-md text-xs font-medium transition-seijaku-fast text-center truncate outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  presetId === preset.id
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div
          aria-live="polite"
          className="rounded-lg border border-border/80 bg-secondary/20 px-3 py-2.5 text-[13px] leading-relaxed text-foreground/85 flex items-start gap-2.5"
        >
          <Info
            aria-hidden="true"
            className="w-4 h-4 shrink-0 mt-0.5 text-muted-foreground"
            strokeWidth={2.25}
          />
          <div className="space-y-1">
            <p>{activePreset.guidance}</p>
            {activePreset.urlLocked && (
              <p className="font-mono text-xs text-muted-foreground">
                Server: {activePreset.defaultUrl}
              </p>
            )}
          </div>
        </div>

        {!activePreset.urlLocked && (
          <div className="space-y-1.5">
            <Label htmlFor="caldav-server-url">Server URL</Label>
            <Input
              id="caldav-server-url"
              type="url"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder={activePreset.urlPlaceholder}
              required
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="caldav-username">Username</Label>
            <Input
              id="caldav-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="you@example.com"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="caldav-password">App Password</Label>
            <Input
              id="caldav-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="App-specific password"
              required
            />
          </div>
        </div>

        {!isSelfHosted && (
          <label className="flex items-start gap-2.5 rounded-lg border border-border/80 bg-secondary/30 p-3 text-[13px] text-foreground/85 cursor-pointer">
            <Checkbox
              checked={consentAccepted}
              onCheckedChange={(checked) =>
                setConsentAccepted(checked === true)
              }
              className="mt-0.5"
            />
            <span className="leading-relaxed">
              <ShieldAlert
                aria-hidden="true"
                className="w-3.5 h-3.5 inline mr-1.5 text-brand-text"
                strokeWidth={2.25}
              />
              CalDAV items traverse Kagelin&apos;s same-origin proxy in transit
              and are stored in plaintext at your CalDAV provider (not
              zero-knowledge encrypted).
            </span>
          </label>
        )}

        {connectError && (
          <p role="alert" className="text-sm text-destructive">
            {connectError}
          </p>
        )}
      </div>

      <div className="shrink-0 flex justify-between items-center gap-3 px-4 py-3 sm:px-6 border-t border-border/80 bg-background pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-11 w-11 sm:h-9 sm:w-9"
          onClick={onBack}
          aria-label="Back"
        >
          <ArrowLeft
            aria-hidden="true"
            className="h-4 w-4"
            strokeWidth={2.25}
          />
        </Button>
        <Button
          type="submit"
          disabled={
            connecting ||
            !serverUrl.trim() ||
            !username.trim() ||
            !password ||
            (!isSelfHosted && !consentAccepted)
          }
          aria-busy={connecting}
          className="bg-brand text-brand-foreground shadow-brand/10 hover:bg-brand/90"
        >
          {connecting ? (
            <>
              <Loader2
                aria-hidden="true"
                className="w-4 h-4 animate-spin mr-2"
                strokeWidth={2.25}
              />
              Connecting…
            </>
          ) : (
            "Connect CalDAV"
          )}
        </Button>
      </div>
    </form>
  );
}
