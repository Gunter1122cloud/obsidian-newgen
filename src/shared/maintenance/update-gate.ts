/**
 * Canary update gate (NewGen #11).
 *
 * One map (the canary, e.g. Aberration) takes a new ARK build first. Every other
 * map, on this manager and on other machines, auto-updates to that build only
 * after the canary reported it green in a shared MariaDB table. The canary has no
 * fixed retry limit: the manager keeps retrying and re-checks every 10 minutes.
 */

export type UpdateGateRole = "canary" | "follower";

/** Row state in the shared table. "unknown" = no row or the database could not be read. */
export type UpdateGateState = "pending" | "green" | "failed" | "unknown";

export interface UpdateGateDbConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export interface UpdateGateConfig {
  role: UpdateGateRole;
  /** Profile name of the canary map on this manager (role "canary" only). */
  canaryServerName: string | null;
  db: UpdateGateDbConfig;
  table: string;
  checkIntervalMs: number;
  /** The canary must run this long on the new build before it is green. */
  stableMs: number;
}

/** Gate state shown in the app (Overview banner). */
export interface UpdateGateStatus {
  role: UpdateGateRole;
  canaryServerName: string | null;
  build: string | null;
  state: UpdateGateState;
  verdict: CanaryVerdict | null;
  lastCheckedUtc: string | null;
  lastError: string | null;
}

export const UPDATE_GATE_DEFAULT_TABLE = "newgen_update_gate";
export const UPDATE_GATE_DEFAULT_CHECK_MINUTES = 10;
export const UPDATE_GATE_DEFAULT_STABLE_MINUTES = 5;

const TABLE_NAME = /^[A-Za-z0-9_]{1,64}$/;
const BUILD_ID = /^\d{1,20}$/;

function positiveMinutes(value: unknown, fallback: number, max: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max ? value : fallback;
}

/** Validates `update-gate.json`. Returns null (gate off) when anything is missing or malformed. */
export function parseUpdateGateConfig(raw: unknown): UpdateGateConfig | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const role = r.role;
  if (role !== "canary" && role !== "follower") return null;
  const canaryServerName =
    typeof r.canaryServerName === "string" && r.canaryServerName.trim().length > 0 ? r.canaryServerName.trim() : null;
  if (role === "canary" && canaryServerName === null) return null;
  const db = r.db as Record<string, unknown> | undefined;
  if (typeof db !== "object" || db === null) return null;
  const host = typeof db.host === "string" ? db.host.trim() : "";
  const port = db.port === undefined ? 3306 : db.port;
  const user = typeof db.user === "string" ? db.user : "";
  const password = typeof db.password === "string" ? db.password : "";
  const database = typeof db.database === "string" ? db.database : "";
  if (host.length === 0 || user.length === 0 || !TABLE_NAME.test(database)) return null;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  const table = r.table === undefined ? UPDATE_GATE_DEFAULT_TABLE : r.table;
  if (typeof table !== "string" || !TABLE_NAME.test(table)) return null;
  return {
    role,
    canaryServerName: role === "canary" ? canaryServerName : null,
    db: { host, port, user, password, database },
    table,
    checkIntervalMs: positiveMinutes(r.checkIntervalMinutes, UPDATE_GATE_DEFAULT_CHECK_MINUTES, 120) * 60_000,
    stableMs: positiveMinutes(r.stableMinutes, UPDATE_GATE_DEFAULT_STABLE_MINUTES, 60) * 60_000,
  };
}

export function isGateBuildId(build: string | null | undefined): build is string {
  return typeof build === "string" && BUILD_ID.test(build);
}

/** `build 21234567` (Steam probe label) or a bare number → the build id, else null. */
export function gateBuildFromSteamLabel(label: string | null | undefined): string | null {
  const match = label?.trim().match(/^(?:build\s+)?(\d{1,20})$/i);
  return match?.[1] ?? null;
}

/** Followers update only to a build the canary reported green. Anything else waits. */
export function followerMayUpdate(state: UpdateGateState): boolean {
  return state === "green";
}

export type CanaryVerdict =
  /** Not on the new build yet (update queued or retrying). */
  | "updating"
  /** On the new build and running, but not for `stableMs` yet. */
  | "settling"
  | "green"
  /** On the new build but not running (crash, failed start). */
  | "down";

export function evaluateCanary(input: {
  onOfficialBuild: boolean;
  running: boolean;
  /** Milliseconds since the current process started, or null when unknown. */
  uptimeMs: number | null;
  stableMs: number;
}): CanaryVerdict {
  if (!input.onOfficialBuild) return "updating";
  if (!input.running) return "down";
  if (input.uptimeMs === null || input.uptimeMs < input.stableMs) return "settling";
  return "green";
}

/** State a verdict writes to the table (null = write nothing). Green is never written back down. */
export function gateWriteForVerdict(verdict: CanaryVerdict, current: UpdateGateState): UpdateGateState | null {
  if (current === "green") return null;
  switch (verdict) {
    case "green":
      return "green";
    case "down":
      return current === "failed" ? null : "failed";
    case "updating":
    case "settling":
      return current === "pending" || current === "failed" ? null : "pending";
  }
}
