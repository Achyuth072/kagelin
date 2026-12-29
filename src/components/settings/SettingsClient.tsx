"use client";

import { useEffect, useRef, useState, useId } from "react";
import { useTheme } from "next-themes";
import { useTimeFormat } from "@/lib/hooks/useTimeFormat";
import { useAuth } from "@/components/AuthProvider";
import type { VaultPurgeMode } from "@/lib/crypto/purge";
import { useActiveBanner } from "@/components/bannerSlot";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LoaderOverlay } from "@/components/ui/loader-overlay";
import {
  ArrowLeft,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  HardDrive,
  Info,
  KeyRound,
  LogOut,
  Palette,
  PanelTop,
  RotateCcw,
  Shield,
  Sliders,
  Target,
  Trash2,
  User,
  UserCheck,
  Vibrate,
  Bell,
  Sun,
  Moon,
  Monitor,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { notify } from "@/lib/notify";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import {
  useUiStore,
  type GoalsState,
  type MobileSwipeLeftAction,
} from "@/lib/store/uiStore";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Input } from "@/components/ui/input";
import { NumberField } from "@/components/ui/number-field";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { useAnchoredBack } from "@/lib/hooks/useBackAnchor";
import { useQueryClient } from "@tanstack/react-query";
import {
  useClearGuestData,
  useResetDemoData,
} from "@/lib/hooks/useGuestStoreActions";
import { NotificationSettings } from "@/components/settings/NotificationSettings";
import { PwaInstallRow } from "@/components/settings/PwaInstallRow";
import { ShortcutTipsRow } from "@/components/settings/ShortcutTipsRow";
import { ToggleRow } from "@/components/settings/ToggleRow";
import { DeleteUserDataDialog } from "@/components/settings/DeleteUserDataDialog";
import { BackupSyncSettings } from "@/components/settings/BackupSyncSettings";
import { AccountSection } from "@/components/settings/AccountSection";
import { EncryptionSection } from "@/components/settings/EncryptionSection";
import { PrivacySection } from "@/components/settings/PrivacySection";
import { DiagnosticExportSettings } from "@/components/settings/DiagnosticExportSettings";
import { useAccountData } from "@/lib/hooks/useAccountData";
import { useProfile } from "@/lib/hooks/useProfile";
import { ChangelogPopup } from "@/components/ui/ChangelogPopup";
import { AboutSheet } from "@/components/settings/AboutSheet";
import { PreviewBadge } from "@/components/ui/PreviewBadge";
import { SettingsContextRail } from "@/components/settings/SettingsContextRail";
import { CollapsibleReveal } from "@/components/ui/collapsible-reveal";
import * as m from "motion/react-m";
import { SEIJAKU_SPRING_FAST } from "@/lib/motion";

const SignOutConfirmation = dynamic(
  () =>
    import("@/components/auth/SignOutConfirmation").then(
      (mod) => mod.SignOutConfirmation,
    ),
  { ssr: false },
);

import {
  SETTINGS_SECTION_TO_TAB,
  type CollapsibleSettingsSectionId,
  type SettingsSectionId,
  type SettingsTab,
} from "@/lib/settings/sections";

interface NavTabItem {
  value: SettingsTab;
  label: string;
  description: string;
  icon: LucideIcon;
}

const navSectionTabs: NavTabItem[] = [
  {
    value: "appearance",
    label: "Appearance",
    description: "Theme & visual styling",
    icon: Palette,
  },
  {
    value: "preferences",
    label: "Preferences",
    description: "Habits, goals & alerts",
    icon: Sliders,
  },
  {
    value: "account",
    label: "Account",
    description: "Profile, security & data",
    icon: UserCheck,
  },
];

const themeOptions = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

const PREFERENCE_SECTION_KEYS = [
  "interface",
  "notifications",
  "goals",
  "system",
] as const;

const ACCOUNT_SECTION_KEYS = [
  "profile",
  "security",
  "backup",
  "danger",
] as const;

const TIME_FORMAT_OPTIONS = ["12h", "24h", "system"] as const;
const DENSITY_OPTIONS = ["comfortable", "compact"] as const;

function AdvancedTierDivider({ label = "Advanced" }: { label?: string }) {
  return (
    <div
      className="flex items-center gap-3 pt-2"
      role="separator"
      aria-label={label}
    >
      <span className="type-micro font-mono uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <div className="h-px flex-1 bg-border/80" />
    </div>
  );
}

const SECTION_MAX_WIDTH = "max-w-4xl";

function getNextRovingIndex(
  key: string,
  currentIndex: number,
  total: number,
  allowHomeEnd = false,
): number {
  if (key === "ArrowDown" || key === "ArrowRight") {
    return (currentIndex + 1) % total;
  }
  if (key === "ArrowUp" || key === "ArrowLeft") {
    return (currentIndex - 1 + total) % total;
  }
  if (allowHomeEnd && key === "Home") {
    return 0;
  }
  if (allowHomeEnd && key === "End") {
    return total - 1;
  }
  return -1;
}

function CollapsibleSection({
  id,
  title,
  icon: Icon,
  summary,
  isOpen,
  onToggle,
  children,
  isDanger = false,
  highlighted = false,
}: {
  id?: SettingsSectionId;
  title: string;
  icon: LucideIcon;
  summary: string;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  isDanger?: boolean;
  highlighted?: boolean;
}) {
  const sectionId = useId();
  const headerId = `accordion-header-${sectionId}`;
  const panelId = `accordion-panel-${sectionId}`;
  const density = useUiStore((state) => state.density);

  return (
    <div
      id={id ? `settings-section-${id}` : undefined}
      data-highlighted={highlighted ? "true" : undefined}
      className={cn(
        "rounded-lg border transition-[border-color,box-shadow] duration-300 motion-reduce:transition-none overflow-hidden scroll-mt-4",
        isOpen
          ? "bg-card border-border shadow-xs"
          : "bg-card border-border/70 hover:border-border",
        isDanger &&
          (isOpen
            ? "border-destructive/50"
            : "border-destructive/40 hover:border-destructive/60"),
        highlighted &&
          (isDanger
            ? "ring-1 ring-inset ring-destructive border-destructive"
            : "ring-1 ring-inset ring-brand-text border-brand-text"),
      )}
    >
      <h3 className="m-0 p-0 text-sm font-medium">
        <button
          type="button"
          id={headerId}
          onClick={onToggle}
          aria-expanded={isOpen}
          aria-controls={panelId}
          className={cn(
            "w-full flex items-center justify-between min-h-[44px] md:min-h-[40px] text-left select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            density === "compact"
              ? "p-2.5 md:py-2 md:px-3"
              : "p-3.5 md:py-2.5 md:px-3.5",
          )}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={cn(
                "p-1.5 rounded-md shrink-0",
                isDanger
                  ? "bg-secondary/40 text-destructive"
                  : "bg-secondary/50 text-muted-foreground",
              )}
              aria-hidden="true"
            >
              <Icon className="h-4 w-4" strokeWidth={2.25} />
            </div>
            <div className="min-w-0">
              <span
                className={cn(
                  "text-sm font-medium leading-tight truncate block",
                  isDanger &&
                    "text-destructive font-semibold uppercase tracking-wider type-ui",
                )}
              >
                {title}
              </span>
              <p className="text-xs text-muted-foreground truncate mt-0.5">
                {summary}
              </p>
            </div>
          </div>

          <ChevronDown
            className={cn(
              "h-4 w-4 shrink-0 ml-3 text-muted-foreground transition-transform transition-seijaku",
              isOpen && "rotate-180",
            )}
            aria-hidden="true"
            strokeWidth={2.25}
          />
        </button>
      </h3>

      <CollapsibleReveal
        open={isOpen}
        id={panelId}
        role="region"
        aria-labelledby={headerId}
      >
        <div
          className={cn(
            "pt-2 border-t border-border",
            density === "compact" ? "p-3 md:p-3.5" : "p-3.5 md:p-4",
          )}
        >
          {children}
        </div>
      </CollapsibleReveal>
    </div>
  );
}

function AccountInfoRow({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  const density = useUiStore((state) => state.density);

  return (
    <div
      className={cn(
        "flex items-center min-h-[44px] md:min-h-[38px] rounded-lg border border-border bg-background",
        density === "compact"
          ? "p-2.5 md:py-2 md:px-3"
          : "p-3 md:py-2.5 md:px-3",
      )}
    >
      <div className="flex items-center gap-3">
        <div className="p-1.5 rounded-full bg-secondary/50">
          <Icon className="h-4 w-4 text-muted-foreground" strokeWidth={2.25} />
        </div>
        <div>
          <p className="text-sm font-medium">{label}</p>
          <p className="text-xs text-muted-foreground">{value}</p>
        </div>
      </div>
    </div>
  );
}

interface GoalFieldProps {
  label: string;
  value: GoalsState[keyof GoalsState];
  unit?: string;
  onCommit: (value: number | null) => void;
}

function GoalField({ label, value, unit, onCommit }: GoalFieldProps) {
  const inputId = useId();
  const descId = `desc-${inputId}`;
  const [text, setText] = useState(value != null ? String(value) : "");
  const [prevValue, setPrevValue] = useState(value);

  if (value !== prevValue) {
    setPrevValue(value);
    setText(value != null ? String(value) : "");
  }

  const commit = () => {
    const trimmed = text.trim();
    if (trimmed === "") {
      onCommit(null);
      return;
    }
    const parsed = Number(trimmed);
    onCommit(Number.isFinite(parsed) && parsed >= 0 ? parsed : null);
  };

  return (
    <div className="flex items-center justify-between gap-4 min-h-[44px] md:min-h-[36px] py-1">
      <label htmlFor={inputId} className="text-sm text-foreground">
        {label}
      </label>
      <div className="flex items-center gap-1.5">
        <Input
          id={inputId}
          aria-describedby={unit ? descId : undefined}
          type="number"
          min={0}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              commit();
              (e.target as HTMLInputElement).blur();
            }
          }}
          placeholder="Off"
          className="w-24 h-9 md:h-8 text-right font-mono tabular-nums text-base md:text-sm"
        />
        {unit && (
          <span id={descId} className="sr-only">
            {unit}
          </span>
        )}
      </div>
    </div>
  );
}

interface SettingsClientProps {
  version: string;
}

export function SettingsClient({ version }: SettingsClientProps) {
  const { theme, setTheme } = useTheme();
  const hapticsEnabled = useUiStore((state) => state.hapticsEnabled);
  const setHapticsEnabled = useUiStore((state) => state.setHapticsEnabled);
  const timeFormat = useUiStore((state) => state.timeFormat);
  const { formatTime } = useTimeFormat();
  const setTimeFormat = useUiStore((state) => state.setTimeFormat);
  const density = useUiStore((state) => state.density);
  const setDensity = useUiStore((state) => state.setDensity);
  const mobileSwipeLeftAction = useUiStore(
    (state) => state.mobileSwipeLeftAction,
  );
  const setMobileSwipeLeftAction = useUiStore(
    (state) => state.setMobileSwipeLeftAction,
  );
  const showDailyBrief = useUiStore((state) => state.showDailyBrief);
  const setShowDailyBrief = useUiStore((state) => state.setShowDailyBrief);
  const todayLimit = useUiStore((state) => state.todayLimit);
  const setTodayLimit = useUiStore((state) => state.setTodayLimit);
  const dailyCapacityHours = useUiStore((state) => state.dailyCapacityHours);
  const setDailyCapacityHours = useUiStore(
    (state) => state.setDailyCapacityHours,
  );
  const goals = useUiStore((state) => state.goals);
  const setGoals = useUiStore((state) => state.setGoals);
  const { user, signOut, signOutAllDevices, isGuestMode } = useAuth();
  const hasTopBanner = useActiveBanner() !== null;
  const router = useRouter();
  const anchoredBack = useAnchoredBack();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const clearGuestData = useClearGuestData();
  const resetDemoData = useResetDemoData();
  const { trigger } = useHaptic();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const mainRef = useRef<HTMLElement>(null);

  const [isSigningOut, setIsSigningOut] = useState(false);
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [showSignOutAllConfirm, setShowSignOutAllConfirm] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isChangelogOpen, setIsChangelogOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);

  const rawSectionParam = searchParams.get("section");
  const targetSection: CollapsibleSettingsSectionId | null =
    rawSectionParam && rawSectionParam in SETTINGS_SECTION_TO_TAB
      ? (rawSectionParam as CollapsibleSettingsSectionId)
      : null;
  const highlightNonce = searchParams.get("hl");

  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    if (targetSection) return SETTINGS_SECTION_TO_TAB[targetSection];
    const tab = searchParams.get("tab");
    if (tab === "goals" || tab === "preferences") return "preferences";
    if (tab === "account") return "account";
    return "appearance";
  });

  const [highlightedSection, setHighlightedSection] =
    useState<SettingsSectionId | null>(targetSection);

  const { clearCloudData } = useAccountData();
  const { profile } = useProfile({ enabled: activeTab === "account" });

  // Accordion state
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(
    () => ({
      interface: true,
      notifications: false,
      goals: false,
      system: false,
      profile: true,
      security: false,
      backup: false,
      danger: false,
      ...(targetSection ? { [targetSection]: true } : {}),
    }),
  );

  useEffect(() => {
    if (!targetSection) return;
    setActiveTab(SETTINGS_SECTION_TO_TAB[targetSection]);
    setOpenSections((prev) =>
      prev[targetSection] ? prev : { ...prev, [targetSection]: true },
    );
    setHighlightedSection(targetSection);
  }, [targetSection, highlightNonce]);

  useEffect(() => {
    if (!highlightedSection) return;
    const scrollTimer = window.setTimeout(() => {
      const el = document.getElementById(
        `settings-section-${highlightedSection}`,
      );
      if (!el) return;
      const reducedMotion = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      el.scrollIntoView?.({
        block: "nearest",
        behavior: reducedMotion ? "auto" : "smooth",
      });
    }, 60);
    const clearTimer = window.setTimeout(() => {
      setHighlightedSection((prev) =>
        prev === highlightedSection ? null : prev,
      );
    }, 1800);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightedSection]);

  if (!user) {
    return <LoaderOverlay message="Signing out..." />;
  }

  const handleTabChange = (v: SettingsTab) => {
    trigger("toggle");
    setActiveTab(v);
    mainRef.current?.scrollTo(0, 0);
  };

  const toggleSection = (id: string) => {
    trigger("toggle");
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const activeKeys =
    activeTab === "preferences"
      ? PREFERENCE_SECTION_KEYS
      : ACCOUNT_SECTION_KEYS;

  const isAllExpanded = activeKeys.every((k) => openSections[k]);

  const toggleAll = () => {
    trigger("thud");
    const nextState = !isAllExpanded;
    setOpenSections((prev) => {
      const updated = { ...prev };
      for (const k of activeKeys) {
        updated[k] = nextState;
      }
      return updated;
    });
  };

  const handleSignOut = async (
    allDevices: boolean,
    options?: { vaultPurgeMode?: VaultPurgeMode },
  ) => {
    setShowSignOutConfirm(false);
    setShowSignOutAllConfirm(false);
    setIsSigningOut(true);
    try {
      if (allDevices) {
        const { error } = await signOutAllDevices(options);
        if (error) {
          setIsSigningOut(false);
          notify.error("Couldn't sign out of all devices", {
            description: error.message,
          });
          return;
        }
      } else {
        await signOut(options);
      }
      router.push("/login");
    } catch {
      setIsSigningOut(false);
      notify.error("Couldn't sign out");
    }
  };

  // Clearing cloud or guest structured data leaves local OPFS Vault notes untouched;
  // local Vault files are managed under Settings → Backup & Sync.
  const handleClearData = async () => {
    if (!isGuestMode) {
      await clearCloudData();
      await queryClient.invalidateQueries();
      return;
    }
    clearGuestData();
  };

  const activeGoalsCount = [
    goals.dailyFocusHours,
    goals.weeklyFocusHours,
    goals.dailyTasksCompleted,
    goals.weeklyTasksCompleted,
  ].filter((g) => g != null).length;

  const handleNavKeyDown = (e: React.KeyboardEvent, currentIndex: number) => {
    const targetIndex = getNextRovingIndex(
      e.key,
      currentIndex,
      navSectionTabs.length,
      true,
    );
    if (targetIndex >= 0) {
      e.preventDefault();
      handleTabChange(navSectionTabs[targetIndex].value);
      document
        .getElementById(`settings-tab-${navSectionTabs[targetIndex].value}`)
        ?.focus();
    }
  };

  const handleThemeKeyDown = (e: React.KeyboardEvent, currentIndex: number) => {
    const targetIndex = getNextRovingIndex(
      e.key,
      currentIndex,
      themeOptions.length,
    );
    if (targetIndex >= 0) {
      e.preventDefault();
      trigger("toggle");
      setTheme(themeOptions[targetIndex].value);
      document
        .getElementById(`theme-option-${themeOptions[targetIndex].value}`)
        ?.focus();
    }
  };

  const handleTimeFormatKeyDown = (
    e: React.KeyboardEvent,
    currentIndex: number,
  ) => {
    const targetIndex = getNextRovingIndex(
      e.key,
      currentIndex,
      TIME_FORMAT_OPTIONS.length,
    );
    if (targetIndex >= 0) {
      e.preventDefault();
      trigger("toggle");
      setTimeFormat(TIME_FORMAT_OPTIONS[targetIndex]);
      document
        .getElementById(
          `time-format-option-${TIME_FORMAT_OPTIONS[targetIndex]}`,
        )
        ?.focus();
    }
  };

  const handleDensityKeyDown = (
    e: React.KeyboardEvent,
    currentIndex: number,
  ) => {
    const targetIndex = getNextRovingIndex(
      e.key,
      currentIndex,
      DENSITY_OPTIONS.length,
    );
    if (targetIndex >= 0) {
      e.preventDefault();
      trigger("toggle");
      setDensity(DENSITY_OPTIONS[targetIndex]);
      document
        .getElementById(`density-option-${DENSITY_OPTIONS[targetIndex]}`)
        ?.focus();
    }
  };

  const swipeLeftOptions: { value: MobileSwipeLeftAction; label: string }[] = [
    { value: "delete", label: "Delete" },
    { value: "focus", label: "Focus" },
    { value: "defer_tomorrow", label: "Tomorrow" },
    {
      value: "defer_evening",
      label: `Evening (${formatTime(new Date(2024, 0, 1, 18, 0))})`,
    },
  ];

  const handleSwipeLeftKeyDown = (
    e: React.KeyboardEvent,
    currentIndex: number,
  ) => {
    const targetIndex = getNextRovingIndex(
      e.key,
      currentIndex,
      swipeLeftOptions.length,
    );
    if (targetIndex >= 0) {
      e.preventDefault();
      trigger("toggle");
      setMobileSwipeLeftAction(swipeLeftOptions[targetIndex].value);
      document
        .getElementById(
          `swipe-left-option-${swipeLeftOptions[targetIndex].value}`,
        )
        ?.focus();
    }
  };

  const renderNavTabs = () => (
    <nav
      className="flex flex-col gap-1.5 w-full"
      aria-label="Settings navigation"
    >
      <div
        role="tablist"
        aria-orientation="vertical"
        aria-label="Settings navigation"
        className="flex flex-col gap-1.5 w-full"
      >
        {navSectionTabs.map((tab, idx) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.value;
          return (
            <button
              key={tab.value}
              id={`settings-tab-${tab.value}`}
              role="tab"
              aria-selected={isActive}
              aria-controls={
                isActive ? `settings-tabpanel-${tab.value}` : undefined
              }
              tabIndex={isActive ? 0 : -1}
              onKeyDown={(e) => handleNavKeyDown(e, idx)}
              type="button"
              onClick={() => handleTabChange(tab.value)}
              className={cn(
                "flex items-center gap-3 p-2.5 rounded-lg border text-left transition-seijaku-fast relative min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isActive
                  ? "bg-card border-border/80 text-foreground font-medium shadow-xs"
                  : "border-transparent text-muted-foreground hover:text-foreground hover:bg-secondary/30 hover:border-border/40",
              )}
            >
              <div
                className={cn(
                  "p-1.5 rounded-md shrink-0 transition-colors border",
                  isActive
                    ? "bg-secondary/80 text-brand-text border-border/50"
                    : "bg-secondary/30 text-muted-foreground border-transparent",
                )}
                aria-hidden="true"
              >
                <Icon className="h-4 w-4" strokeWidth={2.25} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium leading-none">{tab.label}</p>
                <p className="text-xs text-muted-foreground mt-1 truncate">
                  {tab.description}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </nav>
  );

  const sectionOpen = (id: SettingsSectionId) => !!openSections[id];

  const renderAppearanceContent = () => (
    <section
      className={cn(
        "animate-in fade-in-50 duration-150 space-y-4",
        SECTION_MAX_WIDTH,
      )}
    >
      <div>
        <h2 className="type-h3">Appearance</h2>
        <p className="type-ui text-muted-foreground mt-0.5">
          Customize interface theme and layout density
        </p>
      </div>
      <div
        className="grid grid-cols-3 gap-3 pt-1"
        role="radiogroup"
        aria-label="Theme mode"
      >
        {themeOptions.map((option, idx) => {
          const Icon = option.icon;
          const isActive = theme === option.value;
          return (
            <button
              key={option.value}
              id={`theme-option-${option.value}`}
              type="button"
              role="radio"
              aria-checked={isActive}
              tabIndex={isActive ? 0 : -1}
              onKeyDown={(e) => handleThemeKeyDown(e, idx)}
              onClick={() => {
                trigger("toggle");
                setTheme(option.value);
              }}
              className={cn(
                "flex flex-col items-center gap-2 p-3 md:py-2.5 md:px-3 rounded-lg border-2 transition-seijaku-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-h-[44px] md:min-h-0",
                isActive
                  ? "border-brand bg-secondary/40"
                  : "border-border hover:border-border-strong bg-card",
              )}
            >
              <Icon
                className="h-4 w-4 md:h-4.5 md:w-4.5 text-muted-foreground"
                strokeWidth={2.25}
                aria-hidden="true"
              />
              <span
                className={cn(
                  "text-xs md:text-sm font-medium",
                  isActive ? "text-foreground" : "text-foreground/80",
                )}
              >
                {option.label}
              </span>
            </button>
          );
        })}
      </div>

      <div className="space-y-2.5 p-3 md:py-2.5 md:px-3 rounded-lg border border-border bg-card">
        <div className="flex items-center gap-3">
          <Sliders
            className="h-4 w-4 text-muted-foreground"
            strokeWidth={2.25}
          />
          <div>
            <p className="text-sm font-medium">Interface Density</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Adjust spacing across task lists, boards, and habit views
            </p>
          </div>
        </div>
        <div
          className="grid grid-cols-2 gap-2 pt-0.5"
          role="radiogroup"
          aria-label="Interface Density"
        >
          {DENSITY_OPTIONS.map((opt, idx) => {
            const isActive = density === opt;
            return (
              <button
                key={opt}
                id={`density-option-${opt}`}
                type="button"
                role="radio"
                aria-checked={isActive}
                tabIndex={isActive ? 0 : -1}
                onKeyDown={(e) => handleDensityKeyDown(e, idx)}
                onClick={() => {
                  trigger("toggle");
                  setDensity(opt);
                }}
                className={cn(
                  "py-1.5 px-3 rounded-md text-xs font-medium border transition-seijaku-fast min-h-[44px] md:min-h-[32px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive
                    ? "bg-brand text-brand-foreground border-brand"
                    : "border-border text-foreground/80 hover:text-foreground bg-background",
                )}
              >
                {opt === "comfortable" ? "Comfortable" : "Compact"}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );

  const renderSectionById = (id: CollapsibleSettingsSectionId) => {
    switch (id) {
      case "interface":
        return (
          <CollapsibleSection
            id="interface"
            title="Interface & Display"
            icon={Sliders}
            summary={
              isDesktop
                ? `${timeFormat.toUpperCase()} clock`
                : `${timeFormat.toUpperCase()} clock • ${hapticsEnabled ? "Haptics on" : "Haptics off"}`
            }
            isOpen={sectionOpen("interface")}
            highlighted={highlightedSection === "interface"}
            onToggle={() => toggleSection("interface")}
          >
            <div className="space-y-3 pt-1">
              {!isDesktop && (
                <div className="flex items-center justify-between p-3 min-h-[44px] rounded-lg border border-border bg-background">
                  <div className="flex items-center gap-3">
                    <Vibrate
                      className="h-4 w-4 text-muted-foreground"
                      strokeWidth={2.25}
                    />
                    <div>
                      <p className="text-sm font-medium">Haptic Feedback</p>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        Tactile vibration when interacting with controls
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={hapticsEnabled}
                    onCheckedChange={setHapticsEnabled}
                    aria-label="Haptic Feedback"
                  />
                </div>
              )}

              <div className="space-y-2.5 p-3 md:py-2.5 md:px-3 rounded-lg border border-border bg-background">
                <div className="flex items-center gap-3">
                  <Clock
                    className="h-4 w-4 text-muted-foreground"
                    strokeWidth={2.25}
                  />
                  <div>
                    <p className="text-sm font-medium">Time Format</p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Select 12-hour, 24-hour, or system default
                    </p>
                  </div>
                </div>
                <div
                  className="grid grid-cols-3 gap-2 pt-0.5"
                  role="radiogroup"
                  aria-label="Time Format"
                >
                  {TIME_FORMAT_OPTIONS.map((fmt, idx) => {
                    const isFmtActive = timeFormat === fmt;
                    return (
                      <button
                        key={fmt}
                        id={`time-format-option-${fmt}`}
                        type="button"
                        role="radio"
                        aria-checked={isFmtActive}
                        tabIndex={isFmtActive ? 0 : -1}
                        onKeyDown={(e) => handleTimeFormatKeyDown(e, idx)}
                        onClick={() => {
                          trigger("toggle");
                          setTimeFormat(fmt);
                        }}
                        className={cn(
                          "py-1.5 px-3 rounded-md text-xs font-medium border transition-seijaku-fast min-h-[38px] md:min-h-[32px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          fmt !== "system" && "font-mono tabular-nums",
                          isFmtActive
                            ? "bg-brand text-brand-foreground border-brand"
                            : "border-border text-foreground/80 hover:text-foreground bg-card",
                        )}
                      >
                        {fmt === "system" ? "System" : fmt.toUpperCase()}
                      </button>
                    );
                  })}
                </div>
              </div>

              {!isDesktop && (
                <div className="space-y-2.5 p-3 md:py-2.5 md:px-3 rounded-lg border border-border bg-background">
                  <div className="flex items-center gap-3">
                    <ArrowLeft
                      className="h-4 w-4 text-muted-foreground"
                      strokeWidth={2.25}
                    />
                    <div>
                      <p className="text-sm font-medium">
                        Mobile Left-Swipe Action
                      </p>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        Choose what swiping left on a task does on mobile
                        (right-swipe always completes)
                      </p>
                    </div>
                  </div>
                  <div
                    className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5"
                    role="radiogroup"
                    aria-label="Mobile Left-Swipe Action"
                  >
                    {swipeLeftOptions.map((opt, idx) => {
                      const isActive = mobileSwipeLeftAction === opt.value;
                      return (
                        <button
                          key={opt.value}
                          id={`swipe-left-option-${opt.value}`}
                          type="button"
                          role="radio"
                          aria-checked={isActive}
                          tabIndex={isActive ? 0 : -1}
                          onKeyDown={(e) => handleSwipeLeftKeyDown(e, idx)}
                          onClick={() => {
                            trigger("toggle");
                            setMobileSwipeLeftAction(opt.value);
                          }}
                          className={cn(
                            "py-1.5 px-2 rounded-md text-xs font-medium border transition-seijaku-fast min-h-[38px] md:min-h-[32px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            isActive
                              ? "bg-brand text-brand-foreground border-brand"
                              : "border-border text-foreground/80 hover:text-foreground bg-card",
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {isDesktop && <ShortcutTipsRow />}

              <ToggleRow
                icon={PanelTop}
                title="Daily Brief"
                description="Show today's tasks, next event, and focus summary on Home"
                checked={showDailyBrief}
                onChange={(checked) => {
                  trigger("toggle");
                  setShowDailyBrief(checked);
                }}
              />

              <div className="flex items-center justify-between gap-4 py-1">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Sliders
                    className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5"
                    strokeWidth={2.25}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <label
                      htmlFor="today-limit-input"
                      className="text-sm font-medium text-foreground block"
                    >
                      Today Limit
                    </label>
                    <p className="text-xs text-muted-foreground">
                      Soft ceiling for active tasks on Today (0 turns off)
                    </p>
                  </div>
                </div>
                <NumberField
                  id="today-limit-input"
                  aria-label="Today Limit"
                  min={0}
                  step={1}
                  value={todayLimit}
                  onValueChange={(val) => setTodayLimit(val ?? 0)}
                  decrementAriaLabel="Decrease today limit"
                  incrementAriaLabel="Increase today limit"
                  inputClassName="w-10 font-mono tabular-nums"
                  className="shrink-0"
                />
              </div>

              <div className="flex items-center justify-between gap-4 py-1">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Clock
                    className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5"
                    strokeWidth={2.25}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <label
                      htmlFor="daily-capacity-input"
                      className="text-sm font-medium text-foreground block"
                    >
                      Daily capacity (hours)
                    </label>
                    <p className="text-xs text-muted-foreground">
                      Target working hours for meeting-aware Today readout (0
                      disables)
                    </p>
                  </div>
                </div>
                <NumberField
                  id="daily-capacity-input"
                  aria-label="Daily capacity (hours)"
                  min={0}
                  max={24}
                  step={1}
                  value={dailyCapacityHours}
                  onValueChange={(val) => setDailyCapacityHours(val ?? 0)}
                  decrementAriaLabel="Decrease daily capacity"
                  incrementAriaLabel="Increase daily capacity"
                  inputClassName="w-10 font-mono tabular-nums"
                  className="shrink-0"
                />
              </div>
            </div>
          </CollapsibleSection>
        );
      case "notifications":
        return (
          <CollapsibleSection
            id="notifications"
            title="Notifications & Alerts"
            icon={Bell}
            summary="Daily digests, inactivity nudges, lead time & quiet hours"
            isOpen={sectionOpen("notifications")}
            highlighted={highlightedSection === "notifications"}
            onToggle={() => toggleSection("notifications")}
          >
            <div className="pt-1">
              <NotificationSettings />
            </div>
          </CollapsibleSection>
        );
      case "goals":
        return (
          <CollapsibleSection
            id="goals"
            title="Goals & Target Rings"
            icon={Target}
            summary={`${activeGoalsCount} of 4 target rings active on Stats`}
            isOpen={sectionOpen("goals")}
            highlighted={highlightedSection === "goals"}
            onToggle={() => toggleSection("goals")}
          >
            <div className="space-y-3 pt-1">
              <p className="text-xs leading-relaxed text-muted-foreground">
                Set daily and weekly targets shown as progress rings on your
                Stats page. Leave blank to hide.
              </p>
              <div className="space-y-1 bg-background p-3 rounded-lg border border-border">
                <GoalField
                  label="Daily focus hours"
                  value={goals.dailyFocusHours}
                  unit="hours"
                  onCommit={(v) => setGoals({ dailyFocusHours: v })}
                />
                <GoalField
                  label="Weekly focus hours"
                  value={goals.weeklyFocusHours}
                  unit="hours"
                  onCommit={(v) => setGoals({ weeklyFocusHours: v })}
                />
                <GoalField
                  label="Daily tasks completed"
                  value={goals.dailyTasksCompleted}
                  unit="tasks"
                  onCommit={(v) => setGoals({ dailyTasksCompleted: v })}
                />
                <GoalField
                  label="Weekly tasks completed"
                  value={goals.weeklyTasksCompleted}
                  unit="tasks"
                  onCommit={(v) => setGoals({ weeklyTasksCompleted: v })}
                />
              </div>
            </div>
          </CollapsibleSection>
        );
      case "system":
        return (
          <CollapsibleSection
            id="system"
            title="System, Privacy & PWA"
            icon={Shield}
            summary="Install app, error telemetry & diagnostic logs"
            isOpen={sectionOpen("system")}
            highlighted={highlightedSection === "system"}
            onToggle={() => toggleSection("system")}
          >
            <div className="space-y-3 pt-1">
              <PwaInstallRow />
              <PrivacySection />
              <DiagnosticExportSettings />
            </div>
          </CollapsibleSection>
        );
      case "profile":
        return (
          <CollapsibleSection
            id="profile"
            title="Profile & Identity"
            icon={User}
            summary={
              isGuestMode
                ? "Guest Session (Local Only)"
                : user?.email || "Signed In"
            }
            isOpen={sectionOpen("profile")}
            highlighted={highlightedSection === "profile"}
            onToggle={() => toggleSection("profile")}
          >
            <div className="space-y-3 pt-1">
              {profile?.display_name &&
                profile.display_name !== user?.email && (
                  <AccountInfoRow
                    icon={User}
                    label="Name"
                    value={profile.display_name}
                  />
                )}
              <AccountInfoRow
                icon={User}
                label="Email"
                value={user?.email || "Guest user"}
              />
            </div>
          </CollapsibleSection>
        );
      case "security":
        if (isGuestMode) return null;
        return (
          <CollapsibleSection
            id="security"
            title="Security & Encryption"
            icon={KeyRound}
            summary="Password, recovery keys & client-side encryption"
            isOpen={sectionOpen("security")}
            highlighted={highlightedSection === "security"}
            onToggle={() => toggleSection("security")}
          >
            <div className="space-y-3 pt-1">
              <AccountSection />
              <EncryptionSection />
            </div>
          </CollapsibleSection>
        );
      case "backup":
        return (
          <CollapsibleSection
            id="backup"
            title="Backup & Data Portability"
            icon={HardDrive}
            summary="WebDAV backup, database snapshot & third-party app migration"
            isOpen={sectionOpen("backup")}
            highlighted={highlightedSection === "backup"}
            onToggle={() => toggleSection("backup")}
          >
            <div className="pt-1">
              <BackupSyncSettings />
            </div>
          </CollapsibleSection>
        );
      case "danger":
        return (
          <CollapsibleSection
            id="danger"
            title="Danger Zone"
            icon={Trash2}
            summary={
              isGuestMode
                ? "Reset demo data, clear local storage & exit"
                : "Delete cloud data & terminate account sessions"
            }
            isOpen={sectionOpen("danger")}
            highlighted={highlightedSection === "danger"}
            onToggle={() => toggleSection("danger")}
            isDanger
          >
            <div className="space-y-3 pt-1">
              <p className="text-xs leading-relaxed text-muted-foreground">
                These actions permanently remove data or terminate your active
                session. Proceed with care.
              </p>

              <div className="space-y-2">
                {isGuestMode ? (
                  <>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 justify-start shadow-none h-11 md:h-9 min-h-[44px] md:min-h-0 text-sm"
                        onClick={() => {
                          trigger("thud");
                          resetDemoData();
                        }}
                      >
                        <RotateCcw
                          className="h-4 w-4 mr-2"
                          strokeWidth={2.25}
                        />
                        <span>Reset Demo Data</span>
                      </Button>

                      <Button
                        variant="destructive"
                        size="sm"
                        className="flex-1 justify-start shadow-none h-11 md:h-9 min-h-[44px] md:min-h-0 text-sm"
                        onClick={() => {
                          trigger("thud");
                          setIsDeleteDialogOpen(true);
                        }}
                      >
                        <Trash2 className="h-4 w-4 mr-2" strokeWidth={2.25} />
                        <span>Clear Local Data</span>
                      </Button>
                    </div>

                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full justify-start shadow-none h-11 md:h-9 min-h-[44px] md:min-h-0 text-sm"
                      onClick={() => {
                        trigger("thud");
                        handleSignOut(false);
                      }}
                      disabled={isSigningOut}
                    >
                      <LogOut
                        className="h-4 w-4 mr-2 text-destructive"
                        strokeWidth={2.25}
                      />
                      <span>Exit Guest Mode</span>
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="destructive"
                      size="sm"
                      className="w-full justify-start shadow-none h-11 md:h-9 min-h-[44px] md:min-h-0 text-sm"
                      onClick={() => {
                        trigger("thud");
                        setIsDeleteDialogOpen(true);
                      }}
                      disabled={isSigningOut}
                    >
                      <Trash2 className="h-4 w-4 mr-2" strokeWidth={2.25} />
                      <span>Delete Cloud Data</span>
                    </Button>

                    <div className="flex flex-col sm:flex-row gap-2 pt-0.5">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 justify-start shadow-none h-11 md:h-9 min-h-[44px] md:min-h-0 text-sm"
                        onClick={() => {
                          trigger("thud");
                          setShowSignOutConfirm(true);
                        }}
                        disabled={isSigningOut}
                      >
                        <LogOut
                          className="h-4 w-4 mr-2 text-destructive"
                          strokeWidth={2.25}
                        />
                        <span>Sign Out</span>
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 justify-start shadow-none text-destructive border-border/80 hover:border-destructive hover:bg-destructive-surface-hover transition-all h-11 md:h-9 min-h-[44px] md:min-h-0 text-sm"
                        onClick={() => {
                          trigger("thud");
                          setShowSignOutAllConfirm(true);
                        }}
                        disabled={isSigningOut}
                      >
                        <LogOut
                          className="h-4 w-4 mr-2 text-destructive"
                          strokeWidth={2.25}
                        />
                        <span>Sign Out All Devices</span>
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </CollapsibleSection>
        );
    }
  };

  const renderExpandToggle = () => (
    <div className="flex items-center self-end sm:self-auto shrink-0">
      <Button
        variant="ghost"
        size="sm"
        className="h-8 px-2.5 text-xs text-foreground/80 hover:text-foreground gap-1.5 border border-border bg-secondary/40"
        onClick={toggleAll}
      >
        {isAllExpanded ? (
          <>
            <ChevronsDownUp className="h-3.5 w-3.5" strokeWidth={2.25} />
            <span>Collapse all</span>
          </>
        ) : (
          <>
            <ChevronsUpDown className="h-3.5 w-3.5" strokeWidth={2.25} />
            <span>Expand all</span>
          </>
        )}
      </Button>
    </div>
  );

  const renderTabContent = () => (
    <>
      {activeTab === "appearance" && renderAppearanceContent()}

      {activeTab === "preferences" && (
        <div className="animate-in fade-in-50 duration-150 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pb-1">
            <div>
              <h2 className="type-h3">Preferences</h2>
              <p className="type-ui text-muted-foreground mt-0.5">
                Customize habits, timers, notifications, and telemetry
              </p>
            </div>
            {renderExpandToggle()}
          </div>
          {renderSectionById("interface")}
          {renderSectionById("notifications")}
          {renderSectionById("goals")}
          <AdvancedTierDivider label="Advanced" />
          {renderSectionById("system")}
        </div>
      )}

      {activeTab === "account" && (
        <div className="animate-in fade-in-50 duration-150 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pb-1">
            <div>
              <h2 className="type-h3">Account &amp; Security</h2>
              <p className="type-ui text-muted-foreground mt-0.5">
                Manage credentials, end-to-end keys, backups, and data
              </p>
            </div>
            {renderExpandToggle()}
          </div>

          {isGuestMode && (
            <div className="p-4 rounded-xl border border-border bg-card space-y-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="type-ui font-semibold text-foreground">
                    Guest Mode
                  </span>
                  <span className="type-micro px-2 py-0.5 rounded-full bg-brand text-brand-foreground font-semibold uppercase tracking-wider">
                    Local Only
                  </span>
                </div>
                <p className="type-ui text-foreground/85 leading-relaxed mt-1">
                  Your habits and tasks are saved directly in your browser. Sign
                  up or log in to sync seamlessly across devices.
                </p>
              </div>
              <Button
                className="w-full bg-brand hover:bg-brand/90 text-brand-foreground font-semibold shadow-xs h-10 md:h-9"
                onClick={() => {
                  trigger("toggle");
                  router.push("/signup");
                }}
              >
                <User className="h-4 w-4 mr-2" strokeWidth={2.25} />
                <span>Sync to Account</span>
              </Button>
            </div>
          )}

          {renderSectionById("profile")}
          <AdvancedTierDivider label="Advanced" />
          {renderSectionById("security")}
          {renderSectionById("backup")}
          {renderSectionById("danger")}
        </div>
      )}

      {/* About Footer */}
      <div
        className={cn(
          "pt-10 pb-12 transition-all duration-300",
          SECTION_MAX_WIDTH,
        )}
      >
        <div className="border-t border-border w-16 mx-auto mb-6" />
        <button
          type="button"
          onClick={() => {
            trigger("toggle");
            setIsAboutOpen(true);
          }}
          className="group mx-auto flex flex-col items-center gap-1.5 min-h-[44px] md:min-h-0 min-w-[44px] p-2.5 rounded-lg transition-seijaku-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-center gap-2">
            <span className="type-ui text-muted-foreground group-hover:text-foreground transition-colors">
              Kagelin •{" "}
              <span className="font-mono tabular-nums">v{version}</span>
            </span>
            <PreviewBadge version={version} />
          </div>
          <span className="flex items-center gap-1.5 type-micro text-muted-foreground group-hover:text-foreground transition-colors uppercase font-medium">
            <Info className="h-3 w-3" strokeWidth={2.25} />
            About
          </span>
        </button>
      </div>
    </>
  );

  return (
    <>
      <div
        className={cn(
          "flex flex-col p-4 md:p-6 gap-6 md:gap-8 relative overflow-hidden scrollbar-hide",
          hasTopBanner
            ? "h-[calc(100dvh-var(--offline-banner-height))]"
            : "h-dvh",
        )}
      >
        {/* Mobile Top Header */}
        <div className="md:hidden shrink-0">
          <div className="flex items-center gap-3 mb-2">
            <Button
              variant="ghost"
              size="icon"
              onPointerDown={() => trigger("toggle")}
              onClick={anchoredBack}
              className="h-10 w-10 min-h-[44px] min-w-[44px] md:h-9 md:w-9 md:min-h-0 md:min-w-0 shadow-none transition-seijaku-fast"
              aria-label="Back"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={2.25} />
            </Button>
            <h1 className="type-h1">Settings</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Manage your account and preferences
          </p>
        </div>

        {/* Mobile Tab Bar */}
        <div className="md:hidden -mx-4 border-b border-border/60 bg-background px-4 py-2 shrink-0 z-10">
          <Tabs
            value={activeTab}
            onValueChange={(v) => handleTabChange(v as SettingsTab)}
            className="w-full"
          >
            <TabsList
              variant="card"
              size="lg"
              className="grid grid-cols-3 w-full"
              aria-label="Settings sections"
            >
              {navSectionTabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.value;
                return (
                  <TabsTrigger
                    key={tab.value}
                    value={tab.value}
                    id={`settings-mobile-tab-${tab.value}`}
                    aria-controls={
                      isActive ? `settings-tabpanel-${tab.value}` : undefined
                    }
                    className="relative h-full px-1.5 min-[390px]:px-2 text-xs min-[390px]:text-[13px] before:absolute before:-inset-y-1.5 before:inset-x-0 md:before:hidden before:content-[''] data-[state=active]:bg-transparent data-[state=active]:border-transparent data-[state=active]:shadow-none"
                  >
                    {isActive && (
                      <m.span
                        layoutId="settings-mobile-tab-pill"
                        transition={SEIJAKU_SPRING_FAST}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-md bg-card border border-border shadow-xs"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center justify-center gap-1.5 truncate">
                      <Icon
                        aria-hidden="true"
                        strokeWidth={2.25}
                        className="hidden min-[390px]:inline-block"
                      />
                      <span className="truncate">{tab.label}</span>
                    </span>
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>
        </div>

        {/* Desktop Header */}
        <div className="hidden md:block">
          <h1 className="type-h1 mb-1">Settings</h1>
          <p className="text-sm text-muted-foreground">
            Manage your account and preferences
          </p>
        </div>

        {/* 3-Column Contextual Rail Layout */}
        <div className="flex flex-col md:flex-row gap-8 md:gap-10 w-full flex-1 min-h-0 justify-start">
          {/* Desktop Sidebar */}
          <aside className="hidden md:block w-60 shrink-0 sticky top-6 self-start">
            {renderNavTabs()}
          </aside>

          <Separator
            orientation="vertical"
            className="hidden md:block self-stretch bg-brand/20 shrink-0"
          />

          {/* Main Content Area */}
          <main
            ref={mainRef}
            id={`settings-tabpanel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={
              isDesktop
                ? `settings-tab-${activeTab}`
                : `settings-mobile-tab-${activeTab}`
            }
            tabIndex={0}
            className="space-y-6 flex flex-col flex-1 min-w-0 min-h-0 max-w-3xl w-full overflow-y-auto scrollbar-hide safe-bottom focus-visible:outline-none"
          >
            {renderTabContent()}
          </main>

          {/* Contextual Rail (Preferences & Account only) */}
          {activeTab !== "appearance" && (
            <SettingsContextRail
              activeTab={activeTab}
              isGuestMode={isGuestMode}
              userEmail={user?.email}
              goals={goals}
              onOpenSection={(sectionId) => {
                setOpenSections((prev) => ({ ...prev, [sectionId]: true }));
              }}
            />
          )}
        </div>
      </div>

      <SignOutConfirmation
        isOpen={showSignOutConfirm}
        onClose={() => setShowSignOutConfirm(false)}
        onConfirm={(options) => handleSignOut(false, options)}
      />

      <SignOutConfirmation
        isOpen={showSignOutAllConfirm}
        onClose={() => setShowSignOutAllConfirm(false)}
        onConfirm={(options) => handleSignOut(true, options)}
        allDevices
      />

      <DeleteUserDataDialog
        open={isDeleteDialogOpen}
        onOpenChange={setIsDeleteDialogOpen}
        onConfirm={handleClearData}
      />

      <ChangelogPopup
        open={isChangelogOpen}
        onOpenChange={setIsChangelogOpen}
      />

      <AboutSheet
        open={isAboutOpen}
        onOpenChange={setIsAboutOpen}
        version={version}
        onOpenChangelog={() => {
          setIsAboutOpen(false);
          setIsChangelogOpen(true);
        }}
      />

      {isSigningOut && <LoaderOverlay message="Signing out..." />}
    </>
  );
}
