type Sodium = (typeof import("libsodium-wrappers-sumo"))["default"];

// libsodium-wrappers-sumo is required because standard libsodium-wrappers omits crypto_pwhash (Argon2id).
// Loaded lazily so self-hosted, guest, and /login boots never download or parse the ~828 KB WASM bundle.
let readyPromise: Promise<Sodium> | null = null;

export function getSodium(): Promise<Sodium> {
  if (!readyPromise) {
    readyPromise = import("libsodium-wrappers-sumo")
      .then(async ({ default: sodium }) => {
        await sodium.ready;
        return sodium;
      })
      .catch((err) => {
        readyPromise = null;
        throw err;
      });
  }
  return readyPromise;
}
