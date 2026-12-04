import { useNewGenLabel } from "@app/newGenLabels";
import type { ReactElement } from "react";
import { Button, Switch, Text, Title } from "@mantine/core";
import classes from "../SettingsPage.module.css";

interface Props {
  closeWindowToTray: boolean;
  onCloseWindowToTrayChange: (enabled: boolean) => void;
  trayCloseHintDismissed: boolean;
  onTrayCloseHintDismissedChange: (dismissed: boolean) => void;
  startWithWindows: boolean;
  onStartWithWindowsChange: (enabled: boolean) => void;
  osNotifyEnabled: boolean;
  onOsNotifyEnabledChange: (enabled: boolean) => void;
  osNotifyCrash: boolean;
  onOsNotifyCrashChange: (enabled: boolean) => void;
  osNotifySteamCmd: boolean;
  onOsNotifySteamCmdChange: (enabled: boolean) => void;
  osNotifyNewGenUpdate: boolean;
  onOsNotifyNewGenUpdateChange: (enabled: boolean) => void;
  desktopShellReady: boolean;
  onRunSetupAgain?: () => void;
}

export function SettingsGeneralSection(props: Props): ReactElement {
  const tr = useNewGenLabel();
  return (
    <section className={classes.section} aria-labelledby="settings-general">
      <Title order={3} size="h4" id="settings-general">
        {tr("General")}
      </Title>

      <div className={classes.settingStack}>
        <div className={classes.settingRow}>
          <div className={classes.settingCopy}>
            <Text size="sm" fw={600}>
              {tr("Close window to tray")}
            </Text>
            <Text size="xs" c="dimmed" mt={2}>
              {tr("Closing the window hides Obsidian in the tray. Use the tray icon or Quit to show it again or exit.")}
            </Text>
          </div>
          <div className={classes.settingControl}>
            <Switch
              checked={props.closeWindowToTray}
              disabled={!props.desktopShellReady}
              onChange={(event) => props.onCloseWindowToTrayChange(event.currentTarget.checked)}
              aria-label={tr("Close window to system tray")}
            />
          </div>
        </div>

        <div className={classes.settingGroup}>
          <div className={classes.settingRow}>
            <div className={classes.settingCopy}>
              <Text size="sm" fw={600}>
                {tr("Desktop alerts")}
              </Text>
              <Text size="xs" c="dimmed" mt={2}>
                {tr("Windows notifications for the events below. Turn off to stay quiet.")}
              </Text>
            </div>
            <div className={classes.settingControl}>
              <Switch
                checked={props.osNotifyEnabled}
                disabled={!props.desktopShellReady}
                onChange={(event) => props.onOsNotifyEnabledChange(event.currentTarget.checked)}
                aria-label={tr("Desktop alerts")}
              />
            </div>
          </div>

          <div className={classes.settingGroupChild}>
            <div className={classes.settingCopy}>
              <Text size="sm" fw={600}>
                {tr("Server crash")}
              </Text>
              <Text size="xs" c="dimmed" mt={2}>
                {tr("When a dedicated server stops unexpectedly.")}
              </Text>
            </div>
            <div className={classes.settingControl}>
              <Switch
                checked={props.osNotifyCrash}
                disabled={!props.desktopShellReady || !props.osNotifyEnabled}
                onChange={(event) => props.onOsNotifyCrashChange(event.currentTarget.checked)}
                aria-label={tr("Alert on server crash")}
              />
            </div>
          </div>

          <div className={classes.settingGroupChild}>
            <div className={classes.settingCopy}>
              <Text size="sm" fw={600}>
                {tr("Installs and updates")}
              </Text>
              <Text size="xs" c="dimmed" mt={2}>
                {tr("When installing, updating, or checking server files finishes or fails.")}
              </Text>
            </div>
            <div className={classes.settingControl}>
              <Switch
                checked={props.osNotifySteamCmd}
                disabled={!props.desktopShellReady || !props.osNotifyEnabled}
                onChange={(event) => props.onOsNotifySteamCmdChange(event.currentTarget.checked)}
                aria-label={tr("Alert on installs and updates")}
              />
            </div>
          </div>

          <div className={classes.settingGroupChild}>
            <div className={classes.settingCopy}>
              <Text size="sm" fw={600}>
                {tr("Obsidian updates")}
              </Text>
              <Text size="xs" c="dimmed" mt={2}>
                {tr("When a new Obsidian version is available or ready to install.")}
              </Text>
            </div>
            <div className={classes.settingControl}>
              <Switch
                checked={props.osNotifyNewGenUpdate}
                disabled={!props.desktopShellReady || !props.osNotifyEnabled}
                onChange={(event) => props.onOsNotifyNewGenUpdateChange(event.currentTarget.checked)}
                aria-label={tr("Alert on Obsidian updates")}
              />
            </div>
          </div>

          {props.closeWindowToTray ? (
            <div className={classes.settingGroupChild}>
              <div className={classes.settingCopy}>
                <Text size="sm" fw={600}>
                  {tr("Hide to tray")}
                </Text>
                <Text size="xs" c="dimmed" mt={2}>
                  {tr("Reminder that Obsidian is still running after you close the window.")}
                </Text>
              </div>
              <div className={classes.settingControl}>
                <Switch
                  checked={!props.trayCloseHintDismissed}
                  disabled={!props.desktopShellReady || !props.osNotifyEnabled}
                  onChange={(event) => props.onTrayCloseHintDismissedChange(!event.currentTarget.checked)}
                  aria-label={tr("Alert when hiding to tray")}
                />
              </div>
            </div>
          ) : null}
        </div>

        <div className={classes.settingRow}>
          <div className={classes.settingCopy}>
            <Text size="sm" fw={600}>
              {tr("Start with Windows")}
            </Text>
            <Text size="xs" c="dimmed" mt={2}>
              {tr("Open Obsidian at Windows sign-in. Does not start dedicated servers.")}
            </Text>
          </div>
          <div className={classes.settingControl}>
            <Switch
              checked={props.startWithWindows}
              disabled={!props.desktopShellReady}
              onChange={(event) => props.onStartWithWindowsChange(event.currentTarget.checked)}
              aria-label={tr("Start Obsidian with Windows")}
            />
          </div>
        </div>

        <div className={classes.settingRow}>
          <div className={classes.settingCopy}>
            <Text size="sm" fw={600}>
              {tr("Quick jump")}
            </Text>
            <Text size="xs" c="dimmed" mt={2}>
              {tr("Press Ctrl+K to jump to a page or open a server by name.")}
            </Text>
          </div>
        </div>

        {props.onRunSetupAgain !== undefined && (
          <div className={classes.settingRow}>
            <div className={classes.settingCopy}>
              <Text size="sm" fw={600}>
                {tr("Setup assistant")}
              </Text>
              <Text size="xs" c="dimmed" mt={2}>
                {tr("Review SteamCMD, folder, and Windows options. Empty fleet also offers a first map.")}
              </Text>
            </div>
            <div className={classes.settingControl}>
              <Button size="xs" variant="default" onClick={props.onRunSetupAgain}>
                {tr("Open setup assistant")}
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
