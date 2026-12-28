import { app, BrowserWindow, Menu, dialog, screen, shell, type Tray } from "electron";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { hostname } from "node:os";
import type { DatabaseSync } from "node:sqlite";
import { AppSettingsRepository } from "../backend/infra/db/app-settings-repository";
import {
  createElectronDatabaseRecoveryUi,
  DatabaseRecoveryAbortedError,
  openDatabaseWithOperatorRecovery,
} from "./database-boot-recovery";
import { BackupRepository } from "../backend/infra/db/backup-repository";
import { ServerRepository } from "../backend/infra/db/server-repository";
import { ProcessManager } from "../backend/infra/process/process-manager";
import { spawnAsaProcess } from "../backend/infra/process/process-spawn";
import { optimizeRamBeforeStart } from "../backend/infra/process/windows-ram-optimization";
import {
  isTimerResolutionGuardEnabled,
  TIMER_RESOLUTION_SETTING_KEY,
  TimerResolutionGuard,
} from "../backend/infra/process/windows-timer-resolution";
import { startDiscordControl } from "./discord-control";
import { readUpdateGateConfig } from "./update-gate-config";
import { UpdateGateRuntime } from "../backend/domains/maintenance/update-gate-runtime";
import { MariaDbUpdateGateStore } from "../backend/domains/maintenance/update-gate-store";
import { planOperatorActionEvent } from "../shared/audit/operator-action";
import { bootstrapBackgroundFromStored } from "../shared/app-chrome";
import { APPEARANCE_SETTINGS_KEY } from "../shared/settings/appearance";
import { BackupService } from "../backend/domains/backups/backup-service";
import { BackupScheduler } from "../backend/domains/backups/backup-scheduler";
import { MaintenanceScheduler } from "../backend/domains/maintenance/maintenance-scheduler";
import { MaintenanceService } from "../backend/domains/maintenance/maintenance-service";
import { MaintenanceRepository } from "../backend/infra/db/maintenance-repository";
import { CrashRecoveryService } from "../backend/domains/crash-recovery/crash-recovery-service";
import { CrashRecoveryRepository } from "../backend/infra/db/crash-recovery-repository";
import { PlayerSessionWatcher } from "../backend/domains/backups/player-session-watcher";
import { TransferSafeSaveScheduler } from "../backend/domains/backups/transfer-safe-save-scheduler";
import { ClusterTransferSnapshotter } from "../backend/domains/backups/cluster-transfer-snapshots";
import { latestWorldSaveWriteAt } from "../backend/domains/backups/world-save-time";
import { ServerHangWatchdog } from "../backend/domains/instances/server-hang-watchdog";
import { asaPrimaryLogPath } from "../backend/infra/process/asa-log-tail";
import { HANG_WATCHDOG_MODE_SETTING_KEY, parseHangWatchdogMode } from "../shared/settings/hang-watchdog";
import { stat as statFile } from "node:fs/promises";
import {
  PLAYER_SESSION_SAVE_MODE_SETTING_KEY,
  parsePlayerSessionSaveMode,
} from "../shared/settings/player-session-save-mode";
import { ProcessMetricsSampler } from "../backend/domains/instances/process-metrics-sampler";
import { IniService } from "../backend/domains/config/ini-service";
import { ClusterIniTemplateService } from "../backend/domains/config/cluster-ini-template-service";
import { ClusterIniTemplateApplyService } from "../backend/domains/config/cluster-ini-template-apply-service";
import { ConfigTransferService } from "../backend/domains/config/config-transfer-service";
import { ClusterIniTemplateRepository } from "../backend/infra/db/cluster-ini-template-repository";
import { PendingServerIniRepository } from "../backend/infra/db/pending-server-ini-repository";
import { InstanceService } from "../backend/domains/instances/instance-service";
import { runAutoStartOnLaunch } from "../backend/domains/instances/auto-start";
import { isFilesJobOperation, isOccupyingFilesJobStatus } from "../shared/server/files-job-priority";
import { OPEN_NATIVE_CONSOLE_SETTING_KEY, parseOpenNativeConsolePref } from "../shared/settings/open-native-console";
import { LogsService } from "../backend/domains/logs/logs-service";
import { LogRetentionScheduler } from "../backend/domains/logs/log-retention-scheduler";
import { UpdateService } from "../backend/domains/updates/update-service";
import { SteamCmdBuildProbe } from "../backend/domains/updates/steamcmd-build-probe";
import { setSecondaryOfficialBuildSource } from "../backend/domains/instances/official-ark-probe";
import { MoveInstallService } from "../backend/domains/instances/move-install-service";
import { ModsService } from "../backend/domains/mods/mods-service";
import { createLocalCurseForgeKeyStore } from "./local-curseforge-key";
import { HostedResourcesService } from "../backend/domains/hosted-resources/hosted-resources-service";
import { HostedResourcesRepository } from "../backend/infra/db/hosted-resources-repository";
import { gameUserSettingsIniPath } from "../backend/domains/instances/sync-profile-ini";
import { buildLaunchArgs } from "../backend/domains/instances/launch-args";
import { InstanceLockManager } from "../backend/orchestration/instance-lock-manager";
import { AppUpdateService } from "./app-update-service";
import { DiscordWebhookService } from "./discord-webhook-service";
import { attachDevToolsShortcuts, isDevToolsAllowed } from "./devtools";
import { collectKnownSecrets } from "../shared/credential-redaction";
import { registerIpcHandlers } from "./ipc-handlers";
import { setIpcDiagnosticKnownSecrets } from "./ipc-validate";
import {
  applyTrayContextMenu,
  createAppTray,
  formatTrayServerStatus,
  showBrowserWindow,
  type AppTrayOptions,
} from "./app-tray";
import { readDesktopShellPreferences } from "./desktop-shell-settings";
import { FleetOsNotifier, showNativeOsNotification } from "./os-notifications";
import { isAllowedExternalUrl } from "../shared/external-url-policy";
import {
  attachWindowStatePersistence,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  readStoredWindowState,
  resolveSplashPlacement,
  resolveWindowCreationOptions,
  type PersistedWindowState,
} from "./window-state";
import { peekStoredWindowState } from "./window-state-peek";
import { quitFlagsAfterCancel, shouldPreventCloseDuringQuit } from "./quit-gate";
import { removeLeftRunningProcess, upsertLeftRunningProcess } from "../backend/infra/process/left-running-store";
import { reattachLeftRunningProcesses } from "../backend/infra/process/left-running-reattach";
import { applyWindowsLoginItem } from "./windows-login-item";
import { APP_VERSION } from "../shared/app-version";
import {
  SPLASH_HEIGHT,
  SPLASH_MAX_MS,
  SPLASH_WIDTH,
  closeSplashWindow,
  createSplashWindow,
  remainingSplashHoldMs,
  shouldShowSplash,
} from "./splash-window";
import type { ServerCrashedNotifyPayload, SteamCmdJobTerminalPayload } from "../shared/settings/os-notification-events";
import {
  IPC_PUSH,
  type SteamCmdProgressPush,
  type ServerStopProgressPush,
  type MoveInstallProgressPush,
  type CloneInstallProgressPush,
  type RconStatusChangedPush,
  type PlayerListUpdatedPush,
  type ProcessMetricsUpdatedPush,
  type ServerIniChangedPush,
} from "../shared/ipc";
import type { AppUpdateStatus } from "../shared/settings/app-update";
import { normalizeCloneInstallProgress, normalizeServerStopProgress } from "../shared/types";
import type { BackupChangedPush } from "../backend/domains/backups/backup-service";
import type { ServerRuntimeInfo } from "../shared/types";
import type { DiscordClosedByUserPayload, DiscordUpdateEventPayload } from "../shared/settings/discord-webhook";

const e2eUserData = process.env["YARK_E2E_USER_DATA"]?.trim();
if (!app.isPackaged && e2eUserData) {
  // Functional Electron tests use a disposable profile so they never mutate the
  // developer's real %APPDATA% database, preferences, or browser storage.
  app.setPath("userData", e2eUserData);
}

// Packaged installs stay single-instance (focus existing window). Unpackaged
// (`npm run dev` / `electron .`) skips the lock so a local build can run beside
// an installed Obsidian. Without `YARK_E2E_USER_DATA`, unpackaged shares the
// packaged AppData SQLite profile — concurrent writes can corrupt it; set the
// env whenever both may be open (see docs/server-lifecycle.md / `.env.example`).
let isPrimaryInstance = true;
if (app.isPackaged) {
  isPrimaryInstance = app.requestSingleInstanceLock();
  if (!isPrimaryInstance) {
    app.quit();
  } else if (process.platform === "win32") {
    // Must match electron-builder `appId` / Start Menu shortcut so Windows
    // associates the taskbar button (and toasts) with Obsidian's .exe icon.
    // Do not set this while unpackaged: an explicit AUMID makes Windows ignore
    // BrowserWindow `{ icon }` and fall back to electron.exe (Electron atom).
    app.setAppUserModelId("com.obsidian.newgen");
  }
}

let mainWindow: BrowserWindow | null = null;
let appTray: Tray | null = null;
/** Set once the main window exists; drained if second-instance fired during boot. */
let pendingSecondInstanceReveal = false;

if (app.isPackaged && isPrimaryInstance) {
  // Register early so a second launch during whenReady still focuses the UI.
  app.on("second-instance", () => {
    if (mainWindow !== null && !mainWindow.isDestroyed()) {
      showBrowserWindow(mainWindow);
      return;
    }
    pendingSecondInstanceReveal = true;
  });
}

function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow === null || mainWindow.isDestroyed()) {
    return;
  }
  const { webContents } = mainWindow;
  if (webContents.isDestroyed()) {
    return;
  }
  webContents.send(channel, payload);
}

/**
 * Resolve the Windows `BrowserWindow` / tray icon path.
 *
 * Packaging layout (electron-builder on Windows):
 * - `build.extraResources` copies `build/icon.ico` → `<resources>/icon.ico`
 *   beside the asar (not inside it), so packaged apps hit `process.resourcesPath` first.
 * - `build.win.icon` sets the `.exe` / installer icon separately; this helper is only
 *   for the live window chrome and tray.
 * - Dev / unpackaged: fall back to repo `build/icon.ico` via compiled `out/main`
 *   (`__dirname/../../build`) or `app.getAppPath()`.
 */
function resolveAppIcon(): string | undefined {
  const candidates = [
    join(process.resourcesPath, "icon.ico"),
    join(__dirname, "../../build/icon.ico"),
    join(app.getAppPath(), "build/icon.ico"),
  ];
  return candidates.find((candidate) => existsSync(candidate));
}

function createWindow(
  settings: AppSettingsRepository,
  options?: {
    onReadyToShow?: (win: BrowserWindow) => boolean | void;
    /** Keep off-screen/taskbar until the caller shows it (startup splash). */
    hiddenUntilReveal?: boolean;
  },
): BrowserWindow {
  const icon = resolveAppIcon();
  const displays = screen.getAllDisplays().map((display) => display.workArea);
  const creation = resolveWindowCreationOptions(readStoredWindowState(settings), displays);
  const hiddenUntilReveal = options?.hiddenUntilReveal === true;
  const win = new BrowserWindow({
    width: creation.width,
    height: creation.height,
    ...(creation.x !== undefined && creation.y !== undefined ? { x: creation.x, y: creation.y } : {}),
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    show: false,
    skipTaskbar: hiddenUntilReveal,
    focusable: !hiddenUntilReveal,
    title: "Obsidian Command NewGen",
    backgroundColor: bootstrapBackgroundFromStored(settings.get(APPEARANCE_SETTINGS_KEY)),
    ...(icon !== undefined ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: isDevToolsAllowed(),
    },
  });

  attachDevToolsShortcuts(win);

  // maximize() on a hidden window shows it on Windows — wait until `show`.
  if (creation.shouldMaximize) {
    win.once("show", () => {
      if (!win.isDestroyed() && !win.isMaximized()) {
        win.maximize();
      }
    });
  }
  win.once("ready-to-show", () => {
    const deferShow = options?.onReadyToShow?.(win) === false;
    if (!deferShow && !win.isDestroyed() && !win.isVisible()) {
      win.show();
    }
  });
  attachWindowStatePersistence(win, settings);

  // Reinforce window chrome / unpackaged taskbar icon (when no AUMID is set).
  if (icon !== undefined) {
    win.setIcon(icon);
  }

  // The renderer is local-only. Block in-app navigation / new BrowserWindows.
  // Allowlisted http(s) target=_blank links open in the OS browser (Mantine Anchor, etc.).
  win.webContents.on("will-navigate", (event) => {
    event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  win.on("closed", () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  if (process.env["ELECTRON_RENDERER_URL"] !== undefined) {
    void win.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    void win.loadFile(join(__dirname, "../renderer/index.html"));
  }
  return win;
}

if (isPrimaryInstance) {
  void app.whenReady().then(async () => {
    // No native File/Edit/View/Help bar — Quit lives on the system tray menu.
    Menu.setApplicationMenu(null);

    let splash: BrowserWindow | null = null;
    let splashDismissed = false;
    let splashHoldTimer: ReturnType<typeof setTimeout> | null = null;
    let splashMaxTimer: ReturnType<typeof setTimeout> | null = null;
    let mainReadyToShow = false;
    let splashShownAt = 0;
    /**
     * Assigned after reattach (needs `instances` / SQLite). No-op until then.
     * Skips while splash is still up. Single-flight for the process lifetime
     * (`show` can fire again after hide-to-tray or an early splash-time show).
     */
    let notifyMainUiReadyForAutoStart = (): void => {};
    /** `show` is the trigger; call notify only when `show()` would be a no-op. */
    const showMainThenAutoStart = (win: BrowserWindow): void => {
      if (win.isDestroyed()) {
        return;
      }
      if (!win.isVisible()) {
        win.show();
        return;
      }
      notifyMainUiReadyForAutoStart();
    };
    const clearSplashTimers = (): void => {
      if (splashHoldTimer !== null) {
        clearTimeout(splashHoldTimer);
        splashHoldTimer = null;
      }
      if (splashMaxTimer !== null) {
        clearTimeout(splashMaxTimer);
        splashMaxTimer = null;
      }
    };
    const dismissSplash = (): void => {
      splashDismissed = true;
      clearSplashTimers();
      closeSplashWindow(splash);
      splash = null;
    };
    const revealMainAfterSplash = (): void => {
      const win = mainWindow;
      dismissSplash();
      if (win === null || win.isDestroyed()) {
        return;
      }
      win.setSkipTaskbar(false);
      win.setFocusable(true);
      showMainThenAutoStart(win);
      win.focus();
    };
    const scheduleSplashHandoff = (): void => {
      if (!mainReadyToShow || splashShownAt === 0) {
        return;
      }
      const remaining = remainingSplashHoldMs(splashShownAt, Date.now());
      if (splashHoldTimer !== null) {
        clearTimeout(splashHoldTimer);
      }
      splashHoldTimer = setTimeout(() => {
        splashHoldTimer = null;
        revealMainAfterSplash();
      }, remaining);
    };

    const userData = app.getPath("userData");
    const dbPath = join(userData, "yark-server-manager.db");
    const displayWorkAreas = (): Array<{ x: number; y: number; width: number; height: number }> =>
      screen.getAllDisplays().map((display) => display.workArea);
    const primaryDisplayCenter = (): { x: number; y: number } => {
      const area = screen.getPrimaryDisplay().workArea;
      return {
        x: area.x + Math.floor(area.width / 2),
        y: area.y + Math.floor(area.height / 2),
      };
    };
    const splashPositionForStored = (stored: PersistedWindowState | null): { x: number; y: number } => {
      const displays = displayWorkAreas();
      return resolveSplashPlacement(
        { width: SPLASH_WIDTH, height: SPLASH_HEIGHT },
        resolveWindowCreationOptions(stored, displays),
        displays,
        primaryDisplayCenter(),
      );
    };

    if (shouldShowSplash()) {
      try {
        const placement = splashPositionForStored(peekStoredWindowState(dbPath));
        splash = createSplashWindow({
          version: APP_VERSION,
          icon: resolveAppIcon(),
          x: placement.x,
          y: placement.y,
        });
        splash.once("show", () => {
          splashShownAt = Date.now();
          scheduleSplashHandoff();
        });
        splash.on("closed", () => {
          if (splashDismissed) {
            return;
          }
          if (mainWindow !== null && !mainWindow.isDestroyed()) {
            showMainThenAutoStart(mainWindow);
            return;
          }
          app.quit();
        });
        splashMaxTimer = setTimeout(() => {
          splashMaxTimer = null;
          revealMainAfterSplash();
        }, SPLASH_MAX_MS);
      } catch {
        splash = null;
      }
    }

    let db: DatabaseSync;
    try {
      db = await openDatabaseWithOperatorRecovery(
        dbPath,
        createElectronDatabaseRecoveryUi({
          showMessageBox: (options) => dialog.showMessageBox(options),
          showItemInFolder: (fullPath) => shell.showItemInFolder(fullPath),
          quitApp: () => {
            app.exit(1);
          },
        }),
      );
    } catch (error) {
      dismissSplash();
      if (error instanceof DatabaseRecoveryAbortedError) {
        return;
      }
      throw error;
    }
    const settings = new AppSettingsRepository(db);
    const discordWebhook = new DiscordWebhookService(settings);
    if (splash !== null && !splash.isDestroyed()) {
      const aligned = splashPositionForStored(readStoredWindowState(settings));
      splash.setPosition(aligned.x, aligned.y);
    }
    const repo = new ServerRepository(db);
    setIpcDiagnosticKnownSecrets(() => collectKnownSecrets(repo.list()));
    // ponytail: reads every managed INI on each diagnostics call; cache if the
    // fleet grows. Off by default, so this only runs when the operator asks.
    const hostedResources = new HostedResourcesService({
      repo: new HostedResourcesRepository(db),
      settings,
      readReferenceSources: () =>
        repo.list().map((profile) => {
          let text = "";
          try {
            text = readFileSync(gameUserSettingsIniPath(profile.installDir), "utf8");
          } catch {
            text = "";
          }
          // A consumer can take its URL from a launch flag instead of the INI, so the
          // effective command line is scanned alongside GameUserSettings.ini.
          let launchArgs = profile.extraArgs;
          try {
            launchArgs = buildLaunchArgs(profile);
          } catch {
            // Keep the raw args; a profile Obsidian cannot compose must not blank diagnostics.
          }
          return { serverId: profile.id, serverName: profile.name, text, launchArgs };
        }),
    });
    const backupRepo = new BackupRepository(db);
    const maintenanceRepo = new MaintenanceRepository(db);
    const crashRecoveryRepo = new CrashRecoveryRepository(db);
    // Minimized ASA consoles lose the 1 ms timer on Windows 11 and drop to ~21 FPS.
    const timerResolutionGuard = new TimerResolutionGuard({
      isEnabled: () => isTimerResolutionGuardEnabled(settings.get(TIMER_RESOLUTION_SETTING_KEY)),
    });
    const processManager = new ProcessManager({
      spawnProcess: (...args) => {
        if (settings.get("optimizeRamBeforeStart") === "1") optimizeRamBeforeStart();
        const child = spawnAsaProcess(...args);
        timerResolutionGuard.onServerSpawned(child.pid);
        return child;
      },
      onProcessCheckpoint: (record) => upsertLeftRunningProcess(settings, record),
      onProcessCheckpointCleared: (serverId) => removeLeftRunningProcess(settings, serverId),
      knownSecrets: () => collectKnownSecrets(repo.list()),
    });
    const locks = new InstanceLockManager();
    const pendingServerIniRepo = new PendingServerIniRepository(db);
    const iniService = new IniService(repo, locks, {
      pending: pendingServerIniRepo,
      isServerActive: (serverId) => processManager.isActive(serverId),
    });
    const backupService = new BackupService(
      repo,
      backupRepo,
      processManager,
      settings,
      join(userData, "backups"),
      (serverId) => {
        iniService.clearPendingServerIni(serverId);
      },
    );
    const instances = new InstanceService(repo, processManager, backupService, locks, {
      resolveOpenNativeConsole: () => parseOpenNativeConsolePref(settings.get(OPEN_NATIVE_CONSOLE_SETTING_KEY)),
      flushPendingServerIni: async (serverId) => {
        const flushed = await iniService.flushPendingServerIni(serverId);
        if (flushed) {
          void backupService.createIniSaveBackup(serverId).catch(() => undefined);
        }
        return flushed;
      },
      syncProfileOwnedKeys: (serverId, profile, options) => iniService.syncProfileOwnedKeys(serverId, profile, options),
    });
    const backupScheduler = new BackupScheduler(backupService);
    const logsService = new LogsService(repo, backupService, join(userData, "update-logs"), processManager, settings);
    const updateService = new UpdateService(
      repo,
      backupService,
      instances,
      processManager,
      locks,
      settings,
      join(userData, "update-logs"),
      join(userData, "steamcmd"),
    );
    // steamcmd.net can lag a Steam release by hours; also ask Steam directly.
    const steamBuildProbe = new SteamCmdBuildProbe({
      probeHome: join(userData, "steamcmd-build-probe"),
      findSteamCmdExecutable: () => updateService.findSteamCmdExecutableCached(),
    });
    setSecondaryOfficialBuildSource(() => steamBuildProbe.readPublicBuild());
    const maintenanceService = new MaintenanceService(maintenanceRepo, repo, processManager, instances, updateService);
    const maintenanceScheduler = new MaintenanceScheduler(maintenanceService);
    const crashRecoveryService = new CrashRecoveryService(crashRecoveryRepo, repo, processManager, instances, locks);
    crashRecoveryService.setMaintenanceActiveCheck((serverId) => maintenanceService.isMaintenanceActive(serverId));
    crashRecoveryService.setRuntimeChangeNotify((serverId) => {
      sendToRenderer(IPC_PUSH.serverStatus, crashRecoveryService.annotateStatus(processManager.getStatus(serverId)));
    });
    maintenanceService.setOutcomeNotify((outcome) => {
      const serverName = repo.get(outcome.serverId)?.name ?? outcome.serverId;
      discordWebhook.notifyMaintenance({ ...outcome, serverName });
      const failed = !outcome.restartOk || outcome.wipe === "failed";
      const wipe = outcome.wipe === "off" ? "" : `wild wipe ${outcome.wipe}`;
      const planned = planOperatorActionEvent({
        source: "schedule",
        action: "scheduled-restart",
        serverName,
        result: [outcome.restartOk ? "restart ok" : "restart failed", wipe]
          .filter((part) => part.length > 0)
          .join(", "),
        severity: failed ? "warning" : "info",
      });
      repo.addEvent(outcome.serverId, planned.type, planned.severity, planned.message, planned.details);
    });
    const updateGateConfig = readUpdateGateConfig(userData);
    if (updateGateConfig !== null) {
      maintenanceService.setUpdateGate(
        new UpdateGateRuntime({
          config: updateGateConfig,
          store: new MariaDbUpdateGateStore(updateGateConfig),
          hostName: hostname(),
          servers: () => repo.list(),
          installation: () => instances.installationInfo(false),
          runtime: (serverId) => processManager.getStatus(serverId),
          recoveryPending: (serverId) =>
            crashRecoveryService.annotateStatus(processManager.getStatus(serverId)).crashRecovery != null,
          rconAlive: async (serverId) => {
            await instances.execRcon(serverId, "ListPlayers", { recordEvent: false });
            return true;
          },
          startServer: (serverId) => instances.start(serverId),
          addEvent: (serverId, type, severity, message, details) =>
            repo.addEvent(serverId, type, severity, message, details),
        }),
      );
    }
    maintenanceService.setRuntimeChangeNotify((serverId) => {
      sendToRenderer(
        IPC_PUSH.serverStatus,
        maintenanceService.annotateStatus(crashRecoveryService.annotateStatus(processManager.getStatus(serverId))),
      );
    });
    const playerSessionWatcher = new PlayerSessionWatcher(backupService, repo, processManager);
    const processMetricsSampler = new ProcessMetricsSampler(processManager);
    const clusterIniRepo = new ClusterIniTemplateRepository(db);
    const clusterIniService = new ClusterIniTemplateService(clusterIniRepo);
    const clusterIniApplyService = new ClusterIniTemplateApplyService(
      clusterIniRepo,
      repo,
      iniService,
      locks,
      backupService,
      processManager,
    );
    const configTransferService = new ConfigTransferService(
      repo,
      instances,
      iniService,
      locks,
      backupService,
      processManager,
    );
    const moveInstallService = new MoveInstallService(
      repo,
      instances,
      processManager,
      backupService,
      locks,
      join(userData, "move-install-staging.json"),
      join(userData, "move-install-pending-cleanup.json"),
    );
    const curseForgeKey = createLocalCurseForgeKeyStore(
      !app.isPackaged && e2eUserData ? { file: join(userData, "curseforge-key.dpapi") } : {},
    );
    const modsService = new ModsService({
      directApiKey: curseForgeKey.read,
      fetchImpl: (input, init) => fetch(input, init),
    });

    // Unify RCON traffic on the persistent session (stop / ListPlayers / console).
    processManager.setRconExecutor((serverId, command) =>
      instances.execRcon(serverId, command, { recordEvent: false }),
    );
    playerSessionWatcher.setListPlayersExecutor((serverId) =>
      instances.execRcon(serverId, "ListPlayers", { recordEvent: false }),
    );
    // Join/leave no longer stalls the map: only cross-ARK arrivals get one
    // delayed, coalesced SaveWorld (Settings → Profiles → player saves).
    const transferSafeSaves = new TransferSafeSaveScheduler({
      exec: (serverId, command, timeoutMs) => instances.execRcon(serverId, command, { recordEvent: false, timeoutMs }),
      isRunning: (serverId) => processManager.getStatus(serverId).status === "running",
      addEvent: (serverId, severity, message) =>
        repo.addEvent(serverId, severity === "info" ? "rcon_command" : "error", severity, message),
      lastWorldSaveAt: async (serverId) => {
        const server = repo.get(serverId);
        return server === null ? null : latestWorldSaveWriteAt(server);
      },
    });
    const transferSnapshots = new ClusterTransferSnapshotter(join(userData, "transfer-snapshots"), {
      onError: (message) => console.warn(`[transfer-snapshots] ${message}`),
    });
    // Process alive but game thread stopped (no RCON, no log line): report, then restart.
    const hangWatchdog = new ServerHangWatchdog({
      listRunning: () =>
        repo
          .list()
          .filter((profile) => processManager.getStatus(profile.id).status === "running")
          .map((profile) => ({ id: profile.id, name: profile.name })),
      logWrittenAt: async (serverId) => {
        const profile = repo.get(serverId);
        if (profile === null) return null;
        try {
          return (await statFile(asaPrimaryLogPath(profile.installDir))).mtimeMs;
        } catch {
          return null;
        }
      },
      getMode: () => parseHangWatchdogMode(settings.get(HANG_WATCHDOG_MODE_SETTING_KEY)),
      isBusy: (serverId) =>
        maintenanceService.isMaintenanceActive(serverId) ||
        instances.isStopInProgress(serverId) ||
        locks.isLocked(serverId),
      addEvent: (serverId, severity, message) =>
        repo.addEvent(serverId, severity === "info" ? "server_started" : "error", severity, message),
      notify: (serverId, serverName, message) => discordWebhook.notifyUnresponsive({ serverId, serverName, message }),
      restart: (serverId) => instances.restart(serverId),
    });
    playerSessionWatcher.setRconHealthListener((serverId, ok) => hangWatchdog.noteRcon(serverId, ok));
    playerSessionWatcher.configureSessionSaves({
      getMode: () => parsePlayerSessionSaveMode(settings.get(PLAYER_SESSION_SAVE_MODE_SETTING_KEY)),
      transferSaves: transferSafeSaves,
      snapshots: transferSnapshots,
    });

    backupScheduler.start();
    maintenanceScheduler.start();
    crashRecoveryService.start();
    playerSessionWatcher.start();
    hangWatchdog.start();
    processMetricsSampler.start();
    const logRetentionScheduler = new LogRetentionScheduler(logsService);
    logRetentionScheduler.start();
    void hostedResources.start();
    applyWindowsLoginItem(readDesktopShellPreferences(settings).startWithWindows);

    // Drop leftover Obsidian move-staging dirs from interrupted attempts (#56).
    void moveInstallService.sweepStaleStaging().catch((error: unknown) => {
      console.error("Move-install staging sweep failed", error);
    });

    // Before UI / auto-start: reclaim ASA left after crash / unexpected exit (#59).
    const reattachOutcomes = await reattachLeftRunningProcesses(settings, repo, processManager);
    // First sweep also covers servers reattached above or started outside Obsidian.
    timerResolutionGuard.start();

    // Auto-start after the main window is shown (splash dismissed). Native
    // consoles must not open over the splash (#350). Re-read the console pref
    // at that point so a legacy localStorage migrate can land first.
    let autoStartStarted = false;
    notifyMainUiReadyForAutoStart = (): void => {
      if (splash !== null && !splash.isDestroyed()) {
        return;
      }
      if (autoStartStarted) {
        return;
      }
      autoStartStarted = true;
      void (async () => {
        try {
          await updateService.resumeQueuedFileJobsOnLaunch();
        } catch (error: unknown) {
          console.error("Resume pending Downloads on launch failed", error);
        }
        const occupyingServerIds = new Set(
          updateService
            .getSteamCmdStatus()
            .criticalJobs.filter(
              (job) =>
                isFilesJobOperation(job.operation) && isOccupyingFilesJobStatus(job.status) && job.serverId.length > 0,
            )
            .map((job) => job.serverId),
        );
        try {
          await runAutoStartOnLaunch({
            profiles: repo.list().filter((profile) => !occupyingServerIds.has(profile.id)),
            reattachOutcomes,
            processes: processManager,
            repo,
            start: (serverId, options) => instances.start(serverId, options),
            openNativeConsole: parseOpenNativeConsolePref(settings.get(OPEN_NATIVE_CONSOLE_SETTING_KEY)),
          });
        } catch (error: unknown) {
          console.error("Auto-start on launch failed", error);
        }
      })();
    };

    const evaluateAppUpdateSafety = (): "servers-running" | "critical-job" | "operation-in-progress" | null => {
      if (instances.shouldBlockAppQuit()) {
        return "operation-in-progress";
      }
      if (
        repo.list().some((profile) => {
          const status = processManager.getStatus(profile.id).status;
          return status === "starting" || status === "stopping";
        })
      ) {
        return "operation-in-progress";
      }
      const steam = updateService.getSteamCmdStatus();
      if (steam.busy) {
        return "critical-job";
      }
      const activeCritical = steam.criticalJobs.some(
        (job) => job.status === "pending" || job.status === "retrying" || job.status === "running",
      );
      if (activeCritical) {
        return "critical-job";
      }
      return null;
    };

    let allowQuit = false;
    /**
     * Quit coordination:
     * - `isQuitting`: real shutdown started (tray / sidebar Quit / settle / before-quit).
     *   Window `close` must not re-hide to tray while this is true.
     * - `allowQuit`: stop/settle finished; next `app.quit()` / `before-quit` may exit.
     * - `pendingQuit`: single-flight promise for async stop-before-quit work.
     */
    let isQuitting = false;
    let pendingQuit: Promise<void> | null = null;
    let quitPolicyPromptInFlight = false;
    const discordControl = app.isPackaged
      ? startDiscordControl(
          userData,
          instances,
          () => !isQuitting,
          (serverId, action, userId) => {
            const planned = planOperatorActionEvent({
              source: "discord",
              action,
              actor: userId,
              serverName: repo.get(serverId)?.name ?? serverId,
            });
            repo.addEvent(serverId, planned.type, planned.severity, planned.message, planned.details);
          },
          (limit) => repo.recentEvents(limit),
          {
            instances,
            backups: backupService,
            maintenance: maintenanceService,
            crashRecovery: crashRecoveryService,
            updates: updateService,
            readEvents: (limit) => repo.recentEvents(limit),
          },
        )
      : null;

    const requestAppQuit = (): void => {
      // Real quit path — goes through before-quit (#59 confirm Stop / Cancel).
      // Must set isQuitting before app.quit() so window `close` does not
      // re-interpret the shutdown as “hide to tray”.
      isQuitting = true;
      app.quit();
    };

    // The existing Leave snapshot/reattach path is shared by normal quit and self-update.
    const leaveRunningServers = async (): Promise<void> => {
      const assertIdle = (): void => {
        if (evaluateAppUpdateSafety() !== null) {
          throw new Error("Wait for the active server operation to finish.");
        }
      };
      assertIdle();
      backupScheduler.stop();
      maintenanceScheduler.stop();
      crashRecoveryService.dispose();
      try {
        const records = await processManager.collectLeaveIdentities(repo.list());
        assertIdle();
        const activeIds = repo
          .list()
          .filter((profile) => processManager.isActive(profile.id))
          .map((profile) => profile.id);
        if (activeIds.some((id) => !records.some((record) => record.serverId === id))) {
          throw new Error("Server processes changed during exit preparation. Try again.");
        }
        for (const record of records) {
          upsertLeftRunningProcess(settings, record);
        }
        processManager.detachAfterLeavePersist(records);
      } catch (error) {
        backupScheduler.start();
        maintenanceScheduler.start();
        crashRecoveryService.start();
        throw error;
      }
    };

    const appUpdateService = new AppUpdateService({
      evaluate: evaluateAppUpdateSafety,
      prepareQuit: async () => {
        isQuitting = true;
        try {
          await leaveRunningServers();
          allowQuit = true;
        } catch (error) {
          isQuitting = false;
          throw error;
        }
      },
    });

    registerIpcHandlers(
      instances,
      repo,
      iniService,
      clusterIniService,
      clusterIniApplyService,
      configTransferService,
      logsService,
      updateService,
      modsService,
      backupService,
      maintenanceService,
      crashRecoveryService,
      moveInstallService,
      {
        app: userData,
        backups: join(userData, "backups"),
        updateLogs: join(userData, "update-logs"),
        steamcmd: join(userData, "steamcmd"),
        asaApiCache: join(userData, "cache", "asa-api"),
      },
      settings,
      playerSessionWatcher,
      processMetricsSampler,
      appUpdateService,
      discordWebhook,
      hostedResources,
      requestAppQuit,
      curseForgeKey,
    );

    const countActiveServers = (): number =>
      repo.list().filter((profile) => processManager.isActive(profile.id)).length;

    const hasActiveManagedServers = (): boolean => countActiveServers() > 0;

    /** Recreate the main window if it was destroyed (e.g. cancelled quit after close). */
    const ensureMainWindow = (): BrowserWindow => {
      if (mainWindow === null || mainWindow.isDestroyed()) {
        mainWindow = createWindow(settings);
        attachMainWindowCloseHandler(mainWindow);
      }
      return mainWindow;
    };

    const revealMainWindow = (): void => {
      showBrowserWindow(ensureMainWindow());
    };

    const fleetOsNotifier = new FleetOsNotifier({
      readPrefs: () => readDesktopShellPreferences(settings),
      getMainWindow: () => mainWindow,
      revealMainWindow,
      sendToRenderer,
    });

    const attachMainWindowCloseHandler = (win: BrowserWindow): void => {
      win.on("close", (event) => {
        // Final exit (after stop/settle or clean before-quit): destroy the window.
        // Must run before close-to-tray, or app.quit() would only hide.
        if (allowQuit) {
          return;
        }

        if (
          shouldPreventCloseDuringQuit({
            allowQuit,
            isQuitting,
            hasPendingQuitWork: pendingQuit !== null,
            quitPolicyPromptInFlight,
          })
        ) {
          event.preventDefault();
          revealMainWindow();
          return;
        }

        if (instances.shouldBlockAppQuit()) {
          event.preventDefault();
          revealMainWindow();
          void dialog.showMessageBox(ensureMainWindow(), {
            type: "info",
            title: "Server operation in progress",
            message: "Finish the active server operation before quitting Obsidian.",
            detail: "Keep the application open so stop/restart backup work can complete safely.",
            buttons: ["OK"],
          });
          return;
        }

        const { closeWindowToTray } = readDesktopShellPreferences(settings);
        if (closeWindowToTray) {
          event.preventDefault();
          win.hide();
          ensureTray();
          notifyTrayHide();
          return;
        }

        // Close-to-tray off + active servers: do not destroy the window yet.
        // Route through before-quit (#59 Ask/Stop). Cancel must keep UI alive.
        if (hasActiveManagedServers()) {
          event.preventDefault();
          requestAppQuit();
        }
        // No active servers: allow destroy → window-all-closed → quit.
      });
    };

    const trayOptions = (): AppTrayOptions => ({
      iconPath: resolveAppIcon(),
      onShow: () => revealMainWindow(),
      onQuit: requestAppQuit,
      getStatusLabel: () => formatTrayServerStatus(countActiveServers()),
    });

    const refreshTrayMenu = (): void => {
      if (appTray === null) {
        return;
      }
      applyTrayContextMenu(appTray, trayOptions());
    };

    let trayRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleTrayMenuRefresh = (): void => {
      if (trayRefreshTimer !== null) {
        return;
      }
      trayRefreshTimer = setTimeout(() => {
        trayRefreshTimer = null;
        refreshTrayMenu();
      }, 300);
    };

    const ensureTray = (): void => {
      if (appTray !== null) {
        scheduleTrayMenuRefresh();
        return;
      }
      appTray = createAppTray(trayOptions());
    };

    const previousServerStatuses = new Map<string, ServerRuntimeInfo["status"]>();
    processManager.on("status", (statusInfo: ServerRuntimeInfo) => {
      const info = maintenanceService.annotateStatus(crashRecoveryService.annotateStatus(statusInfo));
      sendToRenderer(IPC_PUSH.serverStatus, info);
      scheduleTrayMenuRefresh();
      const previous = previousServerStatuses.get(info.serverId);
      previousServerStatuses.set(info.serverId, info.status);
      const profile = repo.get(info.serverId);
      if (profile === null) return;
      if (info.status === "running" && previous === "starting") {
        discordWebhook.notifyLifecycle({
          serverId: info.serverId,
          serverName: profile.name,
          status: "started",
        });
      } else if (info.status === "stopped" && previous === "stopping") {
        discordWebhook.notifyLifecycle({
          serverId: info.serverId,
          serverName: profile.name,
          status: "stopped",
        });
      }
    });

    updateService.on("progress", (payload: SteamCmdProgressPush) => {
      sendToRenderer(IPC_PUSH.steamCmdProgress, payload);
    });

    instances.on("server-crashed", (payload: ServerCrashedNotifyPayload) => {
      fleetOsNotifier.notifyCrash(payload);
      discordWebhook.notifyCrash(payload);
    });

    instances.on("server-closed-by-user", (payload: DiscordClosedByUserPayload) => {
      discordWebhook.notifyClosedByUser(payload);
    });

    updateService.on("job-event", (payload: DiscordUpdateEventPayload) => {
      discordWebhook.notifyUpdate(payload);
    });

    updateService.on("job-terminal", (payload: SteamCmdJobTerminalPayload) => {
      fleetOsNotifier.notifySteamCmd(payload);
    });

    moveInstallService.on("progress", (payload: MoveInstallProgressPush) => {
      sendToRenderer(IPC_PUSH.moveInstallProgress, payload);
    });

    instances.on("clone-progress", (payload: CloneInstallProgressPush) => {
      sendToRenderer(IPC_PUSH.cloneInstallProgress, normalizeCloneInstallProgress(payload));
    });

    instances.on("stop-progress", (payload: ServerStopProgressPush) => {
      sendToRenderer(IPC_PUSH.serverStopProgress, normalizeServerStopProgress(payload));
    });

    backupService.on("changed", (payload: BackupChangedPush) => {
      sendToRenderer(IPC_PUSH.backupsChanged, payload);
    });

    iniService.on("changed", (payload: ServerIniChangedPush) => {
      sendToRenderer(IPC_PUSH.serverIniChanged, payload);
    });

    instances.on("rcon-status-changed", (payload: RconStatusChangedPush) => {
      sendToRenderer(IPC_PUSH.rconStatusChanged, payload);
    });

    playerSessionWatcher.on("players-updated", (payload: PlayerListUpdatedPush) => {
      sendToRenderer(IPC_PUSH.playerListUpdated, payload);
    });

    processMetricsSampler.on("metrics-updated", (payload: ProcessMetricsUpdatedPush) => {
      sendToRenderer(IPC_PUSH.processMetricsUpdated, payload);
    });

    appUpdateService.onStatus((status: AppUpdateStatus) => {
      sendToRenderer(IPC_PUSH.appUpdate, status);
      if (
        (status.phase === "available" || status.phase === "ready") &&
        status.availableVersion !== null &&
        status.availableVersion.trim().length > 0
      ) {
        fleetOsNotifier.notifyYarkUpdate({
          phase: status.phase,
          version: status.availableVersion,
        });
      }
    });

    mainWindow = createWindow(settings, {
      hiddenUntilReveal: splash !== null,
      onReadyToShow:
        splash !== null
          ? () => {
              mainReadyToShow = true;
              scheduleSplashHandoff();
              return false;
            }
          : undefined,
    });
    // `show` is the auto-start trigger when the window becomes visible.
    // Direct notify (below) is only for the case the window is already shown
    // so `show` will not fire (listener attached late).
    mainWindow.on("show", () => {
      notifyMainUiReadyForAutoStart();
    });
    if (!mainWindow.isDestroyed() && mainWindow.isVisible()) {
      notifyMainUiReadyForAutoStart();
    }
    if (splash !== null && !splash.isDestroyed()) {
      splash.setAlwaysOnTop(true);
    }
    if (splash !== null && mainWindow.isVisible()) {
      mainWindow.hide();
    }
    attachMainWindowCloseHandler(mainWindow);
    ensureTray();
    appUpdateService.startQuietCheck();
    if (pendingSecondInstanceReveal) {
      pendingSecondInstanceReveal = false;
      revealMainWindow();
    }

    const quitAfter = (work: Promise<unknown>): void => {
      if (pendingQuit !== null) return;
      isQuitting = true;
      quitPolicyPromptInFlight = false;
      pendingQuit = work
        .then(() => {
          allowQuit = true;
          pendingQuit = null;
          app.quit();
        })
        .catch((error: unknown) => {
          const reset = quitFlagsAfterCancel();
          allowQuit = reset.allowQuit;
          isQuitting = reset.isQuitting;
          quitPolicyPromptInFlight = reset.quitPolicyPromptInFlight;
          pendingQuit = null;
          revealMainWindow();
          void dialog.showMessageBox(ensureMainWindow(), {
            type: "error",
            title: "Could not exit Obsidian",
            message: "Obsidian will remain open. No additional stop will be attempted.",
            detail: error instanceof Error ? error.message : String(error),
            buttons: ["OK"],
          });
        });
    };

    const notifyTrayHide = (): void => {
      const prefs = readDesktopShellPreferences(settings);
      if (!prefs.osNotifyEnabled || prefs.trayCloseHintDismissed) {
        return;
      }
      showNativeOsNotification({
        title: "Obsidian",
        body: "Still running in the tray.",
        silent: true,
        onClick: () => {
          revealMainWindow();
        },
      });
    };

    app.on("activate", () => {
      revealMainWindow();
    });

    app.on("before-quit", (event) => {
      if (allowQuit) {
        return;
      }
      if (pendingQuit !== null || quitPolicyPromptInFlight) {
        event.preventDefault();
        return;
      }
      if (instances.shouldBlockAppQuit()) {
        event.preventDefault();
        isQuitting = false;
        revealMainWindow();
        void dialog.showMessageBox(ensureMainWindow(), {
          type: "info",
          title: "Server operation in progress",
          message: "Finish the active server operation before quitting Obsidian.",
          buttons: ["OK"],
        });
        return;
      }
      const profiles = repo.list();
      const activeProfiles = profiles.filter((p) => processManager.isActive(p.id));
      if (activeProfiles.length === 0) {
        // Allow BrowserWindow destroy; otherwise isQuitting + tray hide deadlocks quit.
        void updateService.cancelSteamCmd();
        allowQuit = true;
        isQuitting = true;
        return;
      }

      // One native dialog for all quit entry points when servers are active.
      event.preventDefault();

      const applyQuitDecision = (decision: "leave" | "stop" | "cancel"): void => {
        if (decision === "cancel") {
          const reset = quitFlagsAfterCancel();
          allowQuit = reset.allowQuit;
          isQuitting = reset.isQuitting;
          quitPolicyPromptInFlight = reset.quitPolicyPromptInFlight;
          pendingQuit = null;
          revealMainWindow();
          return;
        }
        if (decision === "leave") {
          quitAfter(leaveRunningServers());
          return;
        }
        // Keep UI visible so stop-progress (wait / save / backup) can show.
        // Stopping clears per-server crash-recovery checkpoints as processes exit.
        revealMainWindow();
        quitAfter(instances.stopAllForAppQuit());
      };

      quitPolicyPromptInFlight = true;
      isQuitting = true;
      const win = ensureMainWindow();
      revealMainWindow();
      const count = activeProfiles.length;
      void dialog
        .showMessageBox(win, {
          type: "question",
          buttons: ["Leave servers running", "Stop servers and quit", "Cancel"],
          defaultId: 0,
          cancelId: 2,
          noLink: true,
          title: "Quit Obsidian?",
          message: count === 1 ? "1 server is still running." : `${count} servers are still running.`,
          detail:
            "Leave running keeps ASA online. Obsidian reconnects on the next launch. Scheduled jobs pause while Obsidian is closed.",
        })
        .then((result) => {
          quitPolicyPromptInFlight = false;
          if (result.response === 0) {
            applyQuitDecision("leave");
          } else if (result.response === 1) {
            applyQuitDecision("stop");
          } else {
            applyQuitDecision("cancel");
          }
        })
        .catch(() => {
          const reset = quitFlagsAfterCancel();
          allowQuit = reset.allowQuit;
          isQuitting = reset.isQuitting;
          quitPolicyPromptInFlight = reset.quitPolicyPromptInFlight;
          pendingQuit = null;
          revealMainWindow();
        });
    });

    app.on("will-quit", () => {
      discordControl?.close();
      backupScheduler.stop();
      maintenanceScheduler.stop();
      crashRecoveryService.dispose();
      playerSessionWatcher.stop();
      transferSafeSaves.dispose();
      hangWatchdog.stop();
      processMetricsSampler.stop();
      timerResolutionGuard.stop();
      void hostedResources.dispose();
      if (trayRefreshTimer !== null) {
        clearTimeout(trayRefreshTimer);
        trayRefreshTimer = null;
      }
      if (appTray !== null) {
        appTray.destroy();
        appTray = null;
      }
    });
  });

  app.on("window-all-closed", () => {
    // Close-to-tray hides the window (does not destroy it), so this does not fire.
    // Closing with close-to-tray off destroys the window and quits here.
    app.quit();
  });
}
