/**
 * Hung-server watchdog policy (`app_settings` key `hangWatchdogMode`).
 *
 * A server counts as hung only when BOTH signals stop: RCON stops answering
 * and ShooterGame.log stops growing (ASA writes a ServerPerf line every
 * minute from the game thread). RCON alone failing is only reported.
 *
 * - `restart` (default): report after 3 min, restart after 10 min.
 * - `alert`: report only.
 * - `off`: do nothing.
 */
export type HangWatchdogMode = "restart" | "alert" | "off";

export const HANG_WATCHDOG_MODE_SETTING_KEY = "hangWatchdogMode";

export const DEFAULT_HANG_WATCHDOG_MODE: HangWatchdogMode = "restart";

const MODES: readonly HangWatchdogMode[] = ["restart", "alert", "off"];

export function isHangWatchdogMode(value: unknown): value is HangWatchdogMode {
  return typeof value === "string" && (MODES as readonly string[]).includes(value);
}

export function parseHangWatchdogMode(raw: string | null | undefined): HangWatchdogMode {
  const value = raw?.trim().toLowerCase();
  return isHangWatchdogMode(value) ? value : DEFAULT_HANG_WATCHDOG_MODE;
}
