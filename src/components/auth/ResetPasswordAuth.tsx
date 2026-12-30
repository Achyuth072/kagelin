"use client";

import { useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/button";
import { AuthCaptcha } from "@/components/auth/AuthCaptcha";
import { AuthErrorMessage } from "@/components/auth/AuthErrorMessage";
import { AuthEmailField } from "@/components/auth/AuthEmailField";
import { AuthConfirmationCard } from "@/components/auth/AuthConfirmationCard";
import { useTurnstileCaptcha } from "@/lib/hooks/useTurnstileCaptcha";
import {
  formatAuthError,
  isResetPasswordSurfaceableError,
} from "@/lib/auth/format-auth-error";
import { Loader2 } from "lucide-react";
import { SUPPORT_EMAIL } from "@/lib/links";

// Same confirmation copy whether or not the email is registered — Supabase's
// own resetPasswordForEmail gives no signal to distinguish the two, and
// branching on it here would just reintroduce the enumeration leak.
export function ResetPasswordAuth({
  onBackToSignIn,
}: {
  onBackToSignIn: () => void;
}) {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requested, setRequested] = useState(false);
  const {
    siteKey,
    captchaToken,
    setCaptchaToken,
    captchaError,
    turnstileRef,
    handleCaptchaExpire,
    handleCaptchaError,
    resetCaptcha,
    captchaMissing,
  } = useTurnstileCaptcha();
  const { resetPasswordForEmail } = useAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || captchaMissing) return;

    setLoading(true);
    setError(null);
    let surfaceableError: string | null = null;
    try {
      const result = await resetPasswordForEmail(email, captchaToken ?? "");
      if (result?.error && isResetPasswordSurfaceableError(result.error)) {
        surfaceableError = formatAuthError(result.error);
      }
    } finally {
      resetCaptcha();
      setLoading(false);
      if (surfaceableError) {
        setError(surfaceableError);
      } else {
        setRequested(true);
      }
    }
  };

  if (requested) {
    return (
      <AuthConfirmationCard
        motionKey="reset-requested"
        title="Check your inbox"
        descriptionMaxWidthClassName="max-w-[320px]"
        description={
          <>
            {"If "}
            <span className="font-medium text-foreground">{email}</span>
            {" has an account, we've sent a link to reset the password."}
            <br />
            <br />
            {"Didn't request this? You can ignore the email, or "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="underline underline-offset-2 hover:text-foreground"
            >
              contact support
            </a>
            .
          </>
        }
        actionLabel="Back to sign in"
        onAction={onBackToSignIn}
      />
    );
  }

  return (
    <form onSubmit={handleSubmit} className="w-full space-y-4">
      <AuthEmailField
        id="reset-password-email"
        value={email}
        onChange={setEmail}
        disabled={loading}
      />

      <AuthCaptcha
        siteKey={siteKey}
        setCaptchaToken={setCaptchaToken}
        handleCaptchaExpire={handleCaptchaExpire}
        handleCaptchaError={handleCaptchaError}
        captchaError={captchaError}
        onRetry={resetCaptcha}
        turnstileRef={turnstileRef}
      />

      <AuthErrorMessage error={error} />

      <Button
        type="submit"
        className="w-full h-11 text-base font-medium transition-all"
        disabled={loading || !email || captchaMissing}
      >
        {loading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={2.25} />
            Sending...
          </>
        ) : (
          "Send reset link"
        )}
      </Button>

      <button
        type="button"
        onClick={onBackToSignIn}
        className="w-full text-sm text-muted-foreground hover:text-foreground underline-offset-4 hover:underline transition-colors"
      >
        Back to sign in
      </button>
    </form>
  );
}
