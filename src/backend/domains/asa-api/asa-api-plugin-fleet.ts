import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  asaApiPluginBuildIdFromSha256,
  distinctInstalledValues,
  type AsaApiPluginDeployRequest,
  type AsaApiPluginDeployResult,
  type AsaApiPluginDeployServerResult,
  type AsaApiPluginFleetReport,
  type AsaApiPluginFleetRow,
  type AsaApiPluginFleetServerState,
  type AsaApiPluginLibraryEntry,
} from "@shared/asa-api/asa-api-plugin-fleet";
import {
  ASA_API_PLUGIN_RELOAD_GAP_MS,
  asaApiPluginLiveRconCommand,
  interpretAsaApiPluginLiveRconReply,
} from "@shared/asa-api/asa-api-plugin-rcon";
import { isAsaApiPluginName } from "@shared/asa-api/asa-api-plugin-name";
import { asaApiDisabledPluginsDir, asaApiPluginsDir } from "./asa-api-paths";
import { installAsaApiPluginFromDir } from "./asa-api-plugin-install";
import { fingerprintPluginDir, type AsaApiPluginLibrary } from "./asa-api-plugin-library";
import { migrateLegacyDisabledPluginFolders, readAsaApiStatus } from "./asa-api-status";

export interface FleetServer {
  id: string;
  name: string;
  installDir: string;
}

export interface AsaApiPluginFleetDeps {
  library: AsaApiPluginLibrary;
  servers: () => FleetServer[];
  /** Server process is live (RCON may still be connecting). */
  isRunning: (serverId: string) => boolean;
  /** Send one RCON command; throws when it cannot be sent. */
  sendRcon: (serverId: string, command: string) => Promise<string>;
  /** Serialize file work with other jobs on that server (install, backup, …). */
  withExclusiveServerFiles: <T>(serverId: string, purpose: string, work: () => Promise<T>) => Promise<T>;
  /** Audit trail (server events table). */
  addEvent: (
    serverId: string,
    type: "plugin_deployed",
    severity: "info" | "warning" | "error",
    message: string,
  ) => void;
  sleep?: (ms: number) => Promise<void>;
}

function installedPluginDir(installDir: string, pluginName: string): { dir: string; enabled: boolean } | null {
  const enabledDir = join(asaApiPluginsDir(installDir), pluginName);
  if (existsSync(join(enabledDir, `${pluginName}.dll`))) return { dir: enabledDir, enabled: true };
  const disabledDir = join(asaApiDisabledPluginsDir(installDir), pluginName);
  if (existsSync(join(disabledDir, `${pluginName}.dll`))) return { dir: disabledDir, enabled: false };
  return null;
}

async function serverState(
  server: FleetServer,
  pluginName: string,
  running: boolean,
): Promise<AsaApiPluginFleetServerState> {
  const base: AsaApiPluginFleetServerState = {
    serverId: server.id,
    serverName: server.name,
    running,
    installed: false,
    enabled: null,
    buildId: null,
    version: null,
    configHash: null,
    configFile: null,
    error: null,
  };
  const found = installedPluginDir(server.installDir, pluginName);
  if (found === null) return base;
  try {
    const fingerprint = await fingerprintPluginDir(found.dir, pluginName);
    return {
      ...base,
      installed: true,
      enabled: found.enabled,
      buildId: asaApiPluginBuildIdFromSha256(fingerprint.dllSha256),
      version: fingerprint.version,
      configHash: fingerprint.configHash,
      configFile: fingerprint.configFile,
    };
  } catch (error) {
    return {
      ...base,
      installed: true,
      enabled: found.enabled,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** One row per plugin found on any server or in the library. */
export async function readAsaApiPluginFleet(deps: AsaApiPluginFleetDeps): Promise<AsaApiPluginFleetReport> {
  const servers = deps.servers();
  const names = new Map<string, string>();
  const remember = (name: string): void => {
    const key = name.toLowerCase();
    if (!names.has(key)) names.set(key, name);
  };
  for (const server of servers) {
    try {
      const status = await readAsaApiStatus(server.installDir);
      for (const plugin of status.plugins) remember(plugin.name);
    } catch {
      // A missing install folder only hides that server's plugins.
    }
  }
  for (const name of await deps.library.pluginNames()) remember(name);

  const plugins: AsaApiPluginFleetRow[] = [];
  for (const pluginName of [...names.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))) {
    const states: AsaApiPluginFleetServerState[] = [];
    for (const server of servers) {
      states.push(await serverState(server, pluginName, deps.isRunning(server.id)));
    }
    plugins.push({
      pluginName,
      library: await deps.library.list(pluginName),
      servers: states,
      buildDrift: distinctInstalledValues(states, (s) => s.buildId).length > 1,
      configDrift: distinctInstalledValues(states, (s) => s.configHash).length > 1,
    });
  }
  return { generatedAtUtc: new Date().toISOString(), plugins };
}

/** Save the build installed on one server into the library (for rollback). */
export async function snapshotServerPlugin(
  deps: AsaApiPluginFleetDeps,
  serverId: string,
  pluginName: string,
): Promise<AsaApiPluginLibraryEntry> {
  if (!isAsaApiPluginName(pluginName)) throw new Error("Invalid plugin name");
  const server = deps.servers().find((s) => s.id === serverId);
  if (server === undefined) throw new Error("Unknown server");
  const found = installedPluginDir(server.installDir, pluginName);
  if (found === null) throw new Error(`${pluginName} is not installed on ${server.name}`);
  return deps.library.addFromDir(found.dir, pluginName, "server-snapshot", server.name);
}

type LiveReply = { ok: boolean; message: string; notLoaded: boolean };

async function liveCommand(
  deps: AsaApiPluginFleetDeps,
  serverId: string,
  action: "load" | "unload",
  pluginName: string,
): Promise<LiveReply> {
  const command = asaApiPluginLiveRconCommand(action, pluginName);
  if (command === null) return { ok: false, message: "Invalid plugin name", notLoaded: false };
  let body: string;
  try {
    body = await deps.sendRcon(serverId, command);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error), notLoaded: false };
  }
  const reply = interpretAsaApiPluginLiveRconReply(command, body);
  const lower = body.toLowerCase();
  // AsaApi answers an unload of a plugin it does not have loaded with "not found".
  const notLoaded = action === "unload" && !reply.ok && (lower.includes("not found") || lower.includes("not loaded"));
  return { ok: reply.ok, message: reply.message, notLoaded };
}

async function deployToServer(
  deps: AsaApiPluginFleetDeps,
  server: FleetServer,
  request: AsaApiPluginDeployRequest,
  filesDir: string,
): Promise<AsaApiPluginDeployServerResult> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const { pluginName, buildId } = request;
  const steps: string[] = [];
  const result = (
    outcome: AsaApiPluginDeployServerResult["outcome"],
    message: string,
    previousBuildId: string | null,
  ): AsaApiPluginDeployServerResult => ({
    serverId: server.id,
    serverName: server.name,
    outcome,
    previousBuildId,
    message,
    steps,
  });

  await migrateLegacyDisabledPluginFolders(server.installDir);
  const before = installedPluginDir(server.installDir, pluginName);
  let previousBuildId: string | null = null;
  if (before !== null) {
    const fingerprint = await fingerprintPluginDir(before.dir, pluginName);
    previousBuildId = asaApiPluginBuildIdFromSha256(fingerprint.dllSha256);
    if (previousBuildId === buildId) {
      return result("unchanged", `Already on build ${buildId}.`, previousBuildId);
    }
    const snapshot = await deps.library.addFromDir(before.dir, pluginName, "server-snapshot", server.name);
    steps.push(`Saved the previous build ${snapshot.buildId} to the library.`);
  }

  const running = deps.isRunning(server.id);
  const wasEnabled = before === null ? true : before.enabled;
  let unloaded = false;
  if (running && before !== null && before.enabled) {
    const reply = await liveCommand(deps, server.id, "unload", pluginName);
    if (reply.ok) {
      unloaded = true;
      steps.push(`plugins.unload: ${reply.message}`);
      await sleep(ASA_API_PLUGIN_RELOAD_GAP_MS);
    } else if (reply.notLoaded) {
      steps.push(`plugins.unload: not loaded (${reply.message}).`);
    } else {
      return result("failed", `Unload failed, files not touched: ${reply.message}`, previousBuildId);
    }
  }

  let installedEnabled: boolean;
  try {
    installedEnabled = (await installAsaApiPluginFromDir(server.installDir, filesDir, pluginName)).enabled;
    steps.push(`Files swapped to build ${buildId}${installedEnabled ? "" : " (stays in Disabled_Plugins)"}.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (unloaded) {
      const reload = await liveCommand(deps, server.id, "load", pluginName);
      steps.push(`plugins.load (previous build): ${reload.message}`);
    }
    return result("failed", message, previousBuildId);
  }

  if (!running) {
    return result(
      installedEnabled ? "installed" : "installed-disabled",
      installedEnabled ? "Installed; loads on the next start." : "Installed into Disabled_Plugins.",
      previousBuildId,
    );
  }
  if (!installedEnabled || !wasEnabled) {
    return result("installed-disabled", "Installed into Disabled_Plugins; not loaded.", previousBuildId);
  }

  const load = await liveCommand(deps, server.id, "load", pluginName);
  steps.push(`plugins.load: ${load.message}`);
  if (load.ok) {
    return result("installed-loaded", `Build ${buildId} loaded.`, previousBuildId);
  }

  // The new build did not load: put the previous one back so the map keeps it.
  if (previousBuildId === null) {
    return result("failed", `Installed but not loaded: ${load.message}`, previousBuildId);
  }
  try {
    await liveCommand(deps, server.id, "unload", pluginName);
    await installAsaApiPluginFromDir(server.installDir, deps.library.filesDir(pluginName, previousBuildId), pluginName);
    const reload = await liveCommand(deps, server.id, "load", pluginName);
    steps.push(`Rolled back to ${previousBuildId}; plugins.load: ${reload.message}`);
    return result(
      reload.ok ? "rolled-back" : "failed",
      reload.ok
        ? `Build ${buildId} did not load (${load.message}); build ${previousBuildId} is back and loaded.`
        : `Build ${buildId} did not load and the previous build did not load either: ${reload.message}`,
      previousBuildId,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return result("failed", `Build ${buildId} did not load and rollback failed: ${message}`, previousBuildId);
  }
}

/**
 * Put one library build on the chosen servers, one server at a time.
 * Running servers: Unload → swap → Load, and the previous build comes back if
 * the new one does not load. Stopped servers: swap only.
 * Operator configs stay as they are (see `carryOverOperatorFiles`).
 */
export async function deployAsaApiPlugin(
  deps: AsaApiPluginFleetDeps,
  request: AsaApiPluginDeployRequest,
): Promise<AsaApiPluginDeployResult> {
  const entry = await deps.library.get(request.pluginName, request.buildId);
  if (entry === null) {
    throw new Error(`Build ${request.buildId} of ${request.pluginName} is not in the plugin library`);
  }
  const filesDir = deps.library.filesDir(request.pluginName, request.buildId);
  const byId = new Map(deps.servers().map((server) => [server.id, server]));
  const results: AsaApiPluginDeployServerResult[] = [];
  for (const serverId of [...new Set(request.serverIds)]) {
    const server = byId.get(serverId);
    if (server === undefined) {
      results.push({
        serverId,
        serverName: serverId,
        outcome: "failed",
        previousBuildId: null,
        message: "Unknown server",
        steps: [],
      });
      continue;
    }
    let outcome: AsaApiPluginDeployServerResult;
    try {
      outcome = await deps.withExclusiveServerFiles(serverId, "asa-api-plugin-deploy", () =>
        deployToServer(deps, server, request, filesDir),
      );
    } catch (error) {
      outcome = {
        serverId,
        serverName: server.name,
        outcome: "failed",
        previousBuildId: null,
        message: error instanceof Error ? error.message : String(error),
        steps: [],
      };
    }
    results.push(outcome);
    const version = entry.version === null ? "" : ` v${entry.version}`;
    deps.addEvent(
      serverId,
      "plugin_deployed",
      outcome.outcome === "failed" ? "error" : outcome.outcome === "rolled-back" ? "warning" : "info",
      `Plugin ${request.pluginName}${version} (${request.buildId}): ${outcome.outcome}. ${outcome.message}`,
    );
  }
  return { pluginName: request.pluginName, buildId: request.buildId, results };
}
