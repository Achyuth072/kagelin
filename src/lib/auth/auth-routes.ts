export const EMAIL_CONFIRMED_PATH = "/auth/email-confirmed";

// Routes whose own redirect swallows the bounce before "/" ever renders.
export const AUTH_STANDALONE_ROUTES: readonly string[] = [
  "/login",
  "/signup",
  "/auth/update-password",
  EMAIL_CONFIRMED_PATH,
];

// Operator-only pages, self-contained and carrying their own nav.
export function isAdminRoute(pathname: string): boolean {
  return pathname.startsWith("/admin");
}

// Not in AUTH_STANDALONE_ROUTES: these still need the app shell, only the back-anchor bounce is skipped.
export function isOAuthConnectRedirect(
  pathname: string,
  search: string,
): boolean {
  const params = new URLSearchParams(search);
  if (pathname === "/settings")
    return (
      params.has("connecting") ||
      params.has("connected") ||
      params.has("oauth_error")
    );
  if (pathname === "/calendar")
    return params.has("connected") || params.has("oauth_error");
  return false;
}

export function formatOAuthError(code: string): string {
  switch (code) {
    case "access_denied":
      return "Access was denied by the provider.";
    case "invalid_state":
    case "state_mismatch":
      return "Session expired. Please try connecting again.";
    case "unauthorized":
      return "Please sign in and try again.";
    default:
      return "Please try connecting again.";
  }
}
