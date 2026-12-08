import { afterEach, describe, expect, it, vi } from "vitest";
import { contentSecurityPolicyHeader } from "@/lib/security/csp";
import { isPasswordBreached } from "@/lib/auth/password-breach-check";
import {
  clearTelemetryQueue,
  getTelemetryQueue,
  trackTelemetry,
} from "@/lib/telemetry/client";
import { handleNotificationClick } from "@/lib/sw/notificationClickHandler";

describe("self-hosted zero-egress guards & CSP", () => {
  const originalMode = process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;

  afterEach(() => {
    if (originalMode === undefined) {
      delete process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;
    } else {
      process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = originalMode;
    }
    clearTelemetryQueue();
    vi.restoreAllMocks();
  });

  it("self-hosted CSP removes Turnstile, HIBP, Google, and Microsoft origins", () => {
    const header = contentSecurityPolicyHeader({
      supabaseUrl: "https://example.supabase.co",
      selfHosted: true,
    });

    expect(header.key).toBe("Content-Security-Policy");
    expect(header.value).not.toContain("challenges.cloudflare.com");
    expect(header.value).not.toContain("api.pwnedpasswords.com");
    expect(header.value).not.toContain("googleapis.com");
    expect(header.value).not.toContain("graph.microsoft.com");
    expect(header.value).not.toContain("example.supabase.co");
    expect(header.value).toContain("frame-src 'none'");
    expect(header.value).toContain("connect-src 'self'");
  });

  it("short-circuits HIBP breach check in self-hosted mode without network calls", async () => {
    process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = "self-hosted";
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const breached = await isPasswordBreached("password12345");
    expect(breached).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("short-circuits trackTelemetry in self-hosted mode", () => {
    process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = "self-hosted";
    trackTelemetry("app_opened", {
      display_mode: "browser",
      platform: "desktop",
    });
    expect(getTelemetryQueue()).toHaveLength(0);
  });

  it("routes notification click actions to /api/v1/* in self-hosted mode", async () => {
    process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = "self-hosted";
    const fetchMock = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
      );

    await handleNotificationClick("done", { taskId: "task-123" }, "tag-1", {
      fetch: fetchMock,
      clients: {
        matchAll: vi.fn().mockResolvedValue([]),
      } as unknown as Clients,
      displayNotification: vi.fn().mockResolvedValue(undefined),
      registration: {} as ServiceWorkerRegistration,
      openWindow: vi.fn(),
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/tasks/complete",
      expect.objectContaining({ method: "POST" }),
    );
  });
});
