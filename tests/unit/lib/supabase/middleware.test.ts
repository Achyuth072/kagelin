import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

type SetAllFn = (
  cookies: { name: string; value: string; options?: object }[],
) => void;

const mockGetClaims = vi.fn();
const mockGetUser = vi.fn();
const mockSignOut = vi.fn();
let capturedSetAll: SetAllFn | null = null;

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(
    (_url: string, _key: string, opts: { cookies: { setAll: SetAllFn } }) => {
      capturedSetAll = opts.cookies.setAll;
      return {
        auth: {
          getClaims: mockGetClaims,
          getUser: mockGetUser,
          signOut: mockSignOut,
        },
      };
    },
  ),
}));

import { updateSession } from "@/lib/supabase/middleware";

function requestAdminMetrics() {
  return updateSession(new NextRequest("http://localhost:3000/admin/metrics"));
}

describe("updateSession cookie propagation on redirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps refreshed auth cookies when redirecting an unauthenticated request", async () => {
    mockGetClaims.mockImplementation(async () => {
      capturedSetAll!([
        { name: "sb-x-auth-token", value: "REFRESHED", options: { path: "/" } },
      ]);
      return { data: null, error: null };
    });

    const res = await requestAdminMetrics();

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login");
    expect(res.cookies.get("sb-x-auth-token")?.value).toBe("REFRESHED");
  });

  it("keeps the cleared auth cookies when signOut() forces a redirect", async () => {
    mockGetClaims.mockResolvedValue({
      data: null,
      error: { message: "invalid claim: missing sub claim", status: 401 },
    });
    mockSignOut.mockImplementation(async () => {
      capturedSetAll!([
        {
          name: "sb-x-auth-token",
          value: "",
          options: { path: "/", maxAge: 0 },
        },
      ]);
    });

    const res = await requestAdminMetrics();

    expect(res.status).toBe(307);
    expect(res.cookies.get("sb-x-auth-token")?.value).toBe("");
  });

  it("lets a request through on verified claims without calling the Auth server", async () => {
    mockGetClaims.mockResolvedValue({
      data: { claims: { sub: "user-1" } },
      error: null,
    });

    const res = await requestAdminMetrics();

    expect(res.status).toBe(200);
    expect(mockGetUser).not.toHaveBeenCalled();
  });
});

describe("updateSession direct guest entry and /robots.txt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects unauthenticated GET /?start=guest to / and sets kanso_guest_mode=true", async () => {
    mockGetClaims.mockResolvedValue({ data: null, error: null });

    const res = await updateSession(
      new NextRequest("http://localhost:3000/?start=guest"),
    );

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/");
    expect(res.cookies.get("kanso_guest_mode")).toMatchObject({
      name: "kanso_guest_mode",
      value: "true",
      path: "/",
      maxAge: 31536000,
      sameSite: "lax",
    });
  });

  it("preserves other query params on GET /?start=guest&ref=reddit and sets kanso_guest_mode=true", async () => {
    mockGetClaims.mockResolvedValue({ data: null, error: null });

    const res = await updateSession(
      new NextRequest("http://localhost:3000/?start=guest&ref=reddit"),
    );

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "http://localhost:3000/?ref=reddit",
    );
    expect(res.cookies.get("kanso_guest_mode")?.value).toBe("true");
  });

  it("does not set kanso_guest_mode=true when an authenticated user visits /?start=guest", async () => {
    mockGetClaims.mockResolvedValue({
      data: { claims: { sub: "user-1" } },
      error: null,
    });

    const res = await updateSession(
      new NextRequest("http://localhost:3000/?start=guest"),
    );

    expect(res.status).toBe(200);
    expect(res.cookies.get("kanso_guest_mode")).toBeUndefined();
  });

  it("allows unauthenticated GET /robots.txt without redirecting to /login", async () => {
    mockGetClaims.mockResolvedValue({ data: null, error: null });

    const res = await updateSession(
      new NextRequest("http://localhost:3000/robots.txt"),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });
});

describe("updateSession guest cookie route scoping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    "/",
    "/calendar",
    "/habits/abc",
    "/notes",
    "/focus",
    "/settings",
    "/share",
    "/stats",
    "/api/webdav/backup.zip",
    "/api/telemetry",
  ])("allows guest cookie on %s without calling getClaims", async (path) => {
    const req = new NextRequest(`http://localhost:3000${path}`, {
      headers: { cookie: "kanso_guest_mode=true" },
    });

    const res = await updateSession(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(mockGetClaims).not.toHaveBeenCalled();
  });

  it.each(["/admin/metrics", "/api/tasks"])(
    "does not let guest cookie bypass auth redirect on %s",
    async (path) => {
      mockGetClaims.mockResolvedValue({ data: null, error: null });
      const req = new NextRequest(`http://localhost:3000${path}`, {
        headers: { cookie: "kanso_guest_mode=true" },
      });

      const res = await updateSession(req);

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toContain("/login");
    },
  );
});

describe("updateSession CSP nonce propagation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("preserves refreshed cookies, x-nonce, and CSP header when cookies.setAll() runs", async () => {
    mockGetClaims.mockImplementation(async () => {
      capturedSetAll!([
        { name: "sb-x-auth-token", value: "REFRESHED", options: { path: "/" } },
      ]);
      return { data: { claims: { sub: "user-1" } }, error: null };
    });

    const res = await requestAdminMetrics();
    const csp = res.headers.get("Content-Security-Policy");
    const forwardedNonce = res.headers.get("x-middleware-request-x-nonce");

    expect(res.status).toBe(200);
    expect(res.cookies.get("sb-x-auth-token")?.value).toBe("REFRESHED");
    expect(forwardedNonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    const scriptSrc = csp?.split("; ").find((d) => d.startsWith("script-src "));
    expect(scriptSrc).toContain(`'nonce-${forwardedNonce}'`);
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
  });

  it("attaches per-request nonce CSP on guest and redirect responses", async () => {
    const guestRes = await updateSession(
      new NextRequest("http://localhost:3000/habits", {
        headers: { cookie: "kanso_guest_mode=true" },
      }),
    );
    const guestNonce = guestRes.headers.get("x-middleware-request-x-nonce");
    expect(guestNonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(guestRes.headers.get("Content-Security-Policy")).toContain(
      `'nonce-${guestNonce}'`,
    );

    mockGetClaims.mockResolvedValue({ data: null, error: null });
    const redirectRes = await requestAdminMetrics();
    expect(redirectRes.status).toBe(307);
    const redirectCsp = redirectRes.headers.get("Content-Security-Policy");
    expect(redirectCsp).toMatch(/'nonce-[A-Za-z0-9+/]{22}=='/);
    expect(redirectCsp).not.toContain(`'nonce-${guestNonce}'`);
  });
});
