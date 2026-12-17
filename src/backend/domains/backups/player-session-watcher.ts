import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { EventEmitter } from "node:events";
import type { ServerProfile, ServerRuntimeInfo } from "@shared/types";
import type { BackupService } from "./backup-service";
import type { ServerRepository } from "../../infra/db/server-repository";
import type { ProcessManager } from "../../infra/process/process-manager";
import { rconExec } from "../../infra/rcon/rcon-client";
import { parseListPlayersResponse, type ListedPlayer } from "./list-players";
import type { PlayerSessionSaveMode } from "@shared/settings/player-session-save-mode";
import type { TransferSafeSaveScheduler } from "./transfer-safe-save-scheduler";
import type { ClusterTransferSnapshotter } from "./cluster-transfer-snapshots";
import { clusterTransferFile, resolveClusterTransferLocation, usesStoreSaves } from "./cluster-transfer-files";

const RCON_HOST = "127.0.0.1";
/** A transfer file rewritten this long before the join still counts (ListPlayers lag). */
const ARRIVAL_LOOKBACK_MS = 120_000;
/** After a NewGen start / self-update, catch transfers that happened while it was away. */
const SEED_LOOKBACK_MS = 180_000;
/** Players may sit on the spawn screen before downloading their survivor. */
const ARRIVAL_WATCH_MS = 10 * 60_000;

export interface SessionSaveConfig {
  getMode: () => PlayerSessionSaveMode;
  transferSaves: Pick<TransferSafeSaveScheduler, "request">;
  snapshots?: Pick<ClusterTransferSnapshotter, "maybeScan"> | null;
}

interface TrackedArrival {
  label: string;
  sinceMs: number;
  untilMs: number;
}
/** Fast enough to catch short join→leave sessions; still light on RCON. */
const DEFAULT_POLL_MS = 10_000;
const PLAYER_PROFILE_RE = /\.(arkprofile)(\.bak)?$/i;
const RECENT_BACKUP_DEDUP_MS = 90_000;
/**
 * The `.arkprofile` safety-net scan walks SavedArks + SaveGames; doing that
 * every RCON poll on every map was needless disk I/O (audit N-L6). ARK flushes
 * profiles on save/leave, so a minute is plenty for a backstop.
 */
const DEFAULT_PROFILE_SCAN_MS = 60_000;
/** SavedArks/<Map>/<id>.arkprofile sits at depth 1; leave room for cluster subfolders. */
const PROFILE_SCAN_MAX_DEPTH = 3;

/** Prefer persistent session; falls back to one-shot `rconExec`. */
export type ListPlayersExecutor = (serverId: string) => Promise<string>;

interface PlayersUpdatedPayload {
  serverId: string;
  players: ListedPlayer[];
  timestamp: string;
  error: string | null;
}

/**
 * Polls `ListPlayers` while a server is running and creates per-player
 * profile backups on join/leave. First successful snapshot only seeds
 * the online set (no backups for players already present).
 *
 * Reliability extras:
 * - Immediate tick on process status transitions (running / leaving running)
 * - Flush disconnect backups for remaining online players when leaving `running`
 * - SavedArks `.arkprofile*` mtime scan (catches flushes RCON missed)
 *
 * Emits `players-updated` after each ListPlayers attempt (success or failure).
 */
export class PlayerSessionWatcher extends EventEmitter {
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  private pendingRetick = false;
  private readonly onlineByServer = new Map<string, Map<string, ListedPlayer>>();
  private readonly profileMtimes = new Map<string, Map<string, number>>();
  private readonly profileScanSeeded = new Set<string>();
  private readonly lastProfileScanAt = new Map<string, number>();
  private readonly recentSessionBackupAt = new Map<string, number>();
  private readonly rconFailStreak = new Map<string, number>();
  private readonly lastPlayersPush = new Map<string, { error: string | null; fingerprint: string }>();
  private listPlayersExecutor: ListPlayersExecutor | null = null;
  private sessionSaves: SessionSaveConfig | null = null;
  private rconHealthListener: ((serverId: string, ok: boolean) => void) | null = null;
  private readonly arrivals = new Map<string, Map<string, TrackedArrival>>();

  constructor(
    private readonly backups: BackupService,
    private readonly servers: ServerRepository,
    private readonly processes: ProcessManager,
    private readonly pollMs = DEFAULT_POLL_MS,
    private readonly profileScanMs = DEFAULT_PROFILE_SCAN_MS,
  ) {
    super();
  }

  /**
   * Prefer the persistent RCON session (InstanceService.execRcon).
   * When unset, falls back to one-shot `rconExec`.
   */
  setListPlayersExecutor(executor: ListPlayersExecutor | null): void {
    this.listPlayersExecutor = executor;
  }

  /**
   * Join/leave save policy. Unconfigured (tests, old wiring) keeps the legacy
   * behaviour: a full SaveWorld + profile backup on every join and leave.
   */
  configureSessionSaves(config: SessionSaveConfig | null): void {
    this.sessionSaves = config;
  }

  /** Receives every ListPlayers outcome (hung-server watchdog). */
  setRconHealthListener(listener: ((serverId: string, ok: boolean) => void) | null): void {
    this.rconHealthListener = listener;
  }

  private saveMode(): PlayerSessionSaveMode {
    return this.sessionSaves?.getMode() ?? "legacy";
  }

  getOnlinePlayers(serverId: string): ListedPlayer[] {
    const online = this.onlineByServer.get(serverId);
    if (online === undefined) return [];
    return Array.from(online.values());
  }

  /** Force an immediate ListPlayers for one server (manual UI refresh). */
  async refreshServer(serverId: string): Promise<ListedPlayer[]> {
    const server = this.servers.get(serverId);
    if (server === null) {
      return [];
    }
    await this.tickServer(server);
    return this.getOnlinePlayers(serverId);
  }

  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.pollMs);
    this.timer.unref();
    this.processes.on("status", this.onProcessStatus);
    void this.tick();
  }

  stop(): void {
    this.processes.off("status", this.onProcessStatus);
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.onlineByServer.clear();
    this.profileMtimes.clear();
    this.profileScanSeeded.clear();
    this.lastProfileScanAt.clear();
    this.recentSessionBackupAt.clear();
    this.rconFailStreak.clear();
    this.lastPlayersPush.clear();
    this.arrivals.clear();
  }

  private readonly onProcessStatus = (info: ServerRuntimeInfo): void => {
    if (
      info.status === "running" ||
      info.status === "stopping" ||
      info.status === "stopped" ||
      info.status === "error"
    ) {
      void this.tick();
    }
  };

  /** Exposed for unit tests. */
  async tick(): Promise<void> {
    if (this.ticking) {
      this.pendingRetick = true;
      return;
    }
    this.ticking = true;
    try {
      do {
        this.pendingRetick = false;
        for (const server of this.servers.list()) {
          await this.tickServer(server);
        }
      } while (this.pendingRetick);
    } finally {
      this.ticking = false;
    }
  }

  private emitPlayersUpdated(serverId: string, players: ListedPlayer[], error: string | null): void {
    const fingerprint = players.map((player) => `${player.key}\0${player.name ?? ""}`).join("\n");
    const prior = this.lastPlayersPush.get(serverId);
    if (prior !== undefined && prior.error === error && prior.fingerprint === fingerprint) {
      return;
    }
    this.lastPlayersPush.set(serverId, { error, fingerprint });
    const payload: PlayersUpdatedPayload = {
      serverId,
      players,
      timestamp: new Date().toISOString(),
      error,
    };
    this.emit("players-updated", payload);
  }

  private async fetchListPlayers(server: ServerProfile): Promise<string> {
    if (this.listPlayersExecutor !== null) {
      return this.listPlayersExecutor(server.id);
    }
    const runtime = this.processes.applyRuntimePorts(server);
    return rconExec(RCON_HOST, runtime.rconPort, runtime.adminPassword, "ListPlayers");
  }

  private async tickServer(server: ServerProfile): Promise<void> {
    const status = this.processes.getStatus(server.id).status;
    if (status !== "running") {
      const hadTrackedSession =
        this.onlineByServer.has(server.id) ||
        this.profileMtimes.has(server.id) ||
        this.profileScanSeeded.has(server.id) ||
        this.rconFailStreak.has(server.id);
      await this.flushOnlineAsDisconnect(server);
      this.arrivals.delete(server.id);
      this.onlineByServer.delete(server.id);
      this.profileMtimes.delete(server.id);
      this.profileScanSeeded.delete(server.id);
      this.lastProfileScanAt.delete(server.id);
      this.rconFailStreak.delete(server.id);
      // Avoid a quiet empty push every poll tick for stopped servers — that
      // was remounting workspace chrome (tooltips/menus) every ~10s.
      if (hadTrackedSession) {
        this.emitPlayersUpdated(server.id, [], null);
      } else {
        this.lastPlayersPush.delete(server.id);
      }
      return;
    }

    let listed: ListedPlayer[] | null = null;
    try {
      const response = await this.fetchListPlayers(server);
      listed = parseListPlayersResponse(response);
      this.rconFailStreak.set(server.id, 0);
      this.rconHealthListener?.(server.id, true);
      this.emitPlayersUpdated(server.id, listed, null);
    } catch (error) {
      this.rconHealthListener?.(server.id, false);
      const streak = (this.rconFailStreak.get(server.id) ?? 0) + 1;
      this.rconFailStreak.set(server.id, streak);
      const message = error instanceof Error ? error.message : String(error);
      // Keep previous online set; log occasionally so silent RCON death is visible.
      if (streak === 1 || streak % 6 === 0) {
        this.servers.addEvent(
          server.id,
          "error",
          "warning",
          `ListPlayers RCON failed (${streak}x); player session backups may lag: ${message}`,
        );
      }
      this.emitPlayersUpdated(server.id, this.getOnlinePlayers(server.id), message);
    }

    const mode = this.saveMode();
    if (listed !== null) {
      const next = new Map(listed.map((player) => [player.key, player]));
      const previous = this.onlineByServer.get(server.id);
      this.onlineByServer.set(server.id, next);

      if (previous !== undefined) {
        for (const [key, player] of next) {
          if (!previous.has(key)) {
            await this.onArrival(server, player, mode, ARRIVAL_LOOKBACK_MS);
          }
        }
        for (const [key, player] of previous) {
          if (!next.has(key)) {
            await this.onDeparture(server, player, mode);
          }
        }
      } else if (mode === "transfer-safe") {
        // Seed tick: no backups, but a transfer that landed while NewGen was
        // away (self-update, restart) still needs its world save.
        for (const player of next.values()) this.trackArrival(server, player, SEED_LOOKBACK_MS);
      }
    }

    if (mode === "transfer-safe") await this.checkArrivals(server);
    if (mode !== "off") await this.scanClusterSnapshots(server);
    if (mode === "off") return;

    const lastScan = this.lastProfileScanAt.get(server.id);
    if (lastScan === undefined || Date.now() - lastScan >= this.profileScanMs) {
      this.lastProfileScanAt.set(server.id, Date.now());
      await this.scanProfileFiles(server);
    }
  }

  private async onArrival(
    server: ServerProfile,
    player: ListedPlayer,
    mode: PlayerSessionSaveMode,
    lookbackMs: number,
  ): Promise<void> {
    if (mode === "off") return;
    if (mode === "legacy") {
      await this.safePlayerBackup(server.id, "connect", player, true);
      return;
    }
    this.trackArrival(server, player, lookbackMs);
    if (!usesStoreSaves(server)) await this.safePlayerBackup(server.id, "connect", player, false);
  }

  private async onDeparture(server: ServerProfile, player: ListedPlayer, mode: PlayerSessionSaveMode): Promise<void> {
    this.arrivals.get(server.id)?.delete(player.key);
    if (mode === "off") return;
    if (mode === "legacy") {
      await this.safePlayerBackup(server.id, "disconnect", player, true);
      return;
    }
    // Leaving never risks the character (it stays in the world): no SaveWorld.
    if (!usesStoreSaves(server)) await this.safePlayerBackup(server.id, "disconnect", player, false);
  }

  /** Start watching a newly seen player's transfer file (transfer-safe mode). */
  private trackArrival(server: ServerProfile, player: ListedPlayer, lookbackMs: number): void {
    const location = resolveClusterTransferLocation(server);
    if (location.kind === "none") return; // not clustered: nobody arrives by transfer
    const label = player.name ?? player.key;
    const file = clusterTransferFile(location, player.key);
    if (location.kind === "unknown" || file === null || !existsSync(location.path)) {
      // Cannot tell a transfer from a login: protect the character anyway.
      this.sessionSaves?.transferSaves.request(server.id, label);
      return;
    }
    const now = Date.now();
    let tracked = this.arrivals.get(server.id);
    if (tracked === undefined) {
      tracked = new Map();
      this.arrivals.set(server.id, tracked);
    }
    tracked.set(player.key, { label, sinceMs: now - lookbackMs, untilMs: now + ARRIVAL_WATCH_MS });
  }

  /** A transfer file rewritten since the join means the survivor was downloaded here. */
  private async checkArrivals(server: ServerProfile): Promise<void> {
    const tracked = this.arrivals.get(server.id);
    if (tracked === undefined || tracked.size === 0) return;
    const location = resolveClusterTransferLocation(server);
    const now = Date.now();
    for (const [key, arrival] of tracked) {
      const file = clusterTransferFile(location, key);
      let mtimeMs: number | null = null;
      if (file !== null) {
        try {
          mtimeMs = (await stat(file)).mtimeMs;
        } catch {
          mtimeMs = null; // no transfer file yet
        }
      }
      if (mtimeMs !== null && mtimeMs >= arrival.sinceMs) {
        tracked.delete(key);
        this.sessionSaves?.transferSaves.request(server.id, arrival.label);
      } else if (now > arrival.untilMs) {
        tracked.delete(key); // plain login, no download within the window
      }
    }
  }

  private async scanClusterSnapshots(server: ServerProfile): Promise<void> {
    const snapshots = this.sessionSaves?.snapshots;
    if (snapshots === undefined || snapshots === null) return;
    const location = resolveClusterTransferLocation(server);
    if (location.kind !== "dir") return;
    // Throttled per folder inside the snapshotter; shared by every map of the cluster.
    await snapshots.maybeScan(location.clusterId, location.path);
  }

  private async flushOnlineAsDisconnect(server: ServerProfile): Promise<void> {
    const previous = this.onlineByServer.get(server.id);
    if (previous === undefined || previous.size === 0) return;
    const mode = this.saveMode();
    if (mode === "off") return;
    // Stop / restart already saves the world: never add a SaveWorld per player.
    if (mode !== "legacy" && usesStoreSaves(server)) return;
    for (const player of previous.values()) {
      await this.safePlayerBackup(server.id, "disconnect", player, mode === "legacy");
    }
  }

  /**
   * Safety net when ListPlayers misses a short session: new/changed
   * `.arkprofile*` files while the player is not currently online.
   */
  private async scanProfileFiles(server: ServerProfile): Promise<void> {
    const online = this.onlineByServer.get(server.id) ?? new Map();
    const previousMtimes = this.profileMtimes.get(server.id) ?? new Map();
    const nextMtimes = new Map<string, number>();
    const seeded = this.profileScanSeeded.has(server.id);
    const discovered: Array<{ key: string; path: string; mtimeMs: number }> = [];

    for (const root of playerSearchRoots(server)) {
      if (!existsSync(root)) continue;
      const files = await listFilesRecursive(root);
      for (const file of files) {
        const name = basename(file);
        if (!isPlayerProfileFile(name)) continue;
        try {
          const mtimeMs = (await stat(file)).mtimeMs;
          nextMtimes.set(file, mtimeMs);
          const stem = profileStem(name);
          const key = normalizePlayerKey(stem);
          if (key.length === 0) continue;
          discovered.push({ key, path: file, mtimeMs });
        } catch {
          // File may disappear mid-scan.
        }
      }
    }

    this.profileMtimes.set(server.id, nextMtimes);

    if (!seeded) {
      this.profileScanSeeded.add(server.id);
      return;
    }

    for (const entry of discovered) {
      if (online.has(entry.key)) continue;
      const prev = previousMtimes.get(entry.path);
      const isNew = prev === undefined;
      const changed = prev !== undefined && entry.mtimeMs > prev + 1;
      if (!isNew && !changed) continue;
      await this.safePlayerBackup(
        server.id,
        "disconnect",
        {
          key: entry.key,
          name: null,
        },
        this.saveMode() === "legacy",
      );
    }
  }

  private async safePlayerBackup(
    serverId: string,
    event: "connect" | "disconnect",
    player: ListedPlayer,
    flush: boolean,
  ): Promise<void> {
    const dedupeKey = `${serverId}:${event}:${player.key}`;
    const last = this.recentSessionBackupAt.get(dedupeKey) ?? 0;
    if (Date.now() - last < RECENT_BACKUP_DEDUP_MS) {
      return;
    }
    this.recentSessionBackupAt.set(dedupeKey, Date.now());

    try {
      const record = flush
        ? await this.backups.createPlayerSessionBackup(serverId, event, player.key, player.name)
        : await this.backups.createPlayerSessionBackup(serverId, event, player.key, player.name, { flush: false });
      // Empty (no profile on disk) — allow a later retry once the file appears.
      if (record === null) {
        this.recentSessionBackupAt.delete(dedupeKey);
      }
    } catch (error) {
      // Allow a later retry if packaging failed.
      this.recentSessionBackupAt.delete(dedupeKey);
      this.servers.addEvent(
        serverId,
        "error",
        "warning",
        `Player ${event} backup failed for ${player.name ?? player.key}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

function normalizePlayerKey(value: string): string {
  return value.trim().toLowerCase().replace(/^eos:/i, "");
}

function isPlayerProfileFile(name: string): boolean {
  return PLAYER_PROFILE_RE.test(name) || name.toLowerCase().endsWith(".profilebak");
}

function profileStem(name: string): string {
  return name.replace(/\.(arkprofile)(\.bak)?$/i, "").replace(/\.profilebak$/i, "");
}

function playerSearchRoots(server: ServerProfile): string[] {
  const savedRoot = join(server.installDir, "ShooterGame", "Saved");
  return [join(savedRoot, "SavedArks"), join(savedRoot, "SaveGames")];
}

async function listFilesRecursive(root: string, depth = 0): Promise<string[]> {
  if (!existsSync(root)) return [];
  const out: string[] = [];
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) {
      if (depth < PROFILE_SCAN_MAX_DEPTH) out.push(...(await listFilesRecursive(full, depth + 1)));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}
