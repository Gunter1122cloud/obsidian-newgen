import { useNewGenLabel } from "@app/newGenLabels";
import { ChatCircle, FloppyDisk, ListBullets, PaperPlaneTilt, Trash, Users } from "@phosphor-icons/react";
import { Button, Text, TextInput } from "@mantine/core";
import type { ServerProfile, ServerRuntimeInfo } from "@shared/types";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { AppSurfaceCard } from "@ui/AppSurfaceCard/AppSurfaceCard";
import { WorkspaceSectionHeader } from "@ui/WorkspaceSectionHeader/WorkspaceSectionHeader";
import searchFieldClasses from "@ui/SearchField/SearchField.module.css";
import type { RconHistoryEntry } from "../../serverWorkspaceTypes";
import { RconConsoleHistory } from "./RconConsoleHistory";
import { PlayerListSection, type PlayerListState } from "./PlayerListSection";
import classes from "./RconPanel.module.css";

interface Props {
  server: ServerProfile;
  runtime: ServerRuntimeInfo | null;
  rconHistory: RconHistoryEntry[];
  playerList: PlayerListState;
  onSendRcon: (serverId: string, command: string) => Promise<import("../../serverWorkspaceTypes").SendRconResult>;
  onClearRconHistory: (serverId: string) => void;
  onRconTabFocusChanged: (serverId: string, isFocused: boolean) => Promise<void>;
  onRefreshPlayers: (serverId: string) => Promise<void>;
  onKickPlayer: (serverId: string, playerKey: string) => Promise<boolean>;
  onBanPlayer: (serverId: string, playerKey: string) => Promise<boolean>;
  /** When true, Admins panel will not write AdminListURL to GUS. */
  iniDirty?: boolean;
  playersPanelFocus?: "survivors" | "admins" | null;
  onPlayersPanelFocusConsumed?: () => void;
}

type QuickCommand = {
  label: string;
  command: string;
  danger?: boolean;
  icon: typeof FloppyDisk;
};

const QUICK_COMMANDS: QuickCommand[] = [
  { label: "SaveWorld", command: "SaveWorld", icon: FloppyDisk },
  { label: "ServerChat", command: "ServerChat ", icon: ChatCircle },
  { label: "ListPlayers", command: "ListPlayers", icon: Users },
  { label: "DestroyWildDinos", command: "DestroyWildDinos", danger: true, icon: Trash },
  { label: "GetChat", command: "GetChat", icon: ListBullets },
] as const;

export function RconPanel(props: Props): ReactElement {
  const tr = useNewGenLabel();
  const { server, onRconTabFocusChanged } = props;
  const [command, setCommand] = useState("");
  const [rconConnected, setRconConnected] = useState(false);
  const isRunning = props.runtime?.status === "running";
  const isStarting = props.runtime?.status === "starting";
  const commandTrimmed = command.trim();
  // App-level history survives tab unmount; only block an identical pending command.
  const identicalPending = props.rconHistory.some(
    (entry) => entry.status === "pending" && entry.command === commandTrimmed,
  );

  useEffect(() => {
    if (!isRunning) {
      return;
    }
    void onRconTabFocusChanged(server.id, true);
    return () => {
      void onRconTabFocusChanged(server.id, false);
    };
  }, [isRunning, server.id, onRconTabFocusChanged]);

  useEffect(() => {
    if (typeof window.api?.getRconStatus !== "function") return;
    let cancelled = false;
    const unsubscribe = window.api.onRconStatusChanged((payload) => {
      if (payload.serverId === props.server.id) {
        setRconConnected(payload.status === "connected");
      }
    });
    void window.api.getRconStatus(props.server.id).then((result) => {
      if (cancelled || !result.ok) return;
      setRconConnected(result.data.status === "connected");
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [props.server.id]);

  const sendCommand = async (nextCommand: string): Promise<void> => {
    const trimmed = nextCommand.trim();
    if (trimmed.length === 0 || !isRunning) {
      return;
    }
    const pendingSame = props.rconHistory.some((entry) => entry.status === "pending" && entry.command === trimmed);
    if (pendingSame) {
      return;
    }
    const result = await props.onSendRcon(props.server.id, trimmed);
    if (result.ok) {
      setCommand("");
    }
  };

  return (
    <AppSurfaceCard tone="flat" fill padding={0} radius={0} className={classes.shell} data-rcon-panel>
      <WorkspaceSectionHeader
        title="RCON"
        subtitle={
          isRunning
            ? "Admin commands for the active server. Commands work best without the 'cheat' prefix (e.g., SaveWorld, ListPlayers, DestroyWildDinos)."
            : "Start the server to send RCON commands."
        }
        actions={
          <Button
            size="sm"
            leftSection={<PaperPlaneTilt size={16} />}
            onClick={() => void sendCommand(command)}
            disabled={!isRunning || identicalPending || commandTrimmed.length === 0}
          >
            {tr("Send")}
          </Button>
        }
      />
      <div className={classes.root}>
        <div className={classes.mainColumn}>
          <div className={classes.chips}>
            {QUICK_COMMANDS.map((item) => (
              <Button
                key={item.label}
                aria-label={item.label}
                size="sm"
                leftSection={<item.icon size={16} />}
                variant={item.danger ? "filled" : "default"}
                color={item.danger ? "red" : "gray"}
                disabled={!isRunning}
                title={isRunning ? undefined : tr("Start the server to send commands")}
                onClick={() => {
                  // ServerChat / Broadcast need a message — prefill for editing.
                  if (item.command.endsWith(" ")) {
                    setCommand(item.command);
                    return;
                  }
                  void sendCommand(item.command);
                }}
              >
                {item.command === "DestroyWildDinos" ? tr("Wild wipe") : item.label}
              </Button>
            ))}
          </div>

          <div className={classes.commandBlock}>
            <TextInput
              label={tr("RCON command")}
              placeholder="e.g., ListPlayers, SaveWorld, or ServerChat"
              size="xs"
              value={command}
              classNames={{ input: searchFieldClasses.input }}
              onChange={(event) => setCommand(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void sendCommand(command);
                }
              }}
            />
            <Text size="xs" c="dimmed">
              {tr("Press Enter to send. Commands are recorded in history below.")}
            </Text>
          </div>

          <RconConsoleHistory
            history={props.rconHistory}
            serverRunning={isRunning}
            onRerun={(next) => void sendCommand(next)}
            onClear={() => props.onClearRconHistory(props.server.id)}
          />
        </div>

        <PlayerListSection
          serverId={props.server.id}
          serverRunning={isRunning}
          serverStarting={isStarting}
          rconConnected={rconConnected}
          playerList={props.playerList}
          iniDirty={props.iniDirty === true}
          playersPanelFocus={props.playersPanelFocus}
          onPlayersPanelFocusConsumed={props.onPlayersPanelFocusConsumed}
          onRefreshPlayers={props.onRefreshPlayers}
          onKickPlayer={props.onKickPlayer}
          onBanPlayer={props.onBanPlayer}
        />
      </div>
    </AppSurfaceCard>
  );
}
