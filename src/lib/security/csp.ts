export interface CspOptions {
  supabaseUrl?: string;
  mode?: "enforce" | "report-only";
  selfHosted?: boolean;
  nonce?: string;
  staticFallback?: boolean;
  isDev?: boolean;
}

const TURNSTILE = "https://challenges.cloudflare.com";

export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

function parseUrl(url: string | undefined): URL | null {
  if (!url) return null;
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

export function contentSecurityPolicyHeader(options: CspOptions = {}): {
  key: string;
  value: string;
} {
  const supabase = parseUrl(options.supabaseUrl);

  const supabaseWs = supabase
    ? `${supabase.protocol === "http:" ? "ws:" : "wss:"}//${supabase.host}`
    : null;

  const connectSrc = options.selfHosted
    ? ["'self'"]
    : [
        "'self'",
        supabase?.origin,
        supabaseWs,
        // Direct calendar sync (Google / Microsoft)
        "https://www.googleapis.com",
        "https://graph.microsoft.com",
        // HaveIBeenPwned password breach check
        "https://api.pwnedpasswords.com",
        TURNSTILE,
      ].filter((source): source is string => Boolean(source));

  const isDev = options.isDev ?? process.env.NODE_ENV === "development";
  const evalKeyword = isDev ? "'unsafe-eval'" : "'wasm-unsafe-eval'";

  const scriptSrc = options.staticFallback
    ? ["'self'", evalKeyword]
    : options.nonce
      ? ["'self'", `'nonce-${options.nonce}'`, "'strict-dynamic'", evalKeyword]
      : options.selfHosted
        ? ["'self'", "'unsafe-inline'", evalKeyword]
        : ["'self'", "'unsafe-inline'", evalKeyword, TURNSTILE];

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": scriptSrc,
    // Next.js runtime and next/font inject un-nonced <style> tags
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "connect-src": connectSrc,
    "frame-src": options.selfHosted ? ["'none'"] : [TURNSTILE],
    "worker-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };

  const mode = options.mode ?? "enforce";

  return {
    key:
      mode === "report-only"
        ? "Content-Security-Policy-Report-Only"
        : "Content-Security-Policy",
    value: Object.entries(directives)
      .map(([name, sources]) => [name, ...sources].join(" "))
      .join("; "),
  };
}
