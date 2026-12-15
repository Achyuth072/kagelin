import { describe, it, expect, afterEach } from "vitest";
import { getDeploymentPolicy } from "@/lib/data/policy";

describe("getDeploymentPolicy", () => {
  const origMode = process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;

  afterEach(() => {
    if (origMode === undefined) {
      delete process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;
    } else {
      process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = origMode;
    }
  });

  it("enables caldavEnabled for Cloud Registered", () => {
    delete process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;
    const policy = getDeploymentPolicy(false);
    expect(policy.isSelfHosted).toBe(false);
    expect(policy.caldavEnabled).toBe(true);
    expect(policy.oauthCalendarEnabled).toBe(true);
  });

  it("enables caldavEnabled for Self-Hosted even when oauthCalendarEnabled is false", () => {
    process.env.NEXT_PUBLIC_DEPLOYMENT_MODE = "self-hosted";
    const policy = getDeploymentPolicy(false);
    expect(policy.isSelfHosted).toBe(true);
    expect(policy.caldavEnabled).toBe(true);
    expect(policy.oauthCalendarEnabled).toBe(false);
  });

  it("disables caldavEnabled for Web Guest", () => {
    delete process.env.NEXT_PUBLIC_DEPLOYMENT_MODE;
    const policy = getDeploymentPolicy(true);
    expect(policy.caldavEnabled).toBe(false);
  });
});
