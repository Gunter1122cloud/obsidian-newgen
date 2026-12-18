import { useNewGenLabel } from "@app/newGenLabels";
import { runWithFinally } from "@renderer/shared/async/runWithFinally";
import type { ReactElement } from "react";
import { ClockCounterClockwise, HardDrives } from "@phosphor-icons/react";
import { Accordion, Badge, Button, Group, Select, Stack, Text, Title, Tooltip } from "@mantine/core";
import { PageScaffold } from "@layout/PageScaffold/PageScaffold";
import type { AppEvent, ServerProfile } from "@shared/types";
import { formatWhenLabel } from "@shared/format-log-datetime";
import { collapseConsecutiveEvents, formatEventMessageForDisplay } from "@shared/event-details";
import { isAuditEvent } from "@shared/audit/operator-action";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppAlert } from "@ui/AppAlert/AppAlert";
import { EmptyState } from "@ui/EmptyState/EmptyState";
import { LoadingState } from "@ui/LoadingState/LoadingState";
import { AppPageHeader } from "@ui/AppPageHeader/AppPageHeader";
import { SearchField } from "@ui/SearchField/SearchField";
import { appContentPaneClass, appFlatRowClass, withAppSurface } from "@ui/AppSurface/appSurfaceClassName";
import { EventDetailsBody } from "./EventDetailsBody";
import { EventSeverityMark } from "./components/EventSeverityMark/EventSeverityMark";
import type { ServerLogsFocus } from "./ServerLogsPanel";
import classes from "./LogsPage.module.css";

type SeverityFilter = "problems" | "all" | "error" | "warning" | "info" | "actions";

const FLEET_EVENT_LIMIT = 1000;
type TimeFilter = "24h" | "7d" | "all";

interface Props {
  servers: ServerProfile[];
  onOpenServerLogs: (serverId: string, focus?: ServerLogsFocus) => void;
}

function focusForEvent(event: AppEvent): ServerLogsFocus {
  return {
    section: "events",
    eventId: event.id,
  };
}

export function LogsPage(props: Props): ReactElement {
  const tr = useNewGenLabel();
  const [fleetEvents, setFleetEvents] = useState<AppEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("all");
  const [timeFilter, setTimeFilter] = useState<TimeFilter>("24h");
  const [search, setSearch] = useState("");
  const [expandedEventId, setExpandedEventId] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);

  const exportCsv = async () => {
    setExporting(true);
    setExportNote(null);
    await runWithFinally(
      async () => {
        const result = await window.api.exportEventsCsv(FLEET_EVENT_LIMIT, severityFilter === "actions");
        if (!result.ok) {
          setError(result.error ?? "Could not export events");
          return;
        }
        if (result.data !== null) setExportNote(`${result.data.rows} → ${result.data.path}`);
      },
      () => setExporting(false),
    );
  };

  const serverById = useMemo(() => {
    const map = new Map<string, ServerProfile>();
    for (const server of props.servers) {
      map.set(server.id, server);
    }
    return map;
  }, [props.servers]);

  const loadGenerationRef = useRef(0);
  const loadFleet = async (opts?: { cancelled?: () => boolean }) => {
    const generation = ++loadGenerationRef.current;
    setLoading(true);
    setError(null);
    await runWithFinally(
      async () => {
        const result = await window.api.recentEvents(FLEET_EVENT_LIMIT);
        if (opts?.cancelled?.() || generation !== loadGenerationRef.current) return;
        if (!result.ok) {
          setFleetEvents([]);
          setError(result.error ?? "Could not load events across servers");
          return;
        }
        setFleetEvents(result.data);
      },
      () => {
        if (generation === loadGenerationRef.current) {
          setLoading(false);
        }
      },
    );
  };

  // Mount / explicit Reload only — do not key on props.servers (#163).
  // App may refresh the profile list while this page is open; servers is a
  // name lookup for the fleet table, not a signal to re-fetch recentEvents.
  useEffect(() => {
    let cancelled = false;
    void loadFleet({ cancelled: () => cancelled });
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredFleetEvents = useMemo(() => {
    const now = Date.now();
    const cutoffMs =
      timeFilter === "24h" ? now - 24 * 60 * 60 * 1000 : timeFilter === "7d" ? now - 7 * 24 * 60 * 60 * 1000 : null;
    const query = search.trim().toLowerCase();

    return fleetEvents.filter((event) => {
      if (cutoffMs !== null) {
        const ts = new Date(event.createdAt).getTime();
        if (!Number.isFinite(ts) || ts < cutoffMs) return false;
      }
      if (severityFilter === "actions") {
        if (!isAuditEvent(event)) return false;
      } else if (severityFilter === "problems") {
        if (event.severity !== "error" && event.severity !== "warning") return false;
      } else if (severityFilter !== "all" && event.severity !== severityFilter) {
        return false;
      }
      if (query.length > 0) {
        const serverName = event.serverId !== null ? (serverById.get(event.serverId)?.name ?? "") : "";
        const haystack = `${serverName} ${event.type} ${event.message}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [fleetEvents, timeFilter, severityFilter, search, serverById]);

  const collapsedFleetEvents = useMemo(() => collapseConsecutiveEvents(filteredFleetEvents), [filteredFleetEvents]);

  return (
    <PageScaffold title="Logs" fillViewport edgeToEdge framed showHeader={false}>
      <div className={classes.pageShell} data-logs-page>
        <AppPageHeader
          title="Logs"
          actions={
            <Group gap="sm">
              <Button variant="default" onClick={() => void exportCsv()} disabled={exporting}>
                {tr("Export CSV")}
              </Button>
              <Button variant="default" onClick={() => void loadFleet()} disabled={loading}>
                {tr("Reload")}
              </Button>
            </Group>
          }
        />

        <Stack gap="sm" className={classes.logsContent}>
          {error !== null && <AppAlert color="red">{error}</AppAlert>}
          {exportNote !== null && (
            <AppAlert color="green">
              {tr("CSV exported")}: {exportNote}
            </AppAlert>
          )}

          <div className={withAppSurface(appContentPaneClass, classes.fillPanel)}>
            <Stack gap="sm" className={classes.panelStack}>
              <Group justify="space-between" align="flex-end" wrap="wrap" gap="sm">
                <Title order={3}>{tr("Activity across servers")}</Title>
                <Group gap="sm" wrap="wrap">
                  <Select
                    aria-label={tr("Severity filter")}
                    value={severityFilter}
                    allowDeselect={false}
                    onChange={(value) => setSeverityFilter((value as SeverityFilter) ?? "all")}
                    data={[
                      { value: "all", label: tr("All severity") },
                      { value: "problems", label: tr("Problems") },
                      { value: "actions", label: tr("Operator actions") },
                      { value: "error", label: tr("Errors") },
                      { value: "warning", label: tr("Warnings") },
                      { value: "info", label: tr("Info") },
                    ]}
                    w={160}
                  />
                  <Select
                    aria-label={tr("Time filter")}
                    value={timeFilter}
                    allowDeselect={false}
                    onChange={(value) => setTimeFilter((value as TimeFilter) ?? "24h")}
                    data={[
                      { value: "24h", label: tr("Last 24h") },
                      { value: "7d", label: tr("Last 7 days") },
                      { value: "all", label: tr("All time") },
                    ]}
                    w={150}
                  />
                  <SearchField
                    value={search}
                    onChange={setSearch}
                    label={tr("Search events across servers")}
                    placeholder={tr("Search servers, types, or messages.")}
                    className={classes.fleetSearch}
                  />
                </Group>
              </Group>

              {props.servers.length === 0 ? (
                <EmptyState
                  layout="stacked"
                  icon={<HardDrives size={24} />}
                  title={tr("No servers configured yet")}
                  description={tr("Create a server first to see fleet activity here.")}
                />
              ) : loading ? (
                <LoadingState label={tr("events")} />
              ) : filteredFleetEvents.length === 0 ? (
                <EmptyState
                  layout="stacked"
                  icon={<ClockCounterClockwise size={24} />}
                  title={tr(severityFilter === "problems" ? "No problems in this window" : "No matching activity")}
                  description={
                    severityFilter === "problems"
                      ? "No errors or warnings matched the current filters. Switch to “All severity” to see routine activity."
                      : "Try widening the time range or clearing the search."
                  }
                />
              ) : (
                <div className={classes.eventList} data-logs-scroll-region="fleet">
                  <Accordion
                    variant="contained"
                    radius={0}
                    keepMounted={false}
                    transitionDuration={0}
                    value={expandedEventId !== null ? String(expandedEventId) : null}
                    onChange={(value) => {
                      if (value === null) {
                        setExpandedEventId(null);
                        return;
                      }
                      const id = Number(value);
                      setExpandedEventId(Number.isFinite(id) ? id : null);
                    }}
                    classNames={{
                      item: withAppSurface(appFlatRowClass, classes.fleetAccordionItem),
                      control: classes.fleetAccordionControl,
                      panel: classes.eventAccordionPanel,
                    }}
                  >
                    {collapsedFleetEvents.map(({ event, count }) => {
                      const server = event.serverId !== null ? serverById.get(event.serverId) : undefined;
                      const serverName = event.serverId !== null ? (server?.name ?? "Unknown server") : "System";
                      const when = formatWhenLabel(event.createdAt);
                      return (
                        <Accordion.Item
                          key={event.id}
                          value={String(event.id)}
                          data-severity={event.severity}
                          className={expandedEventId === event.id ? classes.eventRowFocused : undefined}
                        >
                          <Accordion.Control>
                            <div className={classes.fleetRow} data-fleet-row>
                              <Tooltip label={when.tooltip}>
                                <Text size="sm" c="dimmed" className={classes.fleetWhen}>
                                  {when.primary}
                                </Text>
                              </Tooltip>
                              <span className={classes.fleetSeverity} data-fleet-severity>
                                <EventSeverityMark severity={event.severity} />
                              </span>
                              <Group gap="xs" wrap="nowrap" className={classes.fleetServer}>
                                <Text size="sm" fw={600} span>
                                  {serverName}
                                </Text>
                                {server?.enabled === false && (
                                  <Badge color="gray" variant="light">
                                    {tr("Inactive")}
                                  </Badge>
                                )}
                              </Group>
                              <Text size="sm" className={classes.fleetMessage}>
                                {formatEventMessageForDisplay(event.message)}
                                {count > 1 ? ` · ×${count}` : ""}
                              </Text>
                            </div>
                          </Accordion.Control>
                          <Accordion.Panel>
                            <EventDetailsBody event={event} />
                            {event.serverId !== null && (
                              <Group justify="flex-end" mt="sm">
                                <Button
                                  variant="default"
                                  onClick={() => props.onOpenServerLogs(event.serverId!, focusForEvent(event))}
                                >
                                  {tr("Open in server")}
                                </Button>
                              </Group>
                            )}
                          </Accordion.Panel>
                        </Accordion.Item>
                      );
                    })}
                  </Accordion>
                </div>
              )}
            </Stack>
          </div>
        </Stack>
      </div>
    </PageScaffold>
  );
}
