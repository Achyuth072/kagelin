import { getDeploymentPolicy } from "@/lib/data/policy";

// Mirrors the minimum length enforced by the active backend (8 on Cloud/Supabase,
// 10 on Self-Hosted). Shared so sign-up/setup and update-password forms stay aligned.
export function getMinPasswordLength(): number {
  return getDeploymentPolicy().minPasswordLength;
}

export const MIN_PASSWORD_LENGTH = getDeploymentPolicy().minPasswordLength;

export function isPasswordTooShort(password: string): boolean {
  return password.length > 0 && password.length < getMinPasswordLength();
}
