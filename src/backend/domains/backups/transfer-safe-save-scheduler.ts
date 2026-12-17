/**
 * One delayed, coalesced `SaveWorld` per map after cross-ARK arrivals.
 *
 * With `-usestore`, a downloaded character lives only in server memory (plus a
 * temporary profile) until the next world save, so a crash right after a
 * transfer can lose it. Saving on every login stalls the game thread, so we:
 * - wait `delayMs` after the arrival (the spawn / unstasis burst is over),
 * - fold every arrival that happens before the save starts into that save,
 * - keep at least `minIntervalMs` between two saves of the same map,
 * - run at most one save at a time across all maps (global queue),
 * - give the save up to `timeoutMs` (big maps take seconds) and retry once,
 * - skip it when ASA's own autosave already wrote the world after the arrival.
 */

export interface TransferSafeSaveDeps {
  /** Sends an RCON command and resolves with the response. */
  exec(serverId: string, command: string, timeoutMs: number): Promise<string>;
  isRunning(serverId: string): boolean;
  addEvent(serverId: string, severity: "info" | "warning", message: string): void;
  /**
   * Epoch ms of the newest world save file write (`.ark` / `.arkrbf`), or null
   * when unknown. Lets a save be skipped when an autosave already covered it.
   */
  lastWorldSaveAt?(serverId: string): Promise<number | null>;
}

export interface TransferSafeSaveOptions {
  delayMs?: number;
  minIntervalMs?: number;
  timeoutMs?: number;
  retryDelayMs?: number;
}

const TRANSFER_SAVE_DELAY_MS = 60_000;
const TRANSFER_SAVE_MIN_INTERVAL_MS = 180_000;
const TRANSFER_SAVE_TIMEOUT_MS = 120_000;
const TRANSFER_SAVE_RETRY_DELAY_MS = 60_000;
const AUTOSAVE_TRUST_MARGIN_MS = 30_000;

interface PendingSave {
  timer: NodeJS.Timeout;
  dueAt: number;
  arrivals: Set<string>;
  attempt: number;
  /** When the newest covered arrival was detected (after its download). */
  latestArrivalAt: number;
}

export class TransferSafeSaveScheduler {
  private readonly pending = new Map<string, PendingSave>();
  private readonly lastStartedAt = new Map<string, number>();
  private queue: Promise<void> = Promise.resolve();
  private disposed = false;
  private readonly delayMs: number;
  private readonly minIntervalMs: number;
  private readonly timeoutMs: number;
  private readonly retryDelayMs: number;

  constructor(
    private readonly deps: TransferSafeSaveDeps,
    options: TransferSafeSaveOptions = {},
  ) {
    this.delayMs = options.delayMs ?? TRANSFER_SAVE_DELAY_MS;
    this.minIntervalMs = options.minIntervalMs ?? TRANSFER_SAVE_MIN_INTERVAL_MS;
    this.timeoutMs = options.timeoutMs ?? TRANSFER_SAVE_TIMEOUT_MS;
    this.retryDelayMs = options.retryDelayMs ?? TRANSFER_SAVE_RETRY_DELAY_MS;
  }

  /** Ask for a save that covers `arrival` (a player name or id). */
  request(serverId: string, arrival: string): void {
    this.schedule(serverId, [arrival], 0, this.delayMs);
  }

  /** Is a save waiting (not yet started) for this map? */
  hasPending(serverId: string): boolean {
    return this.pending.has(serverId);
  }

  /** Resolves when every queued save has finished (tests, shutdown). */
  async idle(): Promise<void> {
    await this.queue;
  }

  dispose(): void {
    this.disposed = true;
    for (const entry of this.pending.values()) clearTimeout(entry.timer);
    this.pending.clear();
  }

  private schedule(
    serverId: string,
    arrivals: Iterable<string>,
    attempt: number,
    delayMs: number,
    latestArrivalAt?: number,
  ): void {
    if (this.disposed) return;
    const existing = this.pending.get(serverId);
    const now = Date.now();
    if (existing !== undefined) {
      for (const arrival of arrivals) existing.arrivals.add(arrival);
      existing.attempt = Math.min(existing.attempt, attempt);
      existing.latestArrivalAt = Math.max(existing.latestArrivalAt, latestArrivalAt ?? now);
      return;
    }
    const last = this.lastStartedAt.get(serverId);
    const dueAt = Math.max(now + delayMs, last === undefined ? 0 : last + this.minIntervalMs);
    const timer = setTimeout(() => this.fire(serverId), dueAt - now);
    timer.unref?.();
    this.pending.set(serverId, {
      timer,
      dueAt,
      arrivals: new Set(arrivals),
      attempt,
      latestArrivalAt: latestArrivalAt ?? now,
    });
  }

  private fire(serverId: string): void {
    const entry = this.pending.get(serverId);
    if (entry === undefined) return;
    // Arrivals after this point need a new save: the running one may miss them.
    this.pending.delete(serverId);
    const job = this.queue.then(() => this.run(serverId, entry.arrivals, entry.attempt, entry.latestArrivalAt));
    this.queue = job.catch(() => undefined);
  }

  private async run(serverId: string, arrivals: Set<string>, attempt: number, latestArrivalAt: number): Promise<void> {
    if (this.disposed) return;
    const who = Array.from(arrivals).slice(0, 5).join(", ") + (arrivals.size > 5 ? ` (+${arrivals.size - 5})` : "");
    if (!this.deps.isRunning(serverId)) {
      // Stop / restart saves the world itself; nothing to do.
      return;
    }
    if (await this.autosaveCovered(serverId, latestArrivalAt)) {
      this.deps.addEvent(
        serverId,
        "info",
        `Transfer-safe save skipped for ${who}: ASA autosave already saved the world`,
      );
      return;
    }
    const startedAt = Date.now();
    this.lastStartedAt.set(serverId, startedAt);
    try {
      const response = await this.deps.exec(serverId, "SaveWorld", this.timeoutMs);
      const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
      const acknowledged = /world saved/i.test(response);
      this.deps.addEvent(
        serverId,
        acknowledged ? "info" : "warning",
        acknowledged
          ? `Transfer-safe world save done in ${seconds}s after arrival of ${who}`
          : `Transfer-safe world save sent for ${who} but ASA did not confirm it (${seconds}s): ${response.trim().slice(0, 120)}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (attempt === 0 && this.deps.isRunning(serverId)) {
        this.deps.addEvent(
          serverId,
          "warning",
          `Transfer-safe world save failed for ${who} (${message}); retrying in ${Math.round(this.retryDelayMs / 1000)}s`,
        );
        this.lastStartedAt.delete(serverId);
        this.schedule(serverId, arrivals, 1, this.retryDelayMs, latestArrivalAt);
        return;
      }
      this.deps.addEvent(
        serverId,
        "warning",
        `Transfer-safe world save failed for ${who}: ${message}. The next ASA autosave will persist the character.`,
      );
    }
  }

  private async autosaveCovered(serverId: string, latestArrivalAt: number): Promise<boolean> {
    if (this.deps.lastWorldSaveAt === undefined) return false;
    try {
      const savedAt = await this.deps.lastWorldSaveAt(serverId);
      // The file is written after the in-memory snapshot is taken: only trust a
      // write that finished well after the arrival, so its snapshot includes it.
      return savedAt !== null && savedAt > latestArrivalAt + AUTOSAVE_TRUST_MARGIN_MS;
    } catch {
      return false;
    }
  }
}
