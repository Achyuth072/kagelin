import { describe, it, expect, vi, afterEach } from "vitest";

const originalNodeEnv = process.env.NODE_ENV;
const originalLanDevOrigin = process.env.LAN_DEV_ORIGIN;

async function loadNextConfig() {
  vi.resetModules();
  const mod = await import("../../next.config");
  return mod.default;
}

describe("next.config.ts dev/prod settings", () => {
  afterEach(() => {
    vi.stubEnv("NODE_ENV", originalNodeEnv ?? "test");
    if (originalLanDevOrigin === undefined) {
      delete process.env.LAN_DEV_ORIGIN;
    } else {
      process.env.LAN_DEV_ORIGIN = originalLanDevOrigin;
    }
  });

  it("allows 127.0.0.1 in allowedDevOrigins by default and appends LAN_DEV_ORIGIN when set", async () => {
    delete process.env.LAN_DEV_ORIGIN;
    const baseConfig = await loadNextConfig();
    expect(baseConfig.allowedDevOrigins).toContain("127.0.0.1");

    process.env.LAN_DEV_ORIGIN = "192.168.1.50";
    const lanConfig = await loadNextConfig();
    expect(lanConfig.allowedDevOrigins).toEqual(["127.0.0.1", "192.168.1.50"]);
  });

  it("disables reactCompiler and experimental.cpus cap in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const devConfig = await loadNextConfig();

    expect(devConfig.reactCompiler).toBe(false);
    expect(devConfig.experimental?.cpus).toBeUndefined();
  });

  it("enables reactCompiler and experimental.cpus=2 in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const prodConfig = await loadNextConfig();

    expect(prodConfig.reactCompiler).toBe(true);
    expect(prodConfig.experimental?.cpus).toBe(2);
  });
});
