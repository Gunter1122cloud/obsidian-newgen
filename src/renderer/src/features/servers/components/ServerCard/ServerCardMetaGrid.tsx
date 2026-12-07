import { Clock, Cpu, Memory, PuzzlePiece, ShareNetwork, Tag, Users } from "@phosphor-icons/react";
import { useEffect, useState, type ReactElement } from "react";
import { formatServerUptime } from "@shared/server/server-uptime";
import { useNewGenVisualPreferences } from "@app/NewGenVisualPreferences";
import type { ProcessMetricsUpdatedPush } from "@shared/ipc";
import type { ServerProfile, ServerStatus } from "@shared/types";
import { formatMapDisplayName } from "@shared/asa/map-identity";
import type { PlayerListState } from "@features/server-workspace/components/RconPanel/PlayerListSection";
import {
  formatCpuPercent,
  formatServerRamCpuMeta,
  formatWorkingSet,
} from "@features/servers/model/serverCardProcessMeta";
import { formatServerSurvivorMeta, resolveServerSurvivorCount } from "@features/servers/model/serverCardSurvivorMeta";
import { ServerCardMetaItem } from "./ServerCardMetaItem";
import { META_GRID_ATTR } from "./serverCardTestIds";
import classes from "./ServerCard.module.css";

interface Props {
  server: ServerProfile;
  status: ServerStatus;
  localVersion: string | null;
  versionMetaTone: "muted" | "ok" | "attention" | "busy" | "default";
  versionRefreshHint: string | null;
  /**
   * Overview passes the ListPlayers cache entry (`null` = no sample yet / empty).
   * Omit (`undefined`) outside Overview so the Survivors column is hidden — do not
   * collapse with `!= null`, or cards without a wired cache would show a false `–`.
   */
  playerList?: PlayerListState | null;
  /**
   * Overview passes process samples (`null` = no sample yet). Omit outside Overview
   * so the RAM / CPU column stays hidden (#302).
   */
  processMetrics?: ProcessMetricsUpdatedPush | null;
  overview?: boolean;
  startedAt?: string | null;
}

function UptimeReadout({ startedAt }: { startedAt: string }): ReactElement {
  const [now, setNow] = useState(() => Date.now());
  const { language } = useNewGenVisualPreferences();
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  const value = formatServerUptime(startedAt, now);
  return (
    <ServerCardMetaItem
      label="Uptime"
      icon={<Clock size={16} />}
      value={language === "hu" ? value.replace("d", "n").replace("h", "ó").replace("m", "p") : value}
    />
  );
}

export function ServerCardMetaGrid(props: Props): ReactElement {
  const { text } = useNewGenVisualPreferences();
  // `!== undefined` (not `!= null`): null still shows Survivors as `–`.
  const survivorCount =
    props.playerList !== undefined
      ? resolveServerSurvivorCount({
          status: props.status,
          survivorList: props.playerList,
        })
      : null;
  const survivorsMeta =
    props.playerList !== undefined
      ? formatServerSurvivorMeta({
          status: props.status,
          survivorList: props.playerList,
          maxPlayers: props.server.maxPlayers,
        })
      : null;
  const survivorsMetaTone = survivorCount != null && survivorCount > 0 ? "ok" : "default";

  const ramCpuMeta =
    props.processMetrics !== undefined
      ? formatServerRamCpuMeta({
          status: props.status,
          metrics: props.processMetrics,
        })
      : null;

  if (props.overview === true) {
    const active = props.status === "running" || props.status === "starting";
    const sample = active && props.processMetrics?.error == null ? props.processMetrics : null;
    if (!active) {
      // A stopped server has no live readings: four dashes said nothing. Show what the
      // operator checks before starting it instead (slots, mods, cluster, build).
      return (
        <div className={classes.metaGrid} {...{ [META_GRID_ATTR]: true }} data-meta-cols="8" data-overview-offline>
          <div className={classes.telemetryRail}>
            <ServerCardMetaItem
              label="Slots"
              value={props.server.maxPlayers > 0 ? String(props.server.maxPlayers) : "–"}
              icon={<Users size={16} />}
            />
            <ServerCardMetaItem
              label="Mods"
              value={String(props.server.mods.length)}
              icon={<PuzzlePiece size={16} />}
            />
            <ServerCardMetaItem
              label="Cluster"
              value={props.server.clusterId ?? "–"}
              tooltip={props.server.clusterId}
              icon={<ShareNetwork size={16} />}
            />
            <ServerCardMetaItem
              label="Version"
              value={props.localVersion ?? "–"}
              tone={props.versionMetaTone}
              hint={props.versionRefreshHint}
              icon={<Tag size={16} />}
            />
          </div>
          <details className={classes.commandDisclosure}>
            <summary>{text("Details", "Részletek")}</summary>
            <div className={classes.commandDetails}>
              <ServerCardMetaItem
                label="Map"
                value={formatMapDisplayName(props.server.map)}
                tooltip={props.server.map}
              />
            </div>
          </details>
        </div>
      );
    }
    return (
      <div className={classes.metaGrid} {...{ [META_GRID_ATTR]: true }} data-meta-cols="8" data-overview-telemetry>
        <div className={classes.telemetryRail}>
          <ServerCardMetaItem
            label="Survivors"
            value={survivorsMeta ?? "–"}
            tone={survivorsMetaTone}
            icon={<Users size={16} />}
          />
          <ServerCardMetaItem label="CPU" value={formatCpuPercent(sample?.cpuPercent)} icon={<Cpu size={16} />} />
          <ServerCardMetaItem
            label="RAM"
            value={formatWorkingSet(sample?.workingSetBytes)}
            icon={<Memory size={16} />}
          />
          {active && props.startedAt ? (
            <UptimeReadout startedAt={props.startedAt} />
          ) : (
            <ServerCardMetaItem label="Uptime" value="–" icon={<Clock size={16} />} />
          )}
        </div>
        <details className={classes.commandDisclosure}>
          <summary>{text("Details", "Részletek")}</summary>
          <div className={classes.commandDetails}>
            <ServerCardMetaItem label="Map" value={formatMapDisplayName(props.server.map)} tooltip={props.server.map} />
            <ServerCardMetaItem label="Cluster" value={props.server.clusterId ?? "–"} />
            <ServerCardMetaItem label="Mods" value={String(props.server.mods.length)} />
            <ServerCardMetaItem
              label="Version"
              value={props.localVersion ?? "–"}
              tone={props.versionMetaTone}
              hint={props.versionRefreshHint}
            />
          </div>
        </details>
      </div>
    );
  }

  let metaCols = 4;
  if (survivorsMeta != null) metaCols += 1;
  if (ramCpuMeta != null) metaCols += 1;

  // The card itself owns the open click, so this is plain content: wrapping it in
  // an `aria-hidden` hit button used to hide Map / Cluster / Mods / Version from
  // assistive tech. Version hints stay mouse/hover (#477).
  return (
    <div className={classes.metaGrid} {...{ [META_GRID_ATTR]: true }} data-meta-cols={String(metaCols)}>
      <ServerCardMetaItem label="Map" value={formatMapDisplayName(props.server.map)} tooltip={props.server.map} />
      <ServerCardMetaItem label="Cluster" value={props.server.clusterId ?? "–"} />
      <ServerCardMetaItem label="Mods" value={String(props.server.mods.length)} />
      {survivorsMeta != null ? (
        <ServerCardMetaItem label="Survivors" value={survivorsMeta} tone={survivorsMetaTone} />
      ) : null}
      {ramCpuMeta != null ? <ServerCardMetaItem label="RAM / CPU" value={ramCpuMeta} /> : null}
      <ServerCardMetaItem
        label="Version"
        value={props.localVersion ?? "–"}
        tone={props.versionMetaTone}
        hint={props.versionRefreshHint}
      />
    </div>
  );
}
