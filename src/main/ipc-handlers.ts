import { BrowserWindow, dialog, shell, type OpenDialogOptions, type SaveDialogOptions } from "electron";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { IPC, IPC_PUSH } from "../shared/ipc";
import type { createLocalCurseForgeKeyStore } from "./local-curseforge-key";
import { ipcArgSchemas } from "../shared/ipc/channel-schemas";
import { canonicalCurseForgeAsaModUrl } from "../shared/mods/curseforge-url";
import { normalizeDisabledMods } from "../shared/server/server-profile";
import type { AsaApiInstallProgress, ServerProfileInput, ServerProfilePatch } from "../shared/types";
import { normalizeAsaApiInstallProgress } from "../shared/types";
import type { BackupService } from "../backend/domains/backups/backup-service";
import type { MaintenanceService } from "../backend/domains/maintenance/maintenance-service";
import type { CrashRecoveryService } from "../backend/domains/crash-recovery/crash-recovery-service";
import type { PlayerSessionWatcher } from "../backend/domains/backups/player-session-watcher";
import type { ProcessMetricsSampler } from "../backend/domains/instances/process-metrics-sampler";
import type { InstanceService } from "../backend/domains/instances/instance-service";
import {
  editAdminListMember,
  getAdminListState,
  learnAdminListNames,
  setAdminListConfig,
  validateAdminListUrl,
} from "../backend/domains/instances/admin-list";
import { probeImportInstall } from "../backend/domains/instances/import-existing-install";
import type { IniService } from "../backend/domains/config/ini-service";
import type { ClusterIniTemplateService } from "../backend/domains/config/cluster-ini-template-service";
import type { ClusterIniTemplateApplyService } from "../backend/domains/config/cluster-ini-template-apply-service";
import type { ConfigTransferService } from "../backend/domains/config/config-transfer-service";
import type { LogsService } from "../backend/domains/logs/logs-service";
import { normalizeModId, type ModsService } from "../backend/domains/mods/mods-service";
import { NO_LOCAL_MOD_FILES_OPEN } from "../backend/domains/mods/asa-mod-local-files";
import { AsaApiService } from "../backend/domains/asa-api/asa-api-service";
import {
  eventsToCsv,
  isAuditEvent,
  planOperatorActionEvent,
  type OperatorAction,
} from "../shared/audit/operator-action";
import { AsaApiPluginLibrary } from "../backend/domains/asa-api/asa-api-plugin-library";
import {
  deployAsaApiPlugin,
  readAsaApiPluginFleet,
  snapshotServerPlugin,
  type AsaApiPluginFleetDeps,
} from "../backend/domains/asa-api/asa-api-plugin-fleet";
import type { UpdateService } from "../backend/domains/updates/update-service";
import type { MoveInstallService } from "../backend/domains/instances/move-install-service";
import type { AppSettingsRepository } from "../backend/infra/db/app-settings-repository";
import type { ServerRepository } from "../backend/infra/db/server-repository";
import { UI_DENSITY_SETTING_KEY, isUiDensity, type UiDensity } from "../shared/settings/ui-density";
import {
  APPEARANCE_SETTINGS_KEY,
  encodeAppearanceSettings,
  parseAppearanceSettings,
  type AppearanceSettings,
} from "../shared/settings/appearance";
import { bootstrapBackgroundFor } from "../shared/app-chrome";
import { isSplashWindow } from "./splash-window";
import {
  OPEN_NATIVE_CONSOLE_SETTING_KEY,
  encodeOpenNativeConsolePref,
  parseStoredOpenNativeConsole,
} from "../shared/settings/open-native-console";
import { LAST_SEEN_CHANGELOG_VERSION_SETTING_KEY } from "../shared/settings/changelog";
import {
  isTimerResolutionGuardEnabled,
  TIMER_RESOLUTION_SETTING_KEY,
} from "../backend/infra/process/windows-timer-resolution";
import {
  PLAYER_SESSION_SAVE_MODE_SETTING_KEY,
  parsePlayerSessionSaveMode,
  type PlayerSessionSaveMode,
} from "../shared/settings/player-session-save-mode";
import {
  HANG_WATCHDOG_MODE_SETTING_KEY,
  parseHangWatchdogMode,
  type HangWatchdogMode,
} from "../shared/settings/hang-watchdog";
import {
  ONBOARDING_SETTING_KEY,
  parseOnboardingRecord,
  serializeOnboardingRecord,
  type OnboardingRecord,
} from "../shared/settings/onboarding";
import { isYarkE2eShortcutsActive } from "../shared/settings/os-notification-events";
import { APP_VERSION } from "../shared/app-version";
import {
  readDesktopShellPreferences,
  setCloseWindowToTray,
  setOsNotifyCrash,
  setOsNotifyEnabled,
  setOsNotifySteamCmd,
  setOsNotifyYarkUpdate,
  setStartWithWindowsPreference,
  setTrayCloseHintDismissed,
} from "./desktop-shell-settings";
import { applyWindowsLoginItem } from "./windows-login-item";
import type { DesktopShellPreferences } from "../shared/settings/desktop-shell";
import type { AppUpdateService } from "./app-update-service";
import type { DiscordWebhookService } from "./discord-webhook-service";
import type { HostedResourcesService } from "../backend/domains/hosted-resources/hosted-resources-service";
import {
  DISCORD_WEBHOOK_SETTING_KEY,
  isDiscordWebhookUrl,
  serializeDiscordWebhookPreferences,
  type DiscordWebhookPreferences,
} from "../shared/settings/discord-webhook";
import { handleValidated } from "./ipc-validate";
import { lookupPublicIp } from "./public-ip-service";

export interface AppDataFolderRoots {
  app: string;
  backups: string;
  updateLogs: string;
  steamcmd: string;
  asaApiCache: string;
}

function fileStamp(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${yyyy}${mm}${dd}-${hh}${min}${ss}`;
}

export function registerIpcHandlers(
  instances: InstanceService,
  repo: ServerRepository,
  ini: IniService,
  clusterIni: ClusterIniTemplateService,
  clusterIniApply: ClusterIniTemplateApplyService,
  configTransfer: ConfigTransferService,
  logs: LogsService,
  updates: UpdateService,
  mods: ModsService,
  backups: BackupService,
  maintenance: MaintenanceService,
  crashRecovery: CrashRecoveryService,
  moveInstall: MoveInstallService,
  appDataFolders: AppDataFolderRoots,
  settings: AppSettingsRepository,
  playerSessionWatcher: PlayerSessionWatcher,
  processMetricsSampler: ProcessMetricsSampler,
  appUpdate: AppUpdateService,
  discordWebhook: DiscordWebhookService,
  hostedResources: HostedResourcesService,
  /** Same entry as tray Quit YARK (`isQuitting` + `app.quit()`). */
  requestAppQuit: () => void,
  curseForgeKey: ReturnType<typeof createLocalCurseForgeKeyStore>,
): void {
  const asaApi = new AsaApiService(appDataFolders.asaApiCache);
  const pluginLibrary = new AsaApiPluginLibrary(join(appDataFolders.app, "plugin-library"));
  const pluginFleetDeps: AsaApiPluginFleetDeps = {
    library: pluginLibrary,
    servers: () =>
      instances.list().map((profile) => ({
        id: profile.id,
        name: profile.name,
        installDir: instances.installDirFor(profile.id),
      })),
    isRunning: (serverId) => instances.statuses().some((s) => s.serverId === serverId && s.processLive),
    sendRcon: (serverId, command) => instances.sendRcon(serverId, command),
    withExclusiveServerFiles: (serverId, purpose, work) => instances.withExclusiveServerFiles(serverId, purpose, work),
    addEvent: (serverId, type, severity, message) => {
      repo.addEvent(serverId, type, severity, message);
      discordWebhook.notifyPluginDeployed({
        serverId,
        serverName: repo.get(serverId)?.name ?? serverId,
        severity,
        message,
      });
    },
  };

  handleValidated(IPC.serversList, ipcArgSchemas[IPC.serversList], () => instances.list());

  handleValidated(IPC.serversCreate, ipcArgSchemas[IPC.serversCreate], async ([input]) => {
    const profileInput = input as ServerProfileInput;
    const enriched = await mods.enrichNewServerMods(profileInput, { mods: [] });
    return instances.create(enriched);
  });

  handleValidated(IPC.serversUpdate, ipcArgSchemas[IPC.serversUpdate], async ([id, input]) =>
    instances.withProfileWrite(id, async () => {
      const existing = repo.get(id);
      if (existing === null) throw new Error("Server does not exist");
      const profileInput = input as ServerProfileInput;
      const enriched = await mods.enrichNewServerMods(profileInput, {
        mods: existing.mods,
        disabledMods: existing.disabledMods,
        passiveMods: existing.passiveMods,
        modMetadataCache: existing.modMetadataCache,
      });
      return instances.update(id, enriched);
    }),
  );

  handleValidated(IPC.serversUpdatePatch, ipcArgSchemas[IPC.serversUpdatePatch], async ([id, patch]) => {
    const typedPatch = patch as ServerProfilePatch;
    return instances.updatePatch(id, typedPatch, async (merged, existing) => {
      if (typedPatch.group !== "mods") {
        return merged;
      }
      const allowUnverifiedModIds =
        typedPatch.allowUnverifiedModIds === undefined
          ? undefined
          : [...new Set(typedPatch.allowUnverifiedModIds.map((id) => normalizeModId(id)))];
      return mods.enrichNewServerMods(
        merged,
        {
          mods: existing.mods,
          disabledMods: existing.disabledMods,
          passiveMods: existing.passiveMods,
          modMetadataCache: existing.modMetadataCache,
        },
        { allowUnverifiedModIds },
      );
    });
  });

  handleValidated(IPC.serversSetEnabled, ipcArgSchemas[IPC.serversSetEnabled], ([id, enabled]) =>
    instances.setServerEnabled(id, enabled),
  );

  handleValidated(IPC.serversDelete, ipcArgSchemas[IPC.serversDelete], ([id, options]) => {
    if (moveInstall.isBusy(id)) {
      throw new Error("Cannot delete a server while its installation is being moved");
    }
    return instances.delete(id, options, {
      hasOtherJob: (serverId) => updates.hasOccupyingFilesJob(serverId),
    });
  });

  handleValidated(IPC.serversClone, ipcArgSchemas[IPC.serversClone], ([id]) => instances.clone(id));

  handleValidated(IPC.serversCloneWithParams, ipcArgSchemas[IPC.serversCloneWithParams], ([id, params]) =>
    instances.cloneWithParams(id, params),
  );

  handleValidated(IPC.serversCloneCopyCancel, ipcArgSchemas[IPC.serversCloneCopyCancel], () =>
    instances.cancelCloneCopy(),
  );

  handleValidated(IPC.serversProbeImport, ipcArgSchemas[IPC.serversProbeImport], ([installDir]) =>
    probeImportInstall(
      installDir,
      instances.list().map((profile) => ({
        name: profile.name,
        installDir: profile.installDir,
      })),
    ),
  );

  handleValidated(IPC.serversImportExisting, ipcArgSchemas[IPC.serversImportExisting], async ([input, options]) => {
    const profileInput = input as ServerProfileInput;
    const modsList = profileInput.mods ?? [];
    // Soft CurseForge resolve: keep all disk-discovered IDs even when some
    // names are missing; do not fail import on proxy gaps (#254).
    // Product default: import stages discovered mods disabled. Honor an explicit
    // disabledMods from the review step's "Enable all imported mods" (#637).
    const disabled = normalizeDisabledMods(modsList, profileInput.disabledMods);
    const cache = { ...(profileInput.modMetadataCache ?? {}) };
    try {
      const fetched = await mods.getMods(modsList);
      for (const row of fetched) {
        cache[row.id] = row;
      }
    } catch {
      // Keep client-side cache / empty names; import still proceeds.
    }
    const enriched = await mods.enrichNewServerMods(
      {
        ...profileInput,
        mods: modsList,
        disabledMods: disabled,
        modMetadataCache: cache,
      },
      {
        mods: modsList,
        disabledMods: disabled,
        passiveMods: [],
        modMetadataCache: cache,
      },
    );
    return instances.importExisting(enriched, options ?? undefined);
  });

  const auditUiAction = (id: string, action: OperatorAction): void => {
    const planned = planOperatorActionEvent({ source: "ui", action, serverName: repo.get(id)?.name ?? id });
    repo.addEvent(id, planned.type, planned.severity, planned.message, planned.details);
  };

  handleValidated(IPC.serversStart, ipcArgSchemas[IPC.serversStart], ([id, options]) => {
    auditUiAction(id, "start");
    return instances.start(id, options ?? undefined);
  });

  handleValidated(IPC.serversStop, ipcArgSchemas[IPC.serversStop], ([id]) => {
    auditUiAction(id, "stop");
    return instances.stop(id);
  });

  handleValidated(IPC.serversRestart, ipcArgSchemas[IPC.serversRestart], ([id, options]) => {
    auditUiAction(id, "restart");
    return instances.restart(id, options ?? undefined);
  });

  handleValidated(IPC.serversKill, ipcArgSchemas[IPC.serversKill], ([id]) => {
    auditUiAction(id, "kill");
    return instances.kill(id);
  });

  handleValidated(IPC.serversInstallFiles, ipcArgSchemas[IPC.serversInstallFiles], ([id]) =>
    updates.installServerFiles(id),
  );

  handleValidated(IPC.serversUpdateNow, ipcArgSchemas[IPC.serversUpdateNow], ([id]) => updates.updateServer(id));

  handleValidated(IPC.serversEnqueueUpdate, ipcArgSchemas[IPC.serversEnqueueUpdate], ([id]) =>
    updates.enqueueUpdate(id),
  );

  handleValidated(IPC.serversVerifyFiles, ipcArgSchemas[IPC.serversVerifyFiles], ([id]) =>
    updates.verifyServerFiles(id),
  );

  handleValidated(IPC.serversMoveInstall, ipcArgSchemas[IPC.serversMoveInstall], async ([id, destinationDir]) => {
    const result = await moveInstall.moveInstall(id, destinationDir);
    return {
      sourceDir: result.sourceDir,
      destinationDir: result.destinationDir,
      oldSourceDir: result.oldSourceDir,
      oldSourceRemoved: result.oldSourceRemoved,
      cleanupError: result.cleanupError,
    };
  });

  handleValidated(IPC.serversMoveInstallCancel, ipcArgSchemas[IPC.serversMoveInstallCancel], () =>
    moveInstall.cancel(),
  );

  handleValidated(
    IPC.serversMoveInstallCleanup,
    ipcArgSchemas[IPC.serversMoveInstallCleanup],
    async ([id, oldSourceDir]) => {
      await moveInstall.cleanupOldSource(id, oldSourceDir);
    },
  );

  handleValidated(
    IPC.serversMoveInstallDismissCleanup,
    ipcArgSchemas[IPC.serversMoveInstallDismissCleanup],
    async ([id]) => {
      await moveInstall.dismissCleanupPrompt(id);
    },
  );

  handleValidated(IPC.serversOpenFolder, ipcArgSchemas[IPC.serversOpenFolder], async ([id]) => {
    const folderPath = instances.installDirFor(id);
    const error = await shell.openPath(folderPath);
    if (error.length > 0) {
      throw new Error(`Could not open folder: ${error}`);
    }
  });

  handleValidated(IPC.serversOpenNativeTerminal, ipcArgSchemas[IPC.serversOpenNativeTerminal], ([id]) => {
    const folderPath = instances.installDirFor(id);
    // Windows `start`: first quoted token is ALWAYS the window title — use "".
    // Pass one /c string + windowsVerbatimArguments so Node does not re-quote
    // paths with spaces (that produced "sintaxis de la etiqueta del volumen...").
    const windowTitle = `ARK-${id.slice(0, 8)}`;
    const quotedDir = `"${folderPath.replace(/"/g, "")}"`;
    const keepAlive =
      `title ${windowTitle}` +
      " && echo Server started from ARK Manager." +
      " && echo Live output is available under Logs / Runtime.";
    const payload = `start "" /D ${quotedDir} cmd.exe /k "${keepAlive}"`;
    const child = spawn("cmd.exe", ["/c", payload], {
      detached: true,
      windowsHide: false,
      stdio: "ignore",
      windowsVerbatimArguments: true,
    });
    child.unref();
  });

  handleValidated(IPC.serversAsaApiStatus, ipcArgSchemas[IPC.serversAsaApiStatus], async ([id]) => {
    const installDir = instances.installDirFor(id);
    return asaApi.getStatus(installDir);
  });

  handleValidated(IPC.serversAsaApiInstall, ipcArgSchemas[IPC.serversAsaApiInstall], async ([id]) => {
    if (instances.statuses().some((s) => s.serverId === id && s.processLive)) {
      throw new Error("Stop the server before installing AsaApi");
    }
    const installDir = instances.installDirFor(id);
    const sendProgress = (payload: AsaApiInstallProgress): void => {
      const normalized = normalizeAsaApiInstallProgress(payload);
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.send(IPC_PUSH.asaApiInstallProgress, normalized);
        }
      }
    };
    try {
      return await instances.withExclusiveServerFiles(id, "asa-api-install", () =>
        asaApi.install(installDir, {
          serverId: id,
          onProgress: sendProgress,
        }),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sendProgress({
        serverId: id,
        active: false,
        phase: null,
        label: message,
        percent: null,
        bytesDownloaded: null,
        bytesTotal: null,
        assetLabel: null,
        error: message,
      });
      throw error;
    }
  });

  handleValidated(IPC.serversAsaApiUninstall, ipcArgSchemas[IPC.serversAsaApiUninstall], async ([id]) => {
    if (instances.statuses().some((s) => s.serverId === id && s.processLive)) {
      throw new Error("Stop the server before uninstalling AsaApi");
    }
    const installDir = instances.installDirFor(id);
    const status = await instances.withExclusiveServerFiles(id, "asa-api-uninstall", () =>
      asaApi.uninstall(installDir),
    );
    const existing = repo.get(id);
    if (existing !== null && (existing.useAsaApi === true || existing.useAsaApiLoader === true)) {
      await instances.updatePatch(id, {
        group: "asaApi",
        useAsaApi: false,
        useAsaApiLoader: false,
      });
    }
    return status;
  });

  handleValidated(
    IPC.serversAsaApiSetPluginEnabled,
    ipcArgSchemas[IPC.serversAsaApiSetPluginEnabled],
    async ([id, pluginName, enabled]) => {
      if (instances.statuses().some((s) => s.serverId === id && s.processLive)) {
        throw new Error("Stop the server before enabling or disabling AsaApi plugins");
      }
      const installDir = instances.installDirFor(id);
      return instances.withExclusiveServerFiles(id, "asa-api-plugin", () =>
        asaApi.setPluginEnabled(installDir, pluginName, enabled),
      );
    },
  );

  handleValidated(
    IPC.serversAsaApiDeletePlugin,
    ipcArgSchemas[IPC.serversAsaApiDeletePlugin],
    async ([id, pluginName]) => {
      if (instances.statuses().some((s) => s.serverId === id && s.processLive)) {
        throw new Error("Stop the server before deleting AsaApi plugins");
      }
      const installDir = instances.installDirFor(id);
      return instances.withExclusiveServerFiles(id, "asa-api-plugin", () =>
        asaApi.deletePlugin(installDir, pluginName),
      );
    },
  );

  handleValidated(IPC.serversAsaApiAddPluginZip, ipcArgSchemas[IPC.serversAsaApiAddPluginZip], async ([id]) => {
    // AsaApi allows placing a new plugin under Plugins while the dedicated is live, then
    // plugins.load via RCON. Replacing a loaded DLL still fails until Unload (or stop).
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const openOptions: OpenDialogOptions = {
      title: "Add AsaApi plugin zip",
      properties: ["openFile"],
      filters: [{ name: "ZIP archives", extensions: ["zip"] }],
    };
    const picked =
      win !== undefined ? await dialog.showOpenDialog(win, openOptions) : await dialog.showOpenDialog(openOptions);
    if (picked.canceled || picked.filePaths.length === 0) {
      return null;
    }
    const zipPath = picked.filePaths[0];
    if (zipPath === undefined || zipPath.length === 0) {
      return null;
    }
    const installDir = instances.installDirFor(id);
    return instances.withExclusiveServerFiles(id, "asa-api-plugin", () =>
      asaApi.installPluginFromZip(installDir, zipPath),
    );
  });

  handleValidated(IPC.serversAsaApiOpenWin64, ipcArgSchemas[IPC.serversAsaApiOpenWin64], async ([id]) => {
    const installDir = instances.installDirFor(id);
    const targetPath = asaApi.win64Path(installDir);
    await mkdir(targetPath, { recursive: true });
    const error = await shell.openPath(targetPath);
    if (error.length > 0) {
      throw new Error(`Could not open Win64 folder: ${error}`);
    }
  });

  handleValidated(IPC.asaApiPluginFleet, ipcArgSchemas[IPC.asaApiPluginFleet], () =>
    readAsaApiPluginFleet(pluginFleetDeps),
  );

  handleValidated(IPC.asaApiPluginLibraryAddZip, ipcArgSchemas[IPC.asaApiPluginLibraryAddZip], async () => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const openOptions: OpenDialogOptions = {
      title: "Add plugin zip to the plugin library",
      properties: ["openFile"],
      filters: [{ name: "ZIP archives", extensions: ["zip"] }],
    };
    const picked =
      win !== undefined ? await dialog.showOpenDialog(win, openOptions) : await dialog.showOpenDialog(openOptions);
    const zipPath = picked.canceled ? undefined : picked.filePaths[0];
    if (zipPath === undefined || zipPath.length === 0) {
      return null;
    }
    return pluginLibrary.addFromZip(zipPath);
  });

  handleValidated(
    IPC.asaApiPluginLibrarySnapshot,
    ipcArgSchemas[IPC.asaApiPluginLibrarySnapshot],
    async ([serverId, pluginName]) =>
      instances.withExclusiveServerFiles(serverId, "asa-api-plugin-snapshot", () =>
        snapshotServerPlugin(pluginFleetDeps, serverId, pluginName),
      ),
  );

  handleValidated(
    IPC.asaApiPluginLibraryRemove,
    ipcArgSchemas[IPC.asaApiPluginLibraryRemove],
    async ([pluginName, buildId]) => {
      await pluginLibrary.remove(pluginName, buildId);
    },
  );

  handleValidated(IPC.asaApiPluginDeploy, ipcArgSchemas[IPC.asaApiPluginDeploy], async ([request]) =>
    deployAsaApiPlugin(pluginFleetDeps, request),
  );

  handleValidated(IPC.asaApiPluginLibraryOpen, ipcArgSchemas[IPC.asaApiPluginLibraryOpen], async () => {
    const target = pluginLibrary.rootDir();
    await mkdir(target, { recursive: true });
    const error = await shell.openPath(target);
    if (error.length > 0) {
      throw new Error(`Could not open the plugin library folder: ${error}`);
    }
  });

  handleValidated(IPC.serversAsaApiOpenPlugins, ipcArgSchemas[IPC.serversAsaApiOpenPlugins], async ([id]) => {
    const installDir = instances.installDirFor(id);
    const targetPath = asaApi.pluginsPath(installDir);
    await mkdir(targetPath, { recursive: true });
    const error = await shell.openPath(targetPath);
    if (error.length > 0) {
      throw new Error(`Could not open Plugins folder: ${error}`);
    }
  });

  handleValidated(IPC.serversAsaApiClearCache, ipcArgSchemas[IPC.serversAsaApiClearCache], async () => {
    await asaApi.clearDownloadCache();
  });

  handleValidated(IPC.steamcmdInstall, ipcArgSchemas[IPC.steamcmdInstall], () => updates.installSteamCmd());

  handleValidated(IPC.steamcmdCancel, ipcArgSchemas[IPC.steamcmdCancel], () => updates.cancelSteamCmd());

  handleValidated(IPC.steamcmdPause, ipcArgSchemas[IPC.steamcmdPause], () => updates.pauseSteamCmd());

  handleValidated(IPC.criticalJobRetry, ipcArgSchemas[IPC.criticalJobRetry], ([id]) => updates.retryCriticalJob(id));

  handleValidated(IPC.criticalJobDismiss, ipcArgSchemas[IPC.criticalJobDismiss], ([id]) =>
    updates.dismissCriticalJob(id),
  );

  handleValidated(IPC.criticalJobCancel, ipcArgSchemas[IPC.criticalJobCancel], ([id]) => updates.cancelCriticalJob(id));

  handleValidated(IPC.criticalJobResume, ipcArgSchemas[IPC.criticalJobResume], ([id]) => updates.resumeCriticalJob(id));

  handleValidated(IPC.criticalJobReorder, ipcArgSchemas[IPC.criticalJobReorder], ([id, direction]) =>
    updates.reorderCriticalJob(id, direction),
  );

  handleValidated(IPC.steamcmdSetPath, ipcArgSchemas[IPC.steamcmdSetPath], ([path]) =>
    updates.setSteamCmdExecutablePath(path),
  );

  handleValidated(IPC.steamcmdStatus, ipcArgSchemas[IPC.steamcmdStatus], () => updates.getSteamCmdStatus());

  handleValidated(IPC.steamcmdConsole, ipcArgSchemas[IPC.steamcmdConsole], ([limit]) =>
    updates.getSteamCmdConsole(limit ?? undefined),
  );

  handleValidated(IPC.steamcmdOpenCache, ipcArgSchemas[IPC.steamcmdOpenCache], async ([kind]) => {
    const targetPath = updates.resolveSteamCmdCachePath(kind);
    await mkdir(targetPath, { recursive: true });
    const error = await shell.openPath(targetPath);
    if (error) {
      throw new Error(`Could not open cache folder: ${error}`);
    }
  });

  handleValidated(IPC.steamcmdClearCache, ipcArgSchemas[IPC.steamcmdClearCache], ([kind]) =>
    updates.clearSteamCmdCache(kind),
  );

  handleValidated(IPC.serversStatuses, ipcArgSchemas[IPC.serversStatuses], () =>
    instances.statuses().map((status) => maintenance.annotateStatus(crashRecovery.annotateStatus(status))),
  );

  handleValidated(
    IPC.serversInstallation,
    ipcArgSchemas[IPC.serversInstallation],
    ([forceOfficialCheck, serversMode]) => instances.installationInfo(forceOfficialCheck === true, serversMode ?? true),
  );

  handleValidated(IPC.clusterCheck, ipcArgSchemas[IPC.clusterCheck], () => instances.checkClusters());

  handleValidated(IPC.rconCommand, ipcArgSchemas[IPC.rconCommand], ([id, command]) => instances.sendRcon(id, command));

  handleValidated(IPC.rconRetryConnection, ipcArgSchemas[IPC.rconRetryConnection], ([id]) =>
    instances.retryRconConnection(id),
  );

  handleValidated(IPC.rconGetStatus, ipcArgSchemas[IPC.rconGetStatus], ([id]) => instances.getRconStatus(id));

  handleValidated(IPC.rconGetAllStatus, ipcArgSchemas[IPC.rconGetAllStatus], () => instances.getAllRconStatus());

  handleValidated(IPC.rconTabFocusChanged, ipcArgSchemas[IPC.rconTabFocusChanged], async ([serverId, isFocused]) => {
    if (!isFocused) {
      return playerSessionWatcher.getOnlinePlayers(serverId);
    }
    return playerSessionWatcher.refreshServer(serverId);
  });

  handleValidated(IPC.processMetricsSetSampling, ipcArgSchemas[IPC.processMetricsSetSampling], ([enabled]) => {
    processMetricsSampler.setSamplingEnabled(enabled);
  });

  handleValidated(IPC.refreshPlayerList, ipcArgSchemas[IPC.refreshPlayerList], ([serverId]) =>
    playerSessionWatcher.refreshServer(serverId),
  );

  handleValidated(IPC.kickPlayer, ipcArgSchemas[IPC.kickPlayer], async ([serverId, playerKey]) => {
    const response = await instances.kickPlayer(serverId, playerKey);
    await playerSessionWatcher.refreshServer(serverId);
    return response;
  });

  handleValidated(IPC.banPlayer, ipcArgSchemas[IPC.banPlayer], async ([serverId, playerKey]) => {
    const response = await instances.banPlayer(serverId, playerKey);
    await playerSessionWatcher.refreshServer(serverId);
    return response;
  });

  handleValidated(IPC.listBannedPlayers, ipcArgSchemas[IPC.listBannedPlayers], async ([serverId]) => {
    const entries = await instances.listBannedPlayers(serverId);
    return entries.map((entry) => ({ key: entry.id, name: entry.name }));
  });

  handleValidated(IPC.unbanPlayer, ipcArgSchemas[IPC.unbanPlayer], async ([serverId, playerKey]) => {
    const result = await instances.unbanPlayer(serverId, playerKey);
    return {
      banned: result.banned.map((entry) => ({
        key: entry.id,
        name: entry.name,
      })),
      warning: result.warning,
    };
  });

  handleValidated(IPC.openBanListFile, ipcArgSchemas[IPC.openBanListFile], async ([serverId]) => {
    const targetPath = await instances.resolveBanListFilePath(serverId);
    const error = await shell.openPath(targetPath);
    if (error.length > 0) {
      throw new Error(`Could not open BanList.txt: ${error}`);
    }
  });

  handleValidated(IPC.getAdminList, ipcArgSchemas[IPC.getAdminList], async ([serverId]) =>
    getAdminListState(instances.installDirFor(serverId)),
  );

  handleValidated(IPC.setAdminList, ipcArgSchemas[IPC.setAdminList], async ([serverId, config]) =>
    setAdminListConfig(instances.installDirFor(serverId), config, null, null, (transform) =>
      ini.transformGameUserSettings(serverId, transform),
    ),
  );

  handleValidated(IPC.validateAdminListUrl, ipcArgSchemas[IPC.validateAdminListUrl], async ([serverId, url]) => {
    // Ensure the profile exists; fetch does not need installDir.
    instances.installDirFor(serverId);
    return validateAdminListUrl(url);
  });

  handleValidated(IPC.learnAdminListNames, ipcArgSchemas[IPC.learnAdminListNames], async ([serverId, hints]) =>
    learnAdminListNames(instances.installDirFor(serverId), hints),
  );

  handleValidated(
    IPC.adminListEditMember,
    ipcArgSchemas[IPC.adminListEditMember],
    async ([serverId, id, action, name]) =>
      editAdminListMember(instances.installDirFor(serverId), hostedResources, {
        id,
        action,
        name: name ?? undefined,
      }),
  );

  handleValidated(IPC.eventsRecent, ipcArgSchemas[IPC.eventsRecent], ([limit]) => repo.recentEvents(limit));

  handleValidated(IPC.eventsExportCsv, ipcArgSchemas[IPC.eventsExportCsv], async ([limit, auditOnly]) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const saveOptions: SaveDialogOptions = {
      title: "Export events (CSV)",
      defaultPath: `newgen-events-${fileStamp()}.csv`,
      filters: [{ name: "CSV", extensions: ["csv"] }],
    };
    const picked =
      win !== undefined ? await dialog.showSaveDialog(win, saveOptions) : await dialog.showSaveDialog(saveOptions);
    if (picked.canceled || picked.filePath === undefined || picked.filePath.length === 0) return null;
    const events = repo.recentEvents(limit).filter((event) => !auditOnly || isAuditEvent(event));
    const csv = eventsToCsv(events, (id) => (id === null ? "" : (repo.get(id)?.name ?? id)));
    await writeFile(picked.filePath, csv, "utf8");
    return { path: picked.filePath, rows: events.length };
  });

  handleValidated(IPC.pickPath, ipcArgSchemas[IPC.pickPath], async ([kind, defaultPath, title]) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const defaultPathArg = defaultPath ?? undefined;
    const titleArg = title ?? undefined;
    if (kind === "save") {
      const saveOptions: SaveDialogOptions = {
        title: titleArg,
        defaultPath: defaultPathArg,
        filters: [{ name: "ZIP archives", extensions: ["zip"] }],
      };
      const result =
        win !== undefined ? await dialog.showSaveDialog(win, saveOptions) : await dialog.showSaveDialog(saveOptions);
      if (result.canceled || result.filePath === undefined || result.filePath.length === 0) {
        return null;
      }
      return result.filePath;
    }
    const options: OpenDialogOptions = {
      title: titleArg,
      defaultPath: defaultPathArg,
      properties: [kind === "directory" ? "openDirectory" : "openFile"],
    };
    const result = win !== undefined ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0] ?? null;
  });

  handleValidated(IPC.appListDataFolders, ipcArgSchemas[IPC.appListDataFolders], () => [
    { kind: "app" as const, label: "App data", path: appDataFolders.app },
    { kind: "backups" as const, label: "Backups", path: appDataFolders.backups },
    {
      kind: "updateLogs" as const,
      label: "Update logs",
      path: appDataFolders.updateLogs,
    },
    {
      kind: "steamcmd" as const,
      label: "Bundled SteamCMD",
      path: appDataFolders.steamcmd,
    },
    {
      kind: "asaApiCache" as const,
      label: "Ark Server API downloads",
      path: appDataFolders.asaApiCache,
    },
  ]);

  handleValidated(IPC.appOpenDataFolder, ipcArgSchemas[IPC.appOpenDataFolder], async ([kind]) => {
    const targetPath = appDataFolders[kind];
    await mkdir(targetPath, { recursive: true });
    const error = await shell.openPath(targetPath);
    if (error.length > 0) {
      throw new Error(`Could not open folder: ${error}`);
    }
  });

  handleValidated(IPC.appGetUiDensity, ipcArgSchemas[IPC.appGetUiDensity], (): UiDensity | null => {
    const raw = settings.get(UI_DENSITY_SETTING_KEY);
    if (raw === null || !isUiDensity(raw)) {
      return null;
    }
    return raw;
  });

  handleValidated(IPC.appSetUiDensity, ipcArgSchemas[IPC.appSetUiDensity], ([density]): UiDensity => {
    settings.set(UI_DENSITY_SETTING_KEY, density);
    return density;
  });

  handleValidated(IPC.appGetPublicIp, ipcArgSchemas[IPC.appGetPublicIp], () => lookupPublicIp());

  handleValidated(IPC.appGetAppearance, ipcArgSchemas[IPC.appGetAppearance], (): AppearanceSettings | null => {
    const raw = settings.get(APPEARANCE_SETTINGS_KEY);
    if (raw === null) {
      return null;
    }
    return parseAppearanceSettings(raw);
  });

  handleValidated(IPC.appSetAppearance, ipcArgSchemas[IPC.appSetAppearance], ([appearance]): AppearanceSettings => {
    settings.set(APPEARANCE_SETTINGS_KEY, encodeAppearanceSettings(appearance));
    // The window canvas outlives this call: a theme switch has to repaint it too, or the
    // next resize flashes the previous theme behind the shell.
    const backgroundColor = bootstrapBackgroundFor(appearance.scheme);
    for (const win of BrowserWindow.getAllWindows()) {
      // The splash keeps its brand plate; only the app canvas follows the theme.
      if (!win.isDestroyed() && !isSplashWindow(win)) {
        win.setBackgroundColor(backgroundColor);
      }
    }
    return appearance;
  });

  handleValidated(IPC.appGetOptimizeRamBeforeStart, ipcArgSchemas[IPC.appGetOptimizeRamBeforeStart], (): boolean => {
    return settings.get("optimizeRamBeforeStart") === "1";
  });
  handleValidated(
    IPC.appSetOptimizeRamBeforeStart,
    ipcArgSchemas[IPC.appSetOptimizeRamBeforeStart],
    ([enabled]): boolean => {
      settings.set("optimizeRamBeforeStart", enabled ? "1" : "0");
      return enabled;
    },
  );

  handleValidated(IPC.appGetKeepTimerResolution, ipcArgSchemas[IPC.appGetKeepTimerResolution], (): boolean => {
    return isTimerResolutionGuardEnabled(settings.get(TIMER_RESOLUTION_SETTING_KEY));
  });
  handleValidated(
    IPC.appSetKeepTimerResolution,
    ipcArgSchemas[IPC.appSetKeepTimerResolution],
    ([enabled]): boolean => {
      settings.set(TIMER_RESOLUTION_SETTING_KEY, enabled ? "1" : "0");
      return enabled;
    },
  );

  handleValidated(
    IPC.appGetPlayerSessionSaveMode,
    ipcArgSchemas[IPC.appGetPlayerSessionSaveMode],
    (): PlayerSessionSaveMode => parsePlayerSessionSaveMode(settings.get(PLAYER_SESSION_SAVE_MODE_SETTING_KEY)),
  );
  handleValidated(
    IPC.appSetPlayerSessionSaveMode,
    ipcArgSchemas[IPC.appSetPlayerSessionSaveMode],
    ([mode]): PlayerSessionSaveMode => {
      const next = parsePlayerSessionSaveMode(mode);
      settings.set(PLAYER_SESSION_SAVE_MODE_SETTING_KEY, next);
      return next;
    },
  );
  handleValidated(IPC.appGetHangWatchdogMode, ipcArgSchemas[IPC.appGetHangWatchdogMode], (): HangWatchdogMode =>
    parseHangWatchdogMode(settings.get(HANG_WATCHDOG_MODE_SETTING_KEY)),
  );
  handleValidated(IPC.appSetHangWatchdogMode, ipcArgSchemas[IPC.appSetHangWatchdogMode], ([mode]): HangWatchdogMode => {
    const next = parseHangWatchdogMode(mode);
    settings.set(HANG_WATCHDOG_MODE_SETTING_KEY, next);
    return next;
  });

  handleValidated(IPC.appGetOpenNativeConsole, ipcArgSchemas[IPC.appGetOpenNativeConsole], (): boolean | null => {
    return parseStoredOpenNativeConsole(settings.get(OPEN_NATIVE_CONSOLE_SETTING_KEY));
  });

  handleValidated(IPC.appSetOpenNativeConsole, ipcArgSchemas[IPC.appSetOpenNativeConsole], ([enabled]): boolean => {
    settings.set(OPEN_NATIVE_CONSOLE_SETTING_KEY, encodeOpenNativeConsolePref(enabled));
    return enabled;
  });

  handleValidated(
    IPC.appGetLastSeenChangelogVersion,
    ipcArgSchemas[IPC.appGetLastSeenChangelogVersion],
    (): string | null => {
      // Fresh E2E profiles must not block smoke on the post-update What's new modal.
      // YARK_E2E_FULL_UI=true keeps normal operator UI on an isolated profile.
      if (isYarkE2eShortcutsActive()) {
        return APP_VERSION;
      }
      const raw = settings.get(LAST_SEEN_CHANGELOG_VERSION_SETTING_KEY);
      if (raw === null || raw.trim().length === 0) {
        return null;
      }
      return raw.trim();
    },
  );

  handleValidated(
    IPC.appSetLastSeenChangelogVersion,
    ipcArgSchemas[IPC.appSetLastSeenChangelogVersion],
    ([version]): string => {
      const normalized = version.trim().replace(/^v/i, "");
      settings.set(LAST_SEEN_CHANGELOG_VERSION_SETTING_KEY, normalized);
      return normalized;
    },
  );

  handleValidated(IPC.appGetOnboarding, ipcArgSchemas[IPC.appGetOnboarding], (): OnboardingRecord | null => {
    // Fresh E2E profiles must not block smoke on the first-run setup wizard.
    // YARK_E2E_FULL_UI=true keeps normal operator UI on an isolated profile.
    if (isYarkE2eShortcutsActive()) {
      return {
        status: "completed",
        completedAt: "1970-01-01T00:00:00.000Z",
      };
    }
    return parseOnboardingRecord(settings.get(ONBOARDING_SETTING_KEY));
  });

  handleValidated(IPC.appSetOnboarding, ipcArgSchemas[IPC.appSetOnboarding], ([record]): OnboardingRecord | null => {
    if (record === null) {
      settings.set(ONBOARDING_SETTING_KEY, null);
      return null;
    }
    settings.set(ONBOARDING_SETTING_KEY, serializeOnboardingRecord(record));
    return record;
  });

  handleValidated(
    IPC.appGetDesktopShellPreferences,
    ipcArgSchemas[IPC.appGetDesktopShellPreferences],
    (): DesktopShellPreferences => readDesktopShellPreferences(settings),
  );

  handleValidated(IPC.appSetCloseWindowToTray, ipcArgSchemas[IPC.appSetCloseWindowToTray], ([enabled]): boolean =>
    setCloseWindowToTray(settings, enabled),
  );

  handleValidated(IPC.appSetStartWithWindows, ipcArgSchemas[IPC.appSetStartWithWindows], ([enabled]): boolean => {
    const next = setStartWithWindowsPreference(settings, enabled);
    try {
      applyWindowsLoginItem(next);
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not update Windows startup registration: ${detail}`);
    }
    return next;
  });

  handleValidated(
    IPC.appSetTrayCloseHintDismissed,
    ipcArgSchemas[IPC.appSetTrayCloseHintDismissed],
    ([dismissed]): boolean => setTrayCloseHintDismissed(settings, dismissed),
  );

  handleValidated(IPC.appSetOsNotifyEnabled, ipcArgSchemas[IPC.appSetOsNotifyEnabled], ([enabled]): boolean =>
    setOsNotifyEnabled(settings, enabled),
  );

  handleValidated(IPC.appSetOsNotifyCrash, ipcArgSchemas[IPC.appSetOsNotifyCrash], ([enabled]): boolean =>
    setOsNotifyCrash(settings, enabled),
  );

  handleValidated(IPC.appSetOsNotifySteamCmd, ipcArgSchemas[IPC.appSetOsNotifySteamCmd], ([enabled]): boolean =>
    setOsNotifySteamCmd(settings, enabled),
  );

  handleValidated(IPC.appSetOsNotifyYarkUpdate, ipcArgSchemas[IPC.appSetOsNotifyYarkUpdate], ([enabled]): boolean =>
    setOsNotifyYarkUpdate(settings, enabled),
  );

  handleValidated(IPC.appGetDiscordWebhook, ipcArgSchemas[IPC.appGetDiscordWebhook], () =>
    discordWebhook.getPreferences(),
  );

  handleValidated(
    IPC.appSetDiscordWebhook,
    ipcArgSchemas[IPC.appSetDiscordWebhook],
    ([preferences]): DiscordWebhookPreferences => {
      const value = preferences as DiscordWebhookPreferences;
      if (value.webhookUrl.length > 0 && !isDiscordWebhookUrl(value.webhookUrl)) {
        throw new Error("Enter a valid discord.com webhook URL");
      }
      settings.set(DISCORD_WEBHOOK_SETTING_KEY, serializeDiscordWebhookPreferences(value));
      return discordWebhook.getPreferences();
    },
  );

  handleValidated(
    IPC.appTestDiscordWebhook,
    ipcArgSchemas[IPC.appTestDiscordWebhook],
    async ([webhookUrl, description]) => discordWebhook.test(webhookUrl, description),
  );

  handleValidated(IPC.iniRead, ipcArgSchemas[IPC.iniRead], ([serverId]) => ini.readServerIni(serverId));

  handleValidated(IPC.iniOpenInEditor, ipcArgSchemas[IPC.iniOpenInEditor], async ([serverId, fileKey]) => {
    const snapshot = await ini.readServerIni(serverId);
    const targetPath = fileKey === "gameUserSettings" ? snapshot.gameUserSettingsPath : snapshot.gameIniPath;
    const error = await shell.openPath(targetPath);
    if (error.length > 0) {
      throw new Error(`Could not open INI file: ${error}`);
    }
  });

  handleValidated(IPC.iniPreview, ipcArgSchemas[IPC.iniPreview], ([serverId, payload]) =>
    ini.previewServerIni(serverId, payload),
  );

  handleValidated(IPC.iniSave, ipcArgSchemas[IPC.iniSave], async ([serverId, payload, expectedFingerprints]) => {
    const result = await ini.saveServerIni(serverId, payload, expectedFingerprints);
    // Disk write only — queued drafts must not snapshot stale live files (#530).
    if (!result.pending) {
      void backups.createIniSaveBackup(serverId).catch(() => undefined);
    }
    return result;
  });

  handleValidated(IPC.iniSaveSemantic, ipcArgSchemas[IPC.iniSaveSemantic], async (args) => {
    const serverId = args[0];
    const ops = args[1];
    const engramEdits = args.length >= 3 ? args[2] : [];
    const supplyCrateEdits = args.length === 4 ? args[3] : [];
    const result = await ini.saveServerIniSemantic(serverId, ops, engramEdits, supplyCrateEdits);
    if (!result.pending) {
      void backups.createIniSaveBackup(serverId).catch(() => undefined);
    }
    return result;
  });

  handleValidated(IPC.clusterIniGet, ipcArgSchemas[IPC.clusterIniGet], ([clusterId]) => clusterIni.get(clusterId));

  handleValidated(IPC.clusterIniGetOrDraft, ipcArgSchemas[IPC.clusterIniGetOrDraft], ([clusterId]) =>
    clusterIni.getOrDraft(clusterId),
  );

  handleValidated(IPC.clusterIniPreview, ipcArgSchemas[IPC.clusterIniPreview], ([clusterId, payload]) =>
    clusterIni.preview(clusterId, payload),
  );

  handleValidated(IPC.clusterIniSave, ipcArgSchemas[IPC.clusterIniSave], ([clusterId, payload]) =>
    clusterIni.save(clusterId, payload),
  );

  handleValidated(IPC.clusterIniDelete, ipcArgSchemas[IPC.clusterIniDelete], ([clusterId]) =>
    clusterIni.delete(clusterId),
  );

  handleValidated(
    IPC.clusterIniPreviewRestore,
    ipcArgSchemas[IPC.clusterIniPreviewRestore],
    ([clusterId, serverId, files]) => clusterIniApply.previewRestore(clusterId, serverId, files ?? undefined),
  );

  handleValidated(
    IPC.clusterIniPreviewPromote,
    ipcArgSchemas[IPC.clusterIniPreviewPromote],
    ([clusterId, serverId, files]) => clusterIniApply.previewPromote(clusterId, serverId, files ?? undefined),
  );

  handleValidated(IPC.clusterIniPreviewSeed, ipcArgSchemas[IPC.clusterIniPreviewSeed], ([clusterId, serverId, files]) =>
    clusterIniApply.previewSeed(clusterId, serverId, files ?? undefined),
  );

  handleValidated(IPC.clusterIniRestore, ipcArgSchemas[IPC.clusterIniRestore], ([clusterId, serverId, files]) =>
    clusterIniApply.restore(clusterId, serverId, files ?? undefined),
  );

  handleValidated(IPC.clusterIniPromote, ipcArgSchemas[IPC.clusterIniPromote], ([clusterId, serverId, files]) =>
    clusterIniApply.promote(clusterId, serverId, files ?? undefined),
  );

  handleValidated(IPC.clusterIniSeed, ipcArgSchemas[IPC.clusterIniSeed], ([clusterId, serverId, files]) =>
    clusterIniApply.seed(clusterId, serverId, files ?? undefined),
  );

  handleValidated(IPC.configTransferDescribe, ipcArgSchemas[IPC.configTransferDescribe], ([sourceId]) =>
    configTransfer.describeSource(sourceId),
  );

  handleValidated(
    IPC.configTransferPreview,
    ipcArgSchemas[IPC.configTransferPreview],
    ([sourceId, targetId, selection]) => configTransfer.preview(sourceId, targetId, selection),
  );

  handleValidated(
    IPC.configTransferCommit,
    ipcArgSchemas[IPC.configTransferCommit],
    ([sourceId, targetId, selection, fingerprint]) => configTransfer.commit(sourceId, targetId, selection, fingerprint),
  );

  handleValidated(IPC.logsList, ipcArgSchemas[IPC.logsList], ([serverId]) => logs.listServerLogs(serverId));

  handleValidated(IPC.logsRuntime, ipcArgSchemas[IPC.logsRuntime], ([serverId, limit]) =>
    logs.getRuntimeLogSnapshot(serverId, limit ?? undefined),
  );

  handleValidated(IPC.logsReadUpdate, ipcArgSchemas[IPC.logsReadUpdate], ([serverId, fileName, maxBytes]) =>
    logs.readUpdateLog(serverId, fileName, maxBytes ?? undefined),
  );

  handleValidated(IPC.logsExport, ipcArgSchemas[IPC.logsExport], async ([serverId]) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const options: SaveDialogOptions = {
      title: "Export operational logs",
      defaultPath: `${serverId}-logs-${fileStamp()}.txt`,
      filters: [{ name: "Text", extensions: ["txt", "log"] }],
    };
    const result = win !== undefined ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (result.canceled || result.filePath === undefined) {
      return null;
    }
    return logs.exportServerLogs(serverId, result.filePath);
  });

  handleValidated(IPC.logsOpenUpdateFile, ipcArgSchemas[IPC.logsOpenUpdateFile], async ([serverId, fileName]) => {
    const path = logs.resolveUpdateLogPath(serverId, fileName);
    const error = await shell.openPath(path);
    if (error.length > 0) {
      throw new Error(`Could not open log: ${error}`);
    }
  });

  handleValidated(IPC.logsClearEvents, ipcArgSchemas[IPC.logsClearEvents], ([serverId]) => logs.clearEvents(serverId));

  handleValidated(IPC.logsClearRuntime, ipcArgSchemas[IPC.logsClearRuntime], ([serverId]) =>
    logs.clearRuntimeLog(serverId),
  );

  handleValidated(IPC.logsDeleteUpdate, ipcArgSchemas[IPC.logsDeleteUpdate], ([serverId, fileName]) =>
    logs.deleteUpdateLog(serverId, fileName),
  );

  handleValidated(IPC.logsClearUpdates, ipcArgSchemas[IPC.logsClearUpdates], ([serverId]) =>
    logs.clearUpdateLogs(serverId),
  );

  handleValidated(IPC.logsGetRetentionSettings, ipcArgSchemas[IPC.logsGetRetentionSettings], () =>
    logs.getRetentionSettings(),
  );

  handleValidated(IPC.logsSetRetentionSettings, ipcArgSchemas[IPC.logsSetRetentionSettings], ([nextSettings]) =>
    logs.setRetentionSettings(nextSettings),
  );

  handleValidated(IPC.logsPreviewCleanup, ipcArgSchemas[IPC.logsPreviewCleanup], ([options]) =>
    logs.previewCleanup(options ?? {}),
  );

  handleValidated(IPC.logsRunCleanup, ipcArgSchemas[IPC.logsRunCleanup], ([options]) => logs.runCleanup(options ?? {}));

  handleValidated(IPC.modsGet, ipcArgSchemas[IPC.modsGet], ([modId, forceRefresh]) =>
    mods.getMod(modId, { forceRefresh: forceRefresh === true }),
  );

  handleValidated(IPC.modsGetMany, ipcArgSchemas[IPC.modsGetMany], ([modIds, forceRefresh]) =>
    mods.getMods(modIds, { forceRefresh: forceRefresh === true }),
  );

  handleValidated(IPC.modsSearch, ipcArgSchemas[IPC.modsSearch], ([query, options]) =>
    mods.search(query, options ?? undefined),
  );

  handleValidated(IPC.modsListCategories, ipcArgSchemas[IPC.modsListCategories], () => mods.listCategories());

  handleValidated(IPC.modsKeyStatus, ipcArgSchemas[IPC.modsKeyStatus], () => curseForgeKey.status());
  handleValidated(IPC.modsKeySave, ipcArgSchemas[IPC.modsKeySave], ([key]) => curseForgeKey.save(key));
  handleValidated(IPC.modsKeyRemove, ipcArgSchemas[IPC.modsKeyRemove], () => curseForgeKey.remove());

  handleValidated(IPC.modsGetByReference, ipcArgSchemas[IPC.modsGetByReference], ([ref]) => mods.getByReference(ref));

  handleValidated(IPC.modsOpenCurseForge, ipcArgSchemas[IPC.modsOpenCurseForge], async ([url]) => {
    // Fail closed: only open a validated ASA CurseForge mod detail URL.
    await shell.openExternal(canonicalCurseForgeAsaModUrl(url));
  });

  handleValidated(IPC.modsRedownloadLocalFiles, ipcArgSchemas[IPC.modsRedownloadLocalFiles], ([serverId, projectId]) =>
    instances.redownloadLocalModFiles(serverId, projectId),
  );

  handleValidated(IPC.modsOpenLocalFolder, ipcArgSchemas[IPC.modsOpenLocalFolder], async ([serverId, projectId]) => {
    const paths = await instances.listLocalModFolders(serverId, projectId);
    if (paths.length === 0) {
      return { openedPaths: [], message: NO_LOCAL_MOD_FILES_OPEN };
    }
    for (const targetPath of paths) {
      const error = await shell.openPath(targetPath);
      if (error.length > 0) {
        throw new Error(`Could not open mod folder "${targetPath}": ${error}`);
      }
    }
    return { openedPaths: paths, message: null };
  });

  handleValidated(IPC.modsListLocalPresence, ipcArgSchemas[IPC.modsListLocalPresence], ([serverId, projectIds]) =>
    instances.listLocalModPresence(serverId, projectIds),
  );

  handleValidated(IPC.backupsList, ipcArgSchemas[IPC.backupsList], ([serverId, limit]) =>
    backups.list(serverId, typeof limit === "number" ? limit : 50),
  );

  handleValidated(IPC.backupsCreate, ipcArgSchemas[IPC.backupsCreate], ([serverId, kinds]) => {
    if (instances.isStopInProgress(serverId)) {
      throw new Error("Server stop backup is already in progress");
    }
    return backups.createManualBackup(serverId, kinds ?? undefined);
  });

  handleValidated(IPC.backupsDelete, ipcArgSchemas[IPC.backupsDelete], ([serverId, backupIds, options]) => {
    if (instances.isStopInProgress(serverId)) {
      throw new Error("Cannot delete backups while stop backup is in progress");
    }
    return backups.deleteBackups(serverId, backupIds, { allowProtected: options?.allowProtected === true });
  });

  handleValidated(IPC.backupsDeleteFailed, ipcArgSchemas[IPC.backupsDeleteFailed], ([serverId, kind]) => {
    if (instances.isStopInProgress(serverId)) {
      throw new Error("Cannot delete backups while stop backup is in progress");
    }
    return backups.deleteFailedBackups(serverId, kind);
  });

  handleValidated(IPC.backupsRestore, ipcArgSchemas[IPC.backupsRestore], ([serverId, backupId, options]) => {
    if (instances.isStopInProgress(serverId)) {
      throw new Error("Cannot restore while stop backup is in progress");
    }
    // Hold the server lock for the whole restore so nothing can start the
    // server on half-restored saves (audit N-H6).
    return instances.withExclusiveServerFiles(serverId, "restore", () =>
      backups.restoreBackup(serverId, backupId, options ?? undefined),
    );
  });

  handleValidated(IPC.backupsGetPolicy, ipcArgSchemas[IPC.backupsGetPolicy], ([serverId]) =>
    backups.getPolicy(serverId),
  );

  handleValidated(IPC.backupsSetPolicy, ipcArgSchemas[IPC.backupsSetPolicy], ([serverId, policy]) =>
    backups.setPolicy(serverId, policy),
  );

  handleValidated(IPC.backupsSetProtection, ipcArgSchemas[IPC.backupsSetProtection], ([serverId, backupId, payload]) =>
    backups.setBackupProtection(serverId, backupId, payload.isProtected, payload.operatorNote),
  );

  handleValidated(IPC.maintenanceGetPolicy, ipcArgSchemas[IPC.maintenanceGetPolicy], ([serverId]) =>
    maintenance.getPolicy(serverId),
  );

  handleValidated(IPC.maintenanceSetPolicy, ipcArgSchemas[IPC.maintenanceSetPolicy], ([serverId, policy]) =>
    maintenance.setPolicy(serverId, policy),
  );

  handleValidated(IPC.maintenanceClearSchedulePause, ipcArgSchemas[IPC.maintenanceClearSchedulePause], ([serverId]) =>
    maintenance.clearSchedulePause(serverId),
  );

  handleValidated(IPC.maintenanceRunRestartNow, ipcArgSchemas[IPC.maintenanceRunRestartNow], ([serverId]) =>
    maintenance.runRestartNow(serverId),
  );

  handleValidated(IPC.maintenanceRunRestartWarning, ipcArgSchemas[IPC.maintenanceRunRestartWarning], ([serverId]) =>
    maintenance.runManualRestartWarning(serverId),
  );

  handleValidated(IPC.maintenanceRunUpdateNow, ipcArgSchemas[IPC.maintenanceRunUpdateNow], ([serverId]) =>
    maintenance.runUpdateNow(serverId),
  );

  handleValidated(IPC.updateGateStatus, ipcArgSchemas[IPC.updateGateStatus], () => maintenance.updateGateStatus());

  handleValidated(IPC.updateGateRelease, ipcArgSchemas[IPC.updateGateRelease], ([build]) =>
    maintenance.releaseUpdateGate(build),
  );

  handleValidated(IPC.maintenanceCancelUpcoming, ipcArgSchemas[IPC.maintenanceCancelUpcoming], ([serverId]) =>
    maintenance.cancelUpcoming(serverId),
  );

  handleValidated(IPC.crashRecoveryGetPolicy, ipcArgSchemas[IPC.crashRecoveryGetPolicy], ([serverId]) =>
    crashRecovery.getPolicy(serverId),
  );

  handleValidated(IPC.crashRecoverySetPolicy, ipcArgSchemas[IPC.crashRecoverySetPolicy], ([serverId, policy]) =>
    crashRecovery.setPolicy(serverId, policy),
  );

  handleValidated(IPC.crashRecoveryResetAttempts, ipcArgSchemas[IPC.crashRecoveryResetAttempts], ([serverId]) =>
    crashRecovery.resetAttempts(serverId),
  );

  handleValidated(IPC.backupsResolveRoot, ipcArgSchemas[IPC.backupsResolveRoot], ([serverId]) =>
    backups.resolveBackupRootDir(serverId),
  );

  handleValidated(IPC.backupsOpenFolder, ipcArgSchemas[IPC.backupsOpenFolder], async ([serverId, backupId]) => {
    const targetPath = backups.resolveBackupPath(serverId, backupId);
    const error = await shell.openPath(targetPath);
    if (error.length > 0) {
      throw new Error(`Could not open backup folder: ${error}`);
    }
  });

  handleValidated(IPC.backupsOpenRoot, ipcArgSchemas[IPC.backupsOpenRoot], async ([serverId]) => {
    const root = backups.resolveBackupRootDir(serverId);
    await mkdir(root, { recursive: true });
    const error = await shell.openPath(root);
    if (error.length > 0) {
      throw new Error(`Could not open backup destination: ${error}`);
    }
  });

  handleValidated(IPC.backupsExport, ipcArgSchemas[IPC.backupsExport], ([serverId, backupId, destinationPath]) =>
    backups.exportBackup(serverId, backupId, destinationPath),
  );

  handleValidated(IPC.backupsImport, ipcArgSchemas[IPC.backupsImport], ([serverId, kind, sourcePath]) => {
    if (instances.isStopInProgress(serverId)) {
      throw new Error("Cannot import backups while stop backup is in progress");
    }
    return backups.importBackup(serverId, kind, sourcePath);
  });

  handleValidated(IPC.backupsFleetSummary, ipcArgSchemas[IPC.backupsFleetSummary], () => backups.getFleetSummary());

  handleValidated(
    IPC.backupsDismissFleetAlert,
    ipcArgSchemas[IPC.backupsDismissFleetAlert],
    ([alertId, fingerprint]) => {
      backups.dismissFleetAlert(alertId, fingerprint);
    },
  );

  handleValidated(IPC.backupsGetDiskAlertSettings, ipcArgSchemas[IPC.backupsGetDiskAlertSettings], () =>
    backups.getDiskAlertSettings(),
  );

  handleValidated(IPC.backupsSetDiskAlertSettings, ipcArgSchemas[IPC.backupsSetDiskAlertSettings], ([nextSettings]) =>
    backups.setDiskAlertSettings(nextSettings),
  );

  handleValidated(IPC.backupsPreviewCleanup, ipcArgSchemas[IPC.backupsPreviewCleanup], ([options]) =>
    backups.previewCleanup(options),
  );

  handleValidated(IPC.backupsRunCleanup, ipcArgSchemas[IPC.backupsRunCleanup], ([options]) =>
    backups.runCleanup(options),
  );

  handleValidated(IPC.appGetUpdateStatus, ipcArgSchemas[IPC.appGetUpdateStatus], () => appUpdate.getStatus());

  handleValidated(IPC.appCheckForUpdate, ipcArgSchemas[IPC.appCheckForUpdate], () => appUpdate.checkForUpdate());

  handleValidated(IPC.appDownloadUpdate, ipcArgSchemas[IPC.appDownloadUpdate], () => appUpdate.downloadUpdate());

  handleValidated(IPC.appInstallUpdate, ipcArgSchemas[IPC.appInstallUpdate], () => appUpdate.installUpdate());

  handleValidated(IPC.appOpenYarkReleaseNotes, ipcArgSchemas[IPC.appOpenYarkReleaseNotes], () =>
    appUpdate.openReleaseNotes(),
  );

  handleValidated(IPC.appQuit, ipcArgSchemas[IPC.appQuit], () => {
    requestAppQuit();
  });

  handleValidated(IPC.hostedResourcesGetOverview, ipcArgSchemas[IPC.hostedResourcesGetOverview], () =>
    hostedResources.getOverview(),
  );

  handleValidated(IPC.hostedResourcesSetEnabled, ipcArgSchemas[IPC.hostedResourcesSetEnabled], ([enabled]) =>
    hostedResources.setEnabled(enabled),
  );

  handleValidated(IPC.hostedResourcesSetPort, ipcArgSchemas[IPC.hostedResourcesSetPort], ([port]) =>
    hostedResources.setPort(port),
  );

  handleValidated(IPC.hostedResourcesCreateResource, ipcArgSchemas[IPC.hostedResourcesCreateResource], ([input]) =>
    hostedResources.createResource(input),
  );

  handleValidated(
    IPC.hostedResourcesPublishContent,
    ipcArgSchemas[IPC.hostedResourcesPublishContent],
    ([resourceId, content, metadata]) => hostedResources.publishContent(resourceId, content, metadata),
  );

  handleValidated(IPC.hostedResourcesGetContent, ipcArgSchemas[IPC.hostedResourcesGetContent], ([resourceId]) =>
    hostedResources.getPublishedContent(resourceId),
  );

  handleValidated(
    IPC.hostedResourcesPublishRevision,
    ipcArgSchemas[IPC.hostedResourcesPublishRevision],
    ([resourceId, revisionId]) => hostedResources.publishRevision(resourceId, revisionId),
  );

  handleValidated(
    IPC.hostedResourcesRenameResource,
    ipcArgSchemas[IPC.hostedResourcesRenameResource],
    ([resourceId, displayName]) => hostedResources.renameResource(resourceId, displayName),
  );

  handleValidated(
    IPC.hostedResourcesUpdateMetadata,
    ipcArgSchemas[IPC.hostedResourcesUpdateMetadata],
    ([resourceId, input]) => hostedResources.updateMetadata(resourceId, input),
  );

  handleValidated(IPC.hostedResourcesListRevisions, ipcArgSchemas[IPC.hostedResourcesListRevisions], ([resourceId]) =>
    hostedResources.listRevisions(resourceId),
  );

  handleValidated(
    IPC.hostedResourcesSetResourceEnabled,
    ipcArgSchemas[IPC.hostedResourcesSetResourceEnabled],
    ([resourceId, enabled]) => hostedResources.setResourceEnabled(resourceId, enabled),
  );

  handleValidated(IPC.hostedResourcesDeleteResource, ipcArgSchemas[IPC.hostedResourcesDeleteResource], ([resourceId]) =>
    hostedResources.deleteResource(resourceId),
  );

  handleValidated(IPC.hostedResourcesDiagnostics, ipcArgSchemas[IPC.hostedResourcesDiagnostics], () =>
    hostedResources.runDiagnostics(),
  );
}
