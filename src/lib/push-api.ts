/**
 * Frontend utility functions for interacting with Push Notification API routes.
 */
import { getDataAdapter, type SendPushParams } from "@/lib/data";

export type { SendPushParams };

export async function syncPushSubscription(subscription: PushSubscription) {
  return getDataAdapter().profile.syncPushSubscription(subscription);
}

export async function removePushSubscription(endpoint: string) {
  return getDataAdapter().profile.removePushSubscription(endpoint);
}

export async function sendPushNotification(params: SendPushParams) {
  return getDataAdapter().profile.sendPushNotification(params);
}
