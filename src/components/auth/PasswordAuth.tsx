"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { AuthCaptcha } from "@/components/auth/AuthCaptcha";
import { AuthErrorMessage } from "@/components/auth/AuthErrorMessage";
import type { AuthMode } from "@/components/auth/AuthPage";
import { AUTH_LINK_CLASS } from "@/components/auth/authLinkClass";
import { AuthEmailField } from "@/components/auth/AuthEmailField";
import { AuthConfirmationCard } from "@/components/auth/AuthConfirmationCard";
import { PasswordField } from "@/components/auth/PasswordField";
import { useTurnstileCaptcha } from "@/lib/hooks/useTurnstileCaptcha";
import { usePasswordBreachCheck } from "@/lib/hooks/usePasswordBreachCheck";
import { isSelfHostedMode } from "@/lib/data";
import { isPasswordTooShort } from "@/lib/auth/password-policy";
import { formatAuthError } from "@/lib/auth/format-auth-error";

const RESEND_COOLDOWN_SECONDS = 60;

// Same confirmation copy for every sign-up success — Supabase gives no
// signal to distinguish a new email from an already-registered one.
export function PasswordAuth({
  mode,
  onSwitchToSignIn,
  onForgotPassword,
  onSwitchToMagicLink,
}: {
  mode: AuthMode;
  onSwitchToSignIn: () => void;
  onForgotPassword?: () => void;
  onSwitchToMagicLink?: () => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedUp, setSignedUp] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendStatus, setResendStatus] = useState<"idle" | "sent" | "error">(
    "idle",
  );
  const [resendError, setResendError] = useState<string | null>(null);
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
  const { breached, checkOnBlur, clearBreach } = usePasswordBreachCheck();
  const { signUpWithPassword, signInWithPassword, resendSignupConfirmation } =
    useAuth();

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const passwordTooShort = isPasswordTooShort(password);
  const showForgotPassword = mode === "sign-in" && !!onForgotPassword;

  const handlePasswordBlur = () => {
    checkOnBlur(password, mode !== "sign-up" || passwordTooShort);
  };

  const isSelfHosted = isSelfHostedMode();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password || passwordTooShort || captchaMissing) return;

    setLoading(true);
    setError(null);

    try {
      const { error: authError } =
        mode === "sign-up"
          ? await signUpWithPassword(email, password, captchaToken ?? "")
          : await signInWithPassword(email, password, captchaToken ?? "");

      if (authError) {
        setError(formatAuthError(authError, "Authentication failed"));
      } else if (mode === "sign-up" && !isSelfHosted) {
        setSignedUp(true);
        setResendCooldown(RESEND_COOLDOWN_SECONDS);
      }
    } catch (err) {
      setError("An unexpected error occurred");
      console.error(err);
    } finally {
      resetCaptcha();
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resending || resendCooldown > 0 || captchaMissing) return;

    setResending(true);
    setResendStatus("idle");
    setResendError(null);

    try {
      const { error: authError } = await resendSignupConfirmation(
        email,
        captchaToken || undefined,
      );
      if (authError) {
        setResendStatus("error");
        setResendError(
          formatAuthError(authError, "Could not resend confirmation email."),
        );
      } else {
        setResendStatus("sent");
        setResendCooldown(RESEND_COOLDOWN_SECONDS);
      }
    } catch (err) {
      setResendStatus("error");
      setResendError("Could not resend confirmation email.");
      console.error(err);
    } finally {
      resetCaptcha();
      setResending(false);
    }
  };

  if (signedUp) {
    return (
      <AuthConfirmationCard
        motionKey="signup-confirmation"
        title="Check your inbox"
        descriptionMaxWidthClassName="max-w-[300px]"
        description={
          <>
            {"If "}
            <span className="font-medium text-foreground">{email}</span>
            {" is new, we've sent a confirmation link from "}
            <span className="font-mono text-xs text-foreground">
              noreply@kagelin.app
            </span>
            {". Check your spam or junk folder if you don't see it."}
          </>
        }
        extraContent={
          <div className="w-full flex flex-col items-center space-y-2">
            {siteKey && resendCooldown === 0 && (
              <AuthCaptcha
                siteKey={siteKey}
                turnstileRef={turnstileRef}
                setCaptchaToken={setCaptchaToken}
                handleCaptchaExpire={handleCaptchaExpire}
                handleCaptchaError={handleCaptchaError}
                captchaError={captchaError}
                onRetry={resetCaptcha}
              />
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleResend}
              disabled={resending || resendCooldown > 0 || captchaMissing}
              className="text-xs"
            >
              {resending ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin mr-1.5"
                  strokeWidth={2.25}
                />
              ) : null}
              {resendCooldown > 0
                ? `Resend in ${resendCooldown}s`
                : "Resend confirmation email"}
            </Button>
            {resendStatus === "sent" && (
              <p className="text-xs text-muted-foreground" role="status">
                Confirmation email resent.
              </p>
            )}
            {resendStatus === "error" && resendError && (
              <AuthErrorMessage error={resendError} />
            )}
          </div>
        }
        actionLabel="Sign in instead"
        onAction={onSwitchToSignIn}
      />
    );
  }

  return (
    <form onSubmit={handleSubmit} className="w-full space-y-4">
      <AuthEmailField
        id="password-auth-email"
        value={email}
        onChange={setEmail}
        disabled={loading}
      />

      <PasswordField
        id="password-auth-password"
        label="Password"
        labelClassName="text-[13px]"
        value={password}
        onChange={(value) => {
          setPassword(value);
          clearBreach();
        }}
        onBlur={handlePasswordBlur}
        disabled={loading}
        autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
        passwordTooShort={passwordTooShort}
        breached={breached}
      >
        {(showForgotPassword || onSwitchToMagicLink) && (
          <div className="flex items-center justify-between gap-4">
            {showForgotPassword && (
              <button
                type="button"
                onClick={onForgotPassword}
                className={AUTH_LINK_CLASS}
              >
                Forgot password?
              </button>
            )}
            {onSwitchToMagicLink && (
              <button
                type="button"
                onClick={onSwitchToMagicLink}
                className={AUTH_LINK_CLASS}
              >
                Email me a link instead
              </button>
            )}
          </div>
        )}
      </PasswordField>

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
        disabled={
          loading || !email || !password || passwordTooShort || captchaMissing
        }
      >
        {loading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" strokeWidth={2.25} />
            {mode === "sign-up"
              ? isSelfHosted
                ? "Creating account..."
                : "Signing up..."
              : "Signing in..."}
          </>
        ) : mode === "sign-up" ? (
          isSelfHosted ? (
            "Create owner account"
          ) : (
            "Sign up"
          )
        ) : (
          "Sign in"
        )}
      </Button>
    </form>
  );
}
