"use client";

import { AlertTriangle } from "lucide-react";
import { useCapabilities } from "@/lib/hooks/useCapabilities";

export function SelfHostedBanners() {
  const { capabilities, isSelfHosted } = useCapabilities();

  if (!isSelfHosted || !capabilities) return null;

  const showResetBanner = capabilities.resetPasswordEnvActive;
  const showProxyMismatch =
    typeof window !== "undefined" &&
    window.location.protocol === "https:" &&
    !capabilities.requestIsHttps;

  if (!showResetBanner && !showProxyMismatch) return null;

  return (
    <div className="w-full space-y-1.5 px-3 py-2 bg-background border-b border-border">
      {showResetBanner && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive-surface px-3 py-2 text-xs font-medium text-destructive-surface-foreground"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={2.25} />
          <span>
            Password recovery mode is active (
            <code className="font-mono">KAGELIN_RESET_OWNER_PASSWORD</code>).
            Remove this environment variable and restart the container to
            prevent repeated resets.
          </span>
        </div>
      )}
      {showProxyMismatch && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-md border border-destructive-surface-border bg-destructive-surface px-3 py-2 text-xs font-medium text-destructive-surface-foreground"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={2.25} />
          <span>
            HTTPS proxy mismatch detected. Set{" "}
            <code className="font-mono">KAGELIN_TRUST_PROXY=true</code> so
            session cookies use the Secure flag behind your reverse proxy.
          </span>
        </div>
      )}
    </div>
  );
}
