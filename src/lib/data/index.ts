import type { DataAdapter } from "./types";
import { supabaseAdapter } from "./supabaseAdapter";
import { restApiAdapter } from "./restApiAdapter";
import { getDeploymentPolicy, type DeploymentPolicy } from "./policy";

export { getDeploymentPolicy, type DeploymentPolicy };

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
  TaskListFilter,
  TasksRepository,
  UserTimerStateRow,
} from "./types";

export function isSelfHostedMode(): boolean {
  return getDeploymentPolicy().isSelfHosted;
}

export function getDataAdapter(): DataAdapter {
  if (isSelfHostedMode()) {
    return restApiAdapter;
  }
  return supabaseAdapter;
}
