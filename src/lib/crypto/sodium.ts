type Sodium = (typeof import("libsodium-wrappers-sumo"))["default"];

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
