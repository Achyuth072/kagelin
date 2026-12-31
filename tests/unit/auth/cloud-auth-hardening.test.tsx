import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  CAPTCHA_FAILED_MESSAGE,
  EMAIL_RATE_LIMITED_MESSAGE,
  formatAuthError,
  isResetPasswordSurfaceableError,
  RATE_LIMITED_MESSAGE,
  SIGNUP_DISABLED_MESSAGE,
} from "@/lib/auth/format-auth-error";
import { AuthCaptcha } from "@/components/auth/AuthCaptcha";
import { ResetPasswordAuth } from "@/components/auth/ResetPasswordAuth";
import { evaluateAuthConfig } from "../../../scripts/check-prod-auth-config.mjs";

const mockResetPasswordForEmail = vi.fn();

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({
    resetPasswordForEmail: (...args: unknown[]) =>
      mockResetPasswordForEmail(...args),
  }),
}));

vi.mock("@/components/auth/Turnstile", () => ({
  Turnstile: ({ onError }: { onError?: () => void }) => (
    <button
      type="button"
      data-testid="trigger-turnstile-error"
      onClick={onError}
    >
      Simulate Turnstile Error
    </button>
  ),
}));

describe("Cloud Auth Turnstile & Error Hardening", () => {
  beforeEach(() => {
    mockResetPasswordForEmail.mockReset();
  });

  it("formatAuthError maps captcha, rate-limit, email-rate-limit, and signup-disabled errors", () => {
    expect(formatAuthError({ code: "captcha_failed" })).toBe(
      CAPTCHA_FAILED_MESSAGE,
    );
    expect(formatAuthError({ code: "over_request_rate_limit" })).toBe(
      RATE_LIMITED_MESSAGE,
    );
    expect(formatAuthError({ status: 429, message: "limit" })).toBe(
      RATE_LIMITED_MESSAGE,
    );
    expect(formatAuthError({ code: "over_email_send_rate_limit" })).toBe(
      EMAIL_RATE_LIMITED_MESSAGE,
    );
    expect(formatAuthError({ message: "Signups not allowed" })).toBe(
      SIGNUP_DISABLED_MESSAGE,
    );
  });

  it("isResetPasswordSurfaceableError preserves anti-enumeration for over_email_send_rate_limit", () => {
    expect(isResetPasswordSurfaceableError({ code: "captcha_failed" })).toBe(
      true,
    );
    expect(
      isResetPasswordSurfaceableError({ code: "over_request_rate_limit" }),
    ).toBe(true);
    expect(
      isResetPasswordSurfaceableError({ code: "over_email_send_rate_limit" }),
    ).toBe(false);
    expect(
      isResetPasswordSurfaceableError({
        status: 429,
        message:
          "For security purposes, you can only request this after 60 seconds.",
      }),
    ).toBe(false);
    expect(isResetPasswordSurfaceableError({ message: "User not found" })).toBe(
      false,
    );
  });

  it("AuthCaptcha renders retry UI on captchaError and invokes onRetry", () => {
    const onRetry = vi.fn();
    render(
      <AuthCaptcha
        siteKey="test-site-key"
        setCaptchaToken={vi.fn()}
        handleCaptchaExpire={vi.fn()}
        handleCaptchaError={vi.fn()}
        captchaError={true}
        onRetry={onRetry}
        turnstileRef={{ current: null }}
      />,
    );

    expect(
      screen.getByText("Security verification failed to load."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry verification" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("ResetPasswordAuth surfaces captcha_failed inline instead of showing Check your inbox", async () => {
    mockResetPasswordForEmail.mockResolvedValueOnce({
      error: { code: "captcha_failed", message: "captcha failed" },
    });

    render(<ResetPasswordAuth onBackToSignIn={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: "user@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    await waitFor(() => {
      expect(screen.getByText(CAPTCHA_FAILED_MESSAGE)).toBeInTheDocument();
    });
    expect(screen.queryByText("Check your inbox")).not.toBeInTheDocument();
  });

  it("ResetPasswordAuth hides over_email_send_rate_limit behind uniform Check your inbox copy", async () => {
    mockResetPasswordForEmail.mockResolvedValueOnce({
      error: {
        code: "over_email_send_rate_limit",
        message: "Email rate limit exceeded",
      },
    });

    render(<ResetPasswordAuth onBackToSignIn={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: "user@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    await waitFor(() => {
      expect(screen.getByText("Check your inbox")).toBeInTheDocument();
    });
  });

  it("evaluateAuthConfig validates required Turnstile/SMTP/reauth controls and warns on high token rate limit", () => {
    const passing = evaluateAuthConfig({
      security_captcha_enabled: true,
      security_captcha_provider: "turnstile",
      smtp_host: "smtp.resend.com",
      security_update_password_require_reauthentication: true,
      password_min_length: 10,
      rate_limit_token_refresh: 60,
      password_hibp_enabled: true,
    });
    expect(passing.ok).toBe(true);
    expect(passing.warnings).toHaveLength(0);

    const failing = evaluateAuthConfig({
      security_captcha_enabled: false,
      smtp_host: "",
      security_update_password_require_reauthentication: false,
      password_min_length: 6,
      rate_limit_token_refresh: 150,
      password_hibp_enabled: false,
    });
    expect(failing.ok).toBe(false);
    expect(failing.requiredFailed).toHaveLength(4);
    expect(failing.warnings).toHaveLength(2);
  });
});
