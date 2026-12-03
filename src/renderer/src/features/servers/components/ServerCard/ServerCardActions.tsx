import { useNewGenLabel } from "@app/newGenLabels";
import { forwardRef, type ComponentPropsWithoutRef, type ReactElement, type ReactNode } from "react";
import {
  ArrowsClockwise,
  CloudArrowDown,
  DotsThreeVertical,
  ArrowSquareOut,
  Eye,
  Play,
  Stop,
  Warning,
  XCircle,
} from "@phosphor-icons/react";
import { ActionIcon, Button, Group, Menu, Tooltip, type ActionIconProps } from "@mantine/core";
import { useUiDensity } from "@app/AppProviders";
import type { ServerMaintenanceRuntime, ServerStatus } from "@shared/types";
import { RowActionMenuItems } from "@ui/RowActionMenu/RowActionMenuItems";
import { formatRestartCountdown, useCountdownRemaining } from "@ui/RestartSplitButton/useCountdownRemaining";
import type { ServerCardRestartAction, ServerCardRuntimeAction, ServerCardUpdateAction } from "./serverCardModel";
import { actionGlyphColor } from "./serverCardModel";
import { buildServerCardMenuActions } from "./serverCardMenuActions";
import classes from "./ServerCard.module.css";

interface Props {
  overview?: boolean;
  status: ServerStatus;
  isActive: boolean;
  isInstallationReady: boolean;
  /** When false, hide Install (suspicious / unknown / inaccessible). */
  canOfferInstall: boolean;
  updateAvailable: boolean;
  steamCmdBusy: boolean;
  filesLocked?: boolean;
  verifyFilesLocked?: boolean;
  installFilesLocked?: boolean;
  stopBusy: boolean;
  startBusy?: boolean;
  checkingUpdates: boolean;
  runtimeAction: ServerCardRuntimeAction;
  restartAction: ServerCardRestartAction;
  updateAction: ServerCardUpdateAction;
  /** Manual restart warning setting + live countdown (#573). */
  maintenance?: ServerMaintenanceRuntime | null;
  onRuntimeAction: () => void;
  onRestart: () => void;
  onRestartWithWarning?: () => void;
  onCancelRestartWarning?: () => void;
  onConfigureRestartWarnings?: () => void;
  onUpdateNow: () => void;
  onOpenWorkspace: () => void;
  onStop: () => void;
  onOpenFolder: () => void;
  onOpenLogs: () => void;
  onCheckUpdates: () => void;
  onVerifyFiles: () => void;
  onInstallFiles: () => void;
  onClone: () => void;
  onCopyConfiguration: () => void;
  onKill: () => void;
  onDelete: () => void;
  serverEnabled?: boolean;
  onToggleEnabled?: () => void;
}

function runtimeActionIcon(kind: ServerCardRuntimeAction["kind"], iconSize: number): ReactElement {
  switch (kind) {
    case "starting":
    case "stopping":
      return <ArrowsClockwise size={iconSize} />;
    case "stop":
      return <Stop size={iconSize} weight="fill" />;
    case "start":
      return <Play size={iconSize} weight="fill" />;
    case "enable":
      return <Eye size={iconSize} weight="fill" />;
  }
}

function filesActionClick(
  kind: ServerCardUpdateAction["kind"],
  props: Pick<Props, "onInstallFiles" | "onUpdateNow">,
): void {
  if (kind === "install") {
    props.onInstallFiles();
    return;
  }
  props.onUpdateNow();
}

// Keep the existing action model and accessible names. Overview renders labeled native buttons;
// compact row consumers retain their original icon-only representation.
type CardControlProps = Pick<ActionIconProps, "variant" | "color" | "loading" | "size" | "disabled" | "className"> &
  Omit<ComponentPropsWithoutRef<"button">, "color" | "size"> & {
    overview?: boolean;
    shortLabel?: ReactNode;
  };

const CardControl = forwardRef<HTMLButtonElement, CardControlProps>(function CardControl(
  { overview, shortLabel, children, size, ...props },
  ref,
) {
  if (!overview) {
    return (
      <ActionIcon {...props} ref={ref} size={size}>
        {children}
      </ActionIcon>
    );
  }
  return (
    <Button {...props} ref={ref} size="sm" fullWidth leftSection={children}>
      {shortLabel}
    </Button>
  );
});

export function ServerCardActions(props: Props): ReactElement {
  const { runtimeAction, restartAction, updateAction } = props;
  const density = useUiDensity();
  const tr = useNewGenLabel();
  const actionSize = density === "compact" ? "md" : "lg";
  const iconSize = density === "compact" ? 16 : 18;
  // Only model.disabled blocks icons. Do not blanket-disable Cancel/Stop during
  // starting/stopping — Overview needs escape hatches when a transition sticks.
  const menuDisabled = props.steamCmdBusy || props.stopBusy || props.startBusy === true;
  const manualCountdown = props.maintenance?.countdown?.kind === "manual" ? props.maintenance.countdown : null;
  const hasManualRestartOptions =
    props.maintenance?.manualRestartWarningsEnabled === true && props.onRestartWithWarning !== undefined;
  const countdownRemaining = useCountdownRemaining(manualCountdown?.targetAtMs ?? null);
  const cancelRestartLabel =
    countdownRemaining === null
      ? tr("Cancel restart")
      : `${tr("Cancel restart")} · ${formatRestartCountdown(countdownRemaining)}`;
  const stopBlockedByManualRestart = manualCountdown !== null;
  const runtimeActionDisabled = runtimeAction.disabled || (stopBlockedByManualRestart && runtimeAction.kind === "stop");
  const runtimeActionHint =
    stopBlockedByManualRestart && runtimeAction.kind === "stop"
      ? "Cancel the queued restart first"
      : (runtimeAction.hint ?? runtimeAction.label);
  const menuEntries = buildServerCardMenuActions({
    status: props.status,
    isActive: props.isActive,
    isInstallationReady: props.isInstallationReady,
    canOfferInstall: props.canOfferInstall,
    updateAvailable: props.updateAvailable,
    steamCmdBusy: props.steamCmdBusy,
    filesLocked: props.filesLocked === true,
    verifyFilesLocked: props.verifyFilesLocked === true,
    installFilesLocked: props.installFilesLocked === true,
    checkingUpdates: props.checkingUpdates,
    updateAction: props.updateAction,
    serverEnabled: props.serverEnabled ?? true,
    manualRestartWarningsEnabled: props.maintenance?.manualRestartWarningsEnabled ?? false,
    manualRestartPending: stopBlockedByManualRestart,
    onRestartWithWarning: props.onRestartWithWarning,
    onConfigureRestartWarnings: props.onConfigureRestartWarnings,
    onOpenWorkspace: props.onOpenWorkspace,
    onStop: props.onStop,
    onRestart: props.onRestart,
    onOpenFolder: props.onOpenFolder,
    onOpenLogs: props.onOpenLogs,
    onCheckUpdates: props.onCheckUpdates,
    onUpdateNow: props.onUpdateNow,
    onVerifyFiles: props.onVerifyFiles,
    onInstallFiles: props.onInstallFiles,
    onClone: props.onClone,
    onCopyConfiguration: props.onCopyConfiguration,
    onKill: props.onKill,
    onDelete: props.onDelete,
    onToggleEnabled: props.onToggleEnabled,
  });

  return (
    <Group
      gap="xs"
      wrap="nowrap"
      className={props.overview ? classes.commandActions : classes.rowActions}
      data-row-actions
    >
      {props.overview && (
        <Tooltip label={tr("Open")} withArrow>
          <span className={classes.tooltipTarget}>
            <CardControl
              overview
              size={actionSize}
              variant="default"
              shortLabel={tr("Open")}
              aria-label={tr("Open")}
              onClick={props.onOpenWorkspace}
              className={classes.iconAction}
              data-monolith-open
            >
              <ArrowSquareOut size={iconSize} />
            </CardControl>
          </span>
        </Tooltip>
      )}
      {runtimeAction.visible ? (
        <Tooltip label={tr(runtimeActionHint)} withArrow>
          <span className={classes.tooltipTarget}>
            <CardControl
              overview={props.overview}
              size={actionSize}
              variant={props.overview && runtimeAction.kind === "start" ? "filled" : runtimeAction.variant}
              color={props.overview && runtimeAction.kind === "stop" ? "red" : runtimeAction.color}
              shortLabel={tr(
                runtimeAction.kind === "start"
                  ? "Start"
                  : runtimeAction.kind === "stop"
                    ? "Stop"
                    : runtimeAction.kind === "enable"
                      ? "Enable"
                      : runtimeAction.label,
              )}
              aria-label={tr(runtimeAction.label)}
              disabled={runtimeActionDisabled}
              loading={runtimeAction.kind === "starting" || runtimeAction.kind === "stopping"}
              onClick={props.onRuntimeAction}
              className={classes.iconAction}
              data-primary-action
              data-monolith-danger={runtimeAction.kind === "stop" || undefined}
            >
              {runtimeActionIcon(runtimeAction.kind, iconSize)}
            </CardControl>
          </span>
        </Tooltip>
      ) : (
        <span className={classes.tooltipTarget} aria-hidden>
          <CardControl
            overview={props.overview}
            size={actionSize}
            variant="filled"
            className={`${classes.iconAction} ${classes.iconActionReserved}`}
            tabIndex={-1}
            shortLabel={tr("Start")}
            data-primary-action
            data-reserved
          >
            <Play size={iconSize} weight="fill" />
          </CardControl>
        </span>
      )}

      {restartAction.visible ? (
        manualCountdown !== null ? (
          <Tooltip label={cancelRestartLabel} withArrow>
            <span className={classes.tooltipTarget}>
              <CardControl
                overview={props.overview}
                size={actionSize}
                variant="default"
                color="red"
                shortLabel={tr("Cancel")}
                aria-label={cancelRestartLabel}
                onClick={props.onCancelRestartWarning}
                className={classes.iconAction}
                data-restart-action
                data-restart-warning-cancel
              >
                <XCircle size={iconSize} weight="bold" color={actionGlyphColor("red")} />
              </CardControl>
            </span>
          </Tooltip>
        ) : hasManualRestartOptions ? (
          <Menu shadow="md" withinPortal position="bottom-end">
            <Menu.Target>
              <CardControl
                overview={props.overview}
                size={actionSize}
                variant={props.overview ? "default" : restartAction.variant}
                shortLabel={tr("Restart")}
                aria-label={tr("Restart options")}
                title={tr("Restart options")}
                disabled={restartAction.disabled}
                loading={restartAction.label === "Restarting…"}
                className={classes.iconAction}
                data-restart-action
                data-restart-options
              >
                <ArrowsClockwise size={iconSize} weight="bold" />
              </CardControl>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<ArrowsClockwise size={16} weight="bold" />} onClick={props.onRestart}>
                {tr("Restart now")}
              </Menu.Item>
              <Menu.Item
                leftSection={<Warning size={16} />}
                onClick={() => props.onRestartWithWarning?.()}
                data-restart-with-warning
              >
                {tr("Restart with player warning")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        ) : (
          <Tooltip label={tr(restartAction.label)} withArrow>
            <span className={classes.tooltipTarget}>
              <CardControl
                overview={props.overview}
                size={actionSize}
                variant={props.overview ? "default" : restartAction.variant}
                shortLabel={tr("Restart")}
                aria-label={tr(restartAction.label)}
                disabled={restartAction.disabled}
                loading={restartAction.label === "Restarting…"}
                onClick={props.onRestart}
                className={classes.iconAction}
                data-restart-action
              >
                <ArrowsClockwise size={iconSize} weight="bold" />
              </CardControl>
            </span>
          </Tooltip>
        )
      ) : (
        <span className={classes.tooltipTarget} aria-hidden>
          <CardControl
            overview={props.overview}
            size={actionSize}
            variant="default"
            className={`${classes.iconAction} ${classes.iconActionReserved}`}
            tabIndex={-1}
            shortLabel={tr("Restart")}
            data-restart-action
            data-reserved
          >
            <ArrowsClockwise size={iconSize} />
          </CardControl>
        </span>
      )}

      {updateAction.visible ? (
        <Tooltip
          label={tr(
            updateAction.kind === "update" && props.isActive
              ? "Stop the server before updating files"
              : updateAction.label,
          )}
          withArrow
        >
          <span className={classes.tooltipTarget}>
            <CardControl
              overview={props.overview}
              size={actionSize}
              variant={updateAction.variant}
              color={updateAction.color}
              shortLabel={tr(updateAction.kind === "install" ? "Install" : "Update")}
              aria-label={tr(updateAction.label)}
              disabled={updateAction.disabled}
              onClick={() => filesActionClick(updateAction.kind, props)}
              className={classes.iconAction}
              data-update-action
              data-files-action={updateAction.kind}
            >
              <CloudArrowDown
                size={iconSize}
                color={updateAction.disabled ? undefined : actionGlyphColor(updateAction.color)}
              />
            </CardControl>
          </span>
        </Tooltip>
      ) : (
        <span className={classes.tooltipTarget} aria-hidden>
          <CardControl
            overview={props.overview}
            size={actionSize}
            variant="default"
            className={`${classes.iconAction} ${classes.iconActionReserved}`}
            tabIndex={-1}
            shortLabel={tr("Update")}
            data-update-action
            data-reserved
          >
            <CloudArrowDown size={iconSize} />
          </CardControl>
        </span>
      )}

      <Menu shadow="md" withinPortal position="bottom-end">
        <Tooltip label={tr("More options")} withArrow>
          <span className={classes.tooltipTarget}>
            <Menu.Target>
              <ActionIcon variant="default" size={actionSize} aria-label={tr("More options")} disabled={menuDisabled}>
                <DotsThreeVertical size={iconSize} />
              </ActionIcon>
            </Menu.Target>
          </span>
        </Tooltip>
        <Menu.Dropdown>
          <RowActionMenuItems entries={menuEntries} />
        </Menu.Dropdown>
      </Menu>
    </Group>
  );
}
