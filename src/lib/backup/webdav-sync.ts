import type { BackupData } from "./types";
import { parseBackupZip } from "./export-import";
import { isFetchFailureMessage } from "@/lib/utils/network-error";
import { getDataAdapter } from "@/lib/data";

export interface WebDAVCredentials {
  serverUrl: string;
  username: string;
  password: string;
}

export interface WebDAVResult {
  success: boolean;
  error?: string;
  isCorsError?: boolean;
}

// Matches manual export filename so WebDAV backups round-trip through import.
const BACKUP_FILENAME = "kanso-backup.zip";

function buildProxyUrl(_serverUrl: string, path: string = ""): string {
  return getDataAdapter().profile.getWebDavProxyPath(path);
}

function buildProxyHeaders(
  credentials: WebDAVCredentials,
): Record<string, string> {
  return {
    "X-WebDAV-URL": credentials.serverUrl,
    Authorization: `Basic ${btoa(`${credentials.username}:${credentials.password}`)}`,
  };
}

export async function testWebDavConnection(
  credentials: WebDAVCredentials,
): Promise<WebDAVResult> {
  try {
    // Uses OPTIONS rather than PROPFIND because App Router only exports standard HTTP methods.
    const response = await fetch(buildProxyUrl(credentials.serverUrl), {
      method: "OPTIONS",
      headers: buildProxyHeaders(credentials),
      // Send same-origin session cookies to Kagelin's proxy (which strips cookies upstream).
      credentials: "same-origin",
    });

    if (response.ok || response.status === 204 || response.status === 200) {
      return { success: true };
    }
    if (response.status === 401) {
      return { success: false, error: "Invalid username or password" };
    }
    return { success: false, error: `Server returned ${response.status}` };
  } catch (error: unknown) {
    return handleWebDAVError(error);
  }
}

export type WebDavUploadPhase = "uploading" | "done";
export type WebDavDownloadPhase = "downloading" | "parsing" | "done";

export async function uploadWebDavBackup(
  credentials: WebDAVCredentials,
  backupZip: Blob,
  filename: string = BACKUP_FILENAME,
  onPhase?: (phase: WebDavUploadPhase) => void,
): Promise<WebDAVResult> {
  try {
    onPhase?.("uploading");
    const response = await fetch(
      buildProxyUrl(credentials.serverUrl, filename),
      {
        method: "PUT",
        headers: {
          ...buildProxyHeaders(credentials),
          "Content-Type": "application/zip",
        },
        body: backupZip,
        credentials: "same-origin",
      },
    );

    if (response.ok || response.status === 201 || response.status === 204) {
      onPhase?.("done");
      return { success: true };
    }
    if (response.status === 401) {
      return { success: false, error: "Invalid username or password" };
    }
    return { success: false, error: `Server returned ${response.status}` };
  } catch (error: unknown) {
    return handleWebDAVError(error);
  }
}

export async function downloadWebDavBackup(
  credentials: WebDAVCredentials,
  filename: string = BACKUP_FILENAME,
  onPhase?: (phase: WebDavDownloadPhase) => void,
): Promise<{
  success: boolean;
  data?: BackupData;
  error?: string;
  isCorsError?: boolean;
}> {
  try {
    onPhase?.("downloading");
    const response = await fetch(
      buildProxyUrl(credentials.serverUrl, filename),
      {
        method: "GET",
        headers: buildProxyHeaders(credentials),
        credentials: "same-origin",
      },
    );

    if (!response.ok) {
      if (response.status === 404) {
        return { success: false, error: "No backup found on server" };
      }
      if (response.status === 401) {
        return { success: false, error: "Invalid username or password" };
      }
      return { success: false, error: `Server returned ${response.status}` };
    }

    onPhase?.("parsing");
    const data = await parseBackupZip(await response.blob());
    onPhase?.("done");

    return { success: true, data };
  } catch (error: unknown) {
    const result = handleWebDAVError(error);
    return { ...result, data: undefined };
  }
}

function handleWebDAVError(error: unknown): WebDAVResult {
  const message = error instanceof Error ? error.message : String(error);

  const isCorsError =
    message.includes("CORS") || isFetchFailureMessage(message);

  if (isCorsError) {
    return {
      success: false,
      isCorsError: true,
      error:
        "CORS blocked. Your WebDAV server needs to allow cross-origin requests. " +
        "Check your server's CORS configuration (Nextcloud: enable the 'CORS' app).",
    };
  }

  if (message.includes("401") || message.includes("Unauthorized")) {
    return {
      success: false,
      error: "Invalid username or password",
    };
  }

  return {
    success: false,
    error: message,
  };
}
