import type { HangWatchdogMode } from "@shared/settings/hang-watchdog";

/**
 * Detects a server whose process is alive but whose game thread stopped.
 *
 * Signals (both must stop for a hang):
 * - RCON: fed by the ListPlayers poll every 10 s ({@link noteRcon}).
 * - ShooterGame.log write time: ASA writes a ServerPerf line every minute.
 *
 * RCON silent but the log still growing = only RCON is broken: reported once,
 * never restarted. Both silent for `alertAfterMs` = reported; for
 * `restartAfterMs` (mode `restart`) = one restart through the normal restart
 * path (SaveWorld → DoExit → force kill when they fail → start).
 */

export interface HangWatchdogDeps {
  listRunning(): Array<{ id: string; name: string }>;
  /** Epoch ms of the last ShooterGame.log write, or null when unknown. */
  logWrittenAt(serverId: string): Promise<number | null>;
  getMode(): HangWatchdogMode;
  /** Maintenance / stop / restart in progress: never interfere. */
  isBusy(serverId: string): boolean;
  addEvent(serverId: string, severity: "info" | "warning" | "error", message: string): void;
  notify?(serverId: string, serverName: string, message: string): void;
  restart(serverId: string): Promise<void>;
}

export interface HangWatchdogOptions {
  checkMs?: number;
  alertAfterMs?: number;
  restartAfterMs?: number;
  rconOnlyAfterMs?: number;
}

const CHECK_MS = 30_000;
const ALERT_AFTER_MS = 3 * 60_000;
const RESTART_AFTER_MS = 10 * 60_000;
const RCON_ONLY_AFTER_MS = 5 * 60_000;

interface ServerState {
  /** Last successful RCON reply, or the moment we started watching. */
  lastRconOkAt: number;
  alerted: "none" | "hung" | "rcon-only";
  restarted: boolean;
}

export class ServerHangWatchdog {
  private readonly states = new Map<string, ServerState>();
  private timer: NodeJS.Timeout | null = null;
  private checking = false;
  private readonly checkMs: number;
  private readonly alertAfterMs: number;
  private readonly restartAfterMs: number;
  private readonly rconOnlyAfterMs: number;

  constructor(
    private readonly deps: HangWatchdogDeps,
    options: HangWatchdogOptions = {},
  ) {
    this.checkMs = options.checkMs ?? CHECK_MS;
    this.alertAfterMs = options.alertAfterMs ?? ALERT_AFTER_MS;
    this.restartAfterMs = options.restartAfterMs ?? RESTART_AFTER_MS;
    this.rconOnlyAfterMs = options.rconOnlyAfterMs ?? RCON_ONLY_AFTER_MS;
  }

  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => void this.check(), this.checkMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.states.clear();
  }

  /** Called after every ListPlayers attempt on a running server. */
  noteRcon(serverId: string, ok: boolean): void {
    const state = this.stateFor(serverId);
    if (!ok) return;
    state.lastRconOkAt = Date.now();
    if (state.alerted !== "none") {
      this.deps.addEvent(serverId, "info", "Server is responding again (RCON answers)");
    }
    state.alerted = "none";
    state.restarted = false;
  }

  /** Exposed for tests; runs one check over all running servers. */
  async check(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      const running = this.deps.listRunning();
      const runningIds = new Set(running.map((server) => server.id));
      for (const id of this.states.keys()) if (!runningIds.has(id)) this.states.delete(id);
      const mode = this.deps.getMode();
      if (mode === "off") return;
      for (const server of running) await this.checkServer(server, mode);
    } finally {
      this.checking = false;
    }
  }

  private stateFor(serverId: string): ServerState {
    let state = this.states.get(serverId);
    if (state === undefined) {
      state = { lastRconOkAt: Date.now(), alerted: "none", restarted: false };
      this.states.set(serverId, state);
    }
    return state;
  }

  private async checkServer(server: { id: string; name: string }, mode: HangWatchdogMode): Promise<void> {
    const state = this.stateFor(server.id);
    if (this.deps.isBusy(server.id)) {
      // Stops, restarts and maintenance legitimately silence RCON.
      state.lastRconOkAt = Date.now();
      return;
    }
    const now = Date.now();
    const rconSilentMs = now - state.lastRconOkAt;
    if (rconSilentMs < this.alertAfterMs) return;

    let logWrittenAt: number | null = null;
    try {
      logWrittenAt = await this.deps.logWrittenAt(server.id);
    } catch {
      logWrittenAt = null;
    }
    // Unknown log = cannot prove the game thread stopped: treat as alive.
    const logSilentMs = logWrittenAt === null ? 0 : now - logWrittenAt;
    const hungMs = Math.min(rconSilentMs, logSilentMs);

    if (hungMs < this.alertAfterMs) {
      if (rconSilentMs >= this.rconOnlyAfterMs && state.alerted === "none") {
        state.alerted = "rcon-only";
        this.deps.addEvent(
          server.id,
          "warning",
          `RCON has not answered for ${minutes(rconSilentMs)} min, but the game log is still written: the game runs, only RCON is stuck (no restart)`,
        );
      }
      return;
    }

    if (state.alerted !== "hung") {
      state.alerted = "hung";
      const message = `Server "${server.name}" looks frozen: no RCON answer and no log line for ${minutes(hungMs)} min`;
      this.deps.addEvent(server.id, "error", message);
      this.deps.notify?.(server.id, server.name, message);
    }

    if (mode !== "restart" || state.restarted || hungMs < this.restartAfterMs) return;
    state.restarted = true;
    this.deps.addEvent(
      server.id,
      "error",
      `Restarting frozen server "${server.name}" after ${minutes(hungMs)} min without response`,
    );
    // Not awaited: a restart can take minutes and must not block other maps.
    void this.deps.restart(server.id).catch((error: unknown) => {
      this.deps.addEvent(
        server.id,
        "error",
        `Restart of frozen server "${server.name}" failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }
}

function minutes(ms: number): number {
  return Math.floor(ms / 60_000);
}
