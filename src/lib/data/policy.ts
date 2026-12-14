export interface DeploymentPolicy {
  readonly isSelfHosted: boolean;
  readonly apiPrefix: "/api" | "/api/v1";
  readonly e2eeEnabled: boolean;
  readonly telemetryEnabled: boolean;
  readonly turnstileEnabled: boolean;
  readonly passwordBreachCheckEnabled: boolean;
  readonly oauthCalendarEnabled: boolean;
  readonly caldavEnabled: boolean;
  readonly cloudAuthProvidersEnabled: boolean;
  readonly minPasswordLength: 8 | 10;
}

export function getDeploymentPolicy(isGuestMode = false): DeploymentPolicy {
  const isSelfHosted =
    process.env.NEXT_PUBLIC_DEPLOYMENT_MODE === "self-hosted";
  if (isSelfHosted) {
    return {
      isSelfHosted: true,
      apiPrefix: "/api/v1",
      e2eeEnabled: false,
      telemetryEnabled: false,
      turnstileEnabled: false,
      passwordBreachCheckEnabled: false,
      oauthCalendarEnabled: false,
      caldavEnabled: !isGuestMode,
      cloudAuthProvidersEnabled: false,
      minPasswordLength: 10,
    };
  }
  return {
    isSelfHosted: false,
    apiPrefix: "/api",
    e2eeEnabled: true,
    telemetryEnabled: true,
    turnstileEnabled: true,
    passwordBreachCheckEnabled: true,
    oauthCalendarEnabled: !isGuestMode,
    caldavEnabled: !isGuestMode,
    cloudAuthProvidersEnabled: true,
    minPasswordLength: 8,
  };
}
