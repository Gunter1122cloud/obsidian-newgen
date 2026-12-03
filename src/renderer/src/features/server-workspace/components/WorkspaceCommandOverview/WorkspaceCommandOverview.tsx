import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import { Button, Group, Text } from "@mantine/core";
import { CalendarBlank, Clock, Cpu, Database, FileText, Memory, Pulse, Users, Lightning } from "@phosphor-icons/react";
import { useNewGenVisualPreferences } from "@app/NewGenVisualPreferences";
import { useMaintenancePanel } from "@features/maintenance/hooks/useMaintenancePanel";
import { formatCpuPercent, formatWorkingSet } from "@features/servers/model/serverCardProcessMeta";
import { formatServerSurvivorMeta } from "@features/servers/model/serverCardSurvivorMeta";
import { formatServerUptime } from "@shared/server/server-uptime";
import { resolveDisplayedServerVersion } from "@shared/server/server-version-display";
import type { ProcessMetricsUpdatedPush } from "@shared/ipc";
import type {
  AppEvent,
  ServerInstallationInfo,
  ServerProfile,
  ServerRuntimeInfo,
  ServerStopProgress,
} from "@shared/types";
import type { PlayerListState } from "../RconPanel/PlayerListSection";
import classes from "./WorkspaceCommandOverview.module.css";

interface Props {
  server: ServerProfile;
  runtime: ServerRuntimeInfo | null;
  events: AppEvent[];
  stopProgress: ServerStopProgress | null;
  startBusy: boolean;
  filesJobActive: boolean;
  filesJobLabel: string | null;
  onOpenSchedules: () => void;
  onOpenLogs: () => void;
  quickActions: ReactNode;
}

/** Read-only view of the existing per-server policy and runtime; edits remain in their original tabs. */
export function WorkspaceCommandOverview(props: Props): ReactElement {
  const { language, text } = useNewGenVisualPreferences();
  const panel = useMaintenancePanel(props.server.id);
  const policy = panel.error === null && panel.policy?.serverId === props.server.id ? panel.policy : null;
  const status = props.runtime?.status ?? "stopped";
  const locale = language === "hu" ? "hu-HU" : "en-GB";
  const nextAt = policy?.nextRestartAt == null ? null : new Date(policy.nextRestartAt);
  const nextLabel =
    nextAt !== null && Number.isFinite(nextAt.getTime())
      ? new Intl.DateTimeFormat(locale, {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }).format(nextAt)
      : "–";
  const operation =
    props.stopProgress?.label ||
    (props.filesJobActive
      ? props.filesJobLabel || text("File operation in progress", "Fájlművelet folyamatban")
      : null) ||
    (policy?.countdownPhase === "restarting" ? text("Restarting…", "Újraindítás…") : null) ||
    (policy?.countdownPhase === "updating" ? text("Updating…", "Frissítés…") : null) ||
    (policy?.countdownPhase === "wiping" ? text("Wild wipe in progress", "Vad dinók törlése folyamatban") : null) ||
    (props.runtime?.asaApiLoading ? text("Loading Ark Server API", "ARK Server API betöltése") : null) ||
    (props.startBusy || status === "starting"
      ? text("Start / restart in progress", "Indítás / újraindítás folyamatban")
      : null) ||
    (status === "stopping" ? text("Stopping…", "Leállítás…") : null);
  const events = props.events
    .filter((event) => event.serverId === props.server.id)
    .sort((a, b) => b.id - a.id)
    .slice(0, 5);
  const onOff = (enabled: boolean | undefined) =>
    enabled === undefined ? "–" : enabled ? text("On", "Be") : text("Off", "Ki");
  const schedules = [
    { label: text("Scheduled restart", "Ütemezett újraindítás"), value: onOff(policy?.restartEnabled) },
    { label: text("Wild dino wipe", "Vad dinók törlése"), value: onOff(policy?.wipeEnabled) },
    { label: text("Automatic server update", "Automatikus szerverfrissítés"), value: onOff(policy?.updateEnabled) },
    {
      label: text("Additional restart timers", "További restartidőzítők"),
      value:
        policy === null ? "–" : String((policy.additionalRestartTimers ?? []).filter((timer) => timer.enabled).length),
    },
  ];
  return (
    <div className={classes.deck} data-monolith-map-overview>
      <div className={classes.pair} data-command-row="actions">
        <section className={classes.panel} data-panel-kind="actions">
          <h2>
            <Lightning size={20} />
            {text("Quick actions", "Gyors műveletek")}
          </h2>
          {props.quickActions}
        </section>
        <section className={`${classes.panel} ${classes.nextRestart}`}>
          <h2>
            <Clock size={20} />
            {text("Next restart", "Következő újraindítás")}
          </h2>
          <div className={classes.restartTime}>
            <Clock size={34} aria-hidden />
            <Text className={classes.nextAt} data-next-restart>
              {nextLabel}
            </Text>
          </div>
          <Text size="sm" c="dimmed">
            {panel.error ??
              (policy === null
                ? text("Loading schedule…", "Ütemezés betöltése…")
                : policy.schedulePaused
                  ? text("Schedule paused", "Ütemezés szünetel")
                  : policy.restartEnabled
                    ? text("Scheduled restart", "Ütemezett újraindítás")
                    : text("No restart scheduled", "Nincs ütemezett újraindítás"))}
          </Text>
        </section>
      </div>
      <div className={classes.pair} data-command-row="schedule">
        <section className={classes.panel} data-panel-kind="schedule">
          <Group justify="space-between" align="center" wrap="wrap" className={classes.panelHeading}>
            <h2>
              <CalendarBlank size={20} />
              {text("Schedules", "Ütemezés")} · {props.server.name}
            </h2>
            <Button size="xs" variant="default" onClick={props.onOpenSchedules}>
              {text("Edit schedules", "Ütemezés szerkesztése")}
            </Button>
          </Group>
          {schedules.map((row) => (
            <div className={classes.scheduleRow} key={row.label}>
              <span>{row.label}</span>
              <strong>{row.value}</strong>
            </div>
          ))}
        </section>
        <div className={classes.stack}>
          <section className={classes.panel} data-panel-kind="operation">
            <h2>
              <Pulse size={20} />
              {text("Operation status", "Művelet állapota")} · {props.server.name}
            </h2>
            <div
              className={classes.operation}
              role="status"
              data-active={operation !== null || undefined}
              data-state={operation !== null ? "busy" : props.runtime?.lastError ? "error" : undefined}
            >
              <span className={classes.operationGlyph} aria-hidden>
                {operation !== null ? <Clock size={28} /> : <Pulse size={28} />}
              </span>
              <Text fw={600}>{operation ?? text("No active operation", "Nincs aktív művelet")}</Text>
            </div>
            {props.runtime?.lastError && (
              <Text size="xs" c="red">
                {props.runtime.lastError}
              </Text>
            )}
          </section>
        </div>
      </div>
      <section className={`${classes.panel} ${classes.logPanel}`}>
        <Group justify="space-between" align="center" wrap="wrap" className={classes.panelHeading}>
          <h2>
            <FileText size={20} />
            {text("Recent server events", "Legutóbbi szerveresemények")}
          </h2>
          <Button size="xs" variant="default" onClick={props.onOpenLogs}>
            {text("Open logs", "Napló megnyitása")}
          </Button>
        </Group>
        <div className={classes.log}>
          {events.length === 0 ? (
            <Text size="sm" c="dimmed">
              {text("No recorded events", "Nincs rögzített esemény")}
            </Text>
          ) : (
            events.map((event) => (
              <div key={event.id} className={classes.logLine} data-severity={event.severity}>
                <time>{new Date(event.createdAt).toLocaleTimeString(locale)}</time>
                <span className={classes.logLevel}>
                  {event.severity === "error"
                    ? text("Error", "Hiba")
                    : event.severity === "warning"
                      ? text("Warning", "Figyelem")
                      : "Info"}
                </span>
                <span>{event.message}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

interface TelemetryProps {
  server: ServerProfile;
  runtime: ServerRuntimeInfo | null;
  installation: ServerInstallationInfo | null;
  playerList: PlayerListState | null;
  processMetrics: ProcessMetricsUpdatedPush | null;
}

/** Same live inputs as the map overview, rendered directly below its masthead. */
export function WorkspaceCommandTelemetry(props: TelemetryProps): ReactElement {
  const { text } = useNewGenVisualPreferences();
  const status = props.runtime?.status ?? "stopped";
  const live = status === "running" || status === "starting";
  const sample = live && props.processMetrics?.error == null ? props.processMetrics : null;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (status !== "running") return;
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [status]);
  const metrics = [
    {
      icon: Users,
      label: text("Players", "Játékosok"),
      value: formatServerSurvivorMeta({
        status,
        survivorList: props.playerList,
        maxPlayers: props.server.maxPlayers,
      }),
    },
    { icon: Cpu, label: "CPU", value: formatCpuPercent(sample?.cpuPercent) },
    { icon: Memory, label: "RAM", value: formatWorkingSet(sample?.workingSetBytes) },
    {
      icon: Clock,
      label: text("Uptime", "Üzemidő"),
      value: status === "running" ? formatServerUptime(props.runtime?.startedAt, now) : "–",
    },
    {
      icon: Database,
      label: text("Version", "Verzió"),
      value: resolveDisplayedServerVersion(props.installation) ?? "–",
    },
  ];
  return (
    <section className={classes.metrics} aria-label={text("Live telemetry", "Élő telemetria")}>
      {metrics.map(({ icon: Icon, label, value }) => (
        <div className={classes.metric} key={label} data-telemetry-metric={label}>
          <Icon size={24} aria-hidden />
          <div>
            <Text size="xs" c="dimmed">
              {label}
            </Text>
            <Text fw={700} className={classes.metricValue}>
              {value}
            </Text>
          </div>
        </div>
      ))}
    </section>
  );
}
