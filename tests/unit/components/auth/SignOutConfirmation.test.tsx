import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignOutConfirmation } from "@/components/auth/SignOutConfirmation";
import { useOptionalVault, type VaultContextValue } from "@/lib/vault/provider";
import type { NoteVaultAdapter } from "@/lib/vault/types";

vi.mock("@/lib/vault/provider", () => ({
  useOptionalVault: vi.fn(),
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: () => false,
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/lib/hooks/useBackNavigation", () => ({
  useBackNavigation: vi.fn(),
}));

vi.mock("@/lib/hooks/useDialogActive", () => ({
  useDialogActive: vi.fn(),
}));

function makeVaultContext(opts: {
  userOwnedDisk?: boolean;
  cloudSynced?: boolean;
  fileCount: number;
}): VaultContextValue {
  const files = Array.from({ length: opts.fileCount }, (_, i) => ({
    path: `Notes/note-${i}.md`,
    kind: "note" as const,
    version: `v-${i}`,
    sizeBytes: 10,
    updatedAt: "2026-12-27T00:00:00.000Z",
  }));
  const adapter: NoteVaultAdapter = {
    capabilities: {
      kind: opts.cloudSynced ? "rest" : "opfs",
      userOwnedDisk: opts.userOwnedDisk ?? false,
      cloudSynced: opts.cloudSynced ?? false,
      requiresPermissionReverify: false,
    },
    listFiles: vi.fn().mockResolvedValue(files),
    readFile: vi.fn(),
    writeFile: vi.fn(),
    deleteFile: vi.fn(),
    moveFile: vi.fn(),
  };
  return {
    adapter,
    status: "ready",
    ownerScope: "account:real-user-id",
    savedDailyNoteDates: new Set(),
    markDailyNoteDate: vi.fn(),
    replaceSavedDailyNoteDates: vi.fn(),
    registerPurgeListener: () => () => {},
  };
}

describe("SignOutConfirmation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hides vault purge choices when the unsynced OPFS vault is empty", async () => {
    vi.mocked(useOptionalVault).mockReturnValue(
      makeVaultContext({ fileCount: 0 }),
    );
    const onConfirm = vi.fn();

    render(
      <SignOutConfirmation
        isOpen={true}
        onClose={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    const confirmBtn = await screen.findByRole("button", { name: "Sign Out" });
    await waitFor(() => expect(confirmBtn).not.toBeDisabled());
    expect(screen.queryByText("Keep local vault in this browser")).toBeNull();
    expect(screen.queryByText("Delete local vault")).toBeNull();

    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledWith({ vaultPurgeMode: "memory-only" });
  });

  it("hides vault purge choices when the vault is cloud-synced", async () => {
    const ctx = makeVaultContext({ cloudSynced: true, fileCount: 3 });
    vi.mocked(useOptionalVault).mockReturnValue(ctx);
    const onConfirm = vi.fn();

    render(
      <SignOutConfirmation
        isOpen={true}
        onClose={vi.fn()}
        onConfirm={onConfirm}
        allDevices
      />,
    );

    const confirmBtn = await screen.findByRole("button", {
      name: "Sign Out of All Devices",
    });
    expect(screen.queryByText("Keep local vault in this browser")).toBeNull();
    expect(ctx.adapter?.listFiles).not.toHaveBeenCalled();

    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledWith({ vaultPurgeMode: "memory-only" });
  });

  it("defaults to memory-only and forwards delete-opfs when selected for non-empty unsynced OPFS vault", async () => {
    vi.mocked(useOptionalVault).mockReturnValue(
      makeVaultContext({ fileCount: 2 }),
    );
    const onConfirm = vi.fn();

    render(
      <SignOutConfirmation
        isOpen={true}
        onClose={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    const keepRadio = await screen.findByLabelText(
      /Keep local vault in this browser/i,
    );
    const deleteRadio = screen.getByLabelText(/Delete local vault/i);
    expect(keepRadio).toBeChecked();
    expect(deleteRadio).not.toBeChecked();

    fireEvent.click(deleteRadio);
    expect(deleteRadio).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));
    expect(onConfirm).toHaveBeenCalledWith({ vaultPurgeMode: "delete-opfs" });
  });
});
