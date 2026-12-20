import { useNewGenLabel } from "@app/newGenLabels";
import { useEffect, useState, type ReactElement } from "react";
import { FolderOpen } from "@phosphor-icons/react";
import { Button, SegmentedControl, Switch, Text, Title } from "@mantine/core";
import {
  DEFAULT_PLAYER_SESSION_SAVE_MODE,
  isPlayerSessionSaveMode,
  type PlayerSessionSaveMode,
} from "@shared/settings/player-session-save-mode";
import { DEFAULT_HANG_WATCHDOG_MODE, isHangWatchdogMode, type HangWatchdogMode } from "@shared/settings/hang-watchdog";
import { AppPathRow } from "@ui/AppPathRow/AppPathRow";
import { ReadonlyPath } from "@ui/ReadonlyPath/ReadonlyPath";
import { DEFAULT_BASE_FOLDER_ATTR } from "../settingsTestIds";
import classes from "../SettingsPage.module.css";

interface Props {
  openNativeTerminalOnStart: boolean;
  onOpenNativeTerminalOnStartChange: (enabled: boolean) => void;
  defaultBaseFolder: string | null;
  onDefaultBaseFolderChange: (path: string | null) => void;
  onPickDefaultBaseFolder: () => void;
}

export function SettingsServersSection(props: Props): ReactElement {
  const tr = useNewGenLabel();
  const [optimizeRam, setOptimizeRam] = useState(false);
  useEffect(() => {
    void window.api
      ?.getOptimizeRamBeforeStart?.()
      .then((result) => {
        if (result.ok) setOptimizeRam(result.data);
      })
      .catch(() => undefined);
  }, []);
  const [keepTimer, setKeepTimer] = useState(true);
  useEffect(() => {
    void window.api
      ?.getKeepTimerResolution?.()
      .then((result) => {
        if (result.ok) setKeepTimer(result.data);
      })
      .catch(() => undefined);
  }, []);
  const [saveMode, setSaveMode] = useState<PlayerSessionSaveMode>(DEFAULT_PLAYER_SESSION_SAVE_MODE);
  const [watchdogMode, setWatchdogMode] = useState<HangWatchdogMode>(DEFAULT_HANG_WATCHDOG_MODE);
  useEffect(() => {
    void window.api
      ?.getHangWatchdogMode?.()
      .then((result) => {
        if (result.ok) setWatchdogMode(result.data);
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    void window.api
      ?.getPlayerSessionSaveMode?.()
      .then((result) => {
        if (result.ok) setSaveMode(result.data);
      })
      .catch(() => undefined);
  }, []);
  return (
    <section className={classes.section} aria-labelledby="settings-servers">
      <Title order={3} size="h4" id="settings-servers">
        {tr("Profiles")}
      </Title>

      <div className={classes.settingStack}>
        <div className={classes.settingRow}>
          <div className={classes.settingCopy}>
            <Text size="sm" fw={600}>
              {tr("Show server console on start")}
            </Text>
            <Text size="xs" c="dimmed" mt={2}>
              {tr("Opens the ARK dedicated-server console window on manual, restart, and automatic starts.")}
            </Text>
          </div>
          <div className={classes.settingControl}>
            <Switch
              checked={props.openNativeTerminalOnStart}
              onChange={(event) => props.onOpenNativeTerminalOnStartChange(event.currentTarget.checked)}
              aria-label={tr("Show native console when a server starts")}
            />
          </div>
        </div>

        <div className={classes.settingRow}>
          <div className={classes.settingCopy}>
            <Text size="sm" fw={600}>
              {tr("Optimize system RAM before starting a server")}
            </Text>
            <Text size="xs" c="dimmed" mt={2}>
              {tr("Flushes unused memory from background processes before server launch. May cause a brief pause.")}
            </Text>
          </div>
          <div className={classes.settingControl}>
            <Switch
              checked={optimizeRam}
              aria-label={tr("Optimize system RAM before starting a server")}
              onChange={(event) => {
                void window.api
                  .setOptimizeRamBeforeStart(event.currentTarget.checked)
                  .then((result) => {
                    if (result.ok) setOptimizeRam(result.data);
                  })
                  .catch(() => undefined);
              }}
            />
          </div>
        </div>

        <div className={classes.settingRow}>
          <div className={classes.settingCopy}>
            <Text size="sm" fw={600}>
              {tr("Keep full server FPS when the console is minimized")}
            </Text>
            <Text size="xs" c="dimmed" mt={2}>
              {tr(
                "Windows 11 slows the timer of minimized windows, so a minimized server drops from 30 to about 21 FPS. Keeps every ASA server on the precise timer; applied live, no restart needed.",
              )}
            </Text>
          </div>
          <div className={classes.settingControl}>
            <Switch
              checked={keepTimer}
              aria-label={tr("Keep full server FPS when the console is minimized")}
              onChange={(event) => {
                void window.api
                  .setKeepTimerResolution(event.currentTarget.checked)
                  .then((result) => {
                    if (result.ok) setKeepTimer(result.data);
                  })
                  .catch(() => undefined);
              }}
            />
          </div>
        </div>

        <div className={classes.settingRow}>
          <div className={classes.settingCopy}>
            <Text size="sm" fw={600}>
              {tr("World save when players join or leave")}
            </Text>
            <Text size="xs" c="dimmed" mt={2}>
              {tr(
                "Transfer-safe: no save on login or logout; one delayed save after a cluster transfer arrival protects the character. Legacy saves the whole world on every join and leave (lag spike).",
              )}
            </Text>
          </div>
          <div className={classes.settingControl}>
            <SegmentedControl
              size="xs"
              value={saveMode}
              aria-label={tr("World save when players join or leave")}
              data={[
                { label: tr("Transfer-safe"), value: "transfer-safe" },
                { label: tr("Off"), value: "off" },
                { label: tr("Legacy"), value: "legacy" },
              ]}
              onChange={(value) => {
                if (!isPlayerSessionSaveMode(value)) return;
                void window.api
                  .setPlayerSessionSaveMode(value)
                  .then((result) => {
                    if (result.ok) setSaveMode(result.data);
                  })
                  .catch(() => undefined);
              }}
            />
          </div>
        </div>

        <div className={classes.settingRow}>
          <div className={classes.settingCopy}>
            <Text size="sm" fw={600}>
              {tr("Frozen server watchdog")}
            </Text>
            <Text size="xs" c="dimmed" mt={2}>
              {tr(
                "A server counts as frozen when RCON does not answer and its log stops for 3 minutes; Restart brings it back after 10 minutes. If only RCON is stuck, it is reported and never restarted.",
              )}
            </Text>
          </div>
          <div className={classes.settingControl}>
            <SegmentedControl
              size="xs"
              value={watchdogMode}
              aria-label={tr("Frozen server watchdog")}
              data={[
                { label: tr("Restart"), value: "restart" },
                { label: tr("Alert only"), value: "alert" },
                { label: tr("Off"), value: "off" },
              ]}
              onChange={(value) => {
                if (!isHangWatchdogMode(value)) return;
                void window.api
                  .setHangWatchdogMode(value)
                  .then((result) => {
                    if (result.ok) setWatchdogMode(result.data);
                  })
                  .catch(() => undefined);
              }}
            />
          </div>
        </div>

        <div className={classes.settingBlock}>
          <div className={classes.settingCopy}>
            <Text size="sm" fw={600}>
              {tr("Default base folder")}
            </Text>
            <Text size="xs" c="dimmed" mt={2}>
              {tr("New servers are created here, each in its own named subfolder.")}
            </Text>
          </div>
          <AppPathRow
            {...{ [DEFAULT_BASE_FOLDER_ATTR]: true }}
            actions={
              <>
                <Button
                  size="xs"
                  variant="default"
                  leftSection={<FolderOpen size={14} />}
                  onClick={props.onPickDefaultBaseFolder}
                >
                  {tr("Choose…")}
                </Button>
                <Button
                  size="xs"
                  variant="subtle"
                  disabled={props.defaultBaseFolder === null}
                  onClick={() => props.onDefaultBaseFolderChange(null)}
                >
                  {tr("Clear")}
                </Button>
              </>
            }
          >
            <ReadonlyPath
              value={props.defaultBaseFolder}
              emptyLabel={tr("Not set - choose a folder when creating a server")}
            />
          </AppPathRow>
        </div>
      </div>
    </section>
  );
}
