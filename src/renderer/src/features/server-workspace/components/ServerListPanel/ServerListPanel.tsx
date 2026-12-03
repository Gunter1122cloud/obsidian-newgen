import type { ReactElement } from "react";
import { CaretRight } from "@phosphor-icons/react";
import { ActionIcon, Group, Text, Tooltip } from "@mantine/core";
import { formatMapDisplayName } from "@shared/asa/map-identity";
import type { ServerProfile, ServerRuntimeInfo } from "@shared/types";
import { useMemo, useState } from "react";
import { useUiDensity } from "@app/AppProviders";
import { useNewGenVisualPreferences } from "@app/NewGenVisualPreferences";
import { ServerListControls } from "@features/servers/components/ServerListControls/ServerListControls";
import { useServerListPreferences } from "@features/servers/hooks/useServerListPreferences";
import { sortServers } from "@features/servers/serverListModel";
import { SearchField } from "@ui/SearchField/SearchField";
import { enabledWorkspaceRailServers, groupServersByCluster } from "../../workspaceLayoutModel";
import { ServerListPanelBody } from "./ServerListPanelBody";
import classes from "./ServerListPanel.module.css";

interface Props {
  servers: ServerProfile[];
  selectedServerId: string;
  statuses: Map<string, ServerRuntimeInfo>;
  onSelectServer: (serverId: string) => void;
  /** Compact icon-rail (#107). */
  iconMode?: boolean;
  /** Explicit Full ↔ Rail toggle (wide layout). */
  onToggleRail?: () => void;
}

export function ServerListPanel(props: Props): ReactElement {
  const { text } = useNewGenVisualPreferences();
  const [search, setSearch] = useState("");
  const [openClusters, setOpenClusters] = useState<Record<string, boolean>>({});
  const { sort, setSort, view, setView } = useServerListPreferences("workspace");
  const iconMode = props.iconMode === true;
  const density = useUiDensity();
  const compact = density === "compact";
  /** Expand control size: compact sm, else md (#233). */
  const expandSize = compact ? "sm" : "md";

  const listed = useMemo(() => enabledWorkspaceRailServers(props.servers), [props.servers]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const base =
      query.length === 0
        ? listed
        : listed.filter((server) =>
            [server.name, server.map, formatMapDisplayName(server.map), server.clusterId ?? ""].some((field) =>
              field.toLowerCase().includes(query),
            ),
          );
    return sortServers(base, sort);
  }, [listed, search, sort]);

  const groups = useMemo(() => groupServersByCluster(filtered), [filtered]);

  function isClusterOpen(key: string): boolean {
    const containsSelected = groups
      .find((group) => group.key === key)
      ?.servers.some((server) => server.id === props.selectedServerId);
    if (containsSelected === true) {
      return true;
    }
    return openClusters[key] !== false;
  }

  function toggleCluster(key: string): void {
    setOpenClusters((prev) => ({
      ...prev,
      [key]: !(prev[key] !== false),
    }));
  }

  return (
    <aside className={classes.panel} data-icon-mode={iconMode || undefined}>
      <div className={classes.header} data-icon-mode={iconMode || undefined}>
        {iconMode ? (
          props.onToggleRail !== undefined && (
            <Tooltip label="Expand server list" position="right" withArrow>
              <ActionIcon
                variant="subtle"
                size={expandSize}
                aria-label="Expand server list"
                onClick={props.onToggleRail}
              >
                <CaretRight size={16} />
              </ActionIcon>
            </Tooltip>
          )
        ) : (
          <>
            <Group justify="space-between" gap="xs" wrap="nowrap">
              <Text className={classes.title}>{text("All servers", "Összes szerver")}</Text>
              {props.onToggleRail !== undefined && (
                <Tooltip label="Collapse server list">
                  <ActionIcon variant="subtle" size="sm" aria-label="Collapse server list" onClick={props.onToggleRail}>
                    <CaretRight size={14} style={{ transform: "rotate(180deg)" }} />
                  </ActionIcon>
                </Tooltip>
              )}
            </Group>
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder={text("Search servers", "Szerverek keresése")}
              label={text("Search servers", "Szerverek keresése")}
              size="xs"
            />
            <div className={classes.listControls}>
              <ServerListControls sort={sort} onSortChange={setSort} view={view} onViewChange={setView} />
            </div>
          </>
        )}
      </div>

      <ServerListPanelBody
        iconMode={iconMode}
        view={view}
        filtered={filtered}
        groups={groups}
        selectedServerId={props.selectedServerId}
        statuses={props.statuses}
        onSelectServer={props.onSelectServer}
        isClusterOpen={isClusterOpen}
        onToggleCluster={toggleCluster}
      />
    </aside>
  );
}
