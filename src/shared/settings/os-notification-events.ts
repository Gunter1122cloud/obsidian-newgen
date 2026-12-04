import type { AppEvent } from "../types";
import { parseStoredBoolean } from "./desktop-shell";

/**
 * Short allowlist of fleet events that may raise a Windows OS toast (#331).
 * Discord webhooks (#241) should reuse this catalog later — do not fork it.
 */

export const OS_NOTIFY_CRASH_EVENT_TYPE = "server_crashed" satisfies AppEvent["type"];

export const OS_NOTIFY_STEAMCMD_EVENT_TYPES = [
  "update_completed",
  "update_failed",
  "update_rolled_back",
] as const satisfies ReadonlyArray<AppEvent["type"]>;

export type OsNotifySteamCmdEventType = (typeof OS_NOTIFY_STEAMCMD_EVENT_TYPES)[number];

export type OsNotifyNewGenUpdatePhase = "available" | "ready";

export type OsNotifyCategory = "crash" | "steamcmd" | "newGenUpdate";

/** Flap-crash: one OS toast per server within this window. */
export const OS_NOTIFY_CRASH_COOLDOWN_MS = 120_000;

export interface OsNotifyPreferences {
  osNotifyEnabled: boolean;
  osNotifyCrash: boolean;
  osNotifySteamCmd: boolean;
  osNotifyNewGenUpdate: boolean;
}

export interface ServerCrashedNotifyPayload {
  serverId: string;
  serverName: string;
  eventId: number;
  summary: string;
}

export interface SteamCmdJobTerminalPayload {
  type: OsNotifySteamCmdEventType;
  severity: AppEvent["severity"];
  serverId: string | null;
  serverName: string | null;
  jobId: string | null;
  eventId: number;
  message: string;
  /**
   * True when the renderer awaited this job (Install / Update / Verify) and will
   * show an in-app toast — skip the OS banner while NewGen is focused.
   */
  operatorAwaited: boolean;
}

export interface NewGenUpdateNotifyPayload {
  phase: OsNotifyNewGenUpdatePhase;
  version: string;
}

export function isNewGenE2eUserDataEnv(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): boolean {
  return (env["NEWGEN_E2E_USER_DATA"] ?? env["YARK_E2E_USER_DATA"] ?? "").trim().length > 0;
}

/**
 * True when `NEWGEN_E2E_FULL_UI` is a stored-boolean true (`true` / `1` / `yes`).
 * Invalid or unset values are false (E2E shortcuts stay on — safe default).
 */
export function isNewGenE2eFullUiEnv(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): boolean {
  return parseStoredBoolean(env["NEWGEN_E2E_FULL_UI"] ?? env["YARK_E2E_FULL_UI"], false);
}

/**
 * E2E/test shortcuts: skip splash, first-run wizard, What's new; isolate SteamCMD
 * host discovery; suppress OS toasts. Active when `NEWGEN_E2E_USER_DATA` is set
 * unless `NEWGEN_E2E_FULL_UI=true` (isolated profile with normal operator UI for
 * local development). Path isolation still uses `NEWGEN_E2E_USER_DATA` alone.
 */
export function isNewGenE2eShortcutsActive(
  env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): boolean {
  if (!isNewGenE2eUserDataEnv(env)) {
    return false;
  }
  return !isNewGenE2eFullUiEnv(env);
}

export function shouldSkipNativeNotification(input: { isSupported: boolean; isE2e: boolean }): boolean {
  return input.isE2e || !input.isSupported;
}

/**
 * Retry warnings (`update_failed` + warning) are not a finished job.
 * Real failures, rollbacks, and completions are.
 * Callers still suppress mid-update `update_failed` that precede a rollback.
 */
export function shouldNotifySteamCmdJobEvent(
  type: AppEvent["type"],
  severity: AppEvent["severity"],
): type is OsNotifySteamCmdEventType {
  if (!(OS_NOTIFY_STEAMCMD_EVENT_TYPES as readonly AppEvent["type"][]).includes(type)) {
    return false;
  }
  if (type === "update_failed") {
    return severity === "error";
  }
  return true;
}

export function newGenUpdateOsToastDedupeKey(phase: OsNotifyNewGenUpdatePhase, version: string): string | null {
  const trimmed = version.trim();
  if (trimmed.length === 0) return null;
  return `${phase}:${trimmed}`;
}

/**
 * Crash and NewGen updates always skip when focused (in-app toast is enough).
 * SteamCMD skips when focused only if the operator awaited the job.
 */
export function shouldSkipOsToastForFocus(input: {
  category: OsNotifyCategory;
  windowFocusedVisible: boolean;
  operatorAwaited: boolean;
}): boolean {
  if (!input.windowFocusedVisible) {
    return false;
  }
  if (input.category === "crash" || input.category === "newGenUpdate") {
    return true;
  }
  return input.operatorAwaited;
}

export function shouldShowFleetOsNotification(input: {
  category: OsNotifyCategory;
  prefs: OsNotifyPreferences;
  windowFocusedVisible: boolean;
  operatorAwaited?: boolean;
  nowMs: number;
  lastShownAtMs: number | undefined;
  cooldownMs: number;
  /** SteamCMD / NewGen update: already toasted this key — never toast again. */
  alreadyNotifiedForJob?: boolean;
}): boolean {
  if (!input.prefs.osNotifyEnabled) {
    return false;
  }
  if (input.category === "crash" && !input.prefs.osNotifyCrash) {
    return false;
  }
  if (input.category === "steamcmd" && !input.prefs.osNotifySteamCmd) {
    return false;
  }
  if (input.category === "newGenUpdate" && !input.prefs.osNotifyNewGenUpdate) {
    return false;
  }
  if (input.alreadyNotifiedForJob === true) {
    return false;
  }
  if (
    shouldSkipOsToastForFocus({
      category: input.category,
      windowFocusedVisible: input.windowFocusedVisible,
      operatorAwaited: input.operatorAwaited === true,
    })
  ) {
    return false;
  }
  if (input.lastShownAtMs !== undefined && input.nowMs - input.lastShownAtMs < input.cooldownMs) {
    return false;
  }
  return true;
}

/** Action Center copy — no install paths, log paths, or crash excerpts (#331). */
export function formatCrashOsToastBody(serverName: string): string {
  const name = serverName.trim().length > 0 ? serverName.trim() : "Server";
  return `"${name}" exited unexpectedly.`;
}

export function formatSteamCmdOsToastBody(type: OsNotifySteamCmdEventType, serverName: string | null): string {
  const name = serverName !== null && serverName.trim().length > 0 ? serverName.trim() : "Server";
  if (type === "update_completed") {
    return `"${name}" SteamCMD job finished.`;
  }
  if (type === "update_rolled_back") {
    return `"${name}" update was rolled back.`;
  }
  return `"${name}" SteamCMD job failed.`;
}

export function formatNewGenUpdateOsToastBody(phase: OsNotifyNewGenUpdatePhase, version: string): string {
  const v = version.trim().length > 0 ? version.trim() : "new";
  if (phase === "ready") {
    return `v${v} is downloaded. Open Settings to restart and install.`;
  }
  return `v${v} is ready to download. Open Settings → About.`;
}

export function steamCmdOsToastSilent(type: OsNotifySteamCmdEventType): boolean {
  return type === "update_completed";
}

export function newGenUpdateOsToastSilent(phase: OsNotifyNewGenUpdatePhase): boolean {
  return phase === "available";
}

export function truncateToastBody(text: string, max = 180): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) {
    return trimmed;
  }
  return `${trimmed.slice(0, Math.max(1, max - 1))}…`;
}
