import type { ReactElement } from "react";
import { APP_VERSION } from "@shared/app-version";
import type { AppUpdateStatus } from "@shared/settings/app-update";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { notifications } from "@mantine/notifications";
import { showOperatorError, showOperatorToast } from "@ui/operatorToast";
import { yarkUpdateToastCopy, yarkUpdateToastDedupeKey } from "@ui/yarkUpdateOperatorToast";
import { EMPTY_WIPE_STALE_MESSAGE } from "@shared/types";
import { AppProviders } from "@app/AppProviders";
import { AppMainRouter } from "@app/AppMainRouter";
import type { CopyConfigSession, Overlay } from "@app/model/appOverlay";
import { steamCmdCardJobsByKind } from "@app/model/steamCmdShellModel";
import { ImportInstallWizard } from "@features/servers/components/ImportInstallWizard/ImportInstallWizard";
import { useAppFleetRefresh } from "@app/hooks/useAppFleetRefresh";
import { useAppRcon } from "@app/hooks/useAppRcon";
import { useAppProcessMetrics } from "@app/hooks/useAppProcessMetrics";
import { useProcessMetricsSamplingInterest } from "@app/hooks/useProcessMetricsSamplingInterest";
import { useAppOnboarding } from "@app/hooks/useAppOnboarding";
import { useAppServerLifecycle } from "@app/hooks/useAppServerLifecycle";
import { useAppSteamCmdActions } from "@app/hooks/useAppSteamCmdActions";
import { CloneServerDialog } from "@features/servers/components/CloneServerDialog/CloneServerDialog";
import { DeleteServerModal } from "@features/servers/components/DeleteServerModal/DeleteServerModal";
import { CopyConfigurationWizard } from "@features/servers/components/CopyConfigurationWizard/CopyConfigurationWizard";
import { DownloadsTeaserFooter } from "@features/downloads/DownloadsTeaserFooter";
import {
  buildDownloadRows,
  buildDownloadsTeaser,
  downloadsBadgeCount,
  filesQueueStateByServerId,
  shouldShowDownloadsChrome,
} from "@features/downloads/downloadsModel";
import { AppChangelogModal } from "@features/settings/components/AppChangelogModal";
import { SetupWizard } from "@features/setup-wizard/SetupWizard";
import { toSyntheticClusterOption } from "@features/setup-wizard/setupWizardModel";
import {
  readDefaultBaseFolderPref,
  writeAppearancePref,
  writeDefaultBaseFolderPref,
  writeOpenNativeConsolePref,
  writeSettingsCategoryPref,
  writeUiDensityPref,
  type AppearanceSettings,
  type ThemeFamilyId,
  type ThemeScheme,
  type UiDensity,
  type WorkspacePanelsId,
} from "@features/settings/settingsModel";
import { DEFAULT_APPEARANCE_SETTINGS } from "@shared/settings/appearance";
import { DEFAULT_OPEN_NATIVE_CONSOLE } from "@shared/settings/open-native-console";
import { useDesktopShellPreferences } from "@features/settings/hooks/useDesktopShellPreferences";
import type { Route } from "@layout/Sidebar/Sidebar";
import { AppSpotlight } from "@layout/AppSpotlight/AppSpotlight";
import { pushSpotlightRecent } from "@layout/AppSpotlight/appSpotlightRecent";
import { useHostedResourcesHealth } from "@features/hosted-resources/hooks/useHostedResourcesHealth";

export interface AppShellProps {
  /** Resolved from `app_settings` (via IPC) before first paint. */
  initialUiDensity?: UiDensity;
  /** Resolved from `app_settings` (via IPC) before first paint. */
  initialOpenNativeConsole?: boolean;
  /** Theme + layout profile from `app_settings` (via IPC) before first paint. */
  initialAppearance?: AppearanceSettings;
}

/**
 * App shell composition: owns `useApp*` orchestration, builds router slices,
 * and renders sibling chrome (Spotlight, setup wizard, clone/delete/copy/import).
 */
export function AppShell({
  initialUiDensity = "compact",
  initialOpenNativeConsole = DEFAULT_OPEN_NATIVE_CONSOLE,
  initialAppearance = DEFAULT_APPEARANCE_SETTINGS,
}: AppShellProps): ReactElement {
  const [route, setRoute] = useState<Route>("overview");
  const [overlay, setOverlay] = useState<Overlay>(null);
  const {
    servers,
    statuses: rawStatuses,
    installationInfo,
    officialVersion,
    officialNetworkStatus,
    officialSteamBuild,
    reports,
    events,
    steamCmdStatus,
    steamCmdConsole,
    overviewLoading,
    installScan,
    stopProgressByServerId,
    steamCmdBusy,
    refresh,
    runInstallHealthScan,
  } = useAppFleetRefresh({ route, overlay });
  const statuses = useMemo(() => {
    const protectedIds = new Set(
      (steamCmdStatus?.criticalJobs ?? [])
        .filter((job) => job.safeApiUpdate && (job.status === "pending" || job.status === "running"))
        .map((job) => job.serverId),
    );
    if (protectedIds.size === 0) return rawStatuses;
    return new Map(
      Array.from(rawStatuses, ([id, status]) => [
        id,
        protectedIds.has(id) ? { ...status, safeApiUpdateActive: true } : status,
      ]),
    );
  }, [rawStatuses, steamCmdStatus?.criticalJobs]);
  const {
    rconHistoryByServer,
    playerListsByServer,
    sendRconCommand,
    clearRconHistory,
    onRconTabFocusChanged,
    onRefreshPlayers,
    onKickPlayer,
    onBanPlayer,
  } = useAppRcon({ refresh, statuses });
  const { processMetricsByServer } = useAppProcessMetrics();
  const { onWorkspaceStatusPanelVisibleChange } = useProcessMetricsSamplingInterest({
    route,
    overlay,
  });
  const hostedResourcesHealth = useHostedResourcesHealth();
  const [importInstallOpen, setImportInstallOpen] = useState(false);
  /** Remount Import wizard on each open so step/probe state resets without adjust-on-prop effects. */
  const [importWizardKey, setImportWizardKey] = useState(0);
  /** Lives here so Overview search survives sidebar unmounts; cleared after create/clone/import. */
  const [overviewSearch, setOverviewSearch] = useState("");
  const [deleteServerId, setDeleteServerId] = useState<string | null>(null);
  /** Dirty-leave guard registered by the active workspace or form overlay. */
  const overlayLeaveGuardRef = useRef<((action: () => void) => void) | null>(null);
  const runWithOverlayLeaveGuard = useCallback((action: () => void) => {
    const guard = overlayLeaveGuardRef.current;
    if (guard !== null) {
      guard(action);
      return;
    }
    action();
  }, []);
  const [copyConfig, setCopyConfig] = useState<CopyConfigSession | null>(null);
  const [openNativeTerminalOnStart, setOpenNativeTerminalOnStart] = useState(initialOpenNativeConsole);
  const [uiDensity, setUiDensity] = useState<UiDensity>(initialUiDensity);
  const [appearance, setAppearance] = useState<AppearanceSettings>(initialAppearance);
  /**
   * Theme and layout are one stored row, so every change writes the whole object.
   * The ref is what makes two rapid changes compose: reading the captured state
   * would let the second write drop the first one.
   */
  const appearanceRef = useRef(initialAppearance);
  const [defaultBaseFolder, setDefaultBaseFolder] = useState<string | null>(readDefaultBaseFolderPref);
  const [appUpdateStatus, setAppUpdateStatus] = useState<AppUpdateStatus | null>(null);
  const [focusYarkUpdates, setFocusYarkUpdates] = useState(false);
  const [focusSteamCmd, setFocusSteamCmd] = useState(false);
  const [settingsLandOnGeneralToken, setSettingsLandOnGeneralToken] = useState(0);
  const landSettingsOnGeneral = useCallback(() => {
    writeSettingsCategoryPref("general");
    setSettingsLandOnGeneralToken((token) => token + 1);
  }, []);
  const desktopShell = useDesktopShellPreferences();
  const {
    changelogOpen,
    setChangelogOpen,
    changelogInitialTab,
    markChangelogSeen,
    onWhatsNewClick,
    setupWizardMode,
    setupWizardBusy,
    pendingSetupCluster,
    closeSetupWizard,
    finishSetupWizard,
    consumePendingSetupCluster,
    onRunSetupAgain,
  } = useAppOnboarding({ overviewLoading, serverCount: servers.length });

  useEffect(() => {
    writeDefaultBaseFolderPref(defaultBaseFolder);
  }, [defaultBaseFolder]);

  const handleOpenNativeConsoleChange = useCallback(async (enabled: boolean) => {
    const saved = await writeOpenNativeConsolePref(enabled);
    if (!saved) {
      notifications.show({
        color: "red",
        title: "Could not save console preference",
        message: "Your selection was not stored. Try again.",
      });
      return;
    }
    setOpenNativeTerminalOnStart(enabled);
  }, []);

  const handleUiDensityChange = useCallback(async (density: UiDensity) => {
    const saved = await writeUiDensityPref(density);
    if (!saved) {
      notifications.show({
        color: "red",
        title: "Could not save display size",
        message: "Your selection was not stored. Try again.",
      });
      return;
    }
    setUiDensity(density);
  }, []);

  /** Theme and layout are one stored row, so every change writes the whole object. */
  const persistAppearance = useCallback(async (patch: Partial<AppearanceSettings>, failureTitle: string) => {
    // The ref is updated before the write so a second change made while this one
    // is in flight composes with it instead of clobbering it.
    const previous = appearanceRef.current;
    const next = { ...previous, ...patch };
    appearanceRef.current = next;

    const saved = await writeAppearancePref(next);
    if (!saved) {
      if (appearanceRef.current === next) {
        appearanceRef.current = previous;
      }
      notifications.show({
        color: "red",
        title: failureTitle,
        message: "Your selection was not stored. Try again.",
      });
      return;
    }
    setAppearance(next);
  }, []);

  const handleFamilyChange = useCallback(
    (themeFamily: ThemeFamilyId) => void persistAppearance({ themeFamily }, "Could not save theme"),
    [persistAppearance],
  );

  const handleSchemeChange = useCallback(
    (scheme: ThemeScheme) => void persistAppearance({ scheme }, "Could not save theme"),
    [persistAppearance],
  );

  const handleWorkspacePanelsChange = useCallback(
    (panels: WorkspacePanelsId) => void persistAppearance({ panels }, "Could not save server panel settings"),
    [persistAppearance],
  );

  const handleBackgroundImageChange = useCallback(
    (backgroundImage: boolean) => void persistAppearance({ backgroundImage }, "Could not save theme"),
    [persistAppearance],
  );

  const extraClusterOptions = useMemo(
    () => (pendingSetupCluster === null ? undefined : [toSyntheticClusterOption(pendingSetupCluster)]),
    [pendingSetupCluster],
  );

  const stopBusyOverlay = useMemo(() => {
    const active = [...stopProgressByServerId.values()].filter(
      (progress) => progress.active && progress.reason === "quit",
    );
    if (active.length === 0) {
      return null;
    }
    if (active.length === 1) {
      const progress = active[0]!;
      const name = servers.find((server) => server.id === progress.serverId)?.name ?? "Server";
      return {
        title: "Stopping server",
        message: `${name}: ${progress.label.trim() || "Stopping…"}`,
        percent: progress.percent,
      };
    }
    const percentValues = active.map((progress) => progress.percent).filter((value): value is number => value != null);
    const percent =
      percentValues.length > 0
        ? Math.round(percentValues.reduce((sum, value) => sum + value, 0) / percentValues.length)
        : null;
    return {
      title: "Stopping servers",
      message: `Save and backup in progress for ${active.length} servers…`,
      percent,
    };
  }, [servers, stopProgressByServerId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await window.api.getAppUpdateStatus();
      if (cancelled || !result.ok) return;
      setAppUpdateStatus(result.data);
    })();
    const unsubscribe = window.api.onAppUpdate((status) => {
      setAppUpdateStatus(status);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const yarkUpdateAvailableVersion =
    appUpdateStatus !== null &&
    (appUpdateStatus.phase === "available" ||
      appUpdateStatus.phase === "downloading" ||
      appUpdateStatus.phase === "ready") &&
    appUpdateStatus.availableVersion !== null &&
    appUpdateStatus.availableVersion.length > 0
      ? appUpdateStatus.availableVersion
      : null;

  const openYarkUpdateSettings = useCallback(() => {
    runWithOverlayLeaveGuard(() => {
      setOverlay(null);
      setRoute("settings");
      setFocusYarkUpdates(true);
    });
  }, [runWithOverlayLeaveGuard]);

  const openSteamCmdSettings = useCallback(() => {
    runWithOverlayLeaveGuard(() => {
      setOverlay(null);
      setRoute("settings");
      setFocusSteamCmd(true);
    });
  }, [runWithOverlayLeaveGuard]);

  const { runAction, runPauseSteamCmd, startSteamFilesJob, pickSteamCmdPath, openSteamCmdCache, clearSteamCmdCache } =
    useAppSteamCmdActions({
      servers,
      steamCmdStatus,
      steamCmdBusy,
      refresh,
      setOverlay,
      setRoute,
    });
  const {
    startBusyByServerId,
    startServer,
    restartServer,
    restartServerWithWarning,
    cancelRestartWarning,
    openServerMaintenance,
    confirmKillServer,
    openServerLogs,
    openServerBackups,
    setServerEnabled,
  } = useAppServerLifecycle({
    servers,
    openNativeTerminalOnStart,
    refresh,
    runAction,
    setOverlay,
    setRoute,
    openYarkUpdateSettings,
  });

  /** Quiet check (~60s) and Settings Check now only accented the sidebar before — toast once. */
  const yarkUpdateToastKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (appUpdateStatus === null) return;
    const key = yarkUpdateToastDedupeKey(appUpdateStatus);
    const copy = yarkUpdateToastCopy(appUpdateStatus);
    if (key === null || copy === null) return;
    if (yarkUpdateToastKeyRef.current === key) return;
    yarkUpdateToastKeyRef.current = key;
    showOperatorToast({
      id: "yark-update-operator",
      title: copy.title,
      message: copy.message,
      color: "attention",
      autoClose: 12_000,
      onClick: openYarkUpdateSettings,
    });
  }, [appUpdateStatus, openYarkUpdateSettings]);

  const downloadRows = useMemo(
    () =>
      steamCmdStatus !== null
        ? buildDownloadRows(steamCmdStatus, {
            activeServer:
              steamCmdStatus.serverId !== null
                ? (servers.find((server) => server.id === steamCmdStatus.serverId) ?? null)
                : null,
            serversById: new Map(servers.map((server) => [server.id, server] as const)),
          })
        : [],
    [servers, steamCmdStatus],
  );
  const downloadTeaser = useMemo(
    () =>
      steamCmdStatus !== null
        ? buildDownloadsTeaser(steamCmdStatus, downloadRows)
        : {
            visible: false,
            title: "",
            detail: "",
            percent: null,
            attention: false,
            canCancel: false,
            canResume: false,
            canPause: false,
            canRetry: false,
            usesLiveCancel: false,
            selectedJobId: null,
          },
    [downloadRows, steamCmdStatus],
  );
  const downloadCount = downloadsBadgeCount(downloadRows);
  const filesQueueByServerId = useMemo(() => filesQueueStateByServerId(steamCmdStatus?.criticalJobs), [steamCmdStatus]);
  const steamCmdPausedByServerId = useMemo(
    () => steamCmdCardJobsByKind(filesQueueByServerId, "paused"),
    [filesQueueByServerId],
  );
  const steamCmdQueuedByServerId = useMemo(
    () => steamCmdCardJobsByKind(filesQueueByServerId, "queued"),
    [filesQueueByServerId],
  );
  const showDownloadsTeaserFooter = route !== "downloads" && shouldShowDownloadsChrome(steamCmdStatus);

  const confirmDeleteServer = useCallback((id: string) => {
    setDeleteServerId(id);
  }, []);

  const navigate = useCallback(
    (next: Route) => {
      runWithOverlayLeaveGuard(() => {
        setOverlay(null);
        setRoute(next);
        // Only after leave-guard confirms — cancelled jumps must not hit Recent.
        pushSpotlightRecent({ kind: "nav", route: next });
      });
    },
    [runWithOverlayLeaveGuard],
  );

  const downloadsWorkspaceFooter = useMemo(() => {
    if (!showDownloadsTeaserFooter) {
      return null;
    }
    return <DownloadsTeaserFooter model={downloadTeaser} onOpenDownloads={() => navigate("downloads")} />;
  }, [downloadTeaser, navigate, showDownloadsTeaserFooter]);

  const openServerFromSpotlight = useCallback(
    (serverId: string) => {
      runWithOverlayLeaveGuard(() => {
        setRoute("overview");
        setOverlay({ kind: "workspace", serverId, initialTab: "server" });
      });
    },
    [runWithOverlayLeaveGuard],
  );

  // Feed Spotlight "Recent" from normal workspace opens (not only palette picks).
  const workspaceServerId = overlay?.kind === "workspace" ? overlay.serverId : null;
  useEffect(() => {
    if (workspaceServerId === null) {
      return;
    }
    pushSpotlightRecent({ kind: "server", serverId: workspaceServerId });
  }, [workspaceServerId]);

  const registerOverlayLeaveGuard = useCallback((guard: ((action: () => void) => void) | null) => {
    overlayLeaveGuardRef.current = guard;
  }, []);

  return (
    <AppProviders
      density={uiDensity}
      themeSelection={{ family: appearance.themeFamily, scheme: appearance.scheme }}
      sceneBackground={appearance.backgroundImage}
      workspacePanels={appearance.panels}
    >
      <AppSpotlight
        servers={servers}
        currentRoute={route}
        onNavigate={navigate}
        onOpenServer={openServerFromSpotlight}
      />
      <AppChangelogModal
        opened={changelogOpen}
        onClose={() => setChangelogOpen(false)}
        onDismiss={markChangelogSeen}
        appVersion={APP_VERSION}
        initialTab={changelogInitialTab}
      />
      <SetupWizard
        opened={setupWizardMode !== null}
        mode={setupWizardMode ?? "first-run"}
        servers={servers}
        steamCmdStatus={steamCmdStatus}
        steamCmdBusy={steamCmdBusy}
        defaultBaseFolder={defaultBaseFolder}
        uiDensity={uiDensity}
        themeFamily={appearance.themeFamily}
        scheme={appearance.scheme}
        openNativeTerminalOnStart={openNativeTerminalOnStart}
        desktopShell={desktopShell}
        busy={setupWizardBusy}
        onPickSteamCmdPath={() => void pickSteamCmdPath()}
        onInstallSteamCmd={() => void runAction(() => window.api.installSteamCmd())}
        onDefaultBaseFolderChange={setDefaultBaseFolder}
        onUiDensityChange={(density) => void handleUiDensityChange(density)}
        onThemeFamilyChange={handleFamilyChange}
        onSchemeChange={handleSchemeChange}
        onOpenNativeTerminalOnStartChange={(enabled) => void handleOpenNativeConsoleChange(enabled)}
        onSkip={async () => {
          await finishSetupWizard("skipped", null);
          landSettingsOnGeneral();
        }}
        onDismiss={() => {
          closeSetupWizard();
          landSettingsOnGeneral();
        }}
        onPathsShellDone={() => {
          closeSetupWizard();
          landSettingsOnGeneral();
        }}
        onCreateServer={async (cluster) => {
          if (!(await finishSetupWizard("completed", cluster))) {
            return;
          }
          landSettingsOnGeneral();
          setOverlay({ kind: "create" });
        }}
        onImport={async (cluster) => {
          if (!(await finishSetupWizard("completed", cluster))) {
            return;
          }
          landSettingsOnGeneral();
          setImportWizardKey((key) => key + 1);
          setImportInstallOpen(true);
        }}
        onExplore={async (cluster) => {
          await finishSetupWizard("completed", cluster);
          landSettingsOnGeneral();
        }}
      />
      <AppMainRouter
        navigation={{
          overlay,
          setOverlay,
          route,
          navigate,
          registerOverlayLeaveGuard,
          runWithOverlayLeaveGuard,
          consumePendingSetupCluster,
          onWorkspaceStatusPanelVisibleChange,
        }}
        fleet={{
          servers,
          statuses,
          installationInfo,
          processMetricsByServer,
          events,
          reports,
          refresh,
        }}
        lifecycle={{
          stopProgressByServerId,
          startBusyByServerId,
          actions: {
            startServer: (id) => void startServer(id),
            restartServer: (id) => void restartServer(id),
            restartServerWithWarning: (id) => void restartServerWithWarning(id),
            cancelRestartWarning: (id) => void cancelRestartWarning(id),
            openServerMaintenance,
            confirmKillServer,
            setServerEnabled,
            openServerLogs,
            openServerBackups,
            confirmDeleteServer,
            runAction,
            setCopyConfig,
          },
        }}
        rcon={{
          rconHistoryByServer,
          playerListsByServer,
          sendRconCommand,
          clearRconHistory,
          onRconTabFocusChanged,
          onRefreshPlayers,
          onKickPlayer,
          onBanPlayer,
        }}
        steamCmd={{
          steamCmdStatus,
          steamCmdConsole,
          steamCmdBusy,
          officialSteamBuild,
          filesQueueByServerId,
          steamCmdPausedByServerId,
          steamCmdQueuedByServerId,
          startSteamFilesJob,
          runPauseSteamCmd,
          openSteamCmdSettings,
          pickSteamCmdPath: () => void pickSteamCmdPath(),
          openSteamCmdCache,
          clearSteamCmdCache,
        }}
        overview={{
          overviewLoading,
          setImportWizardKey,
          setImportInstallOpen,
          installScan,
          runInstallHealthScan,
          search: overviewSearch,
          setSearch: setOverviewSearch,
        }}
        settings={{
          focusYarkUpdates,
          setFocusYarkUpdates,
          focusSteamCmd,
          setFocusSteamCmd,
          openNativeTerminalOnStart,
          handleOpenNativeConsoleChange,
          uiDensity,
          handleUiDensityChange,
          family: appearance.themeFamily,
          handleFamilyChange,
          scheme: appearance.scheme,
          handleSchemeChange,
          workspacePanels: appearance.panels,
          handleWorkspacePanelsChange,
          backgroundImage: appearance.backgroundImage,
          handleBackgroundImageChange,
          defaultBaseFolder,
          setDefaultBaseFolder,
          extraClusterOptions,
          desktopShell,
          onRunSetupAgain,
          landOnGeneralToken: settingsLandOnGeneralToken,
        }}
        chrome={{
          officialVersion,
          officialNetworkStatus,
          yarkUpdateAvailableVersion,
          onWhatsNewClick,
          onYarkUpdateClick: openYarkUpdateSettings,
          stopBusyOverlay,
          downloadCount,
          downloadsWorkspaceFooter,
          hostedResourcesHealth: hostedResourcesHealth.state,
          hostedResourceReferencesByServerId: hostedResourcesHealth.referencesByServerId,
        }}
      />
      <CloneServerDialog
        opened={overlay?.kind === "clone"}
        sourceServer={overlay?.kind === "clone" ? (servers.find((s) => s.id === overlay.sourceServerId) ?? null) : null}
        fleetServers={servers}
        sourceBusy={overlay?.kind === "clone" ? statuses.get(overlay.sourceServerId)?.processLive === true : false}
        sourceHealth={overlay?.kind === "clone" ? (installationInfo.get(overlay.sourceServerId)?.health ?? null) : null}
        onClose={() => setOverlay(null)}
        onClone={async (params) => {
          const ok = await runAction(() =>
            window.api.cloneServerWithParams(overlay?.kind === "clone" ? overlay.sourceServerId : "", params),
          );
          if (ok) setOverviewSearch("");
          return ok;
        }}
      />
      <DeleteServerModal
        key={deleteServerId ?? "closed"}
        opened={deleteServerId !== null}
        serverId={deleteServerId ?? ""}
        serverName={
          deleteServerId !== null ? (servers.find((s) => s.id === deleteServerId)?.name ?? deleteServerId) : ""
        }
        installDir={
          deleteServerId !== null ? (servers.find((s) => s.id === deleteServerId)?.installDir ?? "(unknown path)") : ""
        }
        installHealth={deleteServerId !== null ? (installationInfo.get(deleteServerId)?.health ?? null) : null}
        onClose={() => setDeleteServerId(null)}
        onConfirm={async (options) => {
          if (deleteServerId === null) return { ok: false };
          const targetId = deleteServerId;
          const result = await window.api.deleteServer(targetId, options);
          if (!result.ok) {
            const message = result.error ?? "Unknown error";
            const emptyWipeStale = message === EMPTY_WIPE_STALE_MESSAGE;
            if (!emptyWipeStale) {
              showOperatorError(message);
            }
            await refresh({ includeInstallation: true });
            return { ok: false, emptyWipeStale };
          }
          await refresh({ includeInstallation: true });
          return { ok: true };
        }}
      />
      {copyConfig !== null && (
        <CopyConfigurationWizard
          opened
          initialSourceId={copyConfig.sourceServerId}
          initialTargetId={copyConfig.targetServerId ?? null}
          servers={servers}
          statuses={statuses}
          onClose={() => setCopyConfig(null)}
          onCompleted={(targetIds) => {
            void refresh();
            setCopyConfig(null);
            if (targetIds.length === 1) {
              setOverlay({
                kind: "workspace",
                serverId: targetIds[0]!,
              });
            }
          }}
        />
      )}
      <ImportInstallWizard
        key={importWizardKey}
        opened={importInstallOpen}
        servers={servers}
        extraClusterOptions={extraClusterOptions}
        onClose={() => setImportInstallOpen(false)}
        onOpenClusters={() => {
          setImportInstallOpen(false);
          setOverlay(null);
          navigate("clusters");
        }}
        onImported={(profile) => {
          consumePendingSetupCluster();
          setImportInstallOpen(false);
          setOverviewSearch("");
          // Skip first-steps onboarding — imported installs already have INI/world (#254).
          setOverlay({
            kind: "workspace",
            serverId: profile.id,
          });
          void refresh();
        }}
      />
    </AppProviders>
  );
}
