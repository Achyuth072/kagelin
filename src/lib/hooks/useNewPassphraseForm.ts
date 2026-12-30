import { useState } from "react";
import { checkPassphraseStrength } from "@/lib/crypto/passphraseStrength";
import { usePasswordBreachCheck } from "@/lib/hooks/usePasswordBreachCheck";
import { isPasswordBreached } from "@/lib/auth/password-breach-check";

export function useNewPassphraseForm() {
  const [passphrase, setPassphraseState] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [breachBlockedOnSubmit, setBreachBlockedOnSubmit] = useState(false);
  const [checkingBreach, setCheckingBreach] = useState(false);
  const {
    breached: blurBreached,
    checkOnBlur,
    clearBreach,
    isSettledFor,
  } = usePasswordBreachCheck();

  const { tooShort, weak } = checkPassphraseStrength(passphrase);
  const mismatch = confirmPassphrase !== passphrase;
  const showMismatch = confirmPassphrase.length > 0 && mismatch;
  const breached = blurBreached || breachBlockedOnSubmit;
  const canSubmit =
    Boolean(passphrase) &&
    !tooShort &&
    !mismatch &&
    !breached &&
    !checkingBreach;

  const setPassphrase = (value: string) => {
    setPassphraseState(value);
    setBreachBlockedOnSubmit(false);
    clearBreach();
  };

  const handlePassphraseBlur = () => {
    checkOnBlur(passphrase, tooShort);
  };

  const verifyNotBreached = async (): Promise<boolean> => {
    if (breached) return false;
    if (isSettledFor(passphrase)) return true;
    setCheckingBreach(true);
    try {
      const hit = await isPasswordBreached(passphrase);
      if (hit) {
        setBreachBlockedOnSubmit(true);
        return false;
      }
      return true;
    } finally {
      setCheckingBreach(false);
    }
  };

  const reset = () => {
    setPassphraseState("");
    setConfirmPassphrase("");
    setBreachBlockedOnSubmit(false);
    clearBreach();
  };

  const fieldProps = {
    passphrase,
    onPassphraseChange: setPassphrase,
    confirmPassphrase,
    onConfirmPassphraseChange: setConfirmPassphrase,
    tooShort,
    weak,
    breached,
    onPassphraseBlur: handlePassphraseBlur,
    showMismatch,
  };

  return {
    passphrase,
    setPassphrase,
    confirmPassphrase,
    setConfirmPassphrase,
    tooShort,
    weak,
    breached,
    checkingBreach,
    canSubmit,
    fieldProps,
    handlePassphraseBlur,
    verifyNotBreached,
    mismatch,
    showMismatch,
    reset,
  };
}
