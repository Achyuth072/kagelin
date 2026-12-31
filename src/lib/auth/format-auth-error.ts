export const SIGNUP_DISABLED_MESSAGE =
  "This app is private. Only authorized users can sign in.";

export const GENERIC_LINK_ERROR_MESSAGE =
  "Failed to link account. Please try again.";

export const CAPTCHA_FAILED_MESSAGE =
  "Security verification failed. Please complete the check and try again.";

export const RATE_LIMITED_MESSAGE =
  "Too many attempts. Please wait a minute and try again.";

export const EMAIL_RATE_LIMITED_MESSAGE =
  "Too many emails sent recently. Please wait a few minutes and try again.";

type AuthErrorLike =
  | { code?: string; message?: string; status?: number }
  | Error
  | string
  | null
  | undefined;

function extractAuthErrorParts(error: AuthErrorLike): {
  code: string;
  message: string;
  status: number | undefined;
} {
  if (!error) return { code: "", message: "", status: undefined };
  if (typeof error === "string") {
    return { code: "", message: error, status: undefined };
  }
  const code =
    "code" in error && typeof error.code === "string" ? error.code : "";
  const status =
    "status" in error && typeof error.status === "number"
      ? error.status
      : undefined;
  return { code, message: error.message || "", status };
}

export function isCaptchaFailedError(error: AuthErrorLike): boolean {
  const { code, message } = extractAuthErrorParts(error);
  return code === "captcha_failed" || /captcha/i.test(message);
}

export function isEmailSendRateLimitError(error: AuthErrorLike): boolean {
  const { code, message } = extractAuthErrorParts(error);
  return (
    code === "over_email_send_rate_limit" ||
    /email rate limit/i.test(message) ||
    /for security purposes, you can only request this after/i.test(message)
  );
}

export function isRequestRateLimitError(error: AuthErrorLike): boolean {
  const { code, message, status } = extractAuthErrorParts(error);
  if (isEmailSendRateLimitError(error)) return false;
  return (
    code === "over_request_rate_limit" ||
    status === 429 ||
    /rate limit|too many requests/i.test(message)
  );
}

// Only surface pre-dispatch failures on ResetPasswordAuth.
// `over_email_send_rate_limit` only fires for existing accounts, so surfacing
// it would create an account-enumeration oracle.
export function isResetPasswordSurfaceableError(error: AuthErrorLike): boolean {
  return isCaptchaFailedError(error) || isRequestRateLimitError(error);
}

export function formatAuthError(
  error: AuthErrorLike,
  fallback = "Authentication failed",
): string {
  const { message } = extractAuthErrorParts(error);
  if (isSignupDisabledError(message)) return SIGNUP_DISABLED_MESSAGE;
  if (isCaptchaFailedError(error)) return CAPTCHA_FAILED_MESSAGE;
  if (isEmailSendRateLimitError(error)) return EMAIL_RATE_LIMITED_MESSAGE;
  if (isRequestRateLimitError(error)) return RATE_LIMITED_MESSAGE;
  return message || fallback;
}

export function isSignupDisabledError(message: string): boolean {
  return (
    message.includes("Signups not allowed") ||
    message.includes("signup_disabled")
  );
}

export function formatLinkError(
  error: { code?: string; message?: string } | Error | string,
  providerLabel = "social",
  // Carries GoTrue's `error_code` when `error` arrived as a bare redirect
  // string with no `.code` of its own — see app/auth/callback/route.ts.
  redirectErrorCode?: string | null,
): string {
  const message = typeof error === "string" ? error : error.message || "";
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? error.code
      : redirectErrorCode;

  const isAlreadyLinked =
    code === "identity_already_exists" ||
    // Fallback for the rare case a code isn't available: matches GoTrue's
    // current wording, so it breaks (safely, to the raw message) if that
    // prose is ever reworded.
    /already (linked|exists|claimed)/i.test(message);

  if (isAlreadyLinked) {
    return `That ${providerLabel} account is already linked to a different Kagelin account.`;
  }

  // A string `error` only ever arrives from the `?error`/`?error_description`
  // redirect params (attacker-controlled, unlike the AuthError objects the
  // other call sites pass) — substitute a fixed message instead of
  // reflecting it, mirroring AuthPage's handling of the same params.
  return typeof error === "string" ? GENERIC_LINK_ERROR_MESSAGE : message;
}
