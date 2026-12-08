import type { DataAdapter } from "./types";
import { supabaseAdapter } from "./supabaseAdapter";
import { restApiAdapter } from "./restApiAdapter";

export type {
  AuthErrorLike,
  AuthRepository,
  AuthSession,
  CalendarRepository,
  DataAdapter,
  DeploymentCapabilities,
  DeploymentMode,
  FocusRepository,
  HabitsRepository,
  ProfileRepository,
  SendPushParams,
  SendPushResult,
  TaskLabelLink,
  TasksRepository,
} from "./types";

export function isSelfHostedMode(): boolean {
  return process.env.NEXT_PUBLIC_DEPLOYMENT_MODE === "self-hosted";
}

export function getDataAdapter(): DataAdapter {
  if (isSelfHostedMode()) {
    return restApiAdapter;
  }
  return supabaseAdapter;
}
