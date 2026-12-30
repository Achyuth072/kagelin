"use client";

import { useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { AuthCaptcha } from "@/components/auth/AuthCaptcha";
import { AuthErrorMessage } from "@/components/auth/AuthErrorMessage";
import { AUTH_LINK_CLASS } from "@/components/auth/authLinkClass";
import { AuthEmailField } from "@/components/auth/AuthEmailField";
import { AuthConfirmationCard } from "@/components/auth/AuthConfirmationCard";
import { useTurnstileCaptcha } from "@/lib/hooks/useTurnstileCaptcha";
import { formatAuthError } from "@/lib/auth/format-auth-error";

export function MagicLinkAuth({
  onSwitchToPassword,
}: {
  onSwitchToPassword?: () => void;
}) {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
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
  const { signInWithMagicLink } = useAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || captchaMissing) return;

    setLoading(true);
    setError(null);

    try {
      const { error: signInError } = await signInWithMagicLink(
        email,
        captchaToken ?? "",
      );
      if (signInError) {
        setError(formatAuthError(signInError, "Failed to send magic link"));
      } else {
        setSent(true);
      }
    } catch (err) {
      setError("An unexpected error occurred");
      console.error(err);
    } finally {
      resetCaptcha();
      setLoading(false);
    }
  };

  return (
    <div className="w-full space-y-4">
      <AnimatePresence mode="wait">
        {!sent ? (
          <m.form
            key="login-form"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            onSubmit={handleSubmit}
            className="space-y-4"
          >
            <AuthEmailField
              id="email"
              value={email}
              onChange={setEmail}
              disabled={loading}
            >
              {onSwitchToPassword && (
                <button
                  type="button"
                  onClick={onSwitchToPassword}
                  className={AUTH_LINK_CLASS}
                >
                  Use a password instead
                </button>
              )}
            </AuthEmailField>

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
                  <Loader2
                    className="mr-2 h-4 w-4 animate-spin"
                    strokeWidth={2.25}
                  />
                  Continuing...
                </>
              ) : (
                "Continue"
              )}
            </Button>
          </m.form>
        ) : (
          <AuthConfirmationCard
            motionKey="success-message"
            title="Check your email"
            descriptionMaxWidthClassName="max-w-[240px]"
            description={
              <>
                We&apos;ve sent a magic link to{" "}
                <span className="font-medium text-foreground">{email}</span>.
                Click it to sign in.
              </>
            }
            actionLabel="Didn't get the email? Try again"
            onAction={() => setSent(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
