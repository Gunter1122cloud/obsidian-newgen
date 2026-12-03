import type { ReactElement } from "react";
import { useNewGenLabel } from "@app/newGenLabels";
import { HardDrives, ShareNetwork, Wrench } from "@phosphor-icons/react";
import { Button, Group } from "@mantine/core";
import classes from "./WorkspaceHeader.module.css";

interface Props {
  onOpenJoinInfo?: () => void;
  onOpenServerSwitcher?: () => void;
  onOpenServerActions?: () => void;
}

export function WorkspaceHeaderTools({ props }: { props: Props }): ReactElement | null {
  const tr = useNewGenLabel();
  const hasServerTools = props.onOpenServerSwitcher !== undefined || props.onOpenServerActions !== undefined;
  if (props.onOpenJoinInfo === undefined && !hasServerTools) return null;

  return (
    <Group gap={6} wrap="wrap" className={classes.compactTools}>
      {props.onOpenJoinInfo !== undefined && (
        <Button
          variant="default"
          leftSection={<ShareNetwork size={14} />}
          onClick={props.onOpenJoinInfo}
          title={tr("Share the IP, join command, ports, and password")}
        >
          {tr("Share connection details")}
        </Button>
      )}
      {props.onOpenServerSwitcher && (
        <Button variant="default" leftSection={<HardDrives size={14} />} onClick={props.onOpenServerSwitcher}>
          {tr("Switch server")}
        </Button>
      )}
      {props.onOpenServerActions && (
        <Button variant="default" leftSection={<Wrench size={14} />} onClick={props.onOpenServerActions}>
          {tr("Status and actions")}
        </Button>
      )}
    </Group>
  );
}
