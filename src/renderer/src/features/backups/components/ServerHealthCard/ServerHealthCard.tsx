import type { ReactElement } from "react";
import { ArrowSquareOut, FloppyDisk, FolderOpen, HardDrives } from "@phosphor-icons/react";
import { Button, Group, NumberInput, Stack, Text, Title, Tooltip } from "@mantine/core";
import { AppSurfaceCard } from "@ui/AppSurfaceCard/AppSurfaceCard";
import { AppSwitch } from "@ui/AppSwitch/AppSwitch";
import { MapArtThumb } from "@ui/MapArtThumb/MapArtThumb";
import { PathField } from "@ui/PathField/PathField";
import { ReadonlyPath } from "@ui/ReadonlyPath/ReadonlyPath";
import { StatusWord } from "@ui/StatusWord/StatusWord";
import type { BackupServerHealth, ServerProfile } from "@shared/types";
import type { BackupPolicyDraft } from "../../backupPolicyDraft";
import { BACKUP_PROTECT_HELP_TOOLTIP } from "../../model/serverBackupPanelModel";
import { backupHealthLabel, backupHealthTooltip, formatBackupBytes } from "../../model/backupsPageModel";
import {
  formatBackupKindLabel,
  formatBackupTypeLabel,
  formatBackupWhenLabel,
} from "../../model/serverBackupPanelModel";
import classes from "../../BackupsPage.module.css";

export interface ServerHealthCardProps {
  row: BackupServerHealth;
  draft: BackupPolicyDraft | undefined;
  expanded: boolean;
  busy: boolean;
  browsing: boolean;
  server: ServerProfile | undefined;
  onToggleExpand: () => void;
  onOpenDestination: () => void;
  onOpenServer: () => void;
  onBrowse: () => void;
  onDraftChange: (draft: BackupPolicyDraft) => void;
  onSave: () => void;
}

function healthTone(health: BackupServerHealth["health"]): "ok" | "warn" | "danger" | "neutral" {
  if (health === "ok") return "ok";
  if (health === "warning") return "warn";
  if (health === "critical") return "danger";
  return "neutral";
}

function HealthChip(props: { label: string; value: string; tone?: "danger" }): ReactElement {
  return (
    <span className={classes.healthChip} data-tone={props.tone}>
      <span className={classes.healthChipLabel}>{props.label}</span>
      <span className={classes.healthChipValue}>{props.value}</span>
    </span>
  );
}

export function ServerHealthCard(props: ServerHealthCardProps): ReactElement {
  const { row, draft, server } = props;
  const mapModId = server?.mapModId ?? null;
  return (
    <AppSurfaceCard radius={0} className={classes.healthCard} data-backup-health={row.health}>
      <Stack gap="sm">
        <div className={classes.healthHead}>
          {server !== undefined ? (
            <MapArtThumb
              mapId={server.map}
              mapModId={mapModId}
              modThumbnailUrl={mapModId !== null ? (server.modMetadataCache?.[mapModId]?.thumbnailUrl ?? null) : null}
              size="lg"
              shape="rounded"
              decorative
              className={classes.healthThumb}
            />
          ) : (
            <span className={classes.healthThumbFallback} aria-hidden>
              <HardDrives size={22} />
            </span>
          )}
          <div className={classes.healthIdentity}>
            <Group gap="xs" wrap="wrap">
              <Title order={4}>{row.serverName}</Title>
              {server?.enabled === false && (
                <Text size="xs" c="dimmed">
                  Inactive
                </Text>
              )}
              <Tooltip label={backupHealthTooltip(row.health)} multiline maw={320} withArrow>
                <StatusWord tone={healthTone(row.health)}>{backupHealthLabel(row.health)}</StatusWord>
              </Tooltip>
            </Group>
            <Text size="sm" className={classes.healthLatest}>
              {row.latest === null ? (
                "No backup yet"
              ) : (
                <>
                  <strong>{formatBackupWhenLabel(row.latest.createdAt).primary}</strong>
                  {` · ${formatBackupKindLabel(row.latest.kind)} · ${formatBackupTypeLabel(row.latest.type)} · ${row.latest.status}`}
                </>
              )}
            </Text>
            <div className={classes.healthChips}>
              <HealthChip label="World" value={String(row.counts.world)} />
              <HealthChip label="Players" value={String(row.counts.players)} />
              <HealthChip label="INI" value={String(row.counts.ini)} />
              <HealthChip label="Used" value={formatBackupBytes(row.usedBytes)} />
              <HealthChip label="Schedule" value={row.policy.enabled ? `${row.policy.intervalMinutes}m` : "off"} />
              {row.counts.failed24h > 0 && (
                <HealthChip label="Failed 24h" value={String(row.counts.failed24h)} tone="danger" />
              )}
            </div>
            <div className={classes.healthDestination}>
              <Text size="xs" c="dimmed" span>
                Destination
              </Text>
              <ReadonlyPath value={row.resolvedRoot} compact />
            </div>
          </div>
          <Group gap="xs" className={classes.healthActions}>
            <Button variant="default" leftSection={<ArrowSquareOut size={16} />} onClick={props.onOpenServer}>
              Open in server
            </Button>
            <Button
              variant="subtle"
              leftSection={<FolderOpen size={16} />}
              onClick={props.onOpenDestination}
              disabled={props.busy}
            >
              Open destination
            </Button>
            <Button variant="subtle" color="gray" onClick={props.onToggleExpand}>
              {props.expanded ? "Hide settings" : "Edit settings"}
            </Button>
            {props.expanded && draft !== undefined ? (
              <Button leftSection={<FloppyDisk size={16} />} loading={props.busy} onClick={props.onSave}>
                Save
              </Button>
            ) : null}
          </Group>
        </div>

        {props.expanded && draft !== undefined && (
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              Destination is the shared archive root for world, player, and INI backups. Schedule applies to world only;
              Players and INI use their own triggers and retain counts.
            </Text>
            <PathField
              className={classes.dirField}
              label="Backup destination"
              description={
                draft.backupDir === null || draft.backupDir.length === 0
                  ? `Default: ${props.server?.installDir ?? ""}\\Backups`
                  : `Effective: ${row.resolvedRoot}`
              }
              value={draft.backupDir ?? ""}
              placeholder={`${props.server?.installDir ?? ""}\\Backups`}
              busy={props.browsing}
              clearable
              onChange={(value) =>
                props.onDraftChange({
                  ...draft,
                  backupDir: value.trim().length > 0 ? value : null,
                })
              }
              onBrowse={props.onBrowse}
            />
            <Group align="flex-end" gap="md" wrap="wrap">
              <AppSwitch
                label="Enable scheduled world backups"
                checked={draft.enabled}
                onCheckedChange={(checked) =>
                  props.onDraftChange({
                    ...draft,
                    enabled: checked,
                  })
                }
              />
              <NumberInput
                label="Interval (minutes)"
                description="Min 5 · default 60 · world only"
                min={5}
                max={10_080}
                value={draft.intervalMinutes}
                onChange={(value) =>
                  props.onDraftChange({
                    ...draft,
                    intervalMinutes: typeof value === "number" ? value : draft.intervalMinutes,
                  })
                }
                className={classes.policyField}
              />
              <NumberInput
                label="Keep last world"
                description="Per map"
                min={1}
                max={500}
                value={draft.retainCountWorld}
                onChange={(value) =>
                  props.onDraftChange({
                    ...draft,
                    retainCountWorld: typeof value === "number" ? value : draft.retainCountWorld,
                  })
                }
                className={classes.policyField}
              />
              <NumberInput
                label="Keep last players"
                description="Per player"
                min={1}
                max={500}
                value={draft.retainCountPlayers}
                onChange={(value) =>
                  props.onDraftChange({
                    ...draft,
                    retainCountPlayers: typeof value === "number" ? value : draft.retainCountPlayers,
                  })
                }
                className={classes.policyField}
              />
              <NumberInput
                label="Keep last INI"
                min={1}
                max={500}
                value={draft.retainCountIni}
                onChange={(value) =>
                  props.onDraftChange({
                    ...draft,
                    retainCountIni: typeof value === "number" ? value : draft.retainCountIni,
                  })
                }
                className={classes.policyField}
              />
              <Tooltip label={BACKUP_PROTECT_HELP_TOOLTIP} multiline maw={320} withArrow>
                <span className={classes.protectSwitchHit}>
                  <AppSwitch
                    label="Protect new manual world backups"
                    checked={draft.protectNewManualWorld}
                    onCheckedChange={(checked) =>
                      props.onDraftChange({
                        ...draft,
                        protectNewManualWorld: checked,
                      })
                    }
                  />
                </span>
              </Tooltip>
              <Tooltip label={BACKUP_PROTECT_HELP_TOOLTIP} multiline maw={320} withArrow>
                <span className={classes.protectSwitchHit}>
                  <AppSwitch
                    label="Protect new manual INI backups"
                    checked={draft.protectNewManualIni}
                    onCheckedChange={(checked) =>
                      props.onDraftChange({
                        ...draft,
                        protectNewManualIni: checked,
                      })
                    }
                  />
                </span>
              </Tooltip>
            </Group>
          </Stack>
        )}
      </Stack>
    </AppSurfaceCard>
  );
}
