type Sodium = (typeof import("libsodium-wrappers-sumo"))["default"];

let readyPromise: Promise<Sodium> | null = null;

// Service workers cannot load lazy webpack chunks via importScripts() after install.
export function primeSodium(sodium: Sodium): void {
  if (!readyPromise) {
    readyPromise = sodium.ready
      .then(() => sodium)
      .catch((err) => {
        readyPromise = null;
        throw err;
      });
  }
}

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
