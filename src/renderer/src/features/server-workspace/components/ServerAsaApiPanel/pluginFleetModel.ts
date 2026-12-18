import type {
  AsaApiPluginDeployOutcome,
  AsaApiPluginDeployResult,
  AsaApiPluginFleetRow,
  AsaApiPluginFleetServerState,
  AsaApiPluginLibraryEntry,
} from "@shared/asa-api/asa-api-plugin-fleet";

/** Most common non-null value among installed servers; ties keep the first seen. */
export function majorityValue(
  servers: readonly AsaApiPluginFleetServerState[],
  pick: (server: AsaApiPluginFleetServerState) => string | null,
): string | null {
  const counts = new Map<string, number>();
  for (const server of servers) {
    if (!server.installed) continue;
    const value = pick(server);
    if (value === null) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

export function buildLabel(version: string | null, buildId: string | null): string {
  if (buildId === null) return "—";
  return version === null ? buildId : `v${version} · ${buildId}`;
}

export function libraryEntryLabel(entry: AsaApiPluginLibraryEntry): string {
  const date = entry.addedAtUtc.length >= 10 ? entry.addedAtUtc.slice(0, 16).replace("T", " ") : entry.addedAtUtc;
  const source = entry.source === "zip" ? entry.sourceLabel : `from ${entry.sourceLabel}`;
  return `${buildLabel(entry.version, entry.buildId)} — ${source} (${date} UTC)`;
}

/** Pick the plugin to show first: one with drift, else the first one. */
export function defaultFleetPlugin(rows: readonly AsaApiPluginFleetRow[], preferred: string | null): string | null {
  if (preferred !== null && rows.some((row) => row.pluginName === preferred)) return preferred;
  const drifting = rows.find((row) => row.buildDrift || row.configDrift);
  return drifting?.pluginName ?? rows[0]?.pluginName ?? null;
}

/** Newest library build (the list is sorted newest first). */
export function defaultDeployBuild(row: AsaApiPluginFleetRow | null): string | null {
  if (row === null || row.library.length === 0) return null;
  return row.library[0]?.buildId ?? null;
}

export const DEPLOY_OUTCOME_LABEL: Readonly<Record<AsaApiPluginDeployOutcome, string>> = {
  unchanged: "Already on this build",
  installed: "Installed (loads on next start)",
  "installed-loaded": "Installed and loaded",
  "installed-disabled": "Installed (plugin is disabled)",
  "rolled-back": "Did not load – previous build restored",
  failed: "Failed",
};

export function deployOutcomeColor(outcome: AsaApiPluginDeployOutcome): string {
  if (outcome === "failed") return "red";
  if (outcome === "rolled-back") return "orange";
  if (outcome === "unchanged") return "gray";
  return "green";
}

export function deploySummary(result: AsaApiPluginDeployResult): { ok: number; failed: number; rolledBack: number } {
  let ok = 0;
  let failed = 0;
  let rolledBack = 0;
  for (const row of result.results) {
    if (row.outcome === "failed") failed += 1;
    else if (row.outcome === "rolled-back") rolledBack += 1;
    else ok += 1;
  }
  return { ok, failed, rolledBack };
}
