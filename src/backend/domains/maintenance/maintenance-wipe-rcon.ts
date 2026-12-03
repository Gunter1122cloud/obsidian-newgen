import type { InstanceService } from "../instances/instance-service";
import type { ServerRepository } from "../../infra/db/server-repository";
import { RconCommandNotSentError } from "../../infra/rcon/rcon-session-manager";

// Per-command RCON response budgets; other callers retain the client's default.
const WIPE_RCON_READY_TIMEOUT_MS = 60_000;
const WIPE_SAVE_WORLD_TIMEOUT_MS = 120_000;
const WIPE_DESTROY_DINOS_TIMEOUT_MS = 180_000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms).unref?.();
  });
}

function logWipeRconResult(
  servers: ServerRepository,
  serverId: string,
  command: string,
  outcome: string,
  startedAt: number,
  timeoutMs: number,
  ok: boolean,
): void {
  const server = servers.get(serverId);
  const map = server?.name ?? serverId;
  servers.addEvent(
    serverId,
    "rcon_command",
    ok ? "info" : "warning",
    `Maintenance wild wipe [${map}] ${command}: ${outcome}; elapsedMs=${Date.now() - startedAt}; timeoutMs=${timeoutMs}`,
  );
}

export async function execWipeCommand(
  instances: InstanceService,
  servers: ServerRepository,
  serverId: string,
  command: "SaveWorld" | "DestroyWildDinos",
): Promise<void> {
  const timeoutMs = command === "SaveWorld" ? WIPE_SAVE_WORLD_TIMEOUT_MS : WIPE_DESTROY_DINOS_TIMEOUT_MS;
  const startedAt = Date.now();
  try {
    // The persistent client owns the response timer. Never race or retry a mutation.
    const response = await instances.execRcon(serverId, command, { recordEvent: false, timeoutMs });
    if (
      /^(?:error\b|failed\b|unknown command\b|unrecognized command\b|not authorized\b|permission denied\b)/i.test(
        response.trim(),
      )
    ) {
      throw new Error("RCON command rejected");
    }
    logWipeRconResult(servers, serverId, command, "response received", startedAt, timeoutMs, true);
  } catch (error) {
    const outcome = error instanceof RconCommandNotSentError ? "not sent" : "execution unconfirmed";
    const reason =
      error instanceof Error && error.message === "Timeout waiting for RCON response" ? " (response timeout)" : "";
    logWipeRconResult(servers, serverId, command, outcome + reason, startedAt, timeoutMs, false);
    throw new Error(`${command}: ${outcome}${reason}`);
  }
}

export async function ensureRconForWipe(
  instances: InstanceService,
  servers: ServerRepository,
  serverId: string,
  isIntentionalStop: () => boolean,
): Promise<void> {
  const startedAt = Date.now();
  const deadline = startedAt + WIPE_RCON_READY_TIMEOUT_MS;
  // execRcon reconnects the existing persistent session if disconnected. Only
  // the read-only probe may be retried; never queue SaveWorld/wipe on failure.
  let timer: NodeJS.Timeout | undefined;
  try {
    const ready = await Promise.race([
      (async () => {
        while (Date.now() < deadline && !isIntentionalStop()) {
          try {
            await instances.execRcon(serverId, "ListPlayers", { recordEvent: false });
            return Date.now() < deadline && !isIntentionalStop();
          } catch {
            if (Date.now() < deadline) await delay(Math.min(1_000, deadline - Date.now()));
          }
        }
        return false;
      })(),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), WIPE_RCON_READY_TIMEOUT_MS);
        timer.unref();
      }),
    ]);
    if (ready) {
      logWipeRconResult(servers, serverId, "RCON/ListPlayers", "ready", startedAt, WIPE_RCON_READY_TIMEOUT_MS, true);
      return;
    }
  } finally {
    clearTimeout(timer);
  }
  logWipeRconResult(
    servers,
    serverId,
    "RCON/ListPlayers",
    "unavailable; SaveWorld and DestroyWildDinos not sent",
    startedAt,
    WIPE_RCON_READY_TIMEOUT_MS,
    false,
  );
  throw new Error("RCON not ready for wipe; SaveWorld and DestroyWildDinos not sent");
}
