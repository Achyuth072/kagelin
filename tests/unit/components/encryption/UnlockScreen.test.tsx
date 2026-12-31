import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { UnlockScreen } from "@/components/encryption/UnlockScreen";
import {
  reissueRecoveryCode,
  unlockWithPassphrase,
  unlockWithRecoveryCode,
} from "@/lib/crypto/keyManager";

vi.mock("@/lib/crypto/keyManager", () => ({
  UnlockError: class UnlockError extends Error {},
  reissueRecoveryCode: vi.fn(),
  unlockWithPassphrase: vi.fn(),
  unlockWithRecoveryCode: vi.fn(),
}));

describe("UnlockScreen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("unlocks with a passphrase by default", async () => {
    vi.mocked(unlockWithPassphrase).mockResolvedValue(new Uint8Array([1]));
    const onUnlocked = vi.fn();
    render(<UnlockScreen userId="user-1" onUnlocked={onUnlocked} />);

    fireEvent.change(screen.getByLabelText("Passphrase"), {
      target: { value: "my passphrase" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));

    await waitFor(() => expect(onUnlocked).toHaveBeenCalled());
    expect(unlockWithPassphrase).toHaveBeenCalledWith(
      "user-1",
      "my passphrase",
      expect.any(Function),
    );
    expect(unlockWithRecoveryCode).not.toHaveBeenCalled();
  });

  it("displays stepped phase labels while unlocking", async () => {
    let resolveUnlock!: (key: Uint8Array) => void;
    let emitPhase!: (phase: string) => void;
    vi.mocked(unlockWithPassphrase).mockImplementation(
      (_userId, _passphrase, onPhase) => {
        emitPhase = (phase) => onPhase?.(phase as never);
        return new Promise((resolve) => {
          resolveUnlock = resolve;
        });
      },
    );
    const onUnlocked = vi.fn();
    render(<UnlockScreen userId="user-1" onUnlocked={onUnlocked} />);

    fireEvent.change(screen.getByLabelText("Passphrase"), {
      target: { value: "my passphrase" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));

    expect(
      screen.getByRole("button", { name: "Loading encryption..." }),
    ).toBeDisabled();

    act(() => {
      emitPhase("deriving-key");
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Deriving key..." }),
      ).toBeDisabled(),
    );

    act(() => {
      emitPhase("unwrapping-key");
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Unwrapping content key..." }),
      ).toBeDisabled(),
    );

    act(() => {
      resolveUnlock(new Uint8Array([1]));
    });
    await waitFor(() => expect(onUnlocked).toHaveBeenCalled());
  });

  it("switches to recovery-code mode, unlocks with it, and reissues a new one", async () => {
    vi.mocked(unlockWithRecoveryCode).mockResolvedValue(new Uint8Array([1]));
    vi.mocked(reissueRecoveryCode).mockResolvedValue("NEW-CODE");
    const onUnlocked = vi.fn();
    render(<UnlockScreen userId="user-1" onUnlocked={onUnlocked} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Use my recovery code instead" }),
    );
    fireEvent.change(screen.getByLabelText("Recovery code"), {
      target: { value: "ABCD-EFGH" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));

    await waitFor(() =>
      expect(screen.getByText("NEW-CODE")).toBeInTheDocument(),
    );
    expect(unlockWithRecoveryCode).toHaveBeenCalledWith(
      "user-1",
      "ABCD-EFGH",
      expect.any(Function),
    );
    expect(unlockWithPassphrase).not.toHaveBeenCalled();
    expect(reissueRecoveryCode).toHaveBeenCalledWith("user-1");
    expect(onUnlocked).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /saved this recovery code somewhere safe/,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(onUnlocked).toHaveBeenCalled();
  });

  it("shows an error and doesn't call onUnlocked when the passphrase is wrong", async () => {
    vi.mocked(unlockWithPassphrase).mockRejectedValue(
      new Error("That passphrase isn't right."),
    );
    const onUnlocked = vi.fn();
    render(<UnlockScreen userId="user-1" onUnlocked={onUnlocked} />);

    fireEvent.change(screen.getByLabelText("Passphrase"), {
      target: { value: "wrong" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));

    await waitFor(() =>
      expect(
        screen.getByText("That passphrase isn't right."),
      ).toBeInTheDocument(),
    );
    expect(onUnlocked).not.toHaveBeenCalled();
  });
});
