import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, it, expect, beforeEach, vi } from "vitest";
import React from "react";
import { TelemetryConsentPrompt } from "@/components/telemetry/TelemetryConsentPrompt";
import { PrivacySection } from "@/components/settings/PrivacySection";
import {
  TELEMETRY_CONSENT_KEY,
  TELEMETRY_DEVICE_ID_KEY,
  TELEMETRY_FIRST_ACTION_KEY,
  getTelemetryConsent,
  hasTakenFirstAction,
  markFirstAction,
  setTelemetryConsent,
  resetTelemetryConsent,
  resetTelemetryConsentCache,
} from "@/lib/telemetry/store";
import * as telemetryClient from "@/lib/telemetry/client";

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/lib/hooks/usePrefersReducedMotion", () => ({
  usePrefersReducedMotion: () => true,
}));

const mockUsePathname = vi.fn(() => "/");
const mockUseIsAnyModalOpen = vi.fn(() => false);

vi.mock("next/navigation", () => ({
  usePathname: () => mockUsePathname(),
}));

vi.mock("@/lib/hooks/useIsAnyModalOpen", () => ({
  useIsAnyModalOpen: () => mockUseIsAnyModalOpen(),
}));

describe("Telemetry Consent UI and Privacy Settings", () => {
  beforeEach(() => {
    localStorage.clear();
    resetTelemetryConsentCache();
    vi.clearAllMocks();
    mockUsePathname.mockReturnValue("/");
    mockUseIsAnyModalOpen.mockReturnValue(false);
    telemetryClient.clearTelemetryQueue();
  });

  describe("TelemetryConsentPrompt before a first first action", () => {
    const promptText = /Kagelin is open source & privacy-first/i;

    it("stays hidden on a fresh visit until the first first action", async () => {
      render(<TelemetryConsentPrompt />);
      expect(screen.queryByText(promptText)).not.toBeInTheDocument();

      act(() => {
        markFirstAction();
      });

      expect(await screen.findByText(promptText)).toBeInTheDocument();
    });

    it("stays shown after a reload once a first action was taken", async () => {
      markFirstAction();
      resetTelemetryConsentCache();
      render(<TelemetryConsentPrompt />);

      expect(await screen.findByText(promptText)).toBeInTheDocument();
    });

    it("shows when a first first action happens in another tab", async () => {
      render(<TelemetryConsentPrompt />);

      act(() => {
        localStorage.setItem(TELEMETRY_FIRST_ACTION_KEY, "true");
        window.dispatchEvent(
          new StorageEvent("storage", {
            key: TELEMETRY_FIRST_ACTION_KEY,
            newValue: "true",
          }),
        );
      });

      expect(await screen.findByText(promptText)).toBeInTheDocument();
    });

    it("does not ask again after a dismiss, even after more actions", () => {
      markFirstAction();
      setTelemetryConsent("denied");
      markFirstAction();
      render(<TelemetryConsentPrompt />);

      expect(screen.queryByText(promptText)).not.toBeInTheDocument();
    });
  });

  describe("TelemetryConsentPrompt", () => {
    beforeEach(() => {
      markFirstAction();
    });

    it("does not render prompt when on /focus page", async () => {
      mockUsePathname.mockReturnValue("/focus");
      render(<TelemetryConsentPrompt />);

      await waitFor(() => {
        expect(
          screen.queryByText(/Kagelin is open source & privacy-first/i),
        ).not.toBeInTheDocument();
      });
    });

    it("does not render prompt when any modal or sheet is open", async () => {
      mockUseIsAnyModalOpen.mockReturnValue(true);
      render(<TelemetryConsentPrompt />);

      await waitFor(() => {
        expect(
          screen.queryByText(/Kagelin is open source & privacy-first/i),
        ).not.toBeInTheDocument();
      });
    });

    it("stays centered on both mobile and desktop", async () => {
      render(<TelemetryConsentPrompt />);

      const prompt = await screen.findByTestId("telemetry-consent-prompt");
      expect(prompt.className).toContain("inset-x-0");
      expect(prompt.className).toContain("justify-center");
      expect(prompt.className).not.toContain("md:justify-end");
      expect(prompt.className).not.toContain("md:inset-x-auto");
      expect(prompt.className).not.toContain("md:right-6");
    });

    it("renders prompt when telemetry consent is unprompted after a first action", async () => {
      render(<TelemetryConsentPrompt />);

      await waitFor(() => {
        expect(
          screen.getByText(/Kagelin is open source & privacy-first/i),
        ).toBeInTheDocument();
      });

      expect(
        screen.getByRole("button", { name: /^enable$/i }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: /^no thanks$/i }),
      ).toBeInTheDocument();
    });

    it("does not render prompt when consent is already granted", async () => {
      setTelemetryConsent("granted");
      render(<TelemetryConsentPrompt />);

      await waitFor(() => {
        expect(
          screen.queryByText(/Kagelin is open source & privacy-first/i),
        ).not.toBeInTheDocument();
      });
    });

    it("does not render prompt when consent is already denied", async () => {
      setTelemetryConsent("denied");
      render(<TelemetryConsentPrompt />);

      await waitFor(() => {
        expect(
          screen.queryByText(/Kagelin is open source & privacy-first/i),
        ).not.toBeInTheDocument();
      });
    });

    it("grants consent, generates device id, and tracks app_opened on clicking Enable", async () => {
      render(<TelemetryConsentPrompt />);

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: /^enable$/i }),
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /^enable$/i }));

      await waitFor(() => {
        expect(getTelemetryConsent()).toBe("granted");
        expect(localStorage.getItem(TELEMETRY_CONSENT_KEY)).toBe("granted");
        expect(localStorage.getItem(TELEMETRY_DEVICE_ID_KEY)).toBeTruthy();
      });

      const queued = telemetryClient.getTelemetryQueue();
      expect(queued).toContainEqual(
        expect.objectContaining({
          name: "app_opened",
          properties: expect.objectContaining({
            display_mode: expect.stringMatching(/^(standalone|browser)$/),
            platform: expect.stringMatching(/^(ios|android|desktop)$/),
          }),
        }),
      );

      await waitFor(() => {
        expect(
          screen.queryByText(/Kagelin is open source & privacy-first/i),
        ).not.toBeInTheDocument();
      });
    });

    it("denies consent and closes prompt on clicking No thanks", async () => {
      render(<TelemetryConsentPrompt />);

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: /^no thanks$/i }),
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /^no thanks$/i }));

      await waitFor(() => {
        expect(getTelemetryConsent()).toBe("denied");
        expect(localStorage.getItem(TELEMETRY_CONSENT_KEY)).toBe("denied");
        expect(localStorage.getItem(TELEMETRY_DEVICE_ID_KEY)).toBeNull();
      });

      await waitFor(() => {
        expect(
          screen.queryByText(/Kagelin is open source & privacy-first/i),
        ).not.toBeInTheDocument();
      });
    });

    it("denies consent and closes prompt on clicking Dismiss (X) button", async () => {
      render(<TelemetryConsentPrompt />);

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: /^dismiss$/i }),
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /^dismiss$/i }));

      await waitFor(() => {
        expect(getTelemetryConsent()).toBe("denied");
        expect(localStorage.getItem(TELEMETRY_CONSENT_KEY)).toBe("denied");
      });
    });
  });

  describe("PrivacySection in Settings", () => {
    it("renders switch unchecked when consent is unprompted", async () => {
      render(<PrivacySection />);

      const toggle = screen.getByRole("switch", {
        name: /share anonymous telemetry/i,
      });
      expect(toggle).not.toBeChecked();
    });

    it("renders switch unchecked on the server, before consent has loaded from localStorage", () => {
      const html = renderToString(<PrivacySection />);
      expect(html).toContain('aria-checked="false"');
      expect(html).not.toContain('aria-checked="true"');
    });

    it("renders switch unchecked when consent is denied", async () => {
      setTelemetryConsent("denied");
      render(<PrivacySection />);

      const toggle = screen.getByRole("switch", {
        name: /share anonymous telemetry/i,
      });
      expect(toggle).not.toBeChecked();
    });

    it("renders switch checked when consent is granted", async () => {
      setTelemetryConsent("granted");
      render(<PrivacySection />);

      const toggle = screen.getByRole("switch", {
        name: /share anonymous telemetry/i,
      });
      expect(toggle).toBeChecked();
    });

    it("enables telemetry when switched from off to on", async () => {
      render(<PrivacySection />);

      const toggle = screen.getByRole("switch", {
        name: /share anonymous telemetry/i,
      });
      expect(toggle).not.toBeChecked();

      fireEvent.click(toggle);

      await waitFor(() => {
        expect(getTelemetryConsent()).toBe("granted");
        expect(localStorage.getItem(TELEMETRY_CONSENT_KEY)).toBe("granted");
        expect(localStorage.getItem(TELEMETRY_DEVICE_ID_KEY)).toBeTruthy();
      });

      const queued = telemetryClient.getTelemetryQueue();
      expect(queued).toContainEqual(
        expect.objectContaining({
          name: "app_opened",
          properties: expect.objectContaining({
            display_mode: expect.stringMatching(/^(standalone|browser)$/),
            platform: expect.stringMatching(/^(ios|android|desktop)$/),
          }),
        }),
      );
    });

    it("disables telemetry and immediately purges device ID when switched from on to off", async () => {
      setTelemetryConsent("granted");
      expect(localStorage.getItem(TELEMETRY_DEVICE_ID_KEY)).toBeTruthy();

      render(<PrivacySection />);

      const toggle = screen.getByRole("switch", {
        name: /share anonymous telemetry/i,
      });
      expect(toggle).toBeChecked();

      fireEvent.click(toggle);

      await waitFor(() => {
        expect(getTelemetryConsent()).toBe("denied");
        expect(localStorage.getItem(TELEMETRY_CONSENT_KEY)).toBe("denied");
        expect(localStorage.getItem(TELEMETRY_DEVICE_ID_KEY)).toBeNull();
      });
    });

    it("clears consent, device ID, and first-action state on resetTelemetryConsent", async () => {
      markFirstAction();
      setTelemetryConsent("granted");
      expect(localStorage.getItem(TELEMETRY_CONSENT_KEY)).toBe("granted");
      expect(localStorage.getItem(TELEMETRY_DEVICE_ID_KEY)).toBeTruthy();
      expect(localStorage.getItem(TELEMETRY_FIRST_ACTION_KEY)).toBe("true");

      render(<TelemetryConsentPrompt />);
      expect(
        screen.queryByText(/Kagelin is open source & privacy-first/i),
      ).not.toBeInTheDocument();

      act(() => {
        resetTelemetryConsent();
      });

      expect(getTelemetryConsent()).toBe("unprompted");
      expect(hasTakenFirstAction()).toBe(false);
      expect(localStorage.getItem(TELEMETRY_CONSENT_KEY)).toBeNull();
      expect(localStorage.getItem(TELEMETRY_DEVICE_ID_KEY)).toBeNull();
      expect(localStorage.getItem(TELEMETRY_FIRST_ACTION_KEY)).toBeNull();
      // Remains hidden until the next user takes their first action.
      expect(
        screen.queryByText(/Kagelin is open source & privacy-first/i),
      ).not.toBeInTheDocument();
    });
  });
});
