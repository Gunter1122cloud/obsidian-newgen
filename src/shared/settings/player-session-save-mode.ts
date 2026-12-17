/**
 * How NewGen reacts to players joining / leaving a running server.
 *
 * - `transfer-safe` (default): no world save on join or leave. A cross-ARK
 *   arrival (the player's cluster transfer file just changed) schedules one
 *   delayed, coalesced `SaveWorld` on that map so the downloaded character is
 *   persisted without a stall on every login.
 * - `off`: no saves and no per-player backups on join / leave.
 * - `legacy`: the old behaviour, a full `SaveWorld` on every join and leave.
 */
export type PlayerSessionSaveMode = "transfer-safe" | "off" | "legacy";

export const PLAYER_SESSION_SAVE_MODE_SETTING_KEY = "playerSessionSaveMode";

export const DEFAULT_PLAYER_SESSION_SAVE_MODE: PlayerSessionSaveMode = "transfer-safe";

const MODES: readonly PlayerSessionSaveMode[] = ["transfer-safe", "off", "legacy"];

export function isPlayerSessionSaveMode(value: unknown): value is PlayerSessionSaveMode {
  return typeof value === "string" && (MODES as readonly string[]).includes(value);
}

export function parsePlayerSessionSaveMode(raw: string | null | undefined): PlayerSessionSaveMode {
  const value = raw?.trim().toLowerCase();
  return isPlayerSessionSaveMode(value) ? value : DEFAULT_PLAYER_SESSION_SAVE_MODE;
}
