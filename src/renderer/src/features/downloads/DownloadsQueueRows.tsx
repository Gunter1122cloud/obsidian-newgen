import type { ReactElement } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowCounterClockwise,
  FileText,
  Pause,
  Play,
  ProhibitInset,
  X,
} from "@phosphor-icons/react";
import { ActionIcon, Progress, Tooltip, UnstyledButton } from "@mantine/core";
import { MapArtThumb } from "@ui/MapArtThumb/MapArtThumb";
import { appRaisedSurfaceClass, withAppSurface } from "@ui/AppSurface/appSurfaceClassName";
import { downloadRowMeta } from "./downloadsCopy";
import type { DownloadRow, DownloadRowKind } from "./downloadsModel";
import classes from "./DownloadsPage.module.css";

export function sectionTitle(kind: DownloadRowKind): string {
  if (kind === "active" || kind === "interrupted") return "Active";
  if (kind === "queued") return "Queued";
  if (kind === "paused") return "Paused";
  if (kind === "cancelled") return "Cancelled";
  return "Needs attention";
}

export function DownloadRowButton(props: {
  row: DownloadRow;
  selected: boolean;
  onSelect: () => void;
  onCancel: () => void;
  onResume: () => void;
  onRetry: () => void;
  onDismiss: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onOpenInLogs: () => void;
}): ReactElement {
  const { row } = props;
  const prominent = row.kind === "active" || row.kind === "interrupted";
  return (
    <div
      className={withAppSurface(appRaisedSurfaceClass, classes.rowButton)}
      data-selected={props.selected || undefined}
      data-kind={row.kind}
      data-download-row={row.id}
    >
      <UnstyledButton className={classes.rowHit} onClick={props.onSelect}>
        {row.mapId !== null && (
          <MapArtThumb
            mapId={row.mapId}
            mapModId={row.mapModId}
            modThumbnailUrl={row.modThumbnailUrl}
            size={prominent ? "lg" : "sm"}
            shape="rounded"
            decorative
            className={classes.rowThumb}
          />
        )}
        <span className={classes.rowTitle}>
          <span className={classes.rowTitleLine}>
            <span className={classes.rowTitleText}>{row.title}</span>
          </span>
          <span className={classes.rowMeta}>{downloadRowMeta(row)}</span>
        </span>
        <span className={classes.rowProgressCol}>
          {row.percent !== null ? (
            <Progress
              value={row.percent}
              size={prominent ? "lg" : "sm"}
              radius="xl"
              striped
              animated={row.kind === "active"}
            />
          ) : null}
        </span>
        <span className={classes.rowPercent}>{row.percent !== null ? `${row.percent.toFixed(0)}%` : ""}</span>
      </UnstyledButton>
      <span className={classes.rowActions}>
        {(row.kind === "cancelled" || row.kind === "attention" || row.kind === "interrupted") &&
          row.serverId !== null &&
          (row.job?.operation === "install-files" ||
            row.job?.operation === "update" ||
            row.job?.operation === "verify-files") && (
            <Tooltip label="Open in Logs">
              <ActionIcon size="sm" variant="subtle" aria-label="Open in Logs" onClick={() => props.onOpenInLogs()}>
                <FileText size={14} />
              </ActionIcon>
            </Tooltip>
          )}
        {(row.canMoveUp || row.canMoveDown) && (
          <span className={classes.reorderGroup}>
            <Tooltip label="Move up in queue">
              <ActionIcon
                size="sm"
                variant="subtle"
                className={row.canMoveUp ? classes.reorderActionReady : undefined}
                aria-label="Move up in queue"
                disabled={!row.canMoveUp}
                onClick={() => props.onMoveUp()}
              >
                <ArrowUp size={14} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Move down in queue">
              <ActionIcon
                size="sm"
                variant="subtle"
                className={row.canMoveDown ? classes.reorderActionReady : undefined}
                aria-label="Move down in queue"
                disabled={!row.canMoveDown}
                onClick={() => props.onMoveDown()}
              >
                <ArrowDown size={14} />
              </ActionIcon>
            </Tooltip>
          </span>
        )}
        {row.kind === "paused" && (
          <Tooltip label="Resume">
            <ActionIcon
              size="sm"
              color="ok"
              variant="subtle"
              aria-label="Resume download"
              onClick={() => props.onResume()}
            >
              <Play size={14} weight="fill" />
            </ActionIcon>
          </Tooltip>
        )}
        {(row.kind === "attention" || row.kind === "cancelled" || row.kind === "interrupted") &&
          row.job?.nextActions.includes("retry") === true && (
            <Tooltip label="Retry">
              <ActionIcon
                size="sm"
                color="ok"
                variant="subtle"
                aria-label="Retry download"
                onClick={() => props.onRetry()}
              >
                <ArrowCounterClockwise size={14} />
              </ActionIcon>
            </Tooltip>
          )}
        {(row.kind === "attention" || row.kind === "cancelled" || row.kind === "interrupted") &&
          row.job?.nextActions.includes("dismiss") === true && (
            <Tooltip label="Dismiss">
              <ActionIcon size="sm" variant="subtle" aria-label="Dismiss download" onClick={() => props.onDismiss()}>
                <X size={14} />
              </ActionIcon>
            </Tooltip>
          )}
        {row.kind === "active" && row.usesLiveCancel && (
          <span data-download-live-action>
            <Tooltip label={row.canPause ? "Pause" : "Cancel"}>
              <ActionIcon
                size="sm"
                color={row.canPause ? "attention" : "red"}
                variant="subtle"
                aria-label={row.canPause ? "Pause download" : "Cancel download"}
                onClick={() => props.onCancel()}
              >
                {row.canPause ? <Pause size={14} weight="fill" /> : <ProhibitInset size={14} />}
              </ActionIcon>
            </Tooltip>
          </span>
        )}
        {(row.kind === "queued" || row.kind === "paused") && (
          <Tooltip label={row.canPause ? "Pause" : "Cancel"}>
            <ActionIcon
              size="sm"
              color={row.canPause ? "attention" : "red"}
              variant="subtle"
              aria-label={row.canPause ? "Pause download" : "Cancel download"}
              onClick={() => props.onCancel()}
            >
              {row.canPause ? <Pause size={14} weight="fill" /> : <ProhibitInset size={14} />}
            </ActionIcon>
          </Tooltip>
        )}
      </span>
    </div>
  );
}
