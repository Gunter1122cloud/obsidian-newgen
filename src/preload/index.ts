import { contextBridge, ipcRenderer } from "electron";
import type { NamedEngramEdit } from "../shared/ini/engram-named-entries";
import type { SupplyCrateEdit } from "../shared/ini/supply-crate-entries";
import type { IniSemanticOp } from "../shared/ini/ini-semantic-ops";
import { IPC, IPC_PUSH, type RendererApi } from "../shared/ipc";
import type { AsaApiPluginDeployRequest } from "../shared/asa-api/asa-api-plugin-fleet";
import type { AppUpdateStatus } from "../shared/settings/app-update";
import type {
  BackupKind,
  ClusterIniTemplateFileSelection,
  IniFileFingerprints,
  InstallationServersMode,
  ServerIniPayload,
  ServerProfileInput,
  ServerProfilePatch,
  ServerRuntimeInfo,
  StartServerOptions,
  SteamCmdCacheKind,
} from "../shared/types";
import type {
  SteamCmdProgressPush,
  BackupsChangedPush,
  ServerIniChangedPush,
  ServerStopProgressPush,
  MoveInstallProgressPush,
  CloneInstallProgressPush,
  AsaApiInstallProgressPush,
  RconStatusChangedPush,
  PlayerListUpdatedPush,
  ProcessMetricsUpdatedPush,
  OsNotificationOpenPush,
} from "../shared/ipc";
import {
  normalizeAsaApiInstallProgress,
  normalizeCloneInstallProgress,
  normalizeMoveInstallProgress,
  normalizeServerStopProgress,
} from "../shared/types";

const api: RendererApi = {
  listServers: () => ipcRenderer.invoke(IPC.serversList),
  createServer: (input: ServerProfileInput) => ipcRenderer.invoke(IPC.serversCreate, input),
  probeImportInstall: (installDir: string) => ipcRenderer.invoke(IPC.serversProbeImport, installDir),
  importExistingServer: (input: ServerProfileInput, options?: { allowIncompleteInstall?: boolean }) =>
    ipcRenderer.invoke(IPC.serversImportExisting, input, options),
  updateServer: (id: string, input: ServerProfileInput) => ipcRenderer.invoke(IPC.serversUpdate, id, input),
  updateServerPatch: (id: string, patch: ServerProfilePatch) => ipcRenderer.invoke(IPC.serversUpdatePatch, id, patch),
  setServerEnabled: (id: string, enabled: boolean) => ipcRenderer.invoke(IPC.serversSetEnabled, id, enabled),
  deleteServer: (id: string, options: { deleteInstallFiles: boolean }) =>
    ipcRenderer.invoke(IPC.serversDelete, id, options),
  cloneServer: (id: string) => ipcRenderer.invoke(IPC.serversClone, id),
  cloneServerWithParams: (
    id: string,
    params: {
      name: string;
      sessionName: string;
      gamePort: number;
      queryPort: number;
      rconPort: number;
      installDir: string;
      copyInstallFolder?: boolean;
    },
  ) => ipcRenderer.invoke(IPC.serversCloneWithParams, id, params),
  cancelCloneServerCopy: () => ipcRenderer.invoke(IPC.serversCloneCopyCancel),
  startServer: (id: string, options?: StartServerOptions) => ipcRenderer.invoke(IPC.serversStart, id, options),
  stopServer: (id: string) => ipcRenderer.invoke(IPC.serversStop, id),
  restartServer: (id: string, options?: StartServerOptions) => ipcRenderer.invoke(IPC.serversRestart, id, options),
  killServer: (id: string) => ipcRenderer.invoke(IPC.serversKill, id),
  installServerFiles: (id: string) => ipcRenderer.invoke(IPC.serversInstallFiles, id),
  updateServerNow: (id: string) => ipcRenderer.invoke(IPC.serversUpdateNow, id),
  enqueueUpdateServer: (id: string) => ipcRenderer.invoke(IPC.serversEnqueueUpdate, id),
  verifyServerFiles: (id: string) => ipcRenderer.invoke(IPC.serversVerifyFiles, id),
  moveServerInstall: (id: string, destinationDir: string) =>
    ipcRenderer.invoke(IPC.serversMoveInstall, id, destinationDir),
  cancelMoveServerInstall: () => ipcRenderer.invoke(IPC.serversMoveInstallCancel),
  cleanupMovedServerInstall: (id: string, oldSourceDir: string) =>
    ipcRenderer.invoke(IPC.serversMoveInstallCleanup, id, oldSourceDir),
  dismissMoveServerInstallCleanup: (id: string) => ipcRenderer.invoke(IPC.serversMoveInstallDismissCleanup, id),
  openServerFolder: (id: string) => ipcRenderer.invoke(IPC.serversOpenFolder, id),
  openServerNativeTerminal: (id: string) => ipcRenderer.invoke(IPC.serversOpenNativeTerminal, id),
  getAsaApiStatus: (id: string) => ipcRenderer.invoke(IPC.serversAsaApiStatus, id),
  installAsaApi: (id: string) => ipcRenderer.invoke(IPC.serversAsaApiInstall, id),
  uninstallAsaApi: (id: string) => ipcRenderer.invoke(IPC.serversAsaApiUninstall, id),
  setAsaApiPluginEnabled: (id: string, pluginName: string, enabled: boolean) =>
    ipcRenderer.invoke(IPC.serversAsaApiSetPluginEnabled, id, pluginName, enabled),
  deleteAsaApiPlugin: (id: string, pluginName: string) =>
    ipcRenderer.invoke(IPC.serversAsaApiDeletePlugin, id, pluginName),
  addAsaApiPluginZip: (id: string) => ipcRenderer.invoke(IPC.serversAsaApiAddPluginZip, id),
  openAsaApiWin64: (id: string) => ipcRenderer.invoke(IPC.serversAsaApiOpenWin64, id),
  openAsaApiPlugins: (id: string) => ipcRenderer.invoke(IPC.serversAsaApiOpenPlugins, id),
  clearAsaApiCache: () => ipcRenderer.invoke(IPC.serversAsaApiClearCache),
  getAsaApiPluginFleet: () => ipcRenderer.invoke(IPC.asaApiPluginFleet),
  addAsaApiPluginLibraryZip: () => ipcRenderer.invoke(IPC.asaApiPluginLibraryAddZip),
  snapshotAsaApiPlugin: (serverId: string, pluginName: string) =>
    ipcRenderer.invoke(IPC.asaApiPluginLibrarySnapshot, serverId, pluginName),
  removeAsaApiPluginBuild: (pluginName: string, buildId: string) =>
    ipcRenderer.invoke(IPC.asaApiPluginLibraryRemove, pluginName, buildId),
  deployAsaApiPlugin: (request: AsaApiPluginDeployRequest) => ipcRenderer.invoke(IPC.asaApiPluginDeploy, request),
  openAsaApiPluginLibrary: () => ipcRenderer.invoke(IPC.asaApiPluginLibraryOpen),
  installSteamCmd: () => ipcRenderer.invoke(IPC.steamcmdInstall),
  cancelSteamCmd: () => ipcRenderer.invoke(IPC.steamcmdCancel),
  pauseSteamCmd: () => ipcRenderer.invoke(IPC.steamcmdPause),
  retryCriticalJob: (id: string) => ipcRenderer.invoke(IPC.criticalJobRetry, id),
  dismissCriticalJob: (id: string) => ipcRenderer.invoke(IPC.criticalJobDismiss, id),
  cancelCriticalJob: (id: string) => ipcRenderer.invoke(IPC.criticalJobCancel, id),
  resumeCriticalJob: (id: string) => ipcRenderer.invoke(IPC.criticalJobResume, id),
  reorderCriticalJob: (id: string, direction: "up" | "down") =>
    ipcRenderer.invoke(IPC.criticalJobReorder, id, direction),
  setSteamCmdPath: (path: string) => ipcRenderer.invoke(IPC.steamcmdSetPath, path),
  getSteamCmdStatus: () => ipcRenderer.invoke(IPC.steamcmdStatus),
  getSteamCmdConsole: (limit?: number) => ipcRenderer.invoke(IPC.steamcmdConsole, limit),
  openSteamCmdCache: (kind: SteamCmdCacheKind) => ipcRenderer.invoke(IPC.steamcmdOpenCache, kind),
  clearSteamCmdCache: (kind: SteamCmdCacheKind) => ipcRenderer.invoke(IPC.steamcmdClearCache, kind),
  getStatuses: () => ipcRenderer.invoke(IPC.serversStatuses),
  getInstallationInfo: (forceOfficialCheck?: boolean, serversMode?: InstallationServersMode) =>
    ipcRenderer.invoke(IPC.serversInstallation, forceOfficialCheck, serversMode),
  checkCluster: () => ipcRenderer.invoke(IPC.clusterCheck),
  sendRconCommand: (id: string, command: string) => ipcRenderer.invoke(IPC.rconCommand, id, command),
  retryRconConnection: (id: string) => ipcRenderer.invoke(IPC.rconRetryConnection, id),
  getRconStatus: (id: string) => ipcRenderer.invoke(IPC.rconGetStatus, id),
  getAllRconStatus: () => ipcRenderer.invoke(IPC.rconGetAllStatus),
  notifyRconTabFocus: (serverId: string, isFocused: boolean) =>
    ipcRenderer.invoke(IPC.rconTabFocusChanged, serverId, isFocused),
  setProcessMetricsSampling: (enabled: boolean) => ipcRenderer.invoke(IPC.processMetricsSetSampling, enabled),
  refreshPlayerList: (serverId: string) => ipcRenderer.invoke(IPC.refreshPlayerList, serverId),
  kickPlayer: (serverId: string, playerKey: string) => ipcRenderer.invoke(IPC.kickPlayer, serverId, playerKey),
  banPlayer: (serverId: string, playerKey: string) => ipcRenderer.invoke(IPC.banPlayer, serverId, playerKey),
  listBannedPlayers: (serverId: string) => ipcRenderer.invoke(IPC.listBannedPlayers, serverId),
  unbanPlayer: (serverId: string, playerKey: string) => ipcRenderer.invoke(IPC.unbanPlayer, serverId, playerKey),
  openBanListFile: (serverId: string) => ipcRenderer.invoke(IPC.openBanListFile, serverId),
  getAdminList: (serverId: string) => ipcRenderer.invoke(IPC.getAdminList, serverId),
  setAdminList: (serverId: string, config) => ipcRenderer.invoke(IPC.setAdminList, serverId, config),
  validateAdminListUrl: (serverId: string, url: string) => ipcRenderer.invoke(IPC.validateAdminListUrl, serverId, url),
  learnAdminListNames: (serverId: string, hints) => ipcRenderer.invoke(IPC.learnAdminListNames, serverId, hints),
  editAdminListMember: (serverId: string, id: string, action, name) =>
    ipcRenderer.invoke(IPC.adminListEditMember, serverId, id, action, name),
  recentEvents: (limit: number) => ipcRenderer.invoke(IPC.eventsRecent, limit),
  exportEventsCsv: (limit: number, auditOnly: boolean) => ipcRenderer.invoke(IPC.eventsExportCsv, limit, auditOnly),
  pickPath: (kind, defaultPath, title) => ipcRenderer.invoke(IPC.pickPath, kind, defaultPath, title),
  pickFolder: async (defaultPath) => {
    const result = await ipcRenderer.invoke(IPC.pickPath, "directory", defaultPath, undefined);
    return result.ok ? result.data : null;
  },
  listAppDataFolders: () => ipcRenderer.invoke(IPC.appListDataFolders),
  openAppDataFolder: (kind) => ipcRenderer.invoke(IPC.appOpenDataFolder, kind),
  getUiDensity: () => ipcRenderer.invoke(IPC.appGetUiDensity),
  setUiDensity: (density) => ipcRenderer.invoke(IPC.appSetUiDensity, density),
  getPublicIp: () => ipcRenderer.invoke(IPC.appGetPublicIp),
  getAppearance: () => ipcRenderer.invoke(IPC.appGetAppearance),
  setAppearance: (settings) => ipcRenderer.invoke(IPC.appSetAppearance, settings),
  getOptimizeRamBeforeStart: () => ipcRenderer.invoke(IPC.appGetOptimizeRamBeforeStart),
  setOptimizeRamBeforeStart: (enabled) => ipcRenderer.invoke(IPC.appSetOptimizeRamBeforeStart, enabled),
  getKeepTimerResolution: () => ipcRenderer.invoke(IPC.appGetKeepTimerResolution),
  setKeepTimerResolution: (enabled) => ipcRenderer.invoke(IPC.appSetKeepTimerResolution, enabled),
  getPlayerSessionSaveMode: () => ipcRenderer.invoke(IPC.appGetPlayerSessionSaveMode),
  setPlayerSessionSaveMode: (mode) => ipcRenderer.invoke(IPC.appSetPlayerSessionSaveMode, mode),
  getHangWatchdogMode: () => ipcRenderer.invoke(IPC.appGetHangWatchdogMode),
  setHangWatchdogMode: (mode) => ipcRenderer.invoke(IPC.appSetHangWatchdogMode, mode),
  getOpenNativeConsole: () => ipcRenderer.invoke(IPC.appGetOpenNativeConsole),
  setOpenNativeConsole: (enabled) => ipcRenderer.invoke(IPC.appSetOpenNativeConsole, enabled),
  getLastSeenChangelogVersion: () => ipcRenderer.invoke(IPC.appGetLastSeenChangelogVersion),
  setLastSeenChangelogVersion: (version) => ipcRenderer.invoke(IPC.appSetLastSeenChangelogVersion, version),
  getOnboarding: () => ipcRenderer.invoke(IPC.appGetOnboarding),
  setOnboarding: (record) => ipcRenderer.invoke(IPC.appSetOnboarding, record),
  getDesktopShellPreferences: () => ipcRenderer.invoke(IPC.appGetDesktopShellPreferences),
  setCloseWindowToTray: (enabled) => ipcRenderer.invoke(IPC.appSetCloseWindowToTray, enabled),
  setStartWithWindows: (enabled) => ipcRenderer.invoke(IPC.appSetStartWithWindows, enabled),
  setTrayCloseHintDismissed: (dismissed) => ipcRenderer.invoke(IPC.appSetTrayCloseHintDismissed, dismissed),
  setOsNotifyEnabled: (enabled) => ipcRenderer.invoke(IPC.appSetOsNotifyEnabled, enabled),
  setOsNotifyCrash: (enabled) => ipcRenderer.invoke(IPC.appSetOsNotifyCrash, enabled),
  setOsNotifySteamCmd: (enabled) => ipcRenderer.invoke(IPC.appSetOsNotifySteamCmd, enabled),
  setOsNotifyYarkUpdate: (enabled) => ipcRenderer.invoke(IPC.appSetOsNotifyYarkUpdate, enabled),
  getDiscordWebhook: () => ipcRenderer.invoke(IPC.appGetDiscordWebhook),
  setDiscordWebhook: (preferences) => ipcRenderer.invoke(IPC.appSetDiscordWebhook, preferences),
  testDiscordWebhook: (webhookUrl, description) =>
    ipcRenderer.invoke(IPC.appTestDiscordWebhook, webhookUrl, description),
  getAppUpdateStatus: () => ipcRenderer.invoke(IPC.appGetUpdateStatus),
  checkForAppUpdate: () => ipcRenderer.invoke(IPC.appCheckForUpdate),
  downloadAppUpdate: () => ipcRenderer.invoke(IPC.appDownloadUpdate),
  installAppUpdate: () => ipcRenderer.invoke(IPC.appInstallUpdate),
  openYarkReleaseNotes: () => ipcRenderer.invoke(IPC.appOpenYarkReleaseNotes),
  quitApp: () => ipcRenderer.invoke(IPC.appQuit),
  readServerIni: (serverId: string) => ipcRenderer.invoke(IPC.iniRead, serverId),
  openServerIniInEditor: (serverId: string, fileKey: "gameUserSettings" | "game") =>
    ipcRenderer.invoke(IPC.iniOpenInEditor, serverId, fileKey),
  previewServerIni: (serverId: string, payload: ServerIniPayload) =>
    ipcRenderer.invoke(IPC.iniPreview, serverId, payload),
  saveServerIni: (serverId: string, payload: ServerIniPayload, expectedFingerprints: IniFileFingerprints) =>
    ipcRenderer.invoke(IPC.iniSave, serverId, payload, expectedFingerprints),
  saveServerIniSemantic: (
    serverId: string,
    ops: IniSemanticOp[],
    engramEdits?: readonly NamedEngramEdit[],
    supplyCrateEdits?: readonly SupplyCrateEdit[],
  ) => {
    if (supplyCrateEdits !== undefined) {
      return ipcRenderer.invoke(IPC.iniSaveSemantic, serverId, ops, engramEdits ?? [], supplyCrateEdits);
    }
    if (engramEdits !== undefined) {
      return ipcRenderer.invoke(IPC.iniSaveSemantic, serverId, ops, engramEdits);
    }
    return ipcRenderer.invoke(IPC.iniSaveSemantic, serverId, ops);
  },
  getClusterIniTemplate: (clusterId: string) => ipcRenderer.invoke(IPC.clusterIniGet, clusterId),
  getClusterIniTemplateOrDraft: (clusterId: string) => ipcRenderer.invoke(IPC.clusterIniGetOrDraft, clusterId),
  previewClusterIniTemplate: (clusterId: string, payload: ServerIniPayload) =>
    ipcRenderer.invoke(IPC.clusterIniPreview, clusterId, payload),
  saveClusterIniTemplate: (clusterId: string, payload: ServerIniPayload) =>
    ipcRenderer.invoke(IPC.clusterIniSave, clusterId, payload),
  deleteClusterIniTemplate: (clusterId: string) => ipcRenderer.invoke(IPC.clusterIniDelete, clusterId),
  previewClusterIniRestore: (clusterId: string, serverId: string, files?: ClusterIniTemplateFileSelection) =>
    ipcRenderer.invoke(IPC.clusterIniPreviewRestore, clusterId, serverId, files),
  previewClusterIniPromote: (clusterId: string, serverId: string, files?: ClusterIniTemplateFileSelection) =>
    ipcRenderer.invoke(IPC.clusterIniPreviewPromote, clusterId, serverId, files),
  previewClusterIniSeed: (clusterId: string, serverId: string, files?: ClusterIniTemplateFileSelection) =>
    ipcRenderer.invoke(IPC.clusterIniPreviewSeed, clusterId, serverId, files),
  restoreClusterIniFromTemplate: (clusterId: string, serverId: string, files?: ClusterIniTemplateFileSelection) =>
    ipcRenderer.invoke(IPC.clusterIniRestore, clusterId, serverId, files),
  promoteClusterIniToTemplate: (clusterId: string, serverId: string, files?: ClusterIniTemplateFileSelection) =>
    ipcRenderer.invoke(IPC.clusterIniPromote, clusterId, serverId, files),
  seedClusterIniFromTemplate: (clusterId: string, serverId: string, files?: ClusterIniTemplateFileSelection) =>
    ipcRenderer.invoke(IPC.clusterIniSeed, clusterId, serverId, files),
  describeConfigTransferSource: (sourceId: string) => ipcRenderer.invoke(IPC.configTransferDescribe, sourceId),
  previewConfigTransfer: (sourceId: string, targetId: string, selection: unknown) =>
    ipcRenderer.invoke(IPC.configTransferPreview, sourceId, targetId, selection),
  commitConfigTransfer: (sourceId: string, targetId: string, selection: unknown, fingerprint: string) =>
    ipcRenderer.invoke(IPC.configTransferCommit, sourceId, targetId, selection, fingerprint),
  listServerLogs: (serverId: string) => ipcRenderer.invoke(IPC.logsList, serverId),
  getServerRuntimeLog: (serverId: string, limit?: number) => ipcRenderer.invoke(IPC.logsRuntime, serverId, limit),
  readServerUpdateLog: (serverId: string, fileName: string, maxBytes?: number) =>
    ipcRenderer.invoke(IPC.logsReadUpdate, serverId, fileName, maxBytes),
  exportServerLogs: (serverId: string) => ipcRenderer.invoke(IPC.logsExport, serverId),
  openServerUpdateLogFile: (serverId: string, fileName: string) =>
    ipcRenderer.invoke(IPC.logsOpenUpdateFile, serverId, fileName),
  clearServerEvents: (serverId: string) => ipcRenderer.invoke(IPC.logsClearEvents, serverId),
  clearServerRuntimeLog: (serverId: string) => ipcRenderer.invoke(IPC.logsClearRuntime, serverId),
  deleteServerUpdateLog: (serverId: string, fileName: string) =>
    ipcRenderer.invoke(IPC.logsDeleteUpdate, serverId, fileName),
  clearServerUpdateLogs: (serverId: string) => ipcRenderer.invoke(IPC.logsClearUpdates, serverId),
  getLogRetentionSettings: () => ipcRenderer.invoke(IPC.logsGetRetentionSettings),
  setLogRetentionSettings: (settings) => ipcRenderer.invoke(IPC.logsSetRetentionSettings, settings),
  previewLogCleanup: (options) => ipcRenderer.invoke(IPC.logsPreviewCleanup, options),
  runLogCleanup: (options) => ipcRenderer.invoke(IPC.logsRunCleanup, options),
  listBackups: (serverId: string, limit?: number) => ipcRenderer.invoke(IPC.backupsList, serverId, limit),
  createManualBackup: (serverId, kinds) => ipcRenderer.invoke(IPC.backupsCreate, serverId, kinds),
  deleteBackups: (serverId, backupIds, options) => ipcRenderer.invoke(IPC.backupsDelete, serverId, backupIds, options),
  deleteFailedBackups: (serverId, kind) => ipcRenderer.invoke(IPC.backupsDeleteFailed, serverId, kind),
  restoreBackup: (serverId, backupId, options) => ipcRenderer.invoke(IPC.backupsRestore, serverId, backupId, options),
  getBackupPolicy: (serverId: string) => ipcRenderer.invoke(IPC.backupsGetPolicy, serverId),
  setBackupPolicy: (serverId, policy) => ipcRenderer.invoke(IPC.backupsSetPolicy, serverId, policy),
  setBackupProtection: (serverId, backupId, isProtected, operatorNote) =>
    ipcRenderer.invoke(IPC.backupsSetProtection, serverId, backupId, { isProtected, operatorNote }),
  getMaintenancePolicy: (serverId: string) => ipcRenderer.invoke(IPC.maintenanceGetPolicy, serverId),
  setMaintenancePolicy: (serverId, policy) => ipcRenderer.invoke(IPC.maintenanceSetPolicy, serverId, policy),
  clearMaintenanceSchedulePause: (serverId: string) => ipcRenderer.invoke(IPC.maintenanceClearSchedulePause, serverId),
  runMaintenanceRestartNow: (serverId: string) => ipcRenderer.invoke(IPC.maintenanceRunRestartNow, serverId),
  runMaintenanceRestartWarning: (serverId: string) => ipcRenderer.invoke(IPC.maintenanceRunRestartWarning, serverId),
  runMaintenanceUpdateNow: (serverId: string) => ipcRenderer.invoke(IPC.maintenanceRunUpdateNow, serverId),
  updateGateStatus: () => ipcRenderer.invoke(IPC.updateGateStatus),
  releaseUpdateGate: (build: string) => ipcRenderer.invoke(IPC.updateGateRelease, build),
  cancelMaintenanceUpcoming: (serverId: string) => ipcRenderer.invoke(IPC.maintenanceCancelUpcoming, serverId),
  getCrashRecoveryPolicy: (serverId: string) => ipcRenderer.invoke(IPC.crashRecoveryGetPolicy, serverId),
  setCrashRecoveryPolicy: (serverId, policy) => ipcRenderer.invoke(IPC.crashRecoverySetPolicy, serverId, policy),
  resetCrashRecoveryAttempts: (serverId: string) => ipcRenderer.invoke(IPC.crashRecoveryResetAttempts, serverId),
  resolveBackupRoot: (serverId: string) => ipcRenderer.invoke(IPC.backupsResolveRoot, serverId),
  openBackupFolder: (serverId: string, backupId: string) =>
    ipcRenderer.invoke(IPC.backupsOpenFolder, serverId, backupId),
  openBackupRoot: (serverId: string) => ipcRenderer.invoke(IPC.backupsOpenRoot, serverId),
  exportBackup: (serverId: string, backupId: string, destinationPath: string) =>
    ipcRenderer.invoke(IPC.backupsExport, serverId, backupId, destinationPath),
  importBackup: (serverId: string, kind: BackupKind, sourcePath: string) =>
    ipcRenderer.invoke(IPC.backupsImport, serverId, kind, sourcePath),
  getBackupFleetSummary: () => ipcRenderer.invoke(IPC.backupsFleetSummary),
  dismissBackupFleetAlert: (alertId: string, fingerprint: string) =>
    ipcRenderer.invoke(IPC.backupsDismissFleetAlert, alertId, fingerprint),
  getBackupDiskAlertSettings: () => ipcRenderer.invoke(IPC.backupsGetDiskAlertSettings),
  setBackupDiskAlertSettings: (settings) => ipcRenderer.invoke(IPC.backupsSetDiskAlertSettings, settings),
  previewBackupCleanup: (options) => ipcRenderer.invoke(IPC.backupsPreviewCleanup, options),
  runBackupCleanup: (options) => ipcRenderer.invoke(IPC.backupsRunCleanup, options),
  getModMetadata: (modId: string, forceRefresh?: boolean) => ipcRenderer.invoke(IPC.modsGet, modId, forceRefresh),
  getModsMetadata: (modIds: string[], forceRefresh?: boolean) =>
    ipcRenderer.invoke(IPC.modsGetMany, modIds, forceRefresh),
  searchMods: (query, options) => ipcRenderer.invoke(IPC.modsSearch, query, options),
  listModCategories: () => ipcRenderer.invoke(IPC.modsListCategories),
  getModByReference: (ref) => ipcRenderer.invoke(IPC.modsGetByReference, ref),
  getCurseForgeKeyStatus: () => ipcRenderer.invoke(IPC.modsKeyStatus),
  saveCurseForgeKey: (key) => ipcRenderer.invoke(IPC.modsKeySave, key),
  removeCurseForgeKey: () => ipcRenderer.invoke(IPC.modsKeyRemove),
  openCurseForgeMod: (url) => ipcRenderer.invoke(IPC.modsOpenCurseForge, url),
  redownloadLocalModFiles: (serverId, projectId) =>
    ipcRenderer.invoke(IPC.modsRedownloadLocalFiles, serverId, projectId),
  openLocalModFolder: (serverId, projectId) => ipcRenderer.invoke(IPC.modsOpenLocalFolder, serverId, projectId),
  listLocalModPresence: (serverId, projectIds) => ipcRenderer.invoke(IPC.modsListLocalPresence, serverId, projectIds),
  getHostedResourcesOverview: () => ipcRenderer.invoke(IPC.hostedResourcesGetOverview),
  setHostedResourcesEnabled: (enabled) => ipcRenderer.invoke(IPC.hostedResourcesSetEnabled, enabled),
  setHostedResourcesPort: (port) => ipcRenderer.invoke(IPC.hostedResourcesSetPort, port),
  createHostedResource: (input) => ipcRenderer.invoke(IPC.hostedResourcesCreateResource, input),
  publishHostedResourceContent: (resourceId, content, metadata) =>
    ipcRenderer.invoke(IPC.hostedResourcesPublishContent, resourceId, content, metadata),
  getHostedResourceContent: (resourceId) => ipcRenderer.invoke(IPC.hostedResourcesGetContent, resourceId),
  publishHostedResourceRevision: (resourceId, revisionId) =>
    ipcRenderer.invoke(IPC.hostedResourcesPublishRevision, resourceId, revisionId),
  renameHostedResource: (resourceId, displayName) =>
    ipcRenderer.invoke(IPC.hostedResourcesRenameResource, resourceId, displayName),
  updateHostedResourceMetadata: (resourceId, input) =>
    ipcRenderer.invoke(IPC.hostedResourcesUpdateMetadata, resourceId, input),
  listHostedResourceRevisions: (resourceId) => ipcRenderer.invoke(IPC.hostedResourcesListRevisions, resourceId),
  setHostedResourceEnabled: (resourceId, enabled) =>
    ipcRenderer.invoke(IPC.hostedResourcesSetResourceEnabled, resourceId, enabled),
  deleteHostedResource: (resourceId) => ipcRenderer.invoke(IPC.hostedResourcesDeleteResource, resourceId),
  getHostedResourcesDiagnostics: () => ipcRenderer.invoke(IPC.hostedResourcesDiagnostics),
  onServerStatus: (listener) => {
    const handler = (_e: unknown, info: ServerRuntimeInfo) => listener(info);
    ipcRenderer.on(IPC_PUSH.serverStatus, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PUSH.serverStatus, handler);
    };
  },
  onSteamCmdProgress: (listener) => {
    const handler = (_e: unknown, payload: SteamCmdProgressPush) => listener(payload);
    ipcRenderer.on(IPC_PUSH.steamCmdProgress, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PUSH.steamCmdProgress, handler);
    };
  },
  onServerStopProgress: (listener) => {
    const handler = (_e: unknown, payload: ServerStopProgressPush) => {
      listener(normalizeServerStopProgress(payload));
    };
    ipcRenderer.on(IPC_PUSH.serverStopProgress, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PUSH.serverStopProgress, handler);
    };
  },
  onMoveInstallProgress: (listener) => {
    const handler = (_e: unknown, payload: MoveInstallProgressPush) => {
      listener(normalizeMoveInstallProgress(payload));
    };
    ipcRenderer.on(IPC_PUSH.moveInstallProgress, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PUSH.moveInstallProgress, handler);
    };
  },
  onCloneInstallProgress: (listener) => {
    const handler = (_e: unknown, payload: CloneInstallProgressPush) => {
      listener(normalizeCloneInstallProgress(payload));
    };
    ipcRenderer.on(IPC_PUSH.cloneInstallProgress, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PUSH.cloneInstallProgress, handler);
    };
  },
  onAsaApiInstallProgress: (listener) => {
    const handler = (_e: unknown, payload: AsaApiInstallProgressPush) => {
      listener(normalizeAsaApiInstallProgress(payload));
    };
    ipcRenderer.on(IPC_PUSH.asaApiInstallProgress, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PUSH.asaApiInstallProgress, handler);
    };
  },
  onBackupsChanged: (listener) => {
    const handler = (_e: unknown, payload: BackupsChangedPush) => listener(payload);
    ipcRenderer.on(IPC_PUSH.backupsChanged, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PUSH.backupsChanged, handler);
    };
  },
  onServerIniChanged: (listener) => {
    const handler = (_e: unknown, payload: ServerIniChangedPush) => listener(payload);
    ipcRenderer.on(IPC_PUSH.serverIniChanged, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PUSH.serverIniChanged, handler);
    };
  },
  onRconStatusChanged: (listener) => {
    const handler = (_e: unknown, payload: RconStatusChangedPush) => listener(payload);
    ipcRenderer.on(IPC_PUSH.rconStatusChanged, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PUSH.rconStatusChanged, handler);
    };
  },
  onPlayerListUpdated: (listener) => {
    const handler = (_e: unknown, payload: PlayerListUpdatedPush) => listener(payload);
    ipcRenderer.on(IPC_PUSH.playerListUpdated, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PUSH.playerListUpdated, handler);
    };
  },
  onProcessMetricsUpdated: (listener) => {
    const handler = (_e: unknown, payload: ProcessMetricsUpdatedPush) => listener(payload);
    ipcRenderer.on(IPC_PUSH.processMetricsUpdated, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PUSH.processMetricsUpdated, handler);
    };
  },
  onAppUpdate: (listener) => {
    const handler = (_e: unknown, status: AppUpdateStatus) => listener(status);
    ipcRenderer.on(IPC_PUSH.appUpdate, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PUSH.appUpdate, handler);
    };
  },
  onOsNotificationOpen: (listener) => {
    const handler = (_e: unknown, payload: OsNotificationOpenPush) => listener(payload);
    ipcRenderer.on(IPC_PUSH.osNotificationOpen, handler);
    return () => {
      ipcRenderer.removeListener(IPC_PUSH.osNotificationOpen, handler);
    };
  },
};

contextBridge.exposeInMainWorld("api", api);
