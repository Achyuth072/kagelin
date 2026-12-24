type Sodium = (typeof import("libsodium-wrappers-sumo"))["default"];

let readyPromise: Promise<Sodium> | null = null;

function initReadyPromise(load: () => Promise<Sodium>): Promise<Sodium> {
  if (!readyPromise) {
    readyPromise = load().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

// Service workers cannot load lazy webpack chunks via importScripts() after install.
export function primeSodium(sodium: Sodium): void {
  void initReadyPromise(() => sodium.ready.then(() => sodium));
}

export function getSodium(): Promise<Sodium> {
  return initReadyPromise(async () => {
    const { default: sodium } = await import("libsodium-wrappers-sumo");
    await sodium.ready;
    return sodium;
  });
}
