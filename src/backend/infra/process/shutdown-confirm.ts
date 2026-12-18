import { statSync } from "node:fs";
import { join } from "node:path";
import { worldMapDirNameCandidates } from "../../domains/backups/world-snapshot";

/**
 * Lost Colony's ShooterGame.log does not print `Saving world` / `World Save Complete`.
 * A clean DoExit ends with `Closing by request` and, once the process has finished, `Log file closed`.
 * A stop that dies in between leaves `Closing by request` as the last line.
 * The world write itself shows up as a newer mtime on `{map}.ark`.
 */

const CLOSING_BY_REQUEST = /closing by request/i;
const LOG_FILE_CLOSED = /log file closed/i;

/** How often Stop re-reads ShooterGame.log after DoExit. */
const SHUTDOWN_POLL_MS = 500;

/**
 * How long Stop waits for the process to finish after DoExit before force-kill.
 * A clean Lost Colony close has been observed at about 25s. The previous 30s
 * cap killed sessions that were still on `Closing by request`.
 */
export const SHUTDOWN_EXIT_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * After RCON SaveWorld, wait for `{map}.ark` to appear or its mtime to move
 * before DoExit. ASA acknowledges SaveWorld before the world file is rewritten;
 * sending DoExit immediately can start `Closing by request` without a durable
 * save (#700 removed the old fixed settle) and leave a light rollback of recent
 * builds/position. Under memory pressure an existing world rewrite has been
 * observed at ~30s, so the confirm budget is generous.
 */
export const WORLD_SAVE_CONFIRM_TIMEOUT_MS = 3 * 60_000;

/** Poll interval while waiting for `{map}.ark` after SaveWorld. */
const WORLD_SAVE_CONFIRM_POLL_MS = 500;

export interface ShutdownLogState {
  /** DoExit was accepted. This is not proof the world file was written. */
  closingRequested: boolean;
  /** Process finished closing the log. Present only on a clean exit. */
  logFileClosed: boolean;
}

export function assessShutdownLog(text: string): ShutdownLogState {
  let closingRequested = false;
  let logFileClosed = false;
  for (const line of text.split(/\r?\n/)) {
    if (CLOSING_BY_REQUEST.test(line)) closingRequested = true;
    if (LOG_FILE_CLOSED.test(line)) logFileClosed = true;
  }
  return { closingRequested, logFileClosed };
}

export interface WorldSaveStamp {
  fileName: string;
  mtimeMs: number;
}

export interface WorldSaveCheck {
  source: "system" | "warning";
  message: string;
}

/** Compare the map `.ark` mtime from before SaveWorld with the file after close. */
export function describeWorldSaveCheck(before: WorldSaveStamp | null, after: WorldSaveStamp | null): WorldSaveCheck {
  if (before === null) {
    return { source: "warning", message: "World save file was not found; its timestamp was not checked" };
  }
  if (after === null) {
    return { source: "warning", message: `${before.fileName} disappeared during shutdown` };
  }
  if (after.mtimeMs > before.mtimeMs) {
    return { source: "system", message: `${after.fileName} updated (${new Date(after.mtimeMs).toISOString()})` };
  }
  return {
    source: "warning",
    message: `${before.fileName} was not updated (still ${new Date(before.mtimeMs).toISOString()})`,
  };
}

/**
 * Primary `{map}.ark` under SavedArks. Tries the launch-token folder first, then
 * the `_WP`-stripped folder used by some mod maps.
 */
export function readPrimaryWorldSaveStamp(profile: {
  installDir: string;
  map: string;
  mapSaveFolder?: string | null;
}): WorldSaveStamp | null {
  const token = profile.map.trim();
  if (token.length === 0) return null;
  const savedArks = join(profile.installDir, "ShooterGame", "Saved", "SavedArks");
  for (const folder of worldMapDirNameCandidates(token, profile.mapSaveFolder)) {
    const path = join(savedArks, folder, `${token}.ark`);
    try {
      const stats = statSync(path);
      if (!stats.isFile()) continue;
      return { fileName: `${token}.ark`, mtimeMs: stats.mtimeMs };
    } catch {
      continue;
    }
  }
  return null;
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ShutdownWaitClock {
  readLog: () => string;
  hasExited: () => boolean;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  timeoutMs?: number;
  pollMs?: number;
}

export type ShutdownWaitResult = "exited" | "log-closed" | "timeout";

export type WorldSaveWaitResult = "updated" | "created" | "timeout";

export interface WorldSaveWaitClock {
  before: WorldSaveStamp | null;
  readStamp: () => WorldSaveStamp | null;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  timeoutMs?: number;
  pollMs?: number;
}

/**
 * Wait until `{map}.ark` appears (first save on a new map) or becomes newer than
 * the pre-SaveWorld stamp. Times out after {@link WORLD_SAVE_CONFIRM_TIMEOUT_MS}.
 */
export async function waitForWorldSaveUpdate(input: WorldSaveWaitClock): Promise<WorldSaveWaitResult> {
  const timeoutMs = input.timeoutMs ?? WORLD_SAVE_CONFIRM_TIMEOUT_MS;
  const pollMs = input.pollMs ?? WORLD_SAVE_CONFIRM_POLL_MS;
  const deadline = input.now() + timeoutMs;
  for (;;) {
    const after = input.readStamp();
    if (input.before === null) {
      if (after !== null) {
        return "created";
      }
    } else if (after !== null && after.mtimeMs > input.before.mtimeMs) {
      return "updated";
    }
    if (input.now() >= deadline) {
      return "timeout";
    }
    await input.sleep(pollMs);
  }
}

/**
 * After DoExit, wait until the process leaves. `Log file closed` is recorded
 * when that exit is also visible, but it does not release the process by itself.
 * `Closing by request` alone keeps the wait open.
 */
export async function waitForCleanShutdown(input: ShutdownWaitClock): Promise<ShutdownWaitResult> {
  const timeoutMs = input.timeoutMs ?? SHUTDOWN_EXIT_TIMEOUT_MS;
  const pollMs = input.pollMs ?? SHUTDOWN_POLL_MS;
  const deadline = input.now() + timeoutMs;
  for (;;) {
    const closed = assessShutdownLog(input.readLog()).logFileClosed;
    if (input.hasExited()) return closed ? "log-closed" : "exited";
    if (input.now() >= deadline) return "timeout";
    await input.sleep(pollMs);
  }
}
