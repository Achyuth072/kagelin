import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SettingsClient } from "@/components/settings/SettingsClient";
import { useUiStore } from "@/lib/store/uiStore";

let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
  useSearchParams: () => mockSearchParams,
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: "light", setTheme: vi.fn() }),
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "test@example.com" },
    isGuestMode: false,
    signOut: vi.fn(),
    signOutAllDevices: vi.fn(),
  }),
}));

vi.mock("@/components/bannerSlot", () => ({
  useActiveBanner: () => null,
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: () => true,
}));

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({ trigger: vi.fn() }),
}));

vi.mock("@/lib/hooks/useBackAnchor", () => ({
  useAnchoredBack: () => vi.fn(),
}));

vi.mock("@/lib/hooks/useGuestStoreActions", () => ({
  useClearGuestData: () => vi.fn(),
  useResetDemoData: () => vi.fn(),
}));

vi.mock("@/lib/hooks/useAccountData", () => ({
  useAccountData: () => ({ clearCloudData: vi.fn(), exportData: vi.fn() }),
}));

vi.mock("@/lib/hooks/useProfile", () => ({
  useProfile: () => ({ profile: null }),
}));

vi.mock("@/components/settings/NotificationSettings", () => ({
  NotificationSettings: () => <div>NotificationSettingsStub</div>,
}));
vi.mock("@/components/settings/PwaInstallRow", () => ({
  PwaInstallRow: () => <div>PwaInstallRowStub</div>,
}));
vi.mock("@/components/settings/ShortcutTipsRow", () => ({
  ShortcutTipsRow: () => <div>ShortcutTipsRowStub</div>,
}));
vi.mock("@/components/settings/DeleteUserDataDialog", () => ({
  DeleteUserDataDialog: () => null,
}));
vi.mock("@/components/settings/BackupSyncSettings", () => ({
  BackupSyncSettings: () => <div>BackupSyncSettingsStub</div>,
}));
vi.mock("@/components/settings/AccountSection", () => ({
  AccountSection: () => <div>AccountSectionStub</div>,
}));
vi.mock("@/components/settings/EncryptionSection", () => ({
  EncryptionSection: () => <div>EncryptionSectionStub</div>,
}));
vi.mock("@/components/settings/PrivacySection", () => ({
  PrivacySection: () => <div>PrivacySectionStub</div>,
}));
vi.mock("@/components/settings/DiagnosticExportSettings", () => ({
  DiagnosticExportSettings: () => <div>DiagnosticExportSettingsStub</div>,
}));
vi.mock("@/components/settings/SettingsContextRail", () => ({
  SettingsContextRail: () => <div data-testid="context-rail-stub" />,
}));
vi.mock("@/components/settings/AboutSheet", () => ({
  AboutSheet: () => null,
}));
vi.mock("@/components/ui/ChangelogPopup", () => ({
  ChangelogPopup: () => null,
}));
vi.mock("@/components/ui/collapsible-reveal", () => ({
  CollapsibleReveal: ({
    open,
    children,
  }: {
    open: boolean;
    children: React.ReactNode;
  }) => (open ? <div>{children}</div> : null),
}));
vi.mock("@/components/ui/loader-overlay", () => ({
  LoaderOverlay: () => null,
}));

function renderSettings() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <SettingsClient version="1.60.0" />
    </QueryClientProvider>,
  );
}

describe("SettingsClient Advanced tiering", () => {
  beforeEach(() => {
    mockSearchParams = new URLSearchParams();
    useUiStore.setState({
      density: "comfortable",
      showDailyBrief: true,
      todayLimit: 5,
    });
  });

  it("shows Advanced divider on Preferences and Account tabs", () => {
    renderSettings();

    const prefsTab = document.getElementById("settings-tab-preferences")!;
    fireEvent.click(prefsTab);
    expect(
      screen.getByRole("separator", { name: "Advanced" }),
    ).toBeInTheDocument();
    expect(screen.getByText("System, Privacy & PWA")).toBeInTheDocument();

    const accountTab = document.getElementById("settings-tab-account")!;
    fireEvent.click(accountTab);
    expect(
      screen.getByRole("separator", { name: "Advanced" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Security & Encryption")).toBeInTheDocument();
    expect(screen.getByText("Backup & Data Portability")).toBeInTheDocument();
    expect(screen.getByText("Danger Zone")).toBeInTheDocument();
  });

  it("does not render an inline settings search input", () => {
    renderSettings();
    expect(
      screen.queryByRole("searchbox", { name: "Search settings" }),
    ).not.toBeInTheDocument();
  });

  it("auto-expands and briefly highlights the section from ?section=", () => {
    vi.useFakeTimers();
    try {
      mockSearchParams = new URLSearchParams("tab=account&section=backup");
      renderSettings();

      const sectionEl = document.getElementById("settings-section-backup");
      expect(sectionEl).toBeInTheDocument();
      expect(sectionEl).toHaveAttribute("data-highlighted", "true");
      expect(screen.getByText("BackupSyncSettingsStub")).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(1900);
      });
      expect(sectionEl).not.toHaveAttribute("data-highlighted");
    } finally {
      vi.useRealTimers();
    }
  });

  it("omits dangling aria-controls on inactive desktop and mobile tabs", () => {
    renderSettings();

    expect(
      document.getElementById("settings-tabpanel-appearance"),
    ).toBeInTheDocument();

    for (const prefix of ["settings-tab", "settings-mobile-tab"]) {
      expect(document.getElementById(`${prefix}-appearance`)).toHaveAttribute(
        "aria-controls",
        "settings-tabpanel-appearance",
      );
      expect(
        document.getElementById(`${prefix}-preferences`),
      ).not.toHaveAttribute("aria-controls");
      expect(document.getElementById(`${prefix}-account`)).not.toHaveAttribute(
        "aria-controls",
      );
    }

    fireEvent.click(document.getElementById("settings-tab-account")!);

    expect(
      document.getElementById("settings-tabpanel-account"),
    ).toBeInTheDocument();
    for (const prefix of ["settings-tab", "settings-mobile-tab"]) {
      expect(document.getElementById(`${prefix}-account`)).toHaveAttribute(
        "aria-controls",
        "settings-tabpanel-account",
      );
      expect(
        document.getElementById(`${prefix}-appearance`),
      ).not.toHaveAttribute("aria-controls");
      expect(
        document.getElementById(`${prefix}-preferences`),
      ).not.toHaveAttribute("aria-controls");
    }
  });
});
