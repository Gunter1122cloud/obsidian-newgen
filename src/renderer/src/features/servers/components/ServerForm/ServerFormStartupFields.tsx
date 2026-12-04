import { useNewGenLabel } from "@app/newGenLabels";
import type { ReactElement } from "react";
import { Switch, Text } from "@mantine/core";
import { AppAlert } from "@ui/AppAlert/AppAlert";
import classes from "./ServerForm.module.css";

interface Props {
  autoStart: boolean;
  showInactiveWarning: boolean;
  onAutoStartChange: (value: boolean) => void;
}

export function ServerFormStartupFields(props: Props): ReactElement {
  const tr = useNewGenLabel();
  return (
    <>
      <div className={classes.startupRow}>
        <div className={classes.startupCopy}>
          <Text size="sm" fw={600}>
            {tr("Auto-start with NewGen")}
          </Text>
          <Text size="xs" c="dimmed" mt={2}>
            {tr("Start this server automatically after NewGen launches and startup checks finish. Default off.")}
          </Text>
        </div>
        <Switch
          checked={props.autoStart}
          onChange={(event) => props.onAutoStartChange(event.currentTarget.checked)}
          aria-label={tr("Auto-start with NewGen")}
        />
      </div>
      {props.showInactiveWarning && (
        <AppAlert color="attention" variant="light">
          {tr("Preference is saved, but Inactive servers never auto-start. Enable the server first.")}
        </AppAlert>
      )}
    </>
  );
}
