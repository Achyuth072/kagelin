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
import { projectMutations } from "@/lib/mutations/project";
import { notify } from "@/lib/notify";
import type {
  CalendarProvider,
  DiscoveredCalendar,
} from "@/lib/types/external-calendar";
import { cn } from "@/lib/utils";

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
        error?: string;
      };

      if (!res.ok || !payload.connectionId) {
        throw new Error(payload.error || "Failed to connect to CalDAV server");
      }

      const discovered = payload.collections ?? [];
      setConnectionId(payload.connectionId);
      setCollections(discovered);
      const initialSelections: Record<string, CollectionSelection> = {};
      for (const col of discovered) {
        const types = col.componentTypes ?? ["VEVENT"];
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
            id: crypto.randomUUID(),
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
            const created = await projectMutations.create({
              name: col.displayName,
              color: col.color ?? "#4B6CB7",
            });
            linkedProjectId = created.id;
          }
          await upsertExternalCalendar.mutateAsync({
            id: crypto.randomUUID(),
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

      queryClient.invalidateQueries({ queryKey: ["external-calendars"] });
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
      queryClient.invalidateQueries({ queryKey: ["projects"] });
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
      <div className="px-4 py-5 sm:px-6 space-y-4">
        <p className="text-sm text-muted-foreground">
          Choose which calendars and task lists to sync. Each task list binds
          1-to-1 to a Kagelin Project.
        </p>

        {collections.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4">
            No VEVENT or VTODO collections found on this account.
          </p>
        ) : (
          <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
            {collections.map((col) => {
              const types = col.componentTypes ?? ["VEVENT"];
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
                  className="rounded-lg border border-border/80 bg-secondary/20 p-3 space-y-2.5"
                >
                  <div className="flex items-center gap-2">
                    {col.color && (
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: col.color }}
                      />
                    )}
                    <span className="text-sm font-medium truncate">
                      {col.displayName}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    {supportsVevent && (
                      <label className="flex items-center gap-2 cursor-pointer">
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
                        <Calendar className="w-3.5 h-3.5" strokeWidth={2.25} />
                        <span>Calendar Events (VEVENT)</span>
                      </label>
                    )}

                    {supportsVtodo && (
                      <label className="flex items-center gap-2 cursor-pointer">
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
                          className="w-3.5 h-3.5"
                          strokeWidth={2.25}
                        />
                        <span>Tasks (VTODO)</span>
                      </label>
                    )}
                  </div>

                  {supportsVtodo && sel.syncTasks && (
                    <div className="pt-1 flex items-center gap-2">
                      <span className="text-xs text-muted-foreground shrink-0">
                        Bind to Project:
                      </span>
                      <Select
                        value={sel.projectBinding}
                        onValueChange={(value) =>
                          setSelections((prev) => ({
                            ...prev,
                            [col.url]: { ...sel, projectBinding: value },
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 text-xs">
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
          <p className="text-sm text-destructive">{connectError}</p>
        )}

        <div className="flex justify-between items-center pt-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            onClick={() => setConnectionId(null)}
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2.25} />
          </Button>
          <Button
            type="button"
            disabled={saving || selectedCount === 0}
            onClick={handleSaveCollections}
            className="bg-brand text-brand-foreground shadow-brand/10 hover:bg-brand/90"
          >
            {saving ? (
              <>
                <Loader2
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
    <form onSubmit={handleConnect} className="px-4 py-5 sm:px-6 space-y-4">
      <div className="space-y-1.5">
        <Label className="text-xs font-medium text-muted-foreground">
          Provider Preset
        </Label>
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handlePresetChange(preset.id)}
              className={cn(
                "px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-seijaku-fast",
                presetId === preset.id
                  ? "border-brand bg-brand/10 text-brand-text"
                  : "border-border/80 bg-secondary/20 text-muted-foreground hover:text-foreground",
              )}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-border/80 bg-secondary/20 px-3 py-2 text-xs text-muted-foreground flex items-start gap-2">
        <Info
          className="w-4 h-4 shrink-0 mt-0.5 text-muted-foreground"
          strokeWidth={2.25}
        />
        <span>{activePreset.guidance}</span>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="caldav-server-url">Server URL</Label>
        <Input
          id="caldav-server-url"
          type="url"
          value={serverUrl}
          onChange={(e) => setServerUrl(e.target.value)}
          placeholder={activePreset.urlPlaceholder}
          readOnly={activePreset.urlLocked}
          required
        />
      </div>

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
        <label className="flex items-start gap-2.5 rounded-lg border border-border/80 bg-secondary/30 p-3 text-xs text-muted-foreground cursor-pointer">
          <Checkbox
            checked={consentAccepted}
            onCheckedChange={(checked) => setConsentAccepted(checked === true)}
            className="mt-0.5"
          />
          <span className="leading-relaxed">
            <ShieldAlert
              className="w-3.5 h-3.5 inline mr-1 text-foreground"
              strokeWidth={2.25}
            />
            CalDAV items traverse Kagelin&apos;s same-origin proxy in transit
            and are stored in plaintext at your CalDAV provider (not
            zero-knowledge encrypted).
          </span>
        </label>
      )}

      {connectError && (
        <p className="text-sm text-destructive">{connectError}</p>
      )}

      <div className="flex justify-between items-center pt-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9"
          onClick={onBack}
          aria-label="Back"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={2.25} />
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
          className="bg-brand text-brand-foreground shadow-brand/10 hover:bg-brand/90"
        >
          {connecting ? (
            <>
              <Loader2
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
