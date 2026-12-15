/**
 * Client API helpers for Self-Hosted external Push Target configuration
 * (`/api/v1/push/target*`).
 */

export type PushTargetKind = "ntfy" | "webhook";

export interface PushTargetPublic {
  id: string;
  enabled: boolean;
  kind: PushTargetKind;
  url: string;
  hasAuthToken: boolean;
  lastError: string | null;
  lastErrorAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SavePushTargetInput {
  enabled: boolean;
  kind: PushTargetKind;
  url: string;
  authToken?: string;
  clearAuthToken?: boolean;
}

export interface TestPushTargetResult {
  ok: boolean;
  statusCode?: number;
  error?: string;
}

async function extractErrorMessage(
  res: Response,
  fallback: string,
): Promise<string> {
  try {
    const body = (await res.json()) as {
      error?: string | { message?: string };
      message?: string;
    };
    if (typeof body.error === "string" && body.error.trim()) {
      return body.error;
    }
    if (
      body.error &&
      typeof body.error === "object" &&
      typeof body.error.message === "string" &&
      body.error.message.trim()
    ) {
      return body.error.message;
    }
    if (typeof body.message === "string" && body.message.trim()) {
      return body.message;
    }
  } catch {
    // Ignore JSON parse errors and fall back to status text.
  }
  return fallback;
}

export async function getPushTarget(): Promise<PushTargetPublic | null> {
  const res = await fetch("/api/v1/push/target", {
    method: "GET",
    credentials: "same-origin",
  });
  if (!res.ok) {
    throw new Error(
      await extractErrorMessage(res, "Failed to load push target"),
    );
  }
  const body = (await res.json()) as { data: PushTargetPublic | null };
  return body.data ?? null;
}

export async function savePushTarget(
  input: SavePushTargetInput,
): Promise<PushTargetPublic> {
  const res = await fetch("/api/v1/push/target", {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw new Error(
      await extractErrorMessage(res, "Failed to save push target"),
    );
  }
  const body = (await res.json()) as { data: PushTargetPublic };
  return body.data;
}

export async function deletePushTarget(): Promise<void> {
  const res = await fetch("/api/v1/push/target", {
    method: "DELETE",
    credentials: "same-origin",
  });
  if (!res.ok) {
    throw new Error(
      await extractErrorMessage(res, "Failed to remove push target"),
    );
  }
}

export async function sendTestPushTarget(): Promise<TestPushTargetResult> {
  const res = await fetch("/api/v1/push/target/test", {
    method: "POST",
    credentials: "same-origin",
  });
  if (!res.ok) {
    const error = await extractErrorMessage(
      res,
      "Failed to send test push notification",
    );
    return { ok: false, statusCode: res.status, error };
  }
  return (await res.json()) as TestPushTargetResult;
}
