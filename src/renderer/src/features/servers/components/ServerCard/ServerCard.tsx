import { memo, type KeyboardEvent, type MouseEvent, type ReactElement } from "react";
import { Card, Stack } from "@mantine/core";
import { useUiDensity } from "@app/AppProviders";
import type { ProcessMetricsUpdatedPush } from "@shared/ipc";
import type { ServerInstallationInfo, ServerProfile, ServerRuntimeInfo } from "@shared/types";
import type { PlayerListState } from "@features/server-workspace/components/RconPanel/PlayerListSection";
import { useRowContextMenu } from "@ui/RowActionMenu/useRowContextMenu";
import { ServerCardActions } from "./ServerCardActions";
import { ServerCardIdentity } from "./ServerCardIdentity";
import { ServerCardMetaGrid } from "./ServerCardMetaGrid";
import { ServerCardProgress } from "./ServerCardProgress";
import { ServerCardRuntimeNotice } from "./ServerCardRuntimeNotice";
import { ServerCardStatusBadges } from "./ServerCardStatusBadges";
import { buildServerCardMenuActions } from "./serverCardMenuActions";
import { bindServerCardHandlers, type ServerCardCallbackProps, type ServerCardHandlers } from "./serverCardHandlers";
import { deriveServerCardView, type SteamCmdOperation } from "./serverCardModel";
import { SERVER_CARD_ATTR } from "./serverCardTestIds";
import classes from "./ServerCard.module.css";

type ServerCardSharedProps = {
  server: ServerProfile;
  runtime: ServerRuntimeInfo | null;
  installation: ServerInstallationInfo | null;
  officialSteamBuild: string | null;
  /** Wildcard informational ARK Version (UI only; not used for update decisions). */
  officialVersion?: string | null;
  steamCmdBusy?: boolean;
  steamCmdPaused?: boolean;
  steamCmdQueued?: boolean;
  steamCmdQueueLabel?: string | null;
  steamCmdProgressPercent?: number | null;
  steamCmdProgressLabel?: string | null;
  steamCmdProgressBytesDownloaded?: number | null;
  steamCmdProgressBytesTotal?: number | null;
  steamCmdOperation?: SteamCmdOperation;
  stopBusy?: boolean;
  startBusy?: boolean;
  stopProgressPercent?: number | null;
  stopProgressLabel?: string | null;
  checkingUpdates?: boolean;
  /** When set, Overview shows online survivor count from the ListPlayers cache (#301). */
  playerList?: PlayerListState | null;
  /** When set, Overview shows dedicated-process RAM / CPU (#302). */
  processMetrics?: ProcessMetricsUpdatedPush | null;
  /** Overview presentation only: split the process readouts and include uptime. */
  overview?: boolean;
};

/** Overview: stable `handlers` bag. Tests/other callers: explicit zero-arg callbacks. */
export type ServerCardProps =
  (ServerCardSharedProps & { handlers: ServerCardHandlers }) | (ServerCardSharedProps & ServerCardCallbackProps);

function ServerCardComponent(props: ServerCardProps): ReactElement {
  const {
    server,
    runtime,
    installation,
    steamCmdBusy = false,
    steamCmdPaused = false,
    steamCmdQueued = false,
    steamCmdQueueLabel = null,
    steamCmdProgressPercent = null,
    steamCmdProgressLabel = null,
    steamCmdProgressBytesDownloaded = null,
    steamCmdProgressBytesTotal = null,
    steamCmdOperation = null,
    stopBusy = false,
    startBusy = false,
    stopProgressPercent = null,
    stopProgressLabel = null,
    checkingUpdates = false,
    playerList,
    processMetrics,
  } = props;
  const {
    onStart,
    onStop,
    onKill,
    onRestart,
    onRestartWithWarning,
    onCancelRestartWarning,
    onConfigureRestartWarnings,
    onOpenWorkspace,
    onOpenLogs,
    onReviewError,
    onOpenFolder,
    onInstallFiles,
    onUpdateNow,
    onVerifyFiles,
    onCheckUpdates,
    onClone,
    onCopyConfiguration,
    onDelete,
    onOpenDownloads,
    onToggleEnabled,
  } = "handlers" in props ? bindServerCardHandlers(props.handlers, server) : props;
  const density = useUiDensity();
  const compact = density === "compact";
  const status = runtime?.status ?? "stopped";
  const view = deriveServerCardView({
    status,
    lastError: runtime?.lastError ?? null,
    installation,
    officialSteamBuild: props.officialSteamBuild,
    officialVersion: props.officialVersion,
    steamCmdBusy,
    steamCmdPaused,
    steamCmdQueued,
    stopBusy,
    startBusy,
    steamCmdOperation,
    steamCmdProgressLabel:
      (steamCmdQueued || steamCmdPaused) && !steamCmdBusy
        ? (steamCmdQueueLabel ?? steamCmdProgressLabel)
        : steamCmdProgressLabel,
    steamCmdProgressBytesDownloaded,
    steamCmdProgressBytesTotal,
    stopProgressLabel,
    serverEnabled: server.enabled,
  });
  const showProgress = stopBusy || steamCmdBusy || steamCmdPaused || steamCmdQueued;
  const progressPercent = stopBusy
    ? stopProgressPercent
    : steamCmdQueued && !steamCmdBusy
      ? null
      : steamCmdProgressPercent;
  const showProgressBar = stopBusy || steamCmdBusy;
  const badgeBusy = stopBusy || steamCmdBusy || steamCmdPaused || steamCmdQueued;
  const filesJobBadge = !stopBusy && (steamCmdBusy || steamCmdPaused || steamCmdQueued);
  const filesJobProgressCta = filesJobBadge && onOpenDownloads !== undefined;
  const workspaceOpenLabel =
    steamCmdQueued && !steamCmdBusy
      ? `Open ${server.name} (job queued in Downloads)`
      : badgeBusy
        ? `Open ${server.name} (operation in progress)`
        : `Open settings for ${server.name}`;

  const runRuntimeAction = (): void => {
    switch (view.runtimeAction.kind) {
      case "enable":
        onToggleEnabled?.();
        break;
      case "start":
        onStart();
        break;
      case "stop":
        onStop();
        break;
      case "starting":
      case "stopping":
        break;
    }
  };

  const menuDisabled = steamCmdBusy || steamCmdPaused || stopBusy;
  const menuEntries = buildServerCardMenuActions({
    status,
    isActive: view.isActive,
    isInstallationReady: view.isInstallationReady,
    canOfferInstall: view.canOfferInstall,
    updateAvailable: view.updateAvailable,
    steamCmdBusy: steamCmdBusy || steamCmdPaused,
    filesLocked: steamCmdBusy || steamCmdPaused || steamCmdQueued,
    checkingUpdates,
    updateAction: view.updateAction,
    serverEnabled: server.enabled,
    manualRestartWarningsEnabled: runtime?.maintenance?.manualRestartWarningsEnabled ?? false,
    onRestartWithWarning,
    onConfigureRestartWarnings,
    onOpenWorkspace,
    onStop,
    onRestart,
    onOpenFolder,
    onOpenLogs,
    onCheckUpdates,
    onUpdateNow,
    onVerifyFiles,
    onInstallFiles,
    onClone,
    onCopyConfiguration,
    onKill,
    onDelete,
    onToggleEnabled,
  });
  const {
    onContextMenu,
    onKeyDown: onContextKeyDown,
    menuTriggerProps,
  } = useRowContextMenu(menuEntries, { disabled: menuDisabled });

  const onCardKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    onContextKeyDown(event);
    if (event.defaultPrevented) return;
    if (event.key !== "Enter") return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest("[data-row-actions]")) return;
    if (event.currentTarget !== target) return;
    event.preventDefault();
    onOpenWorkspace();
  };

  /**
   * The whole card is the open target, so the padding, the status row and the
   * progress / crash-recovery rows are no longer dead zones. Inner controls keep
   * their own click; the identity button stays the keyboard path, which is why
   * this is a container handler and not a `role="button"` wrapper.
   */
  const onCardClick = (event: MouseEvent<HTMLDivElement>): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest("button, a, input, select, textarea, details, [role='menuitem'], [data-row-actions]")) return;
    onOpenWorkspace();
  };

  const identity = (
    <ServerCardIdentity
      server={server}
      compact={compact}
      overview={props.overview}
      openLabel={workspaceOpenLabel}
      onOpenWorkspace={onOpenWorkspace}
    />
  );
  const statusBadges = (
    <ServerCardStatusBadges
      status={status}
      startBusy={startBusy}
      stopBusy={stopBusy}
      serverEnabled={server.enabled}
      compact={compact}
      asaApiLoading={
        runtime?.asaApiLoading === true ||
        (startBusy && server.useAsaApi === true && (status === "stopped" || status === "error"))
      }
    />
  );
  const metadata = (
    <ServerCardMetaGrid
      server={server}
      status={status}
      localVersion={view.localVersion}
      versionMetaTone={view.versionMetaTone}
      versionRefreshHint={view.versionRefreshHint}
      playerList={playerList}
      processMetrics={processMetrics}
      overview={props.overview}
      startedAt={runtime?.startedAt ?? null}
    />
  );
  const actions = (
    <ServerCardActions
      overview={props.overview}
      status={status}
      isActive={view.isActive}
      isInstallationReady={view.isInstallationReady}
      canOfferInstall={view.canOfferInstall}
      updateAvailable={view.updateAvailable}
      steamCmdBusy={steamCmdBusy || steamCmdPaused}
      filesLocked={steamCmdBusy || steamCmdPaused || steamCmdQueued}
      verifyFilesLocked={view.verifyFilesLocked}
      installFilesLocked={view.installFilesLocked}
      stopBusy={stopBusy}
      startBusy={startBusy}
      checkingUpdates={checkingUpdates}
      runtimeAction={view.runtimeAction}
      restartAction={view.restartAction}
      updateAction={view.updateAction}
      maintenance={runtime?.maintenance ?? null}
      onRuntimeAction={runRuntimeAction}
      onOpenWorkspace={onOpenWorkspace}
      onStop={onStop}
      onRestart={onRestart}
      onRestartWithWarning={onRestartWithWarning}
      onCancelRestartWarning={onCancelRestartWarning}
      onConfigureRestartWarnings={onConfigureRestartWarnings}
      onOpenFolder={onOpenFolder}
      onOpenLogs={onOpenLogs}
      onCheckUpdates={onCheckUpdates}
      onUpdateNow={onUpdateNow}
      onVerifyFiles={onVerifyFiles}
      onInstallFiles={onInstallFiles}
      onClone={onClone}
      onCopyConfiguration={onCopyConfiguration}
      onKill={onKill}
      onDelete={onDelete}
      serverEnabled={server.enabled}
      onToggleEnabled={onToggleEnabled}
    />
  );

  return (
    <Card
      withBorder
      className={classes.card}
      padding={props.overview ? 0 : compact ? "sm" : "md"}
      radius={0}
      data-command-card={props.overview || undefined}
      data-tone={view.rowTone}
      data-disabled={!server.enabled}
      data-queued={steamCmdQueued || undefined}
      data-ui-density={density}
      {...{ [SERVER_CARD_ATTR]: true }}
      data-server-name={server.name}
      onContextMenu={onContextMenu}
      onClick={onCardClick}
      onKeyDown={onCardKeyDown}
      {...menuTriggerProps}
      aria-label={`Server ${server.name}`}
    >
      <Stack
        gap={props.overview ? 0 : compact ? "xs" : "sm"}
        className={props.overview ? classes.commandBody : undefined}
      >
        {props.overview ? (
          <>
            <div className={classes.commandHeader}>
              {identity}
              {statusBadges}
            </div>
            {metadata}
            {actions}
          </>
        ) : (
          <div className={classes.mainRow}>
            <div className={classes.cardHit}>
              <div className={classes.identityRow}>
                {identity}
                {statusBadges}
              </div>
              {metadata}
            </div>
            {actions}
          </div>
        )}

        {showProgress && (
          <ServerCardProgress
            shortProgressLabel={view.progress.shortProgressLabel}
            byteProgressLabel={view.progress.byteProgressLabel}
            byteProgressNoun={view.progress.byteProgressNoun}
            steamCmdProgressPercent={progressPercent}
            showProgressBar={showProgressBar}
            onOpenDownloads={
              filesJobProgressCta
                ? () => {
                    onOpenDownloads?.();
                  }
                : undefined
            }
          />
        )}

        <ServerCardRuntimeNotice runtime={runtime} onReviewError={onReviewError} />
      </Stack>
    </Card>
  );
}

export const ServerCard = memo(ServerCardComponent);
