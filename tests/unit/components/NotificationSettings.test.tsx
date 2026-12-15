import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  type Mock,
} from "vitest";
import { NotificationSettings } from "@/components/settings/NotificationSettings";
import { usePushNotifications } from "@/lib/hooks/usePushNotifications";
import { useProfile } from "@/lib/hooks/useProfile";
import { useAuth } from "@/components/AuthProvider";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { sendPushNotification } from "@/lib/push-api";
import {
  getPushTarget,
  savePushTarget,
  deletePushTarget,
  sendTestPushTarget,
} from "@/lib/push-target-api";
import { isSelfHostedMode } from "@/lib/data";
import { notify } from "@/lib/notify";
import { ANDROID_BATTERY_HINT_STORAGE_KEY } from "@/lib/utils/androidBatteryHint";
import React from "react";

vi.mock("@/lib/hooks/usePushNotifications");
vi.mock("@/lib/hooks/useProfile");
vi.mock("@/components/AuthProvider");
vi.mock("@/lib/hooks/useHaptic");
vi.mock("@/lib/push-api", () => ({
  sendPushNotification: vi.fn(),
}));
vi.mock("@/lib/push-target-api", () => ({
  getPushTarget: vi.fn(),
  savePushTarget: vi.fn(),
  deletePushTarget: vi.fn(),
  sendTestPushTarget: vi.fn(),
}));
vi.mock("@/lib/data", () => ({
  isSelfHostedMode: vi.fn(() => false),
}));
vi.mock("@/lib/notify", () => ({
  notify: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/components/ui/select", () => import("../nativeSelectMock"));

describe("NotificationSettings Component", () => {
  const mockUpdateSettings = { mutateAsync: vi.fn() };
  const mockUpdateProfile = { mutate: vi.fn() };
  const mockRequestPermission = vi.fn();
  const mockSubscribeToPush = vi.fn();
  const mockUnsubscribe = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockSubscribeToPush.mockResolvedValue({
      endpoint: "https://current-device.test",
    });

    (usePushNotifications as Mock).mockReturnValue({
      isSupported: true,
      permission: "granted",
      notificationsEnabled: true,
      subscription: { endpoint: "https://current-device.test" },
      isSyncing: false,
      requestPermission: mockRequestPermission,
      subscribeToPush: mockSubscribeToPush,
      unsubscribe: mockUnsubscribe,
    });

    (useProfile as Mock).mockReturnValue({
      profile: {
        timezone: "UTC",
        settings: {
          notifications: {
            morning_briefing: true,
            evening_plan: true,
            due_date_alerts: true,
            do_date_alerts: true,
            timer_alerts: true,
          },
        },
      },
      updateSettings: mockUpdateSettings,
      updateProfile: mockUpdateProfile,
    });

    (useAuth as Mock).mockReturnValue({ isGuestMode: false });
    (useHaptic as Mock).mockReturnValue({ trigger: vi.fn() });
    vi.mocked(isSelfHostedMode).mockReturnValue(false);
    vi.mocked(getPushTarget).mockResolvedValue(null);
    vi.mocked(sendPushNotification).mockResolvedValue({
      success: true,
      sentCount: 1,
      failedCount: 0,
      endpointMatched: true,
    });
  });

  it("TC-NS-01: should render all notification toggles and timezone picker", () => {
    render(<NotificationSettings />);

    expect(screen.getByText(/Push Notifications/i)).toBeInTheDocument();
    expect(screen.getByText(/Confirm your timezone/i)).toBeInTheDocument();
    expect(screen.getByText("Morning Briefing")).toBeInTheDocument();
    expect(screen.getByText("Evening Plan")).toBeInTheDocument();
  });

  it("TC-NS-02: should call updateSettings when a toggle is changed", () => {
    render(<NotificationSettings />);

    const briefingToggle = screen.getByLabelText(/Morning Briefing/i);
    fireEvent.click(briefingToggle);

    expect(mockUpdateSettings.mutateAsync).toHaveBeenCalled();
  });

  it("TC-NS-02b: the Habit Reminders toggle writes notifications.habit_reminders", () => {
    render(<NotificationSettings />);

    fireEvent.click(screen.getByLabelText("Habit Reminders"));

    expect(mockUpdateSettings.mutateAsync).toHaveBeenCalledWith({
      notifications: expect.objectContaining({ habit_reminders: false }),
    });
  });

  it("TC-NS-02c: Habit Reminders reads as on when the key is absent", () => {
    render(<NotificationSettings />);

    expect(screen.getByLabelText("Habit Reminders")).toBeChecked();
  });

  it("TC-NS-02d: the Event Reminders toggle writes notifications.event_reminders", () => {
    render(<NotificationSettings />);

    fireEvent.click(screen.getByLabelText("Event Reminders"));

    expect(mockUpdateSettings.mutateAsync).toHaveBeenCalledWith({
      notifications: expect.objectContaining({ event_reminders: false }),
    });
  });

  it("TC-NS-02e: Event Reminders reads as on when the key is absent", () => {
    render(<NotificationSettings />);

    expect(screen.getByLabelText("Event Reminders")).toBeChecked();
  });

  it("TC-NS-02f: the default lead time persists as notifications.event_reminder_minutes", () => {
    render(<NotificationSettings />);

    fireEvent.change(screen.getByLabelText("Default reminder lead time"), {
      target: { value: "30" },
    });

    expect(mockUpdateSettings.mutateAsync).toHaveBeenCalledWith({
      notifications: expect.objectContaining({ event_reminder_minutes: 30 }),
    });
  });

  it("TC-NS-02g: the default lead time is hidden while Event Reminders is off", () => {
    (useProfile as Mock).mockReturnValue({
      profile: {
        timezone: "UTC",
        settings: { notifications: { event_reminders: false } },
      },
      updateSettings: mockUpdateSettings,
      updateProfile: mockUpdateProfile,
    });
    render(<NotificationSettings />);

    expect(
      screen.queryByLabelText("Default reminder lead time"),
    ).not.toBeInTheDocument();
  });

  it("TC-NS-03: should send the test notification to the current subscription endpoint", async () => {
    render(<NotificationSettings />);

    const testBtn = screen.getByRole("button", {
      name: /Send Test Notification \(Server\)/i,
    });
    fireEvent.click(testBtn);

    await waitFor(
      () => {
        expect(sendPushNotification).toHaveBeenCalledWith({
          endpoint: "https://current-device.test",
          title: "Test Notification",
          body: "This is a server-sent test notification from Kagelin",
          data: { type: "test" },
        });
      },
      { timeout: 3000 },
    );
  });

  it("TC-NS-04: should show guest mode warning when permission is granted", () => {
    (useAuth as Mock).mockReturnValue({ isGuestMode: true });
    render(<NotificationSettings />);

    expect(
      screen.getByText(/Sign in to enable notifications/i),
    ).toBeInTheDocument();
  });

  it("TC-NS-05: should show not supported message when browser doesn't support push", () => {
    (usePushNotifications as Mock).mockReturnValue({
      isSupported: false,
      permission: "default",
    });
    render(<NotificationSettings />);

    expect(
      screen.getByText(/Notifications Not Supported/i),
    ).toBeInTheDocument();
  });

  describe("Android battery-optimization hint", () => {
    const androidChromeUA =
      "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36";
    const desktopChromeUA =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36";

    const setUserAgent = (ua: string) => {
      Object.defineProperty(window.navigator, "userAgent", {
        value: ua,
        configurable: true,
      });
    };

    // Mutable mock state so requestPermission() updates reflect across re-renders.
    let hookState: {
      isSupported: boolean;
      permission: "default" | "granted" | "denied";
      notificationsEnabled: boolean;
      subscription: null;
      isSyncing: boolean;
      requestPermission: typeof mockRequestPermission;
      subscribeToPush: typeof mockSubscribeToPush;
      unsubscribe: typeof mockUnsubscribe;
    };

    beforeEach(() => {
      localStorage.clear();
      hookState = {
        isSupported: true,
        permission: "default",
        notificationsEnabled: false,
        subscription: null,
        isSyncing: false,
        requestPermission: mockRequestPermission,
        subscribeToPush: mockSubscribeToPush,
        unsubscribe: mockUnsubscribe,
      };
      (usePushNotifications as Mock).mockImplementation(() => hookState);
    });

    afterEach(() => {
      setUserAgent(desktopChromeUA);
    });

    const enablePush = () => {
      const toggle = screen.getByLabelText("Push Notifications");
      fireEvent.click(toggle);
    };

    const mockGrantedSubscribe = (endpoint: string) => {
      mockRequestPermission.mockImplementation(async () => {
        hookState.permission = "granted";
        hookState.notificationsEnabled = true;
        return { permission: "granted", subscription: { endpoint } };
      });
    };

    it("TC-NS-06: renders the hint after a successful subscribe on Android Chrome", async () => {
      setUserAgent(androidChromeUA);
      mockGrantedSubscribe("https://android-device.test");

      render(<NotificationSettings />);
      enablePush();

      await waitFor(() => {
        expect(
          screen.getByText(/Notifications may arrive late on Android/i),
        ).toBeInTheDocument();
      });
    });

    it("TC-NS-07: does not render the hint after a successful subscribe on non-Android", async () => {
      setUserAgent(desktopChromeUA);
      mockGrantedSubscribe("https://desktop-device.test");

      render(<NotificationSettings />);
      enablePush();

      await waitFor(() => {
        expect(mockRequestPermission).toHaveBeenCalled();
      });
      expect(
        screen.queryByText(/Notifications may arrive late on Android/i),
      ).not.toBeInTheDocument();
    });

    it("TC-NS-08: does not render the hint once dismissed, but stays reachable via a persistent link", async () => {
      setUserAgent(androidChromeUA);
      mockGrantedSubscribe("https://android-device.test");

      render(<NotificationSettings />);
      enablePush();

      await waitFor(() => {
        expect(
          screen.getByText(/Notifications may arrive late on Android/i),
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByLabelText("Dismiss"));

      expect(
        screen.queryByText(/Notifications may arrive late on Android/i),
      ).not.toBeInTheDocument();
      expect(localStorage.getItem(ANDROID_BATTERY_HINT_STORAGE_KEY)).toBe(
        "true",
      );

      const reopenLink = screen.getByRole("button", {
        name: /Notifications arriving late on Android\?/i,
      });
      fireEvent.click(reopenLink);

      expect(
        screen.getByText(/Notifications may arrive late on Android/i),
      ).toBeInTheDocument();
    });

    it("TC-NS-09: offers the persistent link on mount for a returning Android Chrome user who enabled push before this feature shipped", () => {
      setUserAgent(androidChromeUA);
      hookState.permission = "granted";
      hookState.notificationsEnabled = true;

      render(<NotificationSettings />);

      expect(
        screen.getByRole("button", {
          name: /Notifications arriving late on Android\?/i,
        }),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/Notifications may arrive late on Android/i),
      ).not.toBeInTheDocument();
    });
  });

  describe("Self-Hosted Push Target", () => {
    const originalIsSecureContext = Object.getOwnPropertyDescriptor(
      window,
      "isSecureContext",
    );

    const setSecureContext = (value: boolean) => {
      Object.defineProperty(window, "isSecureContext", {
        value,
        configurable: true,
      });
    };

    afterEach(() => {
      if (originalIsSecureContext) {
        Object.defineProperty(
          window,
          "isSecureContext",
          originalIsSecureContext,
        );
      } else {
        setSecureContext(true);
      }
    });

    it("TC-NS-10: hides Push Target card in Cloud mode and Guest mode", () => {
      vi.mocked(isSelfHostedMode).mockReturnValue(false);
      const { unmount } = render(<NotificationSettings />);
      expect(
        screen.queryByText(/Push Target \(ntfy \/ Webhook\)/i),
      ).not.toBeInTheDocument();
      unmount();

      vi.mocked(isSelfHostedMode).mockReturnValue(true);
      (useAuth as Mock).mockReturnValue({ isGuestMode: true });
      render(<NotificationSettings />);
      expect(
        screen.queryByText(/Push Target \(ntfy \/ Webhook\)/i),
      ).not.toBeInTheDocument();
    });

    it("TC-NS-11: renders Push Target card in Self-Hosted mode", async () => {
      vi.mocked(isSelfHostedMode).mockReturnValue(true);
      setSecureContext(true);
      render(<NotificationSettings />);

      expect(
        await screen.findByText(/Push Target \(ntfy \/ Webhook\)/i),
      ).toBeInTheDocument();
    });

    it("TC-NS-12: on plain HTTP LAN in Self-Hosted mode, keeps Push Target, Timezone, and Schedules accessible alongside the HTTPS notice", async () => {
      vi.mocked(isSelfHostedMode).mockReturnValue(true);
      setSecureContext(false);
      (usePushNotifications as Mock).mockReturnValue({
        isSupported: false,
        permission: "default",
        notificationsEnabled: false,
        isSyncing: false,
        requestPermission: mockRequestPermission,
        subscribeToPush: mockSubscribeToPush,
        unsubscribe: mockUnsubscribe,
      });

      render(<NotificationSettings />);

      expect(
        screen.getByText(/HTTPS required for Web Push/i),
      ).toBeInTheDocument();
      expect(
        await screen.findByText(/Push Target \(ntfy \/ Webhook\)/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/Confirm your timezone/i)).toBeInTheDocument();
      expect(screen.getByText("Morning Briefing")).toBeInTheDocument();
    });

    it("TC-NS-13: in unsupported browser in Self-Hosted mode, keeps Push Target, Timezone, and Schedules accessible alongside the unsupported notice", async () => {
      vi.mocked(isSelfHostedMode).mockReturnValue(true);
      setSecureContext(true);
      (usePushNotifications as Mock).mockReturnValue({
        isSupported: false,
        permission: "default",
        notificationsEnabled: false,
        isSyncing: false,
        requestPermission: mockRequestPermission,
        subscribeToPush: mockSubscribeToPush,
        unsubscribe: mockUnsubscribe,
      });

      render(<NotificationSettings />);

      expect(
        screen.getByText(/Notifications Not Supported/i),
      ).toBeInTheDocument();
      expect(
        await screen.findByText(/Push Target \(ntfy \/ Webhook\)/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/Confirm your timezone/i)).toBeInTheDocument();
      expect(screen.getByText("Morning Briefing")).toBeInTheDocument();
    });

    it("TC-NS-14: saves target, preserves saved token when omitted on update, and clears token when Clear is clicked", async () => {
      vi.mocked(isSelfHostedMode).mockReturnValue(true);
      setSecureContext(true);
      vi.mocked(getPushTarget).mockResolvedValueOnce(null);
      vi.mocked(savePushTarget)
        .mockResolvedValueOnce({
          id: "pt-1",
          enabled: true,
          kind: "ntfy",
          url: "https://ntfy.sh/kagelin-test",
          hasAuthToken: true,
          lastError: null,
          lastErrorAt: null,
          createdAt: "2026-12-14T00:00:00.000Z",
          updatedAt: "2026-12-14T00:00:00.000Z",
        })
        .mockResolvedValueOnce({
          id: "pt-1",
          enabled: true,
          kind: "webhook",
          url: "https://hooks.example.com/kagelin",
          hasAuthToken: true,
          lastError: null,
          lastErrorAt: null,
          createdAt: "2026-12-14T00:00:00.000Z",
          updatedAt: "2026-12-14T00:01:00.000Z",
        })
        .mockResolvedValueOnce({
          id: "pt-1",
          enabled: true,
          kind: "webhook",
          url: "https://hooks.example.com/kagelin",
          hasAuthToken: false,
          lastError: null,
          lastErrorAt: null,
          createdAt: "2026-12-14T00:00:00.000Z",
          updatedAt: "2026-12-14T00:02:00.000Z",
        });

      render(<NotificationSettings />);

      const urlInput = await screen.findByLabelText("Endpoint URL");
      await waitFor(() => expect(urlInput).not.toBeDisabled());

      fireEvent.change(urlInput, {
        target: { value: "https://ntfy.sh/kagelin-test" },
      });
      fireEvent.change(screen.getByLabelText("Access Token (optional)"), {
        target: { value: "tk_secret123" },
      });
      fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

      await waitFor(() => {
        expect(savePushTarget).toHaveBeenCalledWith({
          enabled: true,
          kind: "ntfy",
          url: "https://ntfy.sh/kagelin-test",
          authToken: "tk_secret123",
        });
      });

      expect(await screen.findByText("Token saved")).toBeInTheDocument();

      // Switch to Webhook and change URL without re-typing token -> preserves token
      const webhookTab = screen.getByRole("tab", { name: /^Webhook$/i });
      fireEvent.mouseDown(webhookTab);
      fireEvent.click(webhookTab);
      fireEvent.change(screen.getByLabelText("Endpoint URL"), {
        target: { value: "https://hooks.example.com/kagelin" },
      });
      fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

      await waitFor(() => {
        expect(savePushTarget).toHaveBeenNthCalledWith(2, {
          enabled: true,
          kind: "webhook",
          url: "https://hooks.example.com/kagelin",
        });
      });

      // Click Clear and Save -> sends clearAuthToken: true
      fireEvent.click(screen.getByRole("button", { name: /Clear/i }));
      expect(screen.queryByText("Token saved")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

      await waitFor(() => {
        expect(savePushTarget).toHaveBeenNthCalledWith(3, {
          enabled: true,
          kind: "webhook",
          url: "https://hooks.example.com/kagelin",
          clearAuthToken: true,
        });
      });
    });

    it("TC-NS-15: removes a saved Push target and clears the form", async () => {
      vi.mocked(isSelfHostedMode).mockReturnValue(true);
      setSecureContext(true);
      vi.mocked(getPushTarget).mockResolvedValueOnce({
        id: "pt-1",
        enabled: true,
        kind: "ntfy",
        url: "https://ntfy.sh/kagelin-test",
        hasAuthToken: false,
        lastError: null,
        lastErrorAt: null,
        createdAt: "2026-12-14T00:00:00.000Z",
        updatedAt: "2026-12-14T00:00:00.000Z",
      });
      vi.mocked(deletePushTarget).mockResolvedValueOnce(undefined);

      render(<NotificationSettings />);

      const removeBtn = await screen.findByRole("button", { name: /Remove/i });
      fireEvent.click(removeBtn);

      await waitFor(() => {
        expect(deletePushTarget).toHaveBeenCalledTimes(1);
      });
      expect(notify.success).toHaveBeenCalledWith("Push target removed");
      expect(screen.getByLabelText("Endpoint URL")).toHaveValue("");
    });

    it("TC-NS-16: displays lastError from saved target and surfaces KAGELIN_PUSH_ALLOW_PRIVATE_IPS=true hint on SSRF block", async () => {
      vi.mocked(isSelfHostedMode).mockReturnValue(true);
      setSecureContext(true);
      vi.mocked(getPushTarget).mockResolvedValueOnce({
        id: "pt-1",
        enabled: true,
        kind: "ntfy",
        url: "https://ntfy.sh/kagelin-test",
        hasAuthToken: false,
        lastError: "HTTP 403 Forbidden",
        lastErrorAt: "2026-12-14T05:00:00.000Z",
        createdAt: "2026-12-14T00:00:00.000Z",
        updatedAt: "2026-12-14T05:00:00.000Z",
      });
      vi.mocked(savePushTarget).mockRejectedValueOnce(
        new Error(
          "Private IP addresses are blocked. Set KAGELIN_PUSH_ALLOW_PRIVATE_IPS=true to allow LAN targets.",
        ),
      );

      render(<NotificationSettings />);

      expect(await screen.findByText("HTTP 403 Forbidden")).toBeInTheDocument();

      fireEvent.change(screen.getByLabelText("Endpoint URL"), {
        target: { value: "http://192.168.1.50:8080/kagelin" },
      });
      fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

      expect(
        await screen.findByText(/KAGELIN_PUSH_ALLOW_PRIVATE_IPS=true/i),
      ).toBeInTheDocument();
      expect(notify.error).toHaveBeenCalledWith(
        expect.stringContaining("KAGELIN_PUSH_ALLOW_PRIVATE_IPS=true"),
      );
    });

    it("TC-NS-17: sends test notification with success and error feedback and clears stale lastError on success", async () => {
      vi.mocked(isSelfHostedMode).mockReturnValue(true);
      setSecureContext(true);
      vi.mocked(getPushTarget).mockResolvedValueOnce({
        id: "pt-1",
        enabled: true,
        kind: "ntfy",
        url: "https://ntfy.sh/kagelin-test",
        hasAuthToken: false,
        lastError: "Previous timeout",
        lastErrorAt: "2026-12-14T05:00:00.000Z",
        createdAt: "2026-12-14T00:00:00.000Z",
        updatedAt: "2026-12-14T05:00:00.000Z",
      });
      vi.mocked(sendTestPushTarget)
        .mockResolvedValueOnce({
          ok: false,
          statusCode: 502,
          error: "Bad Gateway",
        })
        .mockResolvedValueOnce({ ok: true, statusCode: 200 });

      render(<NotificationSettings />);

      expect(await screen.findByText("Previous timeout")).toBeInTheDocument();

      const testBtn = screen.getByRole("button", { name: /^Send test$/i });
      fireEvent.click(testBtn);

      expect(await screen.findByText("Bad Gateway")).toBeInTheDocument();
      expect(screen.getByText(/Last error:/i)).toBeInTheDocument();
      expect(notify.error).toHaveBeenCalledWith("Bad Gateway");

      fireEvent.click(testBtn);

      await waitFor(() => {
        expect(notify.success).toHaveBeenCalledWith(
          "Test notification sent to push target",
        );
      });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });
});
