"use client";

import { Turnstile, type TurnstileHandle } from "@/components/auth/Turnstile";
import { Button } from "@/components/ui/button";

export function AuthCaptcha({
  siteKey,
  setCaptchaToken,
  handleCaptchaExpire,
  handleCaptchaError,
  captchaError = false,
  onRetry,
  turnstileRef,
}: {
  siteKey: string | undefined;
  setCaptchaToken: (token: string) => void;
  handleCaptchaExpire: () => void;
  handleCaptchaError?: () => void;
  captchaError?: boolean;
  onRetry?: () => void;
  turnstileRef: React.RefObject<TurnstileHandle | null>;
}) {
  if (!siteKey) return null;

  return (
    <div className="space-y-2">
      <Turnstile
        siteKey={siteKey}
        onVerify={setCaptchaToken}
        onExpire={handleCaptchaExpire}
        onError={handleCaptchaError}
        handleRef={turnstileRef}
      />
      {captchaError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs text-destructive"
        >
          <span>Security verification failed to load.</span>
          {onRetry && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRetry}
              className="min-h-11 sm:min-h-0 sm:h-7 px-3 sm:px-2 text-xs"
            >
              Retry verification
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
