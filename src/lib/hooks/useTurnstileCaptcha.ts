"use client";

import { useRef, useState } from "react";
import type { TurnstileHandle } from "@/components/auth/Turnstile";
import { getDeploymentPolicy } from "@/lib/data/policy";

const TURNSTILE_SITE_KEY = getDeploymentPolicy().turnstileEnabled
  ? process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
  : undefined;

export function useTurnstileCaptcha() {
  const [captchaToken, setCaptchaTokenState] = useState<string | null>(null);
  const [captchaError, setCaptchaError] = useState(false);
  const turnstileRef = useRef<TurnstileHandle>(null);

  const setCaptchaToken = (token: string) => {
    setCaptchaTokenState(token);
    setCaptchaError(false);
  };

  const handleCaptchaExpire = () => setCaptchaTokenState(null);

  const handleCaptchaError = () => {
    setCaptchaTokenState(null);
    setCaptchaError(true);
  };

  // Turnstile tokens are single-use — call after every submit attempt,
  // regardless of outcome, so the next attempt gets a fresh one.
  const resetCaptcha = () => {
    setCaptchaTokenState(null);
    setCaptchaError(false);
    turnstileRef.current?.reset();
  };

  const captchaProps = {
    siteKey: TURNSTILE_SITE_KEY,
    setCaptchaToken,
    handleCaptchaExpire,
    handleCaptchaError,
    captchaError,
    onRetry: resetCaptcha,
    turnstileRef,
  };

  return {
    siteKey: TURNSTILE_SITE_KEY,
    captchaToken,
    setCaptchaToken,
    captchaError,
    turnstileRef,
    handleCaptchaExpire,
    handleCaptchaError,
    resetCaptcha,
    captchaProps,
    // Gates submit: blocks while Turnstile is configured but not yet solved.
    captchaMissing: !!TURNSTILE_SITE_KEY && !captchaToken,
  };
}
