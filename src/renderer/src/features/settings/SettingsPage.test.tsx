import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { AppProviders } from "@app/AppProviders";
import { DEFAULT_LOG_RETENTION_SETTINGS } from "@shared/settings/log-retention";
import type { SteamCmdStatus } from "@shared/types";
import { SETTINGS_CATEGORY_STORAGE_KEY, DEFAULT_BASE_FOLDER_STORAGE_KEY } from "./settingsModel";
import {
  DEFAULT_BASE_FOLDER_SELECTOR,
  SETTINGS_PANEL_SCROLL_SELECTOR,
  STEAMCMD_PATH_SELECTOR,
} from "./settingsTestIds";
import { SettingsPage } from "./SettingsPage";

const readyStatus: SteamCmdStatus = {
  detected: true,
  executablePath: "C:/steamcmd/steamcmd.exe",
  depotCacheDir: "C:/steamcmd/steamapps/depotcache",
  contentCacheDir: "C:/steamcmd/asa_content_cache",
  busy: false,
  running: false,
  operation: null,
  serverId: null,
  startedAt: null,
  pid: null,
  progressPercent: null,
  progressLabel: null,
  progressBytesDownloaded: null,
  progressBytesTotal: null,
  lastLine: null,
  queuedCount: 0,
  criticalJobs: [],
  checkedAt: "2026-07-23T00:00:00.000Z",
};

function stubSettingsApi(overrides: Record<string, unknown> = {}): void {
  vi.stubGlobal("api", {
    listAppDataFolders: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getOptimizeRamBeforeStart: vi.fn().mockResolvedValue({ ok: true, data: false }),
    setOptimizeRamBeforeStart: vi.fn().mockImplementation(async (enabled) => ({ ok: true, data: enabled })),
    getKeepTimerResolution: vi.fn().mockResolvedValue({ ok: true, data: true }),
    setKeepTimerResolution: vi.fn().mockImplementation(async (enabled) => ({ ok: true, data: enabled })),
    getPlayerSessionSaveMode: vi.fn().mockResolvedValue({ ok: true, data: "transfer-safe" }),
    setPlayerSessionSaveMode: vi.fn().mockImplementation(async (mode) => ({ ok: true, data: mode })),
    getHangWatchdogMode: vi.fn().mockResolvedValue({ ok: true, data: "restart" }),
    setHangWatchdogMode: vi.fn().mockImplementation(async (mode) => ({ ok: true, data: mode })),
    openAppDataFolder: vi.fn(),
    pickPath: vi.fn(),
    getDesktopShellPreferences: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        closeWindowToTray: true,
        startWithWindows: false,
        trayCloseHintDismissed: false,
        osNotifyEnabled: true,
        osNotifyCrash: true,
        osNotifySteamCmd: true,
        osNotifyYarkUpdate: true,
      },
    }),
    setCloseWindowToTray: vi.fn().mockResolvedValue({ ok: true, data: true }),
    setStartWithWindows: vi.fn().mockResolvedValue({ ok: true, data: false }),
    setTrayCloseHintDismissed: vi.fn().mockResolvedValue({ ok: true, data: false }),
    setOsNotifyEnabled: vi.fn().mockResolvedValue({ ok: true, data: true }),
    setOsNotifyCrash: vi.fn().mockResolvedValue({ ok: true, data: true }),
    setOsNotifySteamCmd: vi.fn().mockResolvedValue({ ok: true, data: true }),
    setOsNotifyYarkUpdate: vi.fn().mockResolvedValue({ ok: true, data: true }),
    getDiscordWebhook: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        enabled: false,
        webhookUrl: "",
        events: {
          serverStarted: true,
          serverStopped: true,
          serverClosedByUser: false,
          serverCrashed: true,
          updateStarted: true,
          updateCompleted: true,
          updateFailed: true,
        },
        customMessages: {},
      },
    }),
    setDiscordWebhook: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        enabled: false,
        webhookUrl: "",
        events: {
          serverStarted: true,
          serverStopped: true,
          serverClosedByUser: false,
          serverCrashed: true,
          updateStarted: true,
          updateCompleted: true,
          updateFailed: true,
        },
        customMessages: {},
      },
    }),
    testDiscordWebhook: vi.fn().mockResolvedValue({ ok: true, data: undefined }),
    getAppUpdateStatus: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        phase: "idle",
        currentVersion: "0.1.0",
        availableVersion: null,
        percent: null,
        error: null,
        isPackaged: true,
        releasePageUrl: "https://github.com/Gunter1122cloud/obsidian-newgen/releases",
        releaseNotesUrl: null,
        installBlockedReason: "not-ready",
        installBlockedMessage: "Download the update before restarting to install.",
      },
    }),
    checkForAppUpdate: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        phase: "up-to-date",
        currentVersion: "0.1.0",
        availableVersion: null,
        percent: null,
        error: null,
        isPackaged: true,
        releasePageUrl: "https://github.com/Gunter1122cloud/obsidian-newgen/releases",
        releaseNotesUrl: null,
        installBlockedReason: "not-ready",
        installBlockedMessage: "Download the update before restarting to install.",
      },
    }),
    downloadAppUpdate: vi.fn(),
    installAppUpdate: vi.fn(),
    openYarkReleaseNotes: vi.fn().mockResolvedValue({ ok: true, data: undefined }),
    getLastSeenChangelogVersion: vi.fn().mockResolvedValue({ ok: true, data: "0.1.0" }),
    setLastSeenChangelogVersion: vi.fn().mockResolvedValue({ ok: true, data: "0.1.0" }),
    onAppUpdate: vi.fn().mockReturnValue(() => undefined),
    getLogRetentionSettings: vi.fn().mockResolvedValue({
      ok: true,
      data: { ...DEFAULT_LOG_RETENTION_SETTINGS },
    }),
    setLogRetentionSettings: vi.fn().mockImplementation(async (settings) => ({
      ok: true,
      data: settings,
    })),
    previewLogCleanup: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        items: [],
        totalBytes: 0,
        byCategory: [
          { category: "events", count: 0, bytes: 0 },
          { category: "updateLogs", count: 0, bytes: 0 },
        ],
        byServer: [],
      },
    }),
    runLogCleanup: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        deleted: 0,
        freedBytes: 0,
        byCategory: [
          { category: "events", deleted: 0, bytes: 0 },
          { category: "updateLogs", deleted: 0, bytes: 0 },
        ],
        skipped: [],
        failed: [],
      },
    }),
    ...overrides,
  });
}

async function openCategory(user: ReturnType<typeof userEvent.setup>, label: string): Promise<void> {
  const nav = screen.getByRole("navigation", { name: "Settings categories" });
  await user.click(within(nav).getByRole("button", { name: label }));
}

function defaultSettingsProps(
  overrides: Partial<ComponentProps<typeof SettingsPage>> = {},
): ComponentProps<typeof SettingsPage> {
  return {
    appVersion: "0.1.0",
    steamCmdStatus: readyStatus,
    servers: [],
    installationInfo: new Map(),
    onOpenServer: vi.fn(),
    openNativeTerminalOnStart: false,
    onOpenNativeTerminalOnStartChange: vi.fn(),
    uiDensity: "compact",
    onUiDensityChange: vi.fn(),
    family: "fluent",
    onFamilyChange: vi.fn(),
    scheme: "dark",
    onSchemeChange: vi.fn(),
    workspacePanels: "auto",
    onWorkspacePanelsChange: vi.fn(),
    backgroundImage: true,
    onBackgroundImageChange: vi.fn(),
    defaultBaseFolder: null,
    onDefaultBaseFolderChange: vi.fn(),
    onPickSteamCmdPath: vi.fn(),
    onInstallSteamCmd: vi.fn(),
    onOpenSteamCmdCache: vi.fn(),
    onClearSteamCmdCache: vi.fn(),
    desktopShell: {
      closeWindowToTray: true,
      startWithWindows: false,
      trayCloseHintDismissed: false,
      osNotifyEnabled: true,
      osNotifyCrash: true,
      osNotifySteamCmd: true,
      osNotifyYarkUpdate: true,
      desktopShellReady: true,
      onCloseWindowToTrayChange: vi.fn(),
      onStartWithWindowsChange: vi.fn(),
      onTrayCloseHintDismissedChange: vi.fn(),
      onOsNotifyEnabledChange: vi.fn(),
      onOsNotifyCrashChange: vi.fn(),
      onOsNotifySteamCmdChange: vi.fn(),
      onOsNotifyYarkUpdateChange: vi.fn(),
      shellError: null,
      clearShellError: vi.fn(),
    },
    ...overrides,
  };
}

function renderSettings(overrides: Partial<ComponentProps<typeof SettingsPage>> = {}) {
  return render(
    <AppProviders>
      <SettingsPage {...defaultSettingsProps(overrides)} />
    </AppProviders>,
  );
}

describe("SettingsPage", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.removeItem(SETTINGS_CATEGORY_STORAGE_KEY);
    window.localStorage.removeItem(DEFAULT_BASE_FOLDER_STORAGE_KEY);
    vi.restoreAllMocks();
  });

  it("lands on General and keeps SteamCMD off-screen until that category", async () => {
    stubSettingsApi({
      listAppDataFolders: vi.fn().mockResolvedValue({
        ok: true,
        data: [{ kind: "app", label: "App data", path: "C:/Users/me/AppData/Roaming/yark" }],
      }),
    });

    renderSettings();

    expect(screen.getByText("Settings")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Settings categories" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "General" })).toBeInTheDocument();
    expect(screen.getByText("Quick jump")).toBeInTheDocument();
    expect(screen.getByText(/Ctrl/i)).toBeInTheDocument();
    expect(screen.getByText("Close window to tray")).toBeInTheDocument();
    expect(screen.getByText("Start with Windows")).toBeInTheDocument();
    expect(screen.getByText("Desktop alerts")).toBeInTheDocument();
    expect(screen.getByText("Server crash")).toBeInTheDocument();
    expect(screen.getByText("Installs and updates")).toBeInTheDocument();
    expect(screen.getByText("Obsidian updates")).toBeInTheDocument();
    expect(screen.getByText("Hide to tray")).toBeInTheDocument();
    expect(screen.queryByText("On quit with active servers")).not.toBeInTheDocument();
    expect(screen.queryByText("Show server console on start")).not.toBeInTheDocument();
    expect(document.querySelector(STEAMCMD_PATH_SELECTOR)).toBeNull();
    expect(screen.queryByText(/Obsidian Command NewGen · v0.1.0/i)).not.toBeInTheDocument();

    const user = userEvent.setup();
    await openCategory(user, "SteamCMD");
    expect(document.querySelector(STEAMCMD_PATH_SELECTOR)).toHaveTextContent("C:/steamcmd/steamcmd.exe");
    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(screen.getByText("Download cache")).toBeInTheDocument();
  });

  it("saves, replaces and removes a personal CurseForge key without displaying the stored secret", async () => {
    const saveCurseForgeKey = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, data: true })
      .mockResolvedValueOnce({ ok: false, error: "CurseForge API returned HTTP 401." });
    const removeCurseForgeKey = vi.fn().mockResolvedValue({ ok: true, data: false });
    stubSettingsApi({
      getCurseForgeKeyStatus: vi.fn().mockResolvedValue({ ok: true, data: false }),
      saveCurseForgeKey,
      removeCurseForgeKey,
    });
    const user = userEvent.setup();
    renderSettings();
    await openCategory(user, "CurseForge");
    const input = await screen.findByLabelText("CurseForge API key");
    expect(input).toHaveAttribute("type", "password");
    await user.type(input, "test-only-key");
    await user.click(screen.getByRole("button", { name: "Verify and save" }));
    expect(saveCurseForgeKey).toHaveBeenCalledWith("test-only-key");
    expect(await screen.findByText("Personal CurseForge API active")).toBeInTheDocument();
    expect(screen.queryByLabelText("CurseForge API key")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Replace key" }));
    const replacement = screen.getByLabelText("CurseForge API key");
    expect(replacement).toHaveValue("");
    await user.type(replacement, "bad-test-key");
    await user.click(screen.getByRole("button", { name: "Verify and save" }));
    expect(await screen.findByText("CurseForge API returned HTTP 401.")).toBeInTheDocument();
    expect(screen.getByText("Personal CurseForge API active")).toBeInTheDocument();
    expect(replacement).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Remove key" }));
    expect(removeCurseForgeKey).toHaveBeenCalledOnce();
    expect(await screen.findByText("No personal CurseForge API key saved")).toBeInTheDocument();
  });

  it("opens SteamCMD with Enter on the focused category nav (#477)", async () => {
    const user = userEvent.setup();
    stubSettingsApi();
    renderSettings();

    const nav = screen.getByRole("navigation", { name: "Settings categories" });
    within(nav).getByRole("button", { name: "SteamCMD" }).focus();
    await user.keyboard("{Enter}");
    expect(document.querySelector(STEAMCMD_PATH_SELECTOR)).toBeInTheDocument();
  });

  it("opens the SteamCMD category when focusSteamCmd is set", () => {
    stubSettingsApi();
    const onSteamCmdFocused = vi.fn();
    renderSettings({
      steamCmdStatus: { ...readyStatus, detected: false, executablePath: null },
      focusSteamCmd: true,
      onSteamCmdFocused,
    });

    expect(document.querySelector(STEAMCMD_PATH_SELECTOR)).toBeInTheDocument();
    expect(onSteamCmdFocused).toHaveBeenCalled();
  });

  it("remembers the last Settings category after leaving and returning", async () => {
    const user = userEvent.setup();
    stubSettingsApi();
    renderSettings();
    await openCategory(user, "Log files");
    expect(screen.getByText("Log retention")).toBeInTheDocument();

    cleanup();
    stubSettingsApi();
    renderSettings();
    expect(screen.getByText("Log retention")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "General" })).not.toBeInTheDocument();
  });

  it("opens SteamCMD from a deep link even when Logs was the last category", () => {
    window.localStorage.setItem(SETTINGS_CATEGORY_STORAGE_KEY, JSON.stringify("logs"));
    stubSettingsApi();
    const onSteamCmdFocused = vi.fn();
    renderSettings({
      steamCmdStatus: { ...readyStatus, detected: false, executablePath: null },
      focusSteamCmd: true,
      onSteamCmdFocused,
    });

    expect(document.querySelector(STEAMCMD_PATH_SELECTOR)).toBeInTheDocument();
    expect(onSteamCmdFocused).toHaveBeenCalled();
  });

  it("returns to General when the setup wizard close token increments", async () => {
    const user = userEvent.setup();
    stubSettingsApi();
    const view = renderSettings({ landOnGeneralToken: 0 });
    await openCategory(user, "Log files");
    expect(screen.getByText("Log retention")).toBeInTheDocument();

    view.rerender(
      <AppProviders>
        <SettingsPage {...defaultSettingsProps({ landOnGeneralToken: 1 })} />
      </AppProviders>,
    );

    expect(screen.getByRole("heading", { name: "General" })).toBeInTheDocument();
  });

  it("offers the setup assistant when the parent provides the callback", async () => {
    const user = userEvent.setup();
    const onRunSetupAgain = vi.fn();
    stubSettingsApi();
    renderSettings({ onRunSetupAgain });

    await user.click(screen.getByRole("button", { name: /open setup assistant/i }));
    expect(onRunSetupAgain).toHaveBeenCalledTimes(1);
  });

  it("resets panel scroll when switching categories", async () => {
    const user = userEvent.setup();
    stubSettingsApi();
    renderSettings();

    const panel = document.querySelector<HTMLElement>(SETTINGS_PANEL_SCROLL_SELECTOR);
    expect(panel).not.toBeNull();
    panel!.scrollTop = 240;
    await openCategory(user, "Profiles");
    expect(panel).toHaveProperty("scrollTop", 0);
  });

  it("notifies when display size changes to Comfortable", async () => {
    const user = userEvent.setup();
    const onUiDensityChange = vi.fn();
    stubSettingsApi();

    renderSettings({ onUiDensityChange });

    await openCategory(user, "Appearance");
    await user.click(screen.getByRole("radio", { name: "Comfortable" }));
    expect(onUiDensityChange).toHaveBeenCalledWith("comfortable");
  });

  it("keeps display size, theme family, theme and server panels together in Appearance (#PUX-004, #PUX-005-B)", async () => {
    const user = userEvent.setup();
    const onFamilyChange = vi.fn();
    const onSchemeChange = vi.fn();
    const onWorkspacePanelsChange = vi.fn();
    stubSettingsApi();

    renderSettings({
      family: "fluent",
      onFamilyChange,
      scheme: "dark",
      onSchemeChange,
      workspacePanels: "auto",
      onWorkspacePanelsChange,
    });

    await openCategory(user, "Appearance");
    expect(document.querySelector("[data-settings-appearance]")).not.toBeNull();
    expect(screen.getByLabelText("Display size")).toBeInTheDocument();

    // Family and scheme are independent controls, both rendered from the registry.
    expect(screen.getByLabelText("Theme family")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Glassy" })).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Plasma Breeze" }));
    expect(onFamilyChange).toHaveBeenCalledWith("plasma-breeze");
    await user.click(screen.getByRole("radio", { name: "Glassy" }));
    expect(onFamilyChange).toHaveBeenCalledWith("glassy");

    // Fluent is active, so the scheme control lists Fluent's variants.
    expect(screen.getByLabelText("Color scheme")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Dark" }));
    expect(onSchemeChange).not.toHaveBeenCalled();

    expect(screen.getByLabelText("Server panels")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Drawers" }));
    expect(onWorkspacePanelsChange).toHaveBeenCalledWith("drawers");
  });

  it("lists the active family's scheme variants in Appearance (#PUX-005-B)", async () => {
    const user = userEvent.setup();
    stubSettingsApi();

    renderSettings({ family: "plasma-breeze", scheme: "light" });

    await openCategory(user, "Appearance");
    expect(screen.getByRole("radio", { name: "Breeze Light" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Breeze Dark" })).toBeInTheDocument();
  });

  it("shows the background image switch for Fluent and Glassy", async () => {
    const user = userEvent.setup();
    const onBackgroundImageChange = vi.fn();
    stubSettingsApi();

    const view = renderSettings({ family: "fluent", backgroundImage: true, onBackgroundImageChange });
    await openCategory(user, "Appearance");
    expect(screen.getByRole("switch", { name: "Background image" })).toBeChecked();

    view.rerender(
      <AppProviders>
        <SettingsPage {...defaultSettingsProps({ family: "glassy", backgroundImage: true, onBackgroundImageChange })} />
      </AppProviders>,
    );
    const toggle = screen.getByRole("switch", { name: "Background image" });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    expect(onBackgroundImageChange).toHaveBeenCalledWith(false);
  });

  it("persists dismissing the tray-hide notification", async () => {
    const user = userEvent.setup();
    const onTrayCloseHintDismissedChange = vi.fn();
    stubSettingsApi();

    renderSettings({
      desktopShell: {
        closeWindowToTray: true,
        startWithWindows: false,
        trayCloseHintDismissed: false,
        osNotifyEnabled: true,
        osNotifyCrash: true,
        osNotifySteamCmd: true,
        osNotifyYarkUpdate: true,
        desktopShellReady: true,
        onCloseWindowToTrayChange: vi.fn(),
        onStartWithWindowsChange: vi.fn(),
        onTrayCloseHintDismissedChange,
        onOsNotifyEnabledChange: vi.fn(),
        onOsNotifyCrashChange: vi.fn(),
        onOsNotifySteamCmdChange: vi.fn(),
        onOsNotifyYarkUpdateChange: vi.fn(),
        shellError: null,
        clearShellError: vi.fn(),
      },
    });

    const toastSwitch = await screen.findByRole("switch", {
      name: "Alert when hiding to tray",
    });
    expect(toastSwitch).toBeChecked();
    await user.click(toastSwitch);
    expect(onTrayCloseHintDismissedChange).toHaveBeenCalledWith(true);
  });

  it("persists Windows notification master and category toggles", async () => {
    const user = userEvent.setup();
    const onOsNotifyEnabledChange = vi.fn();
    const onOsNotifyCrashChange = vi.fn();
    stubSettingsApi();

    renderSettings({
      desktopShell: {
        closeWindowToTray: true,
        startWithWindows: false,
        trayCloseHintDismissed: false,
        osNotifyEnabled: true,
        osNotifyCrash: true,
        osNotifySteamCmd: true,
        osNotifyYarkUpdate: true,
        desktopShellReady: true,
        onCloseWindowToTrayChange: vi.fn(),
        onStartWithWindowsChange: vi.fn(),
        onTrayCloseHintDismissedChange: vi.fn(),
        onOsNotifyEnabledChange,
        onOsNotifyCrashChange,
        onOsNotifySteamCmdChange: vi.fn(),
        onOsNotifyYarkUpdateChange: vi.fn(),
        shellError: null,
        clearShellError: vi.fn(),
      },
    });

    const master = await screen.findByRole("switch", {
      name: "Desktop alerts",
    });
    expect(master).toBeChecked();
    expect(screen.getByRole("switch", { name: "Alert on server crash" })).toBeEnabled();
    await user.click(master);
    expect(onOsNotifyEnabledChange).toHaveBeenCalledWith(false);
  });

  it("disables crash and SteamCMD notification switches when the master is off", () => {
    stubSettingsApi();
    renderSettings({
      desktopShell: {
        closeWindowToTray: true,
        startWithWindows: false,
        trayCloseHintDismissed: false,
        osNotifyEnabled: false,
        osNotifyCrash: true,
        osNotifySteamCmd: true,
        osNotifyYarkUpdate: true,
        desktopShellReady: true,
        onCloseWindowToTrayChange: vi.fn(),
        onStartWithWindowsChange: vi.fn(),
        onTrayCloseHintDismissedChange: vi.fn(),
        onOsNotifyEnabledChange: vi.fn(),
        onOsNotifyCrashChange: vi.fn(),
        onOsNotifySteamCmdChange: vi.fn(),
        onOsNotifyYarkUpdateChange: vi.fn(),
        shellError: null,
        clearShellError: vi.fn(),
      },
    });

    expect(screen.getByRole("switch", { name: "Desktop alerts" })).not.toBeChecked();
    expect(screen.getByRole("switch", { name: "Alert on server crash" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Alert on installs and updates" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Alert on Obsidian updates" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Alert when hiding to tray" })).toBeDisabled();
  });

  it("hides the hide-to-tray category when Close window to tray is off", () => {
    stubSettingsApi();
    renderSettings({
      desktopShell: {
        closeWindowToTray: false,
        startWithWindows: false,
        trayCloseHintDismissed: false,
        osNotifyEnabled: true,
        osNotifyCrash: true,
        osNotifySteamCmd: true,
        osNotifyYarkUpdate: true,
        desktopShellReady: true,
        onCloseWindowToTrayChange: vi.fn(),
        onStartWithWindowsChange: vi.fn(),
        onTrayCloseHintDismissedChange: vi.fn(),
        onOsNotifyEnabledChange: vi.fn(),
        onOsNotifyCrashChange: vi.fn(),
        onOsNotifySteamCmdChange: vi.fn(),
        onOsNotifyYarkUpdateChange: vi.fn(),
        shellError: null,
        clearShellError: vi.fn(),
      },
    });

    expect(screen.queryByText("Hide to tray")).not.toBeInTheDocument();
    expect(screen.getByText("Server crash")).toBeInTheDocument();
    expect(screen.getByText("Installs and updates")).toBeInTheDocument();
    expect(screen.getByText("Obsidian updates")).toBeInTheDocument();
  });

  it("expands caches and supports open/clear actions", async () => {
    const user = userEvent.setup();
    const onOpenSteamCmdCache = vi.fn();
    const onClearSteamCmdCache = vi.fn();
    stubSettingsApi();

    renderSettings({
      onOpenSteamCmdCache,
      onClearSteamCmdCache,
    });

    await openCategory(user, "SteamCMD");
    expect(screen.getByText("Download cache")).toBeInTheDocument();
    expect(screen.getByText("Shared server files")).toBeInTheDocument();
    expect(screen.getByText(/Temporary files Steam already downloaded/i)).toBeInTheDocument();
    expect(screen.getByText(/set up new servers faster/i)).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: /^Open$/i })[0]!);
    expect(onOpenSteamCmdCache).toHaveBeenCalledWith("depot");

    await user.click(screen.getAllByRole("button", { name: /^Clear$/i })[1]!);
    expect(onClearSteamCmdCache).toHaveBeenCalledWith("content");
  });

  it("picks and clears default base folder; opens app data folders", async () => {
    const user = userEvent.setup();
    const onDefaultBaseFolderChange = vi.fn();
    const openAppDataFolder = vi.fn().mockResolvedValue({ ok: true, data: undefined });
    stubSettingsApi({
      listAppDataFolders: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          { kind: "app", label: "App data", path: "C:/Users/me/AppData/Roaming/yark" },
          { kind: "backups", label: "Backups", path: "C:/Users/me/AppData/Roaming/yark/backups" },
        ],
      }),
      openAppDataFolder,
      pickPath: vi.fn().mockResolvedValue({ ok: true, data: "D:/ARK" }),
    });

    renderSettings({
      defaultBaseFolder: null,
      onDefaultBaseFolderChange,
    });

    await openCategory(user, "Profiles");
    const baseRow = document.querySelector(DEFAULT_BASE_FOLDER_SELECTOR);
    expect(baseRow).not.toBeNull();
    await user.click(
      Array.from(baseRow!.querySelectorAll("button")).find((el) => /Choose/i.test(el.textContent ?? ""))!,
    );
    expect(onDefaultBaseFolderChange).toHaveBeenCalledWith("D:/ARK");

    cleanup();
    renderSettings({
      defaultBaseFolder: "D:/ARK",
      onDefaultBaseFolderChange,
    });
    await openCategory(user, "Profiles");
    const baseRowFilled = document.querySelector(DEFAULT_BASE_FOLDER_SELECTOR);
    await user.click(
      Array.from(baseRowFilled!.querySelectorAll("button")).find((el) => /^Clear$/i.test(el.textContent ?? ""))!,
    );
    expect(onDefaultBaseFolderChange).toHaveBeenCalledWith(null);

    await openCategory(user, "About");
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "App data folders" })).toBeInTheDocument();
    });
    const dataSection = document.querySelector("[data-app-data-folders]");
    await user.click(
      Array.from(dataSection!.querySelectorAll("button")).find((el) => /^Open$/i.test(el.textContent ?? ""))!,
    );
    expect(openAppDataFolder).toHaveBeenCalledWith("app");
  });

  it("notes when Bundled SteamCMD is unused because another path is configured", async () => {
    const user = userEvent.setup();
    stubSettingsApi({
      listAppDataFolders: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          {
            kind: "steamcmd",
            label: "Bundled SteamCMD",
            path: "C:/Users/me/AppData/Roaming/yark/steamcmd",
          },
        ],
      }),
    });

    renderSettings({
      steamCmdStatus: {
        ...readyStatus,
        executablePath: "C:/tools/steamcmd/steamcmd.exe",
      },
    });
    await openCategory(user, "About");

    await waitFor(() => {
      expect(screen.getByText("Bundled SteamCMD")).toBeInTheDocument();
    });
    expect(screen.getByText(/Not in use/i)).toBeInTheDocument();
    expect(screen.getByText(/using the SteamCMD you chose in Settings → SteamCMD/i)).toBeInTheDocument();
  });

  it("omits the unused note when SteamCMD is the bundled copy", async () => {
    const user = userEvent.setup();
    const bundledDir = "C:/Users/me/AppData/Roaming/yark/steamcmd";
    stubSettingsApi({
      listAppDataFolders: vi.fn().mockResolvedValue({
        ok: true,
        data: [{ kind: "steamcmd", label: "Bundled SteamCMD", path: bundledDir }],
      }),
    });

    renderSettings({
      steamCmdStatus: {
        ...readyStatus,
        executablePath: `${bundledDir}/steamcmd.exe`,
      },
    });
    await openCategory(user, "About");

    await waitFor(() => {
      expect(screen.getByText("Bundled SteamCMD")).toBeInTheDocument();
    });
    expect(screen.queryByText(/Not in use/i)).not.toBeInTheDocument();
    expect(document.querySelector("[data-bundled-steamcmd-note]")).toBeNull();
  });

  it("shows install when SteamCMD is missing and toggles native console", async () => {
    const user = userEvent.setup();
    const onOpenNativeTerminalOnStartChange = vi.fn();
    stubSettingsApi();

    renderSettings({
      steamCmdStatus: {
        ...readyStatus,
        detected: false,
        executablePath: null,
        depotCacheDir: null,
        contentCacheDir: null,
      },
      onOpenNativeTerminalOnStartChange,
    });

    await openCategory(user, "SteamCMD");
    expect(screen.getByText("Needs setup")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Install SteamCMD/i })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Open$/i })[0]).toBeDisabled();

    await openCategory(user, "Profiles");
    await user.click(
      screen.getByRole("switch", {
        name: /Show native console when a server starts/i,
      }),
    );
    expect(onOpenNativeTerminalOnStartChange).toHaveBeenCalledWith(true);
  });

  it("persists the single WGS RAM optimization switch", async () => {
    const user = userEvent.setup();
    stubSettingsApi();
    renderSettings();
    await openCategory(user, "Profiles");
    const toggle = screen.getByRole("switch", { name: "Optimize system RAM before starting a server" });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());
    expect(window.api.setOptimizeRamBeforeStart).toHaveBeenCalledWith(true);
  });

  it("switches the frozen server watchdog mode", async () => {
    const user = userEvent.setup();
    stubSettingsApi();
    renderSettings();
    await openCategory(user, "Profiles");
    await waitFor(() => expect(window.api.getHangWatchdogMode).toHaveBeenCalled());
    const group = screen.getByRole("radiogroup", { name: "Frozen server watchdog" });
    expect(within(group).getByRole("radio", { name: "Restart" })).toBeChecked();
    await user.click(within(group).getByRole("radio", { name: "Alert only" }));
    await waitFor(() => expect(window.api.setHangWatchdogMode).toHaveBeenCalledWith("alert"));
  });

  it("switches the join/leave world-save mode", async () => {
    const user = userEvent.setup();
    stubSettingsApi();
    renderSettings();
    await openCategory(user, "Profiles");
    await waitFor(() => expect(window.api.getPlayerSessionSaveMode).toHaveBeenCalled());
    const legacy = screen.getByRole("radio", { name: "Legacy" });
    expect(screen.getByRole("radio", { name: "Transfer-safe" })).toBeChecked();
    await user.click(legacy);
    await waitFor(() => expect(window.api.setPlayerSessionSaveMode).toHaveBeenCalledWith("legacy"));
    await waitFor(() => expect(legacy).toBeChecked());
  });

  it("prevents conflicting SteamCMD actions while installation is active", async () => {
    const user = userEvent.setup();
    stubSettingsApi();

    renderSettings({
      steamCmdBusy: true,
      steamCmdStatus: {
        ...readyStatus,
        detected: false,
        executablePath: null,
        operation: "install-steamcmd",
        busy: true,
        running: true,
      },
    });

    await openCategory(user, "SteamCMD");
    expect(screen.getByText("Installing…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^choose/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /install steamcmd/i })).toBeDisabled();
  });

  it("loads log retention defaults and opens cleanup preview", async () => {
    const user = userEvent.setup();
    const previewLogCleanup = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            category: "events",
            serverId: "srv-1",
            serverName: "Alpha",
            targetKey: "9",
            label: "old event",
            reason: "older than 90d",
            sizeBytes: 0,
          },
        ],
        totalBytes: 0,
        byCategory: [
          { category: "events", count: 1, bytes: 0 },
          { category: "updateLogs", count: 0, bytes: 0 },
        ],
        byServer: [{ serverId: "srv-1", serverName: "Alpha", count: 1, bytes: 0 }],
      },
    });
    stubSettingsApi({ previewLogCleanup });

    renderSettings();
    await openCategory(user, "Log files");

    await waitFor(() => {
      expect(window.api.getLogRetentionSettings).toHaveBeenCalled();
    });
    expect(screen.getByText("Log retention")).toBeInTheDocument();
    expect(screen.getByLabelText("Keep everyday activity history for days")).toHaveValue("90");

    await user.click(screen.getByRole("button", { name: /Clean up now/i }));
    /* Shared dialog atom mounts through a transition — await it. */
    expect(await screen.findByText("Clean up old logs")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Scan$/i }));
    await waitFor(() => {
      expect(previewLogCleanup).toHaveBeenCalled();
      expect(screen.getByText(/Will remove 1 item/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Remove 1$/i })).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /^Scan$/i })).not.toBeInTheDocument();
  });

  it("rolls back log retention when the IPC call rejects", async () => {
    const user = userEvent.setup();
    const setLogRetentionSettings = vi.fn().mockRejectedValue(new Error("Settings transport unavailable"));
    stubSettingsApi({ setLogRetentionSettings });

    renderSettings();
    await openCategory(user, "Log files");

    const autoCleanup = await screen.findByRole("switch", {
      name: "Clean up logs automatically",
    });
    const initialChecked = (autoCleanup as HTMLInputElement).checked;
    await user.click(autoCleanup);

    await waitFor(() => {
      expect(screen.getByText("Settings transport unavailable")).toBeInTheDocument();
      expect((autoCleanup as HTMLInputElement).checked).toBe(initialChecked);
      expect(autoCleanup).toBeEnabled();
    });
  });

  it("checks for Obsidian updates and shows an available status", async () => {
    const user = userEvent.setup();
    const checkForAppUpdate = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        phase: "available",
        currentVersion: "0.1.0",
        availableVersion: "0.2.0",
        percent: null,
        error: null,
        isPackaged: true,
        releasePageUrl: "https://github.com/Gunter1122cloud/obsidian-newgen/releases",
        releaseNotesUrl: "https://github.com/Gunter1122cloud/obsidian-newgen/releases/tag/v0.2.0",
        installBlockedReason: "not-ready",
        installBlockedMessage: "Download the update before restarting to install.",
      },
    });
    stubSettingsApi({ checkForAppUpdate });

    renderSettings();
    await openCategory(user, "About");

    await waitFor(() => {
      expect(window.api.getAppUpdateStatus).toHaveBeenCalled();
    });
    expect(screen.getByText("Obsidian updates")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Check now/i }));
    await waitFor(() => {
      expect(checkForAppUpdate).toHaveBeenCalled();
      expect(screen.getByText(/Update available · v0\.2\.0/i)).toBeInTheDocument();
    });
  });

  it("opens the in-app What's new changelog from Obsidian updates (#290)", async () => {
    const user = userEvent.setup();
    stubSettingsApi();
    renderSettings({ appVersion: "0.11.0" });
    await openCategory(user, "About");

    await waitFor(() => {
      expect(window.api.getAppUpdateStatus).toHaveBeenCalled();
    });
    await user.click(screen.getByRole("button", { name: /What's new/i }));
    expect(await screen.findByRole("button", { name: /Got it/i })).toBeInTheDocument();
    expect(document.querySelector("[data-changelog-modal]")).not.toBeNull();
    expect(screen.getByRole("radio", { name: /earlier releases/i })).toBeChecked();
  });

  it("leaves checking state when the update IPC call rejects", async () => {
    const user = userEvent.setup();
    const checkForAppUpdate = vi.fn().mockRejectedValue(new Error("Update transport unavailable"));
    stubSettingsApi({ checkForAppUpdate });

    renderSettings();
    await openCategory(user, "About");

    await waitFor(() => {
      expect(window.api.getAppUpdateStatus).toHaveBeenCalled();
    });
    const checkButton = screen.getByRole("button", { name: /Check now/i });
    await user.click(checkButton);

    await waitFor(() => {
      expect(screen.getByText(/v0\.1\.0 · Check failed/i)).toBeInTheDocument();
      expect(screen.getByText("Update transport unavailable")).toBeInTheDocument();
      expect(checkButton).toBeEnabled();
    });
  });

  it("links GitHub and Discord community on About", async () => {
    const user = userEvent.setup();
    stubSettingsApi();
    renderSettings();
    await openCategory(user, "About");

    const github = screen.getByRole("link", { name: /^GitHub$/i });
    expect(github).toHaveAttribute("href", "https://github.com/Gunter1122cloud/obsidian-newgen");
    expect(github).toHaveAttribute("target", "_blank");

    const discord = screen.getByRole("link", { name: /^Discord$/i });
    expect(discord).toHaveAttribute("href", "https://discord.gg/kRZrgyegr");
    expect(discord).toHaveAttribute("target", "_blank");
  });

  it("links third-party notices on About", async () => {
    const user = userEvent.setup();
    stubSettingsApi();
    renderSettings();
    await openCategory(user, "About");

    const link = screen.getByRole("link", { name: /View on GitHub/i });
    expect(link).toHaveAttribute(
      "href",
      "https://github.com/Gunter1122cloud/obsidian-newgen/blob/main/THIRD_PARTY_NOTICES.md",
    );
    expect(link).toHaveAttribute("target", "_blank");
  });
});
