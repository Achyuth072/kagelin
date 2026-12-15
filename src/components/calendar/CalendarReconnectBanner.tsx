"use client";

import { useState } from "react";
import { KeyRound, Loader2, RefreshCw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { DestructiveAlertBanner } from "@/components/ui/destructive-alert-banner";
import { useConnectedCalendarProviders } from "@/lib/hooks/useConnectedCalendarProviders";
import {
  useExternalCalendars,
  useUpdateExternalCalendar,
} from "@/lib/hooks/useExternalCalendars";
import { useOptionalAuth } from "@/components/AuthProvider";
import { getDataAdapter, getDeploymentPolicy } from "@/lib/data";
import { CALDAV_PROVIDERS } from "@/lib/types/external-calendar";
import { capitalize } from "@/lib/utils";
import { notify } from "@/lib/notify";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Auto-sync silently swallows token revocation, requiring a persistent banner rather than a toast.
export function CalendarReconnectBanner() {
  const isGuestMode = useOptionalAuth()?.isGuestMode ?? false;
  const policy = getDeploymentPolicy(isGuestMode);
  const queryClient = useQueryClient();
  const { data } = useConnectedCalendarProviders();
  const { data: externalCalendars = [] } = useExternalCalendars();
  const updateExternalCalendar = useUpdateExternalCalendar();

  const [editingConnectionId, setEditingConnectionId] = useState<string | null>(
    null,
  );
  const [editingLabel, setEditingLabel] = useState<string>("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsReconnect = policy.oauthCalendarEnabled
    ? (data?.needsReconnect ?? [])
    : [];

  const caldavAuthFailed = new Map<
    string,
    { connectionId: string; label: string; calendarIds: string[] }
  >();
  const caldavLegacyReconnect: Array<{ id: string; label: string }> = [];
  if (policy.caldavEnabled) {
    for (const cal of externalCalendars) {
      if (!CALDAV_PROVIDERS.includes(cal.provider)) continue;
      if (!cal.connection_id) {
        caldavLegacyReconnect.push({
          id: cal.id,
          label: cal.name ?? capitalize(cal.provider),
        });
        continue;
      }
      if (
        cal.sync_status === "error" &&
        cal.sync_error?.includes("AUTH_FAILED")
      ) {
        const existing = caldavAuthFailed.get(cal.connection_id);
        if (existing) {
          existing.calendarIds.push(cal.id);
        } else {
          caldavAuthFailed.set(cal.connection_id, {
            connectionId: cal.connection_id,
            label: cal.name ?? capitalize(cal.provider),
            calendarIds: [cal.id],
          });
        }
      }
    }
  }

  if (
    (!policy.caldavEnabled && !policy.oauthCalendarEnabled) ||
    (needsReconnect.length === 0 &&
      caldavAuthFailed.size === 0 &&
      caldavLegacyReconnect.length === 0)
  ) {
    return null;
  }

  const handleUpdateCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingConnectionId || !password) return;
    setSaving(true);
    setError(null);
    try {
      const adapter = getDataAdapter();
      const proxyBase = adapter.profile.getCalDavProxyBasePath();
      const res = await fetch(
        `${proxyBase}/connections/${encodeURIComponent(editingConnectionId)}/credentials`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(username.trim() ? { username: username.trim() } : {}),
            password,
          }),
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: string | { code?: string; message?: string };
        };
        const errorMessage =
          typeof body.error === "string" ? body.error : body.error?.message;
        throw new Error(errorMessage || "Failed to verify credentials");
      }

      const affected = caldavAuthFailed.get(editingConnectionId);
      if (affected) {
        await Promise.all(
          affected.calendarIds.map((id) =>
            updateExternalCalendar.mutateAsync({
              id,
              updates: {
                sync_status: "pending",
                sync_error: null,
              },
            }),
          ),
        );
      }

      queryClient.invalidateQueries({ queryKey: ["external-calendars"] });
      notify.success("App password updated — sync resumed");
      setEditingConnectionId(null);
      setUsername("");
      setPassword("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update password",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {needsReconnect.map((provider) => {
        const name = capitalize(provider);
        return (
          <DestructiveAlertBanner
            key={provider}
            message={
              <>
                <span className="font-medium">{name} Calendar</span> needs
                reconnecting — sync is paused until you sign in again.
              </>
            }
            actionLabel="Reconnect"
            actionIcon={RefreshCw}
            onAction={() => {
              window.location.href = `/api/calendar/connect/${provider}`;
            }}
          />
        );
      })}

      {Array.from(caldavAuthFailed.values()).map((conn) => (
        <DestructiveAlertBanner
          key={conn.connectionId}
          message={
            <>
              <span className="font-medium">{conn.label}</span> (CalDAV)
              rejected your app password — sync is paused with local edits
              preserved.
            </>
          }
          actionLabel="Update app password"
          actionIcon={KeyRound}
          onAction={() => {
            setEditingConnectionId(conn.connectionId);
            setEditingLabel(conn.label);
            setError(null);
            setPassword("");
          }}
        />
      ))}

      {caldavLegacyReconnect.map((cal) => (
        <DestructiveAlertBanner
          key={`legacy-${cal.id}`}
          message={
            <>
              <span className="font-medium">{cal.label}</span> (CalDAV) needs
              reconnecting — sync is paused with local data preserved.
            </>
          }
          actionLabel="Reconnect"
          actionIcon={RefreshCw}
          onAction={() => {
            window.location.href = "/settings?tab=calendars";
          }}
        />
      ))}

      <ResponsiveDialog
        open={editingConnectionId !== null}
        onOpenChange={(open) => {
          if (!open) setEditingConnectionId(null);
        }}
      >
        <ResponsiveDialogContent className="sm:max-w-md border-border/80 shadow-none">
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>
              Update App Password — {editingLabel}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              Enter a new App-Specific Password to resume CalDAV sync without
              losing your queued edits.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <form onSubmit={handleUpdateCredentials} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="caldav-reconnect-username">
                Username (optional)
              </Label>
              <Input
                id="caldav-reconnect-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Leave blank to keep existing username"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="caldav-reconnect-password">App Password</Label>
              <Input
                id="caldav-reconnect-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="New app-specific password"
                required
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingConnectionId(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saving || !password}
                className="bg-brand text-brand-foreground hover:bg-brand/90"
              >
                {saving ? (
                  <>
                    <Loader2
                      className="w-4 h-4 mr-2 animate-spin"
                      strokeWidth={2.25}
                    />
                    Verifying…
                  </>
                ) : (
                  "Save Password"
                )}
              </Button>
            </div>
          </form>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  );
}
