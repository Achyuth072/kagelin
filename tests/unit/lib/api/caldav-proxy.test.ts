import crypto from "node:crypto";
import { describe, it, expect, beforeEach } from "vitest";
import { encryptSecret } from "@/lib/crypto/server-secret";
import { resetRateLimitsForTesting } from "@/lib/rate-limit";
import {
  handleCalDavConnect,
  handleCalDavUpdateCredentials,
  handleCalDavDisconnect,
  handleCalDavProxy,
  type CalDavCredentialRecord,
  type CalDavCredentialStore,
  type CalDavHandlerDeps,
} from "@/lib/api/handlers/caldav";

const TEST_KEY_HEX = crypto.randomBytes(32).toString("hex");

function createMemoryStore(): {
  store: CalDavCredentialStore;
  rows: Map<string, CalDavCredentialRecord>;
} {
  const rows = new Map<string, CalDavCredentialRecord>();
  const store: CalDavCredentialStore = {
    async insertCredential(input) {
      const id = crypto.randomUUID();
      rows.set(id, { id, ...input });
      return { id };
    },
    async getCredential(connectionId, userId) {
      const row = rows.get(connectionId);
      if (!row || row.user_id !== userId) return null;
      return row;
    },
    async updateCredentialSecrets(connectionId, userId, patch) {
      const row = rows.get(connectionId);
      if (!row || row.user_id !== userId) return false;
      rows.set(connectionId, { ...row, ...patch });
      return true;
    },
    async deleteCredential(connectionId, userId) {
      const row = rows.get(connectionId);
      if (!row || row.user_id !== userId) return false;
      rows.delete(connectionId);
      return true;
    },
  };
  return { store, rows };
}

async function seedCredential(
  store: CalDavCredentialStore,
  userId = "user-1",
): Promise<string> {
  const userEnc = await encryptSecret("alice", TEST_KEY_HEX);
  const passEnc = await encryptSecret("app-pass-123", TEST_KEY_HEX);
  const { id } = await store.insertCredential({
    user_id: userId,
    provider: "caldav",
    canonical_origin: "https://cal.example.com",
    principal_url: "/dav/principals/alice/",
    calendar_home_url: "/dav/calendars/alice/",
    username_ciphertext: userEnc.ciphertext,
    username_iv: userEnc.iv,
    password_ciphertext: passEnc.ciphertext,
    password_iv: passEnc.iv,
  });
  return id;
}

beforeEach(() => {
  resetRateLimitsForTesting();
});

describe("CalDAV BFF handlers", () => {
  it("discovers collections, encrypts credentials, and never returns raw password on connect", async () => {
    const { store, rows } = createMemoryStore();
    const seenUrls: string[] = [];

    const mockFetch: NonNullable<CalDavHandlerDeps["fetchFn"]> = async (
      rawUrl,
    ) => {
      seenUrls.push(rawUrl);
      if (rawUrl === "https://cal.example.com/dav/") {
        return new Response(
          `<d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/</d:href><d:propstat><d:prop><d:current-user-principal><d:href>/dav/principals/alice/</d:href></d:current-user-principal></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`,
          { status: 207 },
        );
      }
      if (rawUrl === "https://cal.example.com/dav/principals/alice/") {
        return new Response(
          `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/dav/principals/alice/</d:href><d:propstat><d:prop><c:calendar-home-set><d:href>/dav/calendars/alice/</d:href></c:calendar-home-set></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`,
          { status: 207 },
        );
      }
      if (rawUrl === "https://cal.example.com/dav/calendars/alice/") {
        return new Response(
          `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/dav/calendars/alice/tasks/</d:href><d:propstat><d:prop><d:displayname>Tasks</d:displayname><d:resourcetype><d:collection/><c:calendar/></d:resourcetype><c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`,
          { status: 207 },
        );
      }
      return new Response("Not found", { status: 404 });
    };

    const res = await handleCalDavConnect(
      new Request("https://app.kagelin.com/api/caldav/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "caldav",
          serverUrl: "https://cal.example.com/dav/",
          username: "alice",
          password: "super-secret-password",
        }),
      }),
      {
        userId: "user-1",
        store,
        encKeyHex: TEST_KEY_HEX,
        allowPrivateIps: false,
        fetchFn: mockFetch,
      },
    );

    expect(res.status).toBe(200);
    const bodyText = await res.text();
    expect(bodyText).not.toContain("super-secret-password");
    const json = JSON.parse(bodyText);
    expect(json.connectionId).toBeTruthy();
    expect(json.collections).toEqual([
      expect.objectContaining({
        url: "/dav/calendars/alice/tasks/",
        displayName: "Tasks",
        componentTypes: ["vtodo"],
      }),
    ]);
    expect(seenUrls).toHaveLength(3);
    expect(rows.get(json.connectionId)?.password_ciphertext).not.toBe(
      "super-secret-password",
    );
  });

  it("rejects HTTP URLs on Cloud (allowPrivateIps=false)", async () => {
    const { store } = createMemoryStore();
    const res = await handleCalDavConnect(
      new Request("https://app.kagelin.com/api/caldav/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "caldav",
          serverUrl: "http://cal.example.com/dav/",
          username: "alice",
          password: "secret",
        }),
      }),
      {
        userId: "user-1",
        store,
        encKeyHex: TEST_KEY_HEX,
        allowPrivateIps: false,
      },
    );
    expect(res.status).toBe(400);
  });

  it("enforces calendar_home_url prefix and rejects path smuggling on proxy", async () => {
    const { store } = createMemoryStore();
    const connId = await seedCredential(store);

    const deps: CalDavHandlerDeps = {
      userId: "user-1",
      store,
      encKeyHex: TEST_KEY_HEX,
      allowPrivateIps: false,
      fetchFn: async () => new Response("ok", { status: 200 }),
    };

    const escapeRes = await handleCalDavProxy(
      new Request(
        `https://app.kagelin.com/api/caldav/proxy/${connId}/dav/other/`,
        {
          method: "GET",
        },
      ),
      connId,
      ["dav", "other"],
      deps,
    );
    expect(escapeRes.status).toBe(403);

    const traversalRes = await handleCalDavProxy(
      new Request(
        `https://app.kagelin.com/api/caldav/proxy/${connId}/dav/calendars/alice/%2e%2e/secret`,
        { method: "GET" },
      ),
      connId,
      ["dav", "calendars", "alice", "%2e%2e", "secret"],
      deps,
    );
    expect(traversalRes.status).toBe(400);
  });

  it("proxies email-named collections containing @ to the stored origin", async () => {
    const { store } = createMemoryStore();
    const connId = await seedCredential(store);
    let capturedUrl = "";

    const res = await handleCalDavProxy(
      new Request(
        `https://app.kagelin.com/api/caldav/proxy/${connId}/dav/calendars/alice/alice@example.com/`,
        { method: "GET" },
      ),
      connId,
      ["dav", "calendars", "alice", "alice@example.com"],
      {
        userId: "user-1",
        store,
        encKeyHex: TEST_KEY_HEX,
        allowPrivateIps: false,
        fetchFn: async (url) => {
          capturedUrl = String(url);
          return new Response("ok", { status: 200 });
        },
      },
    );

    expect(res.status).toBe(200);
    expect(capturedUrl).toBe(
      "https://cal.example.com/dav/calendars/alice/alice@example.com/",
    );
  });

  it("returns null body on 204/205/304 upstream responses", async () => {
    const { store } = createMemoryStore();
    const connId = await seedCredential(store);

    for (const status of [204, 205, 304]) {
      const res = await handleCalDavProxy(
        new Request(
          `https://app.kagelin.com/api/caldav/proxy/${connId}/dav/calendars/alice/work/`,
          { method: "GET" },
        ),
        connId,
        ["dav", "calendars", "alice", "work"],
        {
          userId: "user-1",
          store,
          encKeyHex: TEST_KEY_HEX,
          allowPrivateIps: false,
          fetchFn: async () => new Response(null, { status }),
        },
      );
      expect(res.status).toBe(status);
      expect(res.body).toBeNull();
    }
  });

  it("blocks cross-origin discovery handoffs (non-iCloud)", async () => {
    const { store } = createMemoryStore();
    const res = await handleCalDavConnect(
      new Request("https://app.kagelin.com/api/caldav/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "caldav",
          serverUrl: "https://cal.example.com/dav/",
          username: "alice",
          password: "secret",
        }),
      }),
      {
        userId: "user-1",
        store,
        encKeyHex: TEST_KEY_HEX,
        allowPrivateIps: false,
        fetchFn: async () =>
          new Response(
            `<d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/</d:href><d:propstat><d:prop><d:current-user-principal><d:href>https://evil.example.org/p/</d:href></d:current-user-principal></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`,
            { status: 207 },
          ),
      },
    );
    expect(res.status).toBe(400);
  });

  it("tunnels PROPFIND/REPORT over POST, injects Basic Auth, and forwards Retry-After", async () => {
    const { store } = createMemoryStore();
    const connId = await seedCredential(store);
    let capturedMethod = "";
    let capturedAuth = "";

    const res = await handleCalDavProxy(
      new Request(
        `https://app.kagelin.com/api/caldav/proxy/${connId}/dav/calendars/alice/work/`,
        {
          method: "POST",
          headers: {
            "X-CalDAV-Method": "PROPFIND",
            "Content-Type": "application/xml",
            Depth: "1",
            "X-Evil-Header": "drop-me",
          },
          body: "<d:propfind xmlns:d='DAV:'/>",
        },
      ),
      connId,
      ["dav", "calendars", "alice", "work"],
      {
        userId: "user-1",
        store,
        encKeyHex: TEST_KEY_HEX,
        allowPrivateIps: false,
        fetchFn: async (_url, init) => {
          capturedMethod = init.method;
          capturedAuth = init.headers.get("Authorization") ?? "";
          expect(init.headers.get("X-Evil-Header")).toBeNull();
          return new Response("Slow down", {
            status: 429,
            headers: {
              "Retry-After": "30",
              "Set-Cookie": "secret=drop-me",
            },
          });
        },
      },
    );

    expect(capturedMethod).toBe("PROPFIND");
    expect(capturedAuth).toBe(
      `Basic ${Buffer.from("alice:app-pass-123").toString("base64")}`,
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect(res.headers.get("Set-Cookie")).toBeNull();
  });

  it("enforces 256 KB request body cap and 5 MB response streaming cap", async () => {
    const { store } = createMemoryStore();
    const connId = await seedCredential(store);
    const deps: CalDavHandlerDeps = {
      userId: "user-1",
      store,
      encKeyHex: TEST_KEY_HEX,
      allowPrivateIps: false,
      fetchFn: async () =>
        new Response(new Uint8Array(5 * 1024 * 1024 + 1024), { status: 200 }),
    };

    const bigReq = await handleCalDavProxy(
      new Request(
        `https://app.kagelin.com/api/caldav/proxy/${connId}/dav/calendars/alice/work/item.ics`,
        {
          method: "PUT",
          body: new Uint8Array(256 * 1024 + 1),
        },
      ),
      connId,
      ["dav", "calendars", "alice", "work", "item.ics"],
      deps,
    );
    expect(bigReq.status).toBe(413);

    const bigRes = await handleCalDavProxy(
      new Request(
        `https://app.kagelin.com/api/caldav/proxy/${connId}/dav/calendars/alice/work/item.ics`,
        { method: "GET" },
      ),
      connId,
      ["dav", "calendars", "alice", "work", "item.ics"],
      deps,
    );
    expect(bigRes.status).toBe(502);
  });

  it("verifies updated credentials via PROPFIND and disconnects cleanly", async () => {
    const { store, rows } = createMemoryStore();
    const connId = await seedCredential(store);

    const badPatch = await handleCalDavUpdateCredentials(
      new Request(
        `https://app.kagelin.com/api/caldav/connections/${connId}/credentials`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: "wrong" }),
        },
      ),
      connId,
      {
        userId: "user-1",
        store,
        encKeyHex: TEST_KEY_HEX,
        allowPrivateIps: false,
        fetchFn: async () => new Response("Unauthorized", { status: 401 }),
      },
    );
    expect(badPatch.status).toBe(401);

    const goodPatch = await handleCalDavUpdateCredentials(
      new Request(
        `https://app.kagelin.com/api/caldav/connections/${connId}/credentials`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: "new-app-password" }),
        },
      ),
      connId,
      {
        userId: "user-1",
        store,
        encKeyHex: TEST_KEY_HEX,
        allowPrivateIps: false,
        fetchFn: async () => new Response("<d:multistatus/>", { status: 207 }),
      },
    );
    expect(goodPatch.status).toBe(200);

    const del = await handleCalDavDisconnect(connId, {
      userId: "user-1",
      store,
      encKeyHex: TEST_KEY_HEX,
      allowPrivateIps: false,
    });
    expect(del.status).toBe(204);
    expect(rows.size).toBe(0);
  });

  it("rate limits connect at 10 req/60s per user", async () => {
    const { store } = createMemoryStore();
    const deps: CalDavHandlerDeps = {
      userId: "rate-user",
      store,
      encKeyHex: TEST_KEY_HEX,
      allowPrivateIps: false,
    };

    for (let i = 0; i < 10; i++) {
      await handleCalDavConnect(
        new Request("https://app.kagelin.com/api/caldav/connect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: "caldav",
            serverUrl: "http://invalid-scheme.example.com",
            username: "a",
            password: "b",
          }),
        }),
        deps,
      );
    }

    const limited = await handleCalDavConnect(
      new Request("https://app.kagelin.com/api/caldav/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "caldav",
          serverUrl: "http://invalid-scheme.example.com",
          username: "a",
          password: "b",
        }),
      }),
      deps,
    );
    expect(limited.status).toBe(429);
  });
});
