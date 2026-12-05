import { useNewGenVisualPreferences } from "@app/NewGenVisualPreferences";
import { newGenLabel } from "@app/newGenLabels";
import { Tabs } from "@mantine/core";
import { importChoiceIdentity } from "@shared/ini/ini-import-adopt";
import type { ServerInstallationInfo, ServerProfile, ServerRuntimeInfo } from "@shared/types";
import { lazy, Suspense, useEffect, useState, type ReactElement, type ReactNode } from "react";
import { ServerBackupPanel } from "@features/backups/ServerBackupPanel";
import type { ServerLogsFocus } from "@features/logs/ServerLogsPanel";
import { RconPanel } from "../RconPanel/RconPanel";
import { ServerForm } from "@features/servers/components/ServerForm/ServerForm";
import { MoveInstallDialog } from "@features/servers/components/MoveInstallDialog/MoveInstallDialog";
import type { RconHistoryEntry, WorkspaceTab } from "../../serverWorkspaceTypes";
import { ConfigurationEditor } from "../ConfigurationEditor/ConfigurationEditor";
import { ImportCompatibilityReport } from "../ImportCompatibilityReport/ImportCompatibilityReport";
import type { PlayerListState } from "../RconPanel/PlayerListSection";
import { WorkspaceTabList } from "../WorkspaceTabList/WorkspaceTabList";
import { WorkspacePanelErrorBoundary } from "@ui/WorkspacePanelErrorBoundary/WorkspacePanelErrorBoundary";
import classes from "../../ServerWorkspacePage.module.css";

const MaintenancePanel = lazy(async () => {
  const module = await import("@features/maintenance/MaintenancePanel");
  return { default: module.MaintenancePanel };
});
const ServerLogsPanel = lazy(async () => {
  const module = await import("@features/logs/ServerLogsPanel");
  return { default: module.ServerLogsPanel };
});
const ServerModsPanel = lazy(async () => {
  const module = await import("../ServerModsPanel/ServerModsPanel");
  return { default: module.ServerModsPanel };
});
const ServerLaunchPanel = lazy(async () => {
  const module = await import("../ServerLaunchPanel/ServerLaunchPanel");
  return { default: module.ServerLaunchPanel };
});
const ServerAsaApiPanel = lazy(async () => {
  const module = await import("../ServerAsaApiPanel/ServerAsaApiPanel");
  return { default: module.ServerAsaApiPanel };
});

function WorkspacePanelLoading(): ReactElement {
  const { language } = useNewGenVisualPreferences();
  return <div className={classes.panelLoading}>{newGenLabel("Loading workspace panel…", language)}</div>;
}

interface Props {
  value: WorkspaceTab;
  overview?: ReactNode;
  initialRconFocus?: "admins";
  server: ServerProfile;
  /** Fleet profiles — port-conflict preview on edit and Move dest nesting (#294). */
  servers: ServerProfile[];
  runtime: ServerRuntimeInfo | null;
  installation: ServerInstallationInfo | null;
  rconHistory: RconHistoryEntry[];
  playerList: PlayerListState;
  opsLocked: boolean;
  filesJobActive: boolean;
  stopJobActive: boolean;
  filesLockReason: string;
  stopLockReason: string;
  startBusy?: boolean;
  iniDirty: boolean;
  /** Embedded Server form has unsaved edits. The INI choice waits until those are saved or canceled. */
  profileDirty?: boolean;
  iniEditorVersion: number;
  logsFocus?: ServerLogsFocus | null;
  onChange: (tab: WorkspaceTab) => void;
  onBack: () => void;
  onOpenAssistant: () => void;
  onIniDirtyChange: (dirty: boolean) => void;
  /** Embedded ServerForm leave guard — composed on the workspace page, not App. */
  onRegisterProfileLeaveGuard?: (guard: ((action: () => void) => void) | null) => void;
  onProfileDirtyChange?: (dirty: boolean) => void;
  onRegisterProfileSave?: (save: (() => Promise<boolean>) | null) => void;
  onRegisterIniSave?: (save: (() => Promise<boolean>) | null) => void;
  onLogsFocusConsumed?: () => void;
  /** Clear the overlay's `initialRconFocus` once it has been applied. */
  onRconFocusConsumed?: () => void;
  onSendRcon: (serverId: string, command: string) => Promise<import("../../serverWorkspaceTypes").SendRconResult>;
  onClearRconHistory: (serverId: string) => void;
  onRconTabFocusChanged: (serverId: string, isFocused: boolean) => Promise<void>;
  onRefreshPlayers: (serverId: string) => Promise<void>;
  onKickPlayer: (serverId: string, playerKey: string) => Promise<boolean>;
  onBanPlayer: (serverId: string, playerKey: string) => Promise<boolean>;
  onServerUpdated: () => void;
}

export function WorkspaceTabs(props: Props): ReactElement {
  const { initialRconFocus, onRconFocusConsumed } = props;
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [settledChoice, setSettledChoice] = useState<string | null>(null);
  const choiceIdentity = importChoiceIdentity(props.server.id, props.server);
  /** Snapshot at open so refresh remounts do not rewrite the dialog mid-move. */
  const [moveServer, setMoveServer] = useState<ServerProfile | null>(null);
  const [rconPlayersFocus, setRconPlayersFocus] = useState<"survivors" | "admins" | null>(initialRconFocus ?? null);

  useEffect(() => {
    // Only ever apply a focus, never clear one: consuming it flips the prop to undefined,
    // and clearing here would undo the focus the operator just asked for.
    if (initialRconFocus === undefined || initialRconFocus === null) return;
    setRconPlayersFocus(initialRconFocus);
    onRconFocusConsumed?.();
  }, [initialRconFocus, onRconFocusConsumed]);

  useEffect(() => {
    setSettledChoice(null);
  }, [props.server.id]);

  return (
    <>
      <Tabs
        variant="default"
        radius="sm"
        value={props.value}
        onChange={(value) => {
          if (value !== null) props.onChange(value as WorkspaceTab);
        }}
        className={classes.tabs}
      >
        <WorkspaceTabList />

        <div className={classes.tabPanel}>
          <WorkspacePanelErrorBoundary resetKey={`${props.value}:${props.server.id}:${props.server.installDir}`}>
            <Suspense fallback={<WorkspacePanelLoading />}>
              {props.value === "overview" && props.overview}
              {props.value === "server" && (
                <ServerForm
                  // Remount when install path changes (Move) without remounting on every
                  // mods/metadata refresh (updatedAt), which closed the Map select mid-pick.
                  key={`${props.server.id}:${props.server.installDir}:${props.server.sessionName}:${props.server.gamePort}:${props.server.queryPort}:${props.server.rconPort}:${props.server.adminPassword}:${props.server.serverPassword ?? ""}`}
                  initial={props.server}
                  servers={props.servers}
                  variant="embedded"
                  serverActive={props.opsLocked}
                  filesJobActive={props.filesJobActive}
                  onCancel={props.onBack}
                  onSaved={props.onServerUpdated}
                  onRegisterLeaveGuard={props.onRegisterProfileLeaveGuard}
                  onDirtyChange={props.onProfileDirtyChange}
                  onRegisterSave={props.onRegisterProfileSave}
                  onOpenMoveInstall={() => {
                    setMoveServer(props.server);
                    setMoveDialogOpen(true);
                  }}
                  onOpenConfigurationAssistant={props.onOpenAssistant}
                  configurationAssistantDisabled={props.iniDirty}
                  notice={
                    <ImportCompatibilityReport
                      server={props.server}
                      servers={props.servers}
                      profileDirty={props.profileDirty === true}
                      choiceSettled={settledChoice === choiceIdentity}
                      onChoiceSettled={setSettledChoice}
                      onUpdated={props.onServerUpdated}
                    />
                  }
                />
              )}

              {props.value === "mods" && (
                <ServerModsPanel
                  key={props.server.id}
                  server={props.server}
                  serverActive={props.opsLocked}
                  onServerUpdated={props.onServerUpdated}
                />
              )}

              {props.value === "launch" && (
                <ServerLaunchPanel
                  key={props.server.id}
                  server={props.server}
                  onServerUpdated={props.onServerUpdated}
                />
              )}

              {props.value === "iniFiles" && (
                <div className={classes.configHost}>
                  <ConfigurationEditor
                    key={`${props.server.id}:${props.iniEditorVersion}`}
                    server={props.server}
                    section="iniFiles"
                    serverActive={props.opsLocked}
                    filesJobActive={props.filesJobActive}
                    onDirtyChange={props.onIniDirtyChange}
                    onRegisterSave={props.onRegisterIniSave}
                    onSaved={props.onServerUpdated}
                    onOpenAdminList={() => {
                      setRconPlayersFocus("admins");
                      props.onChange("rcon");
                    }}
                  />
                </div>
              )}

              {props.value === "backups" && (
                <ServerBackupPanel
                  server={props.server}
                  runtime={props.runtime}
                  installation={props.installation}
                  embedded
                  opsLocked={props.opsLocked}
                  opsLockReason={
                    props.stopJobActive
                      ? props.stopLockReason
                      : props.filesJobActive
                        ? props.filesLockReason
                        : undefined
                  }
                  createLocked={props.stopJobActive}
                  createLockReason={props.stopLockReason}
                />
              )}

              {props.value === "logs" && (
                <ServerLogsPanel
                  server={props.server}
                  embedded
                  focus={props.logsFocus}
                  onFocusConsumed={props.onLogsFocusConsumed}
                  onOpenBackupsTab={() => props.onChange("backups")}
                  asaApiLoading={props.runtime?.asaApiLoading === true}
                />
              )}

              {props.value === "rcon" && (
                <RconPanel
                  server={props.server}
                  runtime={props.runtime}
                  rconHistory={props.rconHistory}
                  playerList={props.playerList}
                  iniDirty={props.iniDirty}
                  playersPanelFocus={rconPlayersFocus}
                  onPlayersPanelFocusConsumed={() => setRconPlayersFocus(null)}
                  onSendRcon={props.onSendRcon}
                  onClearRconHistory={props.onClearRconHistory}
                  onRconTabFocusChanged={props.onRconTabFocusChanged}
                  onRefreshPlayers={props.onRefreshPlayers}
                  onKickPlayer={props.onKickPlayer}
                  onBanPlayer={props.onBanPlayer}
                />
              )}

              {props.value === "maintenance" && (
                <MaintenancePanel
                  server={props.server}
                  runtime={props.runtime}
                  installation={props.installation}
                  filesJobActive={props.filesJobActive || props.stopJobActive}
                  startBusy={props.startBusy}
                />
              )}

              {props.value === "asaApi" && (
                <ServerAsaApiPanel
                  key={props.server.id}
                  server={props.server}
                  runtime={props.runtime}
                  onServerUpdated={props.onServerUpdated}
                  onSendRcon={props.onSendRcon}
                />
              )}
            </Suspense>
          </WorkspacePanelErrorBoundary>
        </div>
      </Tabs>

      <MoveInstallDialog
        opened={moveDialogOpen}
        server={moveServer}
        servers={props.servers}
        onClose={() => {
          setMoveDialogOpen(false);
          setMoveServer(null);
        }}
        onMoved={() => {
          props.onServerUpdated();
        }}
      />
    </>
  );
}
