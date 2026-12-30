import { MIN_PASSPHRASE_LENGTH } from "@/lib/crypto/passphraseStrength";
export function PassphraseStrengthHints({
  passphrase,
  tooShort,
  weak,
  breached = false,
}: {
  passphrase: string;
  tooShort: boolean;
  weak: boolean;
  breached?: boolean;
}) {
  return (
    <>
      {tooShort && passphrase.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Use at least {MIN_PASSPHRASE_LENGTH} characters.
        </p>
      )}
      {!tooShort && breached && (
        <p role="alert" className="text-xs text-destructive font-medium">
          This passphrase appeared in a known data breach. Choose a different
          one to protect your encrypted content.
        </p>
      )}
      {!tooShort && !breached && weak && (
        <p className="text-xs text-foreground">
          This passphrase is easy to guess. You can still use it, but a longer,
          more varied one is safer.
        </p>
      )}
    </>
  );
}
