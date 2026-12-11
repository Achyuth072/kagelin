import { renderHook, act } from "@testing-library/react";
import {
  usePushNotifications,
  usePushSubscriptionSync,
} from "@/lib/hooks/usePushNotifications";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { removePushSubscription, syncPushSubscription } from "@/lib/push-api";

const mockSetNotificationsEnabled = vi.fn();
let mockNotificationsEnabled = false;

let mockIsGuestMode = false;

vi.mock("@/components/AuthProvider", () => ({
  useAuth: vi.fn(() => ({ isGuestMode: mockIsGuestMode })),
}));

vi.mock("@/lib/store/uiStore", () => ({
  useUiStore: vi.fn((selector) => {
    const state = {
      notificationsEnabled: mockNotificationsEnabled,
      setNotificationsEnabled: mockSetNotificationsEnabled,
    };
    return selector ? selector(state) : state;
  }),
}));

vi.mock("@/lib/push-api", () => ({
  syncPushSubscription: vi.fn(),
  removePushSubscription: vi.fn(),
  sendPushNotification: vi.fn(),
}));

describe("usePushNotifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockNotificationsEnabled = false;
    mockIsGuestMode = false;

    Object.defineProperty(window, "Notification", {
      value: {
        permission: "granted",
        requestPermission: vi.fn().mockResolvedValue("granted"),
      },
      writable: true,
      configurable: true,
    });

    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        getRegistration: vi.fn().mockResolvedValue(true),
        ready: Promise.resolve({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(null),
            subscribe: vi
              .fn()
              .mockResolvedValue({ endpoint: "https://new.test" }),
          },
          showNotification: vi.fn(),
        }),
      },
      writable: true,
    });

    Object.defineProperty(window, "PushManager", {
      value: {},
      writable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("TC-HOOK-01: should not throw on mount", async () => {
    await act(async () => {
      expect(() => {
        renderHook(() => usePushNotifications());
      }).not.toThrow();
    });
  });

  it("TC-HOOK-01b: should not throw when Notification is undefined (iOS Safari tab)", async () => {
    // On iOS, `window.Notification` only exists in an installed home-screen PWA,
    // never in a regular Safari/Chrome tab — reading `Notification.permission`
    // there throws `ReferenceError: Can't find variable: Notification`.
    delete (window as unknown as { Notification?: unknown }).Notification;

    await act(async () => {
      expect(() => {
        renderHook(() => usePushNotifications());
      }).not.toThrow();
    });
  });

  it("TC-HOOK-02: should handle missing VAPID key gracefully", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "";

    const { result } = renderHook(() => usePushNotifications());

    const sub = await act(async () => {
      return await result.current.subscribeToPush();
    });

    expect(sub).toBeNull();
    expect(consoleSpy).toHaveBeenCalledWith("VAPID public key not configured");

    consoleSpy.mockRestore();
  });

  it("TC-HOOK-02b: should fall back to capabilities().vapidPublicKey when env var is empty", async () => {
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "";
    const { getDataAdapter } = await import("@/lib/data");
    const spy = vi
      .spyOn(getDataAdapter(), "getCapabilities")
      .mockResolvedValue({
        mode: "self-hosted",
        version: "1.0.0",
        setupComplete: true,
        registrationOpen: false,
        e2eeEnabled: false,
        vapidPublicKey:
          "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8",
        resetPasswordEnvActive: false,
        requestIsHttps: true,
      });

    const { result } = renderHook(() => usePushNotifications());

    const sub = await act(async () => {
      return await result.current.subscribeToPush();
    });

    expect(sub).toEqual({ endpoint: "https://new.test" });
    spy.mockRestore();
  });

  it("TC-HOOK-03: should sync an existing subscription on mount when notifications are enabled", async () => {
    mockNotificationsEnabled = true;

    const existingSubscription = {
      endpoint: "https://existing.test",
      unsubscribe: vi.fn(),
      toJSON: () => ({}),
    };

    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        getRegistration: vi.fn().mockResolvedValue(true),
        ready: Promise.resolve({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(existingSubscription),
            subscribe: vi.fn(),
          },
          showNotification: vi.fn(),
        }),
      },
      writable: true,
    });

    await act(async () => {
      renderHook(() => usePushSubscriptionSync());
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(syncPushSubscription).toHaveBeenCalledWith(existingSubscription);
  });

  it("TC-HOOK-04: should force refresh an existing subscription when requested", async () => {
    const oldSubscription = {
      endpoint: "https://old.test",
      unsubscribe: vi.fn().mockResolvedValue(true),
      toJSON: () => ({}),
    };
    const newSubscription = {
      endpoint: "https://new.test",
      unsubscribe: vi.fn(),
      toJSON: () => ({}),
    };

    const subscribeSpy = vi.fn().mockResolvedValue(newSubscription);

    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        getRegistration: vi.fn().mockResolvedValue(true),
        ready: Promise.resolve({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(oldSubscription),
            subscribe: subscribeSpy,
          },
          showNotification: vi.fn(),
        }),
      },
      writable: true,
    });

    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY =
      "BNPSNsXhfz1CMwPylzXlvTqv0XQlVLBR7xlNpLprGhVyjO30MTn0v0hwQ1x--Y0_nq42RG-FMqxGHKbsHxr0K20";

    const { result } = renderHook(() => usePushNotifications());

    const sub = await act(async () => {
      return await result.current.subscribeToPush("granted", {
        forceRefresh: true,
      });
    });

    expect(oldSubscription.unsubscribe).toHaveBeenCalled();
    expect(removePushSubscription).toHaveBeenCalledWith("https://old.test");
    expect(subscribeSpy).toHaveBeenCalled();
    expect(syncPushSubscription).toHaveBeenCalledWith(newSubscription);
    expect(sub).toBe(newSubscription);
  });

  it("TC-HOOK-05: should return permission and subscription from requestPermission", async () => {
    const freshSubscription = {
      endpoint: "https://fresh.test",
      unsubscribe: vi.fn(),
      toJSON: () => ({}),
    };

    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        getRegistration: vi.fn().mockResolvedValue(true),
        ready: Promise.resolve({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(null),
            subscribe: vi.fn().mockResolvedValue(freshSubscription),
          },
          showNotification: vi.fn(),
        }),
      },
      writable: true,
    });

    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY =
      "BNPSNsXhfz1CMwPylzXlvTqv0XQlVLBR7xlNpLprGhVyjO30MTn0v0hwQ1x--Y0_nq42RG-FMqxGHKbsHxr0K20";

    const { result } = renderHook(() => usePushNotifications());

    const permissionResult = await act(async () => {
      return await result.current.requestPermission({ forceRefresh: true });
    });

    expect(permissionResult.permission).toBe("granted");
    expect(permissionResult.subscription).toBeDefined();
  });

  it("TC-HOOK-06: should disable notifications even if state subscription is null", async () => {
    const existingSubscription = {
      endpoint: "https://existing.test",
      unsubscribe: vi.fn().mockResolvedValue(true),
      toJSON: () => ({}),
    };

    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        getRegistration: vi.fn().mockResolvedValue(true),
        ready: Promise.resolve({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(existingSubscription),
            subscribe: vi.fn(),
          },
          showNotification: vi.fn(),
        }),
      },
      writable: true,
    });

    const { result } = renderHook(() => usePushNotifications());

    await act(async () => {
      await result.current.unsubscribe();
    });

    expect(mockSetNotificationsEnabled).toHaveBeenCalledWith(false);
  });

  it("TC-HOOK-07: should re-validate push subscription on visibility change", async () => {
    mockNotificationsEnabled = true;

    const subscription = {
      endpoint: "https://visibility.test",
      unsubscribe: vi.fn(),
      toJSON: () => ({}),
    };

    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        getRegistration: vi.fn().mockResolvedValue(true),
        ready: Promise.resolve({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(subscription),
            subscribe: vi.fn(),
          },
          showNotification: vi.fn(),
        }),
      },
      writable: true,
    });

    // Render with notifications enabled — mount effect syncs subscription
    await act(async () => {
      renderHook(() => usePushSubscriptionSync());
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // Clear the mount-time sync call so we can verify visibility-change behavior
    vi.clearAllMocks();

    // Trigger visibility change: page becomes visible
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });

    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(syncPushSubscription).toHaveBeenCalledTimes(1);
    expect(syncPushSubscription).toHaveBeenCalledWith(subscription);
  });

  it("TC-HOOK-08: should sync push subscription on visibility change even if endpoint is unchanged", async () => {
    mockNotificationsEnabled = true;

    const subscription = {
      endpoint: "https://stable.test",
      unsubscribe: vi.fn(),
      toJSON: () => ({}),
    };

    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        getRegistration: vi.fn().mockResolvedValue(true),
        ready: Promise.resolve({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(subscription),
            subscribe: vi.fn(),
          },
          showNotification: vi.fn(),
        }),
      },
      writable: true,
    });

    // Render with notifications enabled — mount effect syncs
    await act(async () => {
      renderHook(() => usePushSubscriptionSync());
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    vi.clearAllMocks();

    // First visibility change — should sync
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });

    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(syncPushSubscription).toHaveBeenCalledTimes(1);
    expect(syncPushSubscription).toHaveBeenCalledWith(subscription);

    vi.clearAllMocks();

    // Second visibility change — should sync again even though endpoint is unchanged
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(syncPushSubscription).toHaveBeenCalledTimes(1);
    expect(syncPushSubscription).toHaveBeenCalledWith(subscription);
  });

  it("TC-HOOK-09: should fallback to new Notification when SW is not registered", async () => {
    const notificationConstructorSpy = vi.fn();
    class MockNotification {
      constructor(title: string, options?: NotificationOptions) {
        notificationConstructorSpy(title, options);
      }
      static permission = "granted";
    }

    Object.defineProperty(window, "Notification", {
      value: MockNotification,
      writable: true,
      configurable: true,
    });

    vi.spyOn(navigator.serviceWorker, "getRegistration").mockResolvedValue(
      null as unknown as ServiceWorkerRegistration,
    );

    const { result } = renderHook(() => usePushNotifications());

    let success = false;
    await act(async () => {
      success = await result.current.showNotification("Test Title", {
        body: "Test Body",
      });
    });

    expect(success).toBe(true);
    expect(notificationConstructorSpy).toHaveBeenCalledWith("Test Title", {
      body: "Test Body",
    });
  });
});
