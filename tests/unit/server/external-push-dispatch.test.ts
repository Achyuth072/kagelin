import { describe, it, expect, afterEach } from "vitest";
import {
  dispatchToExternalTarget,
  formatAuthorizationHeader,
  validatePushTargetUrl,
  type ExternalPushFetch,
} from "@/server/push/externalDispatch";

describe("external push target URL validation & SSRF guard", () => {
  const originalEnv = process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS;
    } else {
      process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS = originalEnv;
    }
  });

  it("rejects invalid URLs and non-http(s) schemes", async () => {
    const invalid = await validatePushTargetUrl("not-a-url");
    expect(invalid.ok).toBe(false);

    const ftp = await validatePushTargetUrl("ftp://example.com/topic");
    expect(ftp.ok).toBe(false);
  });

  it("blocks private and loopback IPs by default with a hint naming KAGELIN_PUSH_ALLOW_PRIVATE_IPS=true", async () => {
    delete process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS;

    const loopback = await validatePushTargetUrl("http://127.0.0.1:8080/topic");
    expect(loopback.ok).toBe(false);
    if (!loopback.ok) {
      expect(loopback.error).toContain("KAGELIN_PUSH_ALLOW_PRIVATE_IPS=true");
    }

    const lan = await validatePushTargetUrl("http://192.168.1.50:8080/topic");
    expect(lan.ok).toBe(false);
    if (!lan.ok) {
      expect(lan.error).toContain("KAGELIN_PUSH_ALLOW_PRIVATE_IPS=true");
    }
  });

  it("allows private and loopback IPs when KAGELIN_PUSH_ALLOW_PRIVATE_IPS=true", async () => {
    process.env.KAGELIN_PUSH_ALLOW_PRIVATE_IPS = "true";

    const loopback = await validatePushTargetUrl("http://127.0.0.1:8080/topic");
    expect(loopback).toEqual({ ok: true, url: "http://127.0.0.1:8080/topic" });

    const lan = await validatePushTargetUrl("http://192.168.1.50:8080/topic");
    expect(lan).toEqual({ ok: true, url: "http://192.168.1.50:8080/topic" });
  });
});

describe("formatAuthorizationHeader", () => {
  it("auto-prefixes Bearer for raw tokens, preserves explicit Bearer/Basic, and strips CR/LF", () => {
    expect(formatAuthorizationHeader("tk_abc123")).toBe("Bearer tk_abc123");
    expect(formatAuthorizationHeader("Bearer my-token")).toBe(
      "Bearer my-token",
    );
    expect(formatAuthorizationHeader("Basic dXNlcjpwYXNz")).toBe(
      "Basic dXNlcjpwYXNz",
    );
    expect(formatAuthorizationHeader("tk_line1\r\nInjected: bad")).toBe(
      "Bearer tk_line1Injected: bad",
    );
    expect(formatAuthorizationHeader("   ")).toBeNull();
  });
});

describe("dispatchToExternalTarget", () => {
  it("formats ntfy requests with plain-text body, sanitized Title, Tags, Authorization, and no Click header", async () => {
    let capturedUrl = "";
    let capturedMethod = "";
    let capturedHeaders = new Headers();
    let capturedBody = "";

    const mockFetch: ExternalPushFetch = async (url, init) => {
      capturedUrl = url;
      capturedMethod = init.method;
      capturedHeaders = init.headers;
      capturedBody = init.body ? new TextDecoder().decode(init.body) : "";
      return { ok: true, status: 200 };
    };

    const result = await dispatchToExternalTarget(
      {
        kind: "ntfy",
        url: "https://ntfy.sh/kagelin-demo",
        auth_token: "tk_demo",
      },
      {
        event: "due_date",
        title: "Task due\r\nnow",
        body: "Pay rent",
        url: "/tasks",
      },
      { fetchFn: mockFetch },
    );

    expect(result).toEqual({ ok: true, statusCode: 200 });
    expect(capturedUrl).toBe("https://ntfy.sh/kagelin-demo");
    expect(capturedMethod).toBe("POST");
    expect(capturedHeaders.get("content-type")).toBe(
      "text/plain; charset=utf-8",
    );
    expect(capturedHeaders.get("title")).toBe("Task due now");
    expect(capturedHeaders.get("tags")).toBe("kagelin,bell");
    expect(capturedHeaders.get("authorization")).toBe("Bearer tk_demo");
    expect(capturedHeaders.get("click")).toBeNull();
    expect(capturedBody).toBe("Pay rent");
  });

  it("falls back to title when ntfy body is empty", async () => {
    let capturedBody = "";
    const mockFetch: ExternalPushFetch = async (_url, init) => {
      capturedBody = init.body ? new TextDecoder().decode(init.body) : "";
      return { ok: true, status: 200 };
    };

    await dispatchToExternalTarget(
      { kind: "ntfy", url: "https://ntfy.sh/kagelin-demo", auth_token: null },
      { event: "morning_briefing", title: "Good morning", body: "" },
      { fetchFn: mockFetch },
    );

    expect(capturedBody).toBe("Good morning");
  });

  it("sends ntfy test notifications without emoji tags", async () => {
    let capturedHeaders = new Headers();
    const mockFetch: ExternalPushFetch = async (_url, init) => {
      capturedHeaders = init.headers;
      return { ok: true, status: 200 };
    };

    await dispatchToExternalTarget(
      { kind: "ntfy", url: "https://ntfy.sh/kagelin-demo", auth_token: null },
      {
        event: "test",
        title: "Kagelin Test",
        body: "Test notification from your Self-Hosted Kagelin instance.",
      },
      { fetchFn: mockFetch },
    );

    expect(capturedHeaders.get("tags")).toBe("kagelin");
  });

  it("formats webhook requests as structured JSON", async () => {
    let capturedHeaders = new Headers();
    let capturedJson: Record<string, unknown> | null = null;

    const mockFetch: ExternalPushFetch = async (_url, init) => {
      capturedHeaders = init.headers;
      capturedJson = JSON.parse(new TextDecoder().decode(init.body)) as Record<
        string,
        unknown
      >;
      return { ok: true, status: 202 };
    };

    const result = await dispatchToExternalTarget(
      {
        kind: "webhook",
        url: "https://hooks.example.com/kagelin",
        auth_token: "Basic dXNlcjpwYXNz",
      },
      {
        event: "event_reminder",
        title: "Upcoming event",
        body: "Standup",
        url: "/calendar",
        data: { eventId: "ev-1" },
        timestamp: "2026-04-14T10:00:00.000Z",
      },
      { fetchFn: mockFetch },
    );

    expect(result).toEqual({ ok: true, statusCode: 202 });
    expect(capturedHeaders.get("content-type")).toBe(
      "application/json; charset=utf-8",
    );
    expect(capturedHeaders.get("authorization")).toBe("Basic dXNlcjpwYXNz");
    expect(capturedJson).toEqual({
      event: "event_reminder",
      title: "Upcoming event",
      body: "Standup",
      url: "/calendar",
      timestamp: "2026-04-14T10:00:00.000Z",
      data: { eventId: "ev-1" },
    });
  });

  it("returns structured failure on non-2xx responses and timeouts", async () => {
    const httpErrFetch: ExternalPushFetch = async () => ({
      ok: false,
      status: 403,
      statusText: "Forbidden",
    });

    const httpRes = await dispatchToExternalTarget(
      { kind: "ntfy", url: "https://ntfy.sh/kagelin-demo", auth_token: null },
      { event: "test", title: "Test", body: "Hello" },
      { fetchFn: httpErrFetch },
    );
    expect(httpRes.ok).toBe(false);
    expect(httpRes.statusCode).toBe(403);
    expect(httpRes.error).toContain("403");

    const slowFetch: ExternalPushFetch = async (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () =>
          reject(new Error("aborted")),
        );
      });

    const timeoutRes = await dispatchToExternalTarget(
      {
        kind: "webhook",
        url: "https://hooks.example.com/slow",
        auth_token: null,
      },
      { event: "test", title: "Test", body: "Hello" },
      { fetchFn: slowFetch, timeoutMs: 20 },
    );
    expect(timeoutRes.ok).toBe(false);
    expect(timeoutRes.error).toBeTruthy();
  });
});
