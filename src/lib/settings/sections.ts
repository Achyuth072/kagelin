export type SettingsTab = "appearance" | "preferences" | "account";

export type SettingsSectionId =
  | "appearance"
  | "interface"
  | "notifications"
  | "goals"
  | "system"
  | "profile"
  | "security"
  | "backup"
  | "danger";

export type CollapsibleSettingsSectionId = Exclude<
  SettingsSectionId,
  "appearance"
>;

export const SETTINGS_SECTION_TO_TAB: Record<
  CollapsibleSettingsSectionId,
  SettingsTab
> = {
  interface: "preferences",
  notifications: "preferences",
  goals: "preferences",
  system: "preferences",
  profile: "account",
  security: "account",
  backup: "account",
  danger: "account",
};

export function buildSettingsSectionHref(
  section: CollapsibleSettingsSectionId,
  highlightNonce?: number,
): string {
  const tab = SETTINGS_SECTION_TO_TAB[section];
  const base = `/settings?tab=${tab}&section=${section}`;
  return highlightNonce !== undefined ? `${base}&hl=${highlightNonce}` : base;
}
