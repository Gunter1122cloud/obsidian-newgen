import {
  DEFAULT_APPEARANCE_SETTINGS,
  normalizeAppearanceSettings,
  type AppearanceSettings,
  type ThemeFamilyId,
  type ThemeScheme,
  type WorkspacePanelsId,
} from "@shared/settings/appearance";
import {
  DEFAULT_OPEN_NATIVE_CONSOLE,
  OPEN_NATIVE_CONSOLE_LEGACY_LOCAL_STORAGE_KEY,
  parseOpenNativeConsolePref,
  parseStoredOpenNativeConsole,
} from "@shared/settings/open-native-console";
import {
  DEFAULT_UI_DENSITY,
  UI_DENSITY_LEGACY_LOCAL_STORAGE_KEY,
  isUiDensity,
  parseUiDensity,
  type UiDensity,
} from "@shared/settings/ui-density";

export type { UiDensity, ThemeFamilyId, ThemeScheme, WorkspacePanelsId, AppearanceSettings };

export type SettingsCategory =
  "general" | "appearance" | "servers" | "steamcmd" | "curseforge" | "discord" | "logs" | "about";

export const SETTINGS_CATEGORIES: ReadonlyArray<{
  id: SettingsCategory;
  label: string;
}> = [
  { id: "general", label: "General" },
  { id: "appearance", label: "Appearance" },
  { id: "servers", label: "Profiles" },
  { id: "steamcmd", label: "SteamCMD" },
  { id: "curseforge", label: "CurseForge" },
  { id: "discord", label: "Discord" },
  { id: "logs", label: "Log files" },
  { id: "about", label: "About" },
];

/** Last Settings category rail selection on this PC. */
export const SETTINGS_CATEGORY_STORAGE_KEY = "yark.settings.category.v1";

/** localStorage: default create-server base folder on this PC (#456). */
export const DEFAULT_BASE_FOLDER_STORAGE_KEY = "settings.defaultServerBaseFolder";

function isSettingsCategory(value: unknown): value is SettingsCategory {
  return SETTINGS_CATEGORIES.some((item) => item.id === value);
}

export function readSettingsCategoryPref(): SettingsCategory | null {
  if (typeof window === "undefined") {
    return null;
  }
  const raw = window.localStorage.getItem(SETTINGS_CATEGORY_STORAGE_KEY);
  if (raw === null || raw.trim() === "") {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isSettingsCategory(parsed) ? parsed : null;
  } catch {
    return isSettingsCategory(raw) ? raw : null;
  }
}

export function writeSettingsCategoryPref(category: SettingsCategory): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(SETTINGS_CATEGORY_STORAGE_KEY, JSON.stringify(category));
}

export function readDefaultBaseFolderPref(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  const value = window.localStorage.getItem(DEFAULT_BASE_FOLDER_STORAGE_KEY)?.trim() ?? "";
  return value.length > 0 ? value : null;
}

export function writeDefaultBaseFolderPref(path: string | null): void {
  if (path === null || path.trim().length === 0) {
    window.localStorage.removeItem(DEFAULT_BASE_FOLDER_STORAGE_KEY);
    return;
  }
  window.localStorage.setItem(DEFAULT_BASE_FOLDER_STORAGE_KEY, path.trim());
}

function readLegacyOpenNativeConsoleLocalStorage(): boolean | null {
  if (typeof window === "undefined") {
    return null;
  }
  return parseStoredOpenNativeConsole(window.localStorage.getItem(OPEN_NATIVE_CONSOLE_LEGACY_LOCAL_STORAGE_KEY));
}

function clearLegacyOpenNativeConsoleLocalStorage(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.removeItem(OPEN_NATIVE_CONSOLE_LEGACY_LOCAL_STORAGE_KEY);
}

/**
 * Load native-console-on-start from `app_settings` (via IPC) before first paint.
 * Migrates a one-shot legacy localStorage value when SQLite has no row yet.
 * Never clears the legacy key unless SQLite successfully owns the value.
 * Does not write the product default on read — persist only from user changes.
 */
export async function loadOpenNativeConsolePref(): Promise<boolean> {
  try {
    if (typeof window === "undefined" || typeof window.api?.getOpenNativeConsole !== "function") {
      return parseOpenNativeConsolePref(
        typeof window === "undefined"
          ? null
          : window.localStorage.getItem(OPEN_NATIVE_CONSOLE_LEGACY_LOCAL_STORAGE_KEY),
      );
    }

    const result = await window.api.getOpenNativeConsole();
    if (!result.ok) {
      return parseOpenNativeConsolePref(window.localStorage.getItem(OPEN_NATIVE_CONSOLE_LEGACY_LOCAL_STORAGE_KEY));
    }

    if (result.data !== null) {
      clearLegacyOpenNativeConsoleLocalStorage();
      return result.data;
    }

    const legacy = readLegacyOpenNativeConsoleLocalStorage();
    if (legacy !== null) {
      const migrated = await window.api.setOpenNativeConsole(legacy);
      if (migrated.ok) {
        clearLegacyOpenNativeConsoleLocalStorage();
        return migrated.data;
      }
      return legacy;
    }

    return DEFAULT_OPEN_NATIVE_CONSOLE;
  } catch {
    return parseOpenNativeConsolePref(
      typeof window === "undefined" ? null : window.localStorage.getItem(OPEN_NATIVE_CONSOLE_LEGACY_LOCAL_STORAGE_KEY),
    );
  }
}

/** @returns true when SQLite accepted the value. */
export async function writeOpenNativeConsolePref(enabled: boolean): Promise<boolean> {
  if (typeof window === "undefined" || typeof window.api?.setOpenNativeConsole !== "function") {
    return false;
  }
  try {
    const result = await window.api.setOpenNativeConsole(enabled);
    if (!result.ok) {
      return false;
    }
    clearLegacyOpenNativeConsoleLocalStorage();
    return true;
  } catch {
    return false;
  }
}

function readLegacyUiDensityLocalStorage(): UiDensity | null {
  if (typeof window === "undefined") {
    return null;
  }
  const raw = window.localStorage.getItem(UI_DENSITY_LEGACY_LOCAL_STORAGE_KEY);
  return isUiDensity(raw) ? raw : null;
}

function clearLegacyUiDensityLocalStorage(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.removeItem(UI_DENSITY_LEGACY_LOCAL_STORAGE_KEY);
}

/**
 * Load density from `app_settings` (via IPC) before the theme mounts.
 * Migrates a one-shot legacy localStorage value when SQLite has no row yet.
 * Never clears the legacy key unless SQLite successfully owns the value.
 * Does not write the product default on read — persist only from user changes.
 */
export async function loadUiDensityPref(): Promise<UiDensity> {
  try {
    if (typeof window === "undefined" || typeof window.api?.getUiDensity !== "function") {
      return parseUiDensity(readLegacyUiDensityLocalStorage());
    }

    const result = await window.api.getUiDensity();
    if (!result.ok) {
      return parseUiDensity(readLegacyUiDensityLocalStorage());
    }

    if (result.data !== null) {
      clearLegacyUiDensityLocalStorage();
      return result.data;
    }

    const legacy = readLegacyUiDensityLocalStorage();
    if (legacy !== null) {
      const migrated = await window.api.setUiDensity(legacy);
      if (migrated.ok) {
        clearLegacyUiDensityLocalStorage();
        return migrated.data;
      }
      return legacy;
    }

    return DEFAULT_UI_DENSITY;
  } catch {
    return parseUiDensity(readLegacyUiDensityLocalStorage());
  }
}

/** @returns true when SQLite accepted the value. */
export async function writeUiDensityPref(density: UiDensity): Promise<boolean> {
  if (typeof window === "undefined" || typeof window.api?.setUiDensity !== "function") {
    return false;
  }
  try {
    const result = await window.api.setUiDensity(density);
    if (!result.ok) {
      return false;
    }
    clearLegacyUiDensityLocalStorage();
    return true;
  } catch {
    return false;
  }
}

/**
 * Load the appearance preference from `app_settings` (via IPC) before the theme
 * mounts. An unknown theme id falls back to the default (`parseAppearanceSettings`),
 * so the renderer always has a palette.
 * Does not write the product default on read — persist only from user changes.
 */
export async function loadAppearancePref(): Promise<AppearanceSettings> {
  try {
    if (typeof window === "undefined" || typeof window.api?.getAppearance !== "function") {
      return { ...DEFAULT_APPEARANCE_SETTINGS };
    }

    const result = await window.api.getAppearance();
    if (!result.ok || result.data === null) {
      return { ...DEFAULT_APPEARANCE_SETTINGS };
    }

    return normalizeAppearanceSettings(result.data);
  } catch {
    return { ...DEFAULT_APPEARANCE_SETTINGS };
  }
}

/** @returns true when SQLite accepted the value. */
export async function writeAppearancePref(appearance: AppearanceSettings): Promise<boolean> {
  if (typeof window === "undefined" || typeof window.api?.setAppearance !== "function") {
    return false;
  }
  try {
    const result = await window.api.setAppearance(appearance);
    return result.ok;
  } catch {
    return false;
  }
}

/** True when `child` is `parent` or nested under it (Windows, case-insensitive). */
export function isPathUnderParent(parent: string, child: string | null): boolean {
  if (child == null) {
    return false;
  }
  const p = parent
    .trim()
    .replace(/[/\\]+$/, "")
    .toLowerCase();
  const c = child
    .trim()
    .replace(/[/\\]+$/, "")
    .toLowerCase();
  if (p.length === 0 || c.length === 0) {
    return false;
  }
  return c === p || c.startsWith(`${p}\\`) || c.startsWith(`${p}/`);
}

/**
 * Note for About → Bundled SteamCMD when Obsidian Command is not using that folder.
 * Null when the active steamcmd.exe lives there.
 */
export function bundledSteamCmdUnusedNote(bundledDir: string, steamCmdExePath: string | null): string | null {
  if (isPathUnderParent(bundledDir, steamCmdExePath)) {
    return null;
  }
  if (steamCmdExePath != null && steamCmdExePath.trim().length > 0) {
    return "Not in use. Obsidian Command is using the SteamCMD you chose in Settings → SteamCMD.";
  }
  return "Empty until you use Install SteamCMD.";
}
