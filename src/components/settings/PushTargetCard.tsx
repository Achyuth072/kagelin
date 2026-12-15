"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Bell,
  Check,
  Send,
  Trash2,
  Webhook,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { notify } from "@/lib/notify";
import {
  deletePushTarget,
  getPushTarget,
  savePushTarget,
  sendTestPushTarget,
  type PushTargetKind,
  type PushTargetPublic,
} from "@/lib/push-target-api";

export function PushTargetCard() {
  const { trigger } = useHaptic();

  const [target, setTarget] = useState<PushTargetPublic | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);

  const [enabled, setEnabled] = useState(true);
  const [kind, setKind] = useState<PushTargetKind>("ntfy");
  const [url, setUrl] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [clearAuthToken, setClearAuthToken] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getPushTarget()
      .then((existing) => {
        if (cancelled) return;
        setTarget(existing);
        if (existing) {
          setEnabled(existing.enabled);
          setKind(existing.kind);
          setUrl(existing.url);
        }
        setIsLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setInlineError(
          err instanceof Error ? err.message : "Failed to load push target",
        );
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSave = async () => {
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setInlineError("Endpoint URL is required");
      return;
    }

    trigger("toggle");
    setIsSaving(true);
    setInlineError(null);

    try {
      const payload: {
        enabled: boolean;
        kind: PushTargetKind;
        url: string;
        authToken?: string;
        clearAuthToken?: boolean;
      } = {
        enabled,
        kind,
        url: trimmedUrl,
      };

      if (clearAuthToken) {
        payload.clearAuthToken = true;
      } else if (authToken.trim().length > 0) {
        payload.authToken = authToken.trim();
      }

      const saved = await savePushTarget(payload);
      setTarget(saved);
      setEnabled(saved.enabled);
      setKind(saved.kind);
      setUrl(saved.url);
      setAuthToken("");
      setClearAuthToken(false);
      notify.success("Push target saved");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to save push target";
      setInlineError(message);
      notify.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSendTest = async () => {
    trigger("toggle");
    setIsTesting(true);
    setInlineError(null);

    try {
      const result = await sendTestPushTarget();
      if (result.ok) {
        setTarget((prev) =>
          prev ? { ...prev, lastError: null, lastErrorAt: null } : prev,
        );
        notify.success("Test notification sent to push target");
      } else {
        const message = result.error || "Failed to send test notification";
        setInlineError(message);
        setTarget((prev) =>
          prev
            ? {
                ...prev,
                lastError: message,
                lastErrorAt: new Date().toISOString(),
              }
            : prev,
        );
        notify.error(message);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to send test notification";
      setInlineError(message);
      notify.error(message);
    } finally {
      setIsTesting(false);
    }
  };

  const handleRemove = async () => {
    trigger("toggle");
    setIsRemoving(true);
    setInlineError(null);

    try {
      await deletePushTarget();
      setTarget(null);
      setEnabled(true);
      setKind("ntfy");
      setUrl("");
      setAuthToken("");
      setClearAuthToken(false);
      notify.success("Push target removed");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to remove push target";
      setInlineError(message);
      notify.error(message);
    } finally {
      setIsRemoving(false);
    }
  };

  const displayError = inlineError ?? target?.lastError ?? null;
  const displayErrorAt =
    target?.lastError && displayError === target.lastError
      ? target.lastErrorAt
      : null;
  const showSavedTokenBadge = Boolean(target?.hasAuthToken && !clearAuthToken);
  const isBusy = isLoading || isSaving || isTesting || isRemoving;

  return (
    <div className="space-y-3 pt-2 border-t border-border/50">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Webhook
            className="h-3.5 w-3.5 text-muted-foreground"
            strokeWidth={2.25}
          />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Push Target (ntfy / Webhook)
          </h3>
        </div>
        <Switch
          checked={enabled}
          onCheckedChange={(checked) => {
            trigger("tick");
            setEnabled(checked);
          }}
          disabled={isBusy}
          aria-label="Enable Push Target"
        />
      </div>

      <div className="p-4 rounded-lg border border-border/50 bg-background space-y-4">
        <p className="text-xs text-muted-foreground">
          Route reminders and briefings to an external{" "}
          <span className="font-medium text-foreground">ntfy</span> topic or
          JSON webhook — works over plain HTTP LAN and without a Home Screen
          PWA.
        </p>

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Protocol</Label>
          <Tabs
            value={kind}
            onValueChange={(value) => {
              if (isBusy) return;
              trigger("tick");
              setKind(value as PushTargetKind);
            }}
          >
            <TabsList size="lg" className="grid grid-cols-2 w-full">
              <TabsTrigger
                value="ntfy"
                disabled={isBusy}
                className="h-full px-2"
              >
                <Bell aria-hidden="true" strokeWidth={2.25} />
                <span className="truncate">ntfy</span>
              </TabsTrigger>
              <TabsTrigger
                value="webhook"
                disabled={isBusy}
                className="h-full px-2"
              >
                <Webhook aria-hidden="true" strokeWidth={2.25} />
                <span className="truncate">Webhook</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        <div className="space-y-1.5">
          <Label
            htmlFor="push-target-url"
            className="text-xs text-muted-foreground"
          >
            Endpoint URL
          </Label>
          <Input
            id="push-target-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={
              kind === "ntfy"
                ? "https://ntfy.sh/my-kagelin-topic"
                : "https://hooks.example.com/kagelin"
            }
            disabled={isBusy}
            autoComplete="off"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label
              htmlFor="push-target-token"
              className="text-xs text-muted-foreground"
            >
              Access Token (optional)
            </Label>
            {showSavedTokenBadge && (
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
                  <Check className="h-3 w-3" strokeWidth={2.25} />
                  Token saved
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                  disabled={isBusy}
                  onClick={() => {
                    trigger("tick");
                    setClearAuthToken(true);
                    setAuthToken("");
                  }}
                >
                  <X className="h-3 w-3 mr-0.5" strokeWidth={2.25} />
                  Clear
                </Button>
              </div>
            )}
          </div>
          <Input
            id="push-target-token"
            type="password"
            value={authToken}
            onChange={(e) => {
              setAuthToken(e.target.value);
              if (clearAuthToken && e.target.value.length > 0) {
                setClearAuthToken(false);
              }
            }}
            placeholder={
              showSavedTokenBadge
                ? "Leave blank to keep saved token"
                : "tk_... or Bearer/Basic ..."
            }
            disabled={isBusy}
            autoComplete="new-password"
          />
        </div>

        {displayError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 rounded-md border border-destructive/40 bg-destructive/5 text-xs text-destructive"
          >
            <AlertCircle
              className="h-4 w-4 shrink-0 mt-0.5"
              strokeWidth={2.25}
            />
            <div className="space-y-1 min-w-0">
              <p className="font-medium break-words">{displayError}</p>
              {displayErrorAt && (
                <p className="text-[11px] text-muted-foreground">
                  Last error: {new Date(displayErrorAt).toLocaleString()}
                </p>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            type="button"
            size="sm"
            onClick={handleSave}
            disabled={isBusy}
          >
            {isSaving ? "Saving..." : "Save"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSendTest}
            disabled={isBusy || !target}
          >
            <Send className="h-3.5 w-3.5 mr-1.5" strokeWidth={2.25} />
            {isTesting ? "Sending..." : "Send test"}
          </Button>
          {target && (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="ml-auto"
              onClick={handleRemove}
              disabled={isBusy}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1.5" strokeWidth={2.25} />
              Remove
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
