import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useVaultBackupReminder } from "@/lib/hooks/useVaultBackupReminder";
import { VAULT_LAST_EXPORT_DATE_KEY } from "@/lib/vault/zip";
import type { NoteVaultAdapter } from "@/lib/vault/types";

const mockNotify = vi.fn();
vi.mock("@/lib/notify", () => ({
  notify: Object.assign((...args: unknown[]) => mockNotify(...args), {
    success: vi.fn(),
    error: vi.fn(),
  }),
}));

vi.mock("@/lib/hooks/useTelemetryConsent", () => ({
  useTelemetryConsent: () => ({ shouldPrompt: false }),
}));

let mockVaultState: {
  adapter: NoteVaultAdapter | null;
  status: "ready" | "loading" | "unavailable";
};

vi.mock("@/lib/vault/provider", () => ({
  useVault: () => mockVaultState,
}));

function makeAdapter(overrides?: {
  userOwnedDisk?: boolean;
  cloudSynced?: boolean;
  fileCount?: number;
}): NoteVaultAdapter {
  const count = overrides?.fileCount ?? 1;
  return {
    capabilities: {
      kind: "opfs",
      userOwnedDisk: overrides?.userOwnedDisk ?? false,
      cloudSynced: overrides?.cloudSynced ?? false,
      requiresPermissionReverify: false,
    },
    listFiles: vi.fn().mockResolvedValue(
      Array.from({ length: count }, (_, i) => ({
        path: `Notes/note-${i}.md`,
        kind: "note" as const,
        version: "abc",
        sizeBytes: 10,
        updatedAt: new Date().toISOString(),
      })),
    ),
    readFile: vi.fn(),
    writeFile: vi.fn(),
    deleteFile: vi.fn(),
    moveFile: vi.fn(),
  };
}

describe("useVaultBackupReminder", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    sessionStorage.clear();
    mockNotify.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("fires reminder toast for stale unsynced OPFS vaults with files", async () => {
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    localStorage.setItem(VAULT_LAST_EXPORT_DATE_KEY, tenDaysAgo.toISOString());
    mockVaultState = {
      adapter: makeAdapter({ fileCount: 2 }),
      status: "ready",
    };

    renderHook(() => useVaultBackupReminder(7));
    await vi.advanceTimersByTimeAsync(4000);

    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0]).toContain("Vault ZIP");
  });

  it("does not fire when vault is empty or cloud-synced", async () => {
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    localStorage.setItem(VAULT_LAST_EXPORT_DATE_KEY, tenDaysAgo.toISOString());

    mockVaultState = {
      adapter: makeAdapter({ fileCount: 0 }),
      status: "ready",
    };
    renderHook(() => useVaultBackupReminder(7));
    await vi.advanceTimersByTimeAsync(4000);
    expect(mockNotify).not.toHaveBeenCalled();

    mockVaultState = {
      adapter: makeAdapter({ cloudSynced: true, fileCount: 3 }),
      status: "ready",
    };
    renderHook(() => useVaultBackupReminder(7));
    await vi.advanceTimersByTimeAsync(4000);
    expect(mockNotify).not.toHaveBeenCalled();
  });
});
