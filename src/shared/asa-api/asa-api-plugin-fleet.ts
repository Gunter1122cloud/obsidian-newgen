/**
 * AsaApi plugin library and fleet view (NewGen #60).
 *
 * The library keeps every plugin build that was added from a zip or saved from a
 * server, keyed by the SHA-256 of `<Name>.dll`. The fleet view compares the
 * build and the config file of one plugin across all servers, and a deploy puts
 * one library build on the chosen servers (Unload → swap → Load on running ones).
 */

/** First 12 hex chars of the DLL SHA-256; stable id of one build. */
export type AsaApiPluginBuildId = string;

export type AsaApiPluginLibrarySource = "zip" | "server-snapshot";

export interface AsaApiPluginLibraryEntry {
  pluginName: string;
  buildId: AsaApiPluginBuildId;
  dllSha256: string;
  /** `Version` from PluginInfo.json, when present. */
  version: string | null;
  dllSizeBytes: number;
  addedAtUtc: string;
  source: AsaApiPluginLibrarySource;
  /** Zip file name, or the server the snapshot came from. */
  sourceLabel: string;
}

export interface AsaApiPluginFleetServerState {
  serverId: string;
  serverName: string;
  running: boolean;
  installed: boolean;
  /** In `Plugins` (true) or `Disabled_Plugins` (false). Null when not installed. */
  enabled: boolean | null;
  buildId: AsaApiPluginBuildId | null;
  version: string | null;
  /** SHA-256 (first 12) of the plugin's main config file, when it has one. */
  configHash: string | null;
  /** File name the config hash was taken from (`config.json`, …). */
  configFile: string | null;
  /** Read error for this server, if the folder could not be read. */
  error: string | null;
}

export interface AsaApiPluginFleetRow {
  pluginName: string;
  library: AsaApiPluginLibraryEntry[];
  servers: AsaApiPluginFleetServerState[];
  /** More than one build is installed across the servers that have the plugin. */
  buildDrift: boolean;
  /** More than one config hash across the servers that have the plugin. */
  configDrift: boolean;
}

export interface AsaApiPluginFleetReport {
  generatedAtUtc: string;
  plugins: AsaApiPluginFleetRow[];
}

export interface AsaApiPluginDeployRequest {
  pluginName: string;
  buildId: AsaApiPluginBuildId;
  serverIds: string[];
}

export type AsaApiPluginDeployOutcome =
  /** The server already ran this build: nothing changed. */
  | "unchanged"
  /** Files swapped on a stopped server; the build loads on the next start. */
  | "installed"
  /** Files swapped and `plugins.load` confirmed on a running server. */
  | "installed-loaded"
  /** Files swapped into Disabled_Plugins; nothing to load. */
  | "installed-disabled"
  /** The new build did not load, so the previous build was put back and loaded. */
  | "rolled-back"
  | "failed";

export interface AsaApiPluginDeployServerResult {
  serverId: string;
  serverName: string;
  outcome: AsaApiPluginDeployOutcome;
  /** Build that was on the server before, when there was one (rollback target). */
  previousBuildId: AsaApiPluginBuildId | null;
  message: string;
  steps: string[];
}

export interface AsaApiPluginDeployResult {
  pluginName: string;
  buildId: AsaApiPluginBuildId;
  results: AsaApiPluginDeployServerResult[];
}

export function asaApiPluginBuildIdFromSha256(sha256: string): AsaApiPluginBuildId {
  return sha256.trim().toLowerCase().slice(0, 12);
}

export function isAsaApiPluginBuildId(value: unknown): value is AsaApiPluginBuildId {
  return typeof value === "string" && /^[0-9a-f]{12}$/.test(value);
}

/** Distinct non-null values among the servers that have the plugin installed. */
export function distinctInstalledValues(
  servers: readonly AsaApiPluginFleetServerState[],
  pick: (server: AsaApiPluginFleetServerState) => string | null,
): string[] {
  const values = new Set<string>();
  for (const server of servers) {
    if (!server.installed) continue;
    const value = pick(server);
    if (value !== null) values.add(value);
  }
  return [...values];
}
