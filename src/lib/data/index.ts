import type { DataAdapter } from "./types";
import { supabaseAdapter } from "./supabaseAdapter";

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
    throw new Error(
      "RestApiAdapter is not implemented yet for self-hosted mode.",
    );
  }
  return supabaseAdapter;
}
