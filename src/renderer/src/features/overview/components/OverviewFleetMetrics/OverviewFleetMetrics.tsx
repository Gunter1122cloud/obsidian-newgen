import type { ReactElement } from "react";
import { useNewGenVisualPreferences } from "@app/NewGenVisualPreferences";
import { ArrowsClockwise, Info, PlayCircle, StopCircle, Warning } from "@phosphor-icons/react";
import { ActionIcon } from "@mantine/core";
import { MapEmblem } from "@ui/MapEmblem/MapEmblem";
import { AppMetricCard } from "@ui/AppMetricCard/AppMetricCard";
import type { AttentionIssue } from "../../model/attentionIssues";
import type { OverviewFleetFilter, OverviewFleetStats } from "../../model/overviewFleetMetrics";
import { toggleOverviewFleetFilter } from "../../model/overviewFleetMetrics";
import { AttentionIssuesPopover } from "../AttentionIssuesPopover/AttentionIssuesPopover";
import classes from "./OverviewFleetMetrics.module.css";

interface Props {
  stats: OverviewFleetStats;
  fleetName?: string;
  attentionIssues: AttentionIssue[];
  fleetFilter: OverviewFleetFilter;
  onFleetFilter: (next: OverviewFleetFilter) => void;
}

export function OverviewFleetMetrics(props: Props): ReactElement {
  const { text } = useNewGenVisualPreferences();
  const setFilter = (next: OverviewFleetFilter) => {
    props.onFleetFilter(toggleOverviewFleetFilter(props.fleetFilter, next));
  };

  return (
    <div className={classes.strip} data-overview-fleet-metrics>
      <div className={classes.identity}>
        <MapEmblem mapId="" className={classes.fleetEmblem} />
        <div className={classes.identityCopy}>
          <strong title={props.fleetName}>{props.fleetName || text("Server fleet", "Szerverflotta")}</strong>
          <span>
            ARK: Survival Ascended · {props.stats.enabledCount} {text("enabled maps", "aktív map")}
          </span>
        </div>
      </div>
      <div className={classes.instruments}>
        <div className={classes.cell}>
          <AppMetricCard
            label={text("Running", "Fut")}
            icon={<PlayCircle size={20} weight="duotone" />}
            value={String(props.stats.runningCount)}
            active={props.fleetFilter === "running"}
            onClick={() => setFilter("running")}
          />
        </div>
        <div className={classes.cell}>
          <AppMetricCard
            label={text("Stopped", "Leállítva")}
            icon={<StopCircle size={20} weight="duotone" />}
            value={String(props.stats.stoppedCount)}
            active={props.fleetFilter === "stopped"}
            onClick={() => setFilter("stopped")}
          />
        </div>
        <div className={classes.cell}>
          <AppMetricCard
            label={text("Needs attention", "Figyelmet igényel")}
            icon={<Warning size={20} weight="duotone" />}
            value={String(props.stats.attentionCount)}
            tone="warning"
            active={props.fleetFilter === "attention"}
            onClick={() => setFilter("attention")}
          />
          <AttentionIssuesPopover
            issues={props.attentionIssues}
            target={
              <ActionIcon
                className={classes.attentionInfo}
                variant="subtle"
                color="attention"
                size="sm"
                radius="sm"
                aria-label={text("Show servers that need attention", "Figyelmet igénylő szerverek megjelenítése")}
                data-attention-count={props.attentionIssues.length || undefined}
              >
                <Info size={14} weight="bold" />
              </ActionIcon>
            }
          />
        </div>
        <div className={classes.cell}>
          <AppMetricCard
            label={text("Updates available", "Frissítés elérhető")}
            icon={<ArrowsClockwise size={20} weight="duotone" />}
            value={String(props.stats.updatesCount)}
            tone="warning"
            active={props.fleetFilter === "updates"}
            onClick={() => setFilter("updates")}
          />
        </div>
      </div>
    </div>
  );
}
