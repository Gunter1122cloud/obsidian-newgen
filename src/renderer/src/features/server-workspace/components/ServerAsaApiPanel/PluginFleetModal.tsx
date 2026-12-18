import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import { Badge, Button, Checkbox, Group, Loader, Radio, Select, Stack, Table, Text, Tooltip } from "@mantine/core";
import { ArrowClockwise, FolderOpen, Plus, Trash, UploadSimple } from "@phosphor-icons/react";
import { useNewGenLabel } from "@app/newGenLabels";
import type {
  AsaApiPluginDeployResult,
  AsaApiPluginFleetReport,
  AsaApiPluginFleetRow,
} from "@shared/asa-api/asa-api-plugin-fleet";
import { AppAlert } from "@ui/AppAlert/AppAlert";
import { AppPanelModal } from "@ui/AppPanelModal/AppPanelModal";
import {
  buildLabel,
  defaultDeployBuild,
  defaultFleetPlugin,
  deployOutcomeColor,
  deploySummary,
  DEPLOY_OUTCOME_LABEL,
  libraryEntryLabel,
  majorityValue,
} from "./pluginFleetModel";

interface Props {
  opened: boolean;
  onClose: () => void;
  /** Plugin to focus first (e.g. the row the operator came from). */
  initialPlugin: string | null;
  /** Called after a deploy so the per-server panel can refresh its list. */
  onDeployed: () => void;
}

/**
 * Fleet view of one AsaApi plugin: build and config per server, the plugin
 * library, and deploy / roll back of a library build to chosen servers (#60).
 */
export function PluginFleetModal(props: Props): ReactElement {
  const tr = useNewGenLabel();
  const [report, setReport] = useState<AsaApiPluginFleetReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pluginName, setPluginName] = useState<string | null>(null);
  const [buildId, setBuildId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [lastDeploy, setLastDeploy] = useState<AsaApiPluginDeployResult | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const result = await window.api.getAsaApiPluginFleet();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setReport(result.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!props.opened) return;
    setLastDeploy(null);
    setConfirming(false);
    void refresh();
  }, [props.opened, refresh]);

  const row: AsaApiPluginFleetRow | null = useMemo(() => {
    if (report === null) return null;
    const name = defaultFleetPlugin(report.plugins, pluginName ?? props.initialPlugin);
    return report.plugins.find((p) => p.pluginName === name) ?? null;
  }, [report, pluginName, props.initialPlugin]);

  useEffect(() => {
    if (row === null) return;
    setBuildId((current) =>
      current !== null && row.library.some((entry) => entry.buildId === current) ? current : defaultDeployBuild(row),
    );
    setSelected((current) => new Set([...current].filter((id) => row.servers.some((s) => s.serverId === id))));
  }, [row]);

  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  const onAddZip = (): Promise<void> =>
    run(async () => {
      const result = await window.api.addAsaApiPluginLibraryZip();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.data !== null) {
        setPluginName(result.data.pluginName);
        setBuildId(result.data.buildId);
      }
      await refresh();
    });

  const onSnapshot = (serverId: string): Promise<void> =>
    run(async () => {
      if (row === null) return;
      const result = await window.api.snapshotAsaApiPlugin(serverId, row.pluginName);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setBuildId(result.data.buildId);
      await refresh();
    });

  const onRemoveBuild = (id: string): Promise<void> =>
    run(async () => {
      if (row === null) return;
      const result = await window.api.removeAsaApiPluginBuild(row.pluginName, id);
      if (!result.ok) setError(result.error);
      await refresh();
    });

  const onDeploy = (): Promise<void> =>
    run(async () => {
      if (row === null || buildId === null || selected.size === 0) return;
      setConfirming(false);
      const result = await window.api.deployAsaApiPlugin({
        pluginName: row.pluginName,
        buildId,
        serverIds: [...selected],
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setLastDeploy(result.data);
      props.onDeployed();
      await refresh();
    });

  const majorityBuild = row === null ? null : majorityValue(row.servers, (s) => s.buildId);
  const majorityConfig = row === null ? null : majorityValue(row.servers, (s) => s.configHash);
  const targetEntry = row?.library.find((entry) => entry.buildId === buildId) ?? null;
  const runningSelected = row === null ? 0 : row.servers.filter((s) => selected.has(s.serverId) && s.running).length;
  const summary = lastDeploy === null ? null : deploySummary(lastDeploy);

  return (
    <AppPanelModal
      opened={props.opened}
      onClose={() => {
        if (!busy) props.onClose();
      }}
      title="Plugin fleet"
      meta={tr("Compare one AsaApi plugin across all servers and deploy a build from the plugin library.")}
      size="wide"
      closeOnClickOutside={!busy}
      data-testid="plugin-fleet-modal"
      footerAlign="between"
      footer={
        <>
          <Group gap="xs">
            <Button variant="default" leftSection={<Plus size={14} />} disabled={busy} onClick={() => void onAddZip()}>
              {tr("Add zip to library")}
            </Button>
            <Button
              variant="subtle"
              leftSection={<FolderOpen size={14} />}
              onClick={() => void window.api.openAsaApiPluginLibrary()}
            >
              {tr("Open library folder")}
            </Button>
          </Group>
          <Group gap="xs">
            {confirming ? (
              <>
                <Button variant="default" disabled={busy} onClick={() => setConfirming(false)}>
                  {tr("Cancel")}
                </Button>
                <Button
                  color="orange"
                  loading={busy}
                  onClick={() => void onDeploy()}
                  data-testid="plugin-fleet-confirm"
                >
                  {tr("Confirm deploy")}
                </Button>
              </>
            ) : (
              <Button
                leftSection={<UploadSimple size={14} />}
                disabled={busy || buildId === null || selected.size === 0}
                onClick={() => setConfirming(true)}
                data-testid="plugin-fleet-deploy"
              >
                {tr("Deploy to selected servers")} ({selected.size})
              </Button>
            )}
          </Group>
        </>
      }
    >
      <Stack gap="sm">
        {error !== null ? <AppAlert color="red">{error}</AppAlert> : null}
        {confirming && targetEntry !== null ? (
          <AppAlert color="orange">
            {tr("Deploy")} {row?.pluginName} {buildLabel(targetEntry.version, targetEntry.buildId)} → {selected.size}{" "}
            {tr("server(s)")}.{" "}
            {runningSelected > 0
              ? tr(
                  "Running servers: plugins.unload, file swap, plugins.load. If the new build does not load, the previous build is put back.",
                )
              : tr("Stopped servers get the files now; the build loads on their next start.")}{" "}
            {tr("Plugin configs stay as they are on each server.")}
          </AppAlert>
        ) : null}
        {summary !== null && lastDeploy !== null ? (
          <AppAlert color={summary.failed > 0 ? "red" : summary.rolledBack > 0 ? "orange" : "green"}>
            <Stack gap={4}>
              {lastDeploy.results.map((result) => (
                <Text size="sm" key={result.serverId}>
                  <Badge color={deployOutcomeColor(result.outcome)} size="sm" mr={6}>
                    {tr(DEPLOY_OUTCOME_LABEL[result.outcome])}
                  </Badge>
                  <b>{result.serverName}</b>: {result.message}
                </Text>
              ))}
            </Stack>
          </AppAlert>
        ) : null}

        <Group gap="sm" align="end">
          <Select
            label={tr("Plugin")}
            data={(report?.plugins ?? []).map((p) => ({
              value: p.pluginName,
              label: `${p.pluginName}${p.buildDrift ? " · build drift" : ""}${p.configDrift ? " · config drift" : ""}`,
            }))}
            value={row?.pluginName ?? null}
            onChange={(value) => {
              setPluginName(value);
              setSelected(new Set());
              setLastDeploy(null);
            }}
            allowDeselect={false}
            w={360}
            disabled={busy}
          />
          <Button
            variant="subtle"
            leftSection={loading ? <Loader size={12} /> : <ArrowClockwise size={14} />}
            disabled={loading || busy}
            onClick={() => void refresh()}
          >
            {tr("Refresh")}
          </Button>
          {row !== null && row.buildDrift ? <Badge color="orange">{tr("Different builds on servers")}</Badge> : null}
          {row !== null && row.configDrift ? <Badge color="yellow">{tr("Different configs on servers")}</Badge> : null}
        </Group>

        {row === null ? (
          <Text size="sm" c="dimmed">
            {loading ? tr("Loading…") : tr("No AsaApi plugins found on any server or in the library.")}
          </Text>
        ) : (
          <>
            <Table striped withTableBorder verticalSpacing={4} data-testid="plugin-fleet-servers">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th w={36} />
                  <Table.Th>{tr("Server")}</Table.Th>
                  <Table.Th>{tr("State")}</Table.Th>
                  <Table.Th>{tr("Installed build")}</Table.Th>
                  <Table.Th>{tr("Config")}</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {row.servers.map((server) => {
                  const buildOff = server.installed && majorityBuild !== null && server.buildId !== majorityBuild;
                  const configOff = server.installed && majorityConfig !== null && server.configHash !== majorityConfig;
                  return (
                    <Table.Tr key={server.serverId}>
                      <Table.Td>
                        <Checkbox
                          aria-label={server.serverName}
                          checked={selected.has(server.serverId)}
                          disabled={busy}
                          onChange={(event) => {
                            const next = new Set(selected);
                            if (event.currentTarget.checked) next.add(server.serverId);
                            else next.delete(server.serverId);
                            setSelected(next);
                          }}
                        />
                      </Table.Td>
                      <Table.Td>{server.serverName}</Table.Td>
                      <Table.Td>
                        <Badge size="sm" color={server.running ? "green" : "gray"} variant="light">
                          {server.running ? tr("Running") : tr("Stopped")}
                        </Badge>
                        {server.enabled === false ? (
                          <Badge size="sm" color="gray" ml={4}>
                            {tr("Disabled")}
                          </Badge>
                        ) : null}
                      </Table.Td>
                      <Table.Td c={buildOff ? "orange" : undefined}>
                        {server.error !== null
                          ? server.error
                          : server.installed
                            ? buildLabel(server.version, server.buildId)
                            : tr("Not installed")}
                      </Table.Td>
                      <Table.Td c={configOff ? "yellow" : undefined}>
                        {server.configHash === null ? "—" : `${server.configFile ?? ""} · ${server.configHash}`}
                      </Table.Td>
                      <Table.Td>
                        {server.installed && server.buildId !== null ? (
                          <Tooltip label={tr("Save this server's build to the library")}>
                            <Button
                              size="compact-xs"
                              variant="subtle"
                              disabled={busy}
                              onClick={() => void onSnapshot(server.serverId)}
                            >
                              {tr("Save to library")}
                            </Button>
                          </Tooltip>
                        ) : null}
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>

            <Text size="sm" fw={600}>
              {tr("Plugin library")} ({row.library.length})
            </Text>
            {row.library.length === 0 ? (
              <Text size="sm" c="dimmed">
                {tr("No builds yet. Add a zip, or save a server's current build.")}
              </Text>
            ) : (
              <Radio.Group value={buildId} onChange={setBuildId}>
                <Stack gap={4}>
                  {row.library.map((entry) => (
                    <Group key={entry.buildId} gap="xs" wrap="nowrap">
                      <Radio value={entry.buildId} label={libraryEntryLabel(entry)} disabled={busy} />
                      <Tooltip label={tr("Remove this build from the library")}>
                        <Button
                          size="compact-xs"
                          variant="subtle"
                          color="red"
                          disabled={busy}
                          onClick={() => void onRemoveBuild(entry.buildId)}
                        >
                          <Trash size={12} />
                        </Button>
                      </Tooltip>
                    </Group>
                  ))}
                </Stack>
              </Radio.Group>
            )}
          </>
        )}
      </Stack>
    </AppPanelModal>
  );
}
