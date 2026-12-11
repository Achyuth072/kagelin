"use client";

import { DestructiveAlertBanner } from "@/components/ui/destructive-alert-banner";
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
    <div className="w-full">
      {showResetBanner && (
        <DestructiveAlertBanner
          wrap
          message={
            <>
              Password recovery mode is active (
              <code className="font-mono">KAGELIN_RESET_OWNER_PASSWORD</code>).
              Remove this environment variable and restart the container to
              prevent repeated resets.
            </>
          }
        />
      )}
      {showProxyMismatch && (
        <DestructiveAlertBanner
          wrap
          message={
            <>
              HTTPS proxy mismatch detected. Set{" "}
              <code className="font-mono">KAGELIN_TRUST_PROXY=true</code> so
              session cookies use the Secure flag behind your reverse proxy.
            </>
          }
        />
      )}
    </div>
  );
}
