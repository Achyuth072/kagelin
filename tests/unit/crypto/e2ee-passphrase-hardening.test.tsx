import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  DEFAULT_ARGON2_PARAMS,
  InvalidKdfParamsError,
  validateArgon2Params,
} from "@/lib/crypto/masterKey";
import { EncryptionSetupScreen } from "@/components/encryption/EncryptionSetupScreen";
import { UnlockScreen } from "@/components/encryption/UnlockScreen";
import { UnlockError } from "@/lib/crypto/keyManager";

const mockIsPasswordBreached = vi.fn();
const mockSetupEncryption = vi.fn();
const mockUnlockWithPassphrase = vi.fn();

vi.mock("@/lib/auth/password-breach-check", () => ({
  isPasswordBreached: (...args: unknown[]) => mockIsPasswordBreached(...args),
}));

vi.mock("@/lib/crypto/keyManager", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/crypto/keyManager")>();
  return {
    ...actual,
    setupEncryption: (...args: unknown[]) => mockSetupEncryption(...args),
    unlockWithPassphrase: (...args: unknown[]) =>
      mockUnlockWithPassphrase(...args),
  };
});

describe("E2EE Passphrase HIBP Hard-Block & Unlock Hygiene", () => {
  beforeEach(() => {
    mockIsPasswordBreached.mockReset();
    mockSetupEncryption.mockReset();
    mockUnlockWithPassphrase.mockReset();
  });

  it("validateArgon2Params accepts safe bounds and rejects out-of-range params", () => {
    expect(() => validateArgon2Params(DEFAULT_ARGON2_PARAMS)).not.toThrow();

    expect(() =>
      validateArgon2Params({ m: 512 * 1024 * 1024, t: 3, p: 1 }),
    ).toThrow(InvalidKdfParamsError);
    expect(() =>
      validateArgon2Params({ m: 4 * 1024 * 1024, t: 3, p: 1 }),
    ).toThrow(InvalidKdfParamsError);
    expect(() =>
      validateArgon2Params({ m: 64 * 1024 * 1024, t: 25, p: 1 }),
    ).toThrow(InvalidKdfParamsError);
    expect(() =>
      validateArgon2Params({ m: 64 * 1024 * 1024, t: 0, p: 1 }),
    ).toThrow(InvalidKdfParamsError);
    expect(() =>
      validateArgon2Params({ m: 64 * 1024 * 1024, t: 3, p: 2 }),
    ).toThrow(InvalidKdfParamsError);
    expect(() => validateArgon2Params({ m: Number.NaN, t: 3, p: 1 })).toThrow(
      InvalidKdfParamsError,
    );
  });

  it("EncryptionSetupScreen hard-blocks breached passphrases on submit", async () => {
    mockIsPasswordBreached.mockResolvedValue(true);

    render(<EncryptionSetupScreen userId="user-1" onComplete={vi.fn()} />);

    const passphraseInput = screen.getByLabelText("Passphrase");
    const confirmInput = screen.getByLabelText("Confirm passphrase");
    fireEvent.change(passphraseInput, {
      target: { value: "correct-horse-battery-staple" },
    });
    fireEvent.change(confirmInput, {
      target: { value: "correct-horse-battery-staple" },
    });
    fireEvent.click(screen.getByRole("button", { name: /set passphrase/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/appeared in a known data breach/i),
      ).toBeInTheDocument();
    });
    expect(mockSetupEncryption).not.toHaveBeenCalled();
  });

  it("EncryptionSetupScreen skips redundant HIBP fetch on submit when blur check already settled", async () => {
    mockIsPasswordBreached.mockResolvedValue(false);
    mockSetupEncryption.mockResolvedValue({ recoveryCode: "REC-1234" });

    render(<EncryptionSetupScreen userId="user-1" onComplete={vi.fn()} />);

    const passphraseInput = screen.getByLabelText("Passphrase");
    const confirmInput = screen.getByLabelText("Confirm passphrase");
    fireEvent.change(passphraseInput, {
      target: { value: "unique-passphrase-for-blur-test" },
    });
    fireEvent.blur(passphraseInput);

    await waitFor(() => {
      expect(mockIsPasswordBreached).toHaveBeenCalledTimes(1);
    });

    fireEvent.change(confirmInput, {
      target: { value: "unique-passphrase-for-blur-test" },
    });
    fireEvent.click(screen.getByRole("button", { name: /set passphrase/i }));

    await waitFor(() => {
      expect(mockSetupEncryption).toHaveBeenCalledTimes(1);
    });
    expect(mockIsPasswordBreached).toHaveBeenCalledTimes(1);
  });

  it("UnlockScreen activates a local cooldown after 5 consecutive UnlockErrors and ignores non-UnlockError failures", async () => {
    mockUnlockWithPassphrase.mockRejectedValue(
      new Error("Network temporarily unavailable"),
    );

    render(<UnlockScreen userId="user-1" onUnlocked={vi.fn()} />);

    const input = screen.getByLabelText("Passphrase");
    fireEvent.change(input, { target: { value: "wrong-passphrase" } });

    // Non-UnlockError (e.g. network failure) does not trigger cooldown
    for (let i = 0; i < 5; i++) {
      fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
      await waitFor(() => {
        expect(mockUnlockWithPassphrase).toHaveBeenCalledTimes(i + 1);
      });
    }
    expect(screen.getByRole("button", { name: "Unlock" })).toBeEnabled();

    mockUnlockWithPassphrase.mockRejectedValue(
      new UnlockError("That passphrase isn't right."),
    );

    for (let i = 0; i < 5; i++) {
      fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
      await waitFor(() => {
        expect(mockUnlockWithPassphrase).toHaveBeenCalledTimes(5 + i + 1);
      });
    }

    expect(
      screen.getByRole("button", { name: /Try again in 1s/i }),
    ).toBeDisabled();
  });
});
