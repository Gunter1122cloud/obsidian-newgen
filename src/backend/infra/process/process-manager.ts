import { type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import type { ServerProfile, ServerRuntimeInfo, SessionPortSet, StartServerOptions } from "@shared/types";
import {
  LEFT_RUNNING_SCHEMA_VERSION,
  type LeftRunningProcessIdentity,
  type LiveProcessIdentity,
} from "@shared/settings/left-running";
import { rconExec } from "../rcon/rcon-client";
import type { AsaStartupFailure } from "@shared/asa/asa-startup-failure";
import { createAdoptedChildHandle } from "./adopted-child";
import { killWinProcessTreeAsync } from "./kill-win-process-tree";
import { queryWindowsProcessIdentity } from "./windows-process-identity";
import { windowsProcessHasMainWindow } from "./windows-process-main-window";
import { spawnAsaProcess } from "./process-spawn";
import {
  DEFAULT_READY_PROBE_MIN_WAIT_MS,
  DEFAULT_READY_SETTLE_MS,
  isStartupAdvertisement,
  SAFE_UPDATE_STARTUP_TIMEOUT_MS,
  type RuntimeLogSource,
} from "./process-readiness";
import { waitUntilReady as waitUntilManagedReady, type ReadyWaitHost } from "./process-ready-wait";
import { startManagedProcess, type ProcessStartHost, type ProcessStartManaged } from "./process-start";
import {
  collectLeaveIdentities as collectLeaveIdentitiesForHost,
  detachAfterLeavePersist as detachAfterLeavePersistForHost,
  detachForLeave as detachForLeaveForHost,
  reattachManagedProcess,
  verifiedLoaderIdentity,
  type ProcessLeaveHost,
} from "./process-leave";
import {
  beginGracefulStop as beginGracefulStopForHost,
  finishGracefulStop as finishGracefulStopForHost,
  type BeginGracefulStopResult,
  type FinishGracefulStopResult,
  type GracefulStopHandle,
  type ProcessGracefulStopHost,
} from "./process-graceful-stop";
import { type OperatorClosedExit } from "./process-stop";
import { handleManagedProcessExit } from "./process-managed-exit";
import { captureAsaLogSessionAnchor, readAsaLogSessionExcerpt } from "./asa-log-tail";
import { readPrimaryWorldSaveStamp } from "./shutdown-confirm";
import { AsaApiWindowPoller } from "./process-asa-api-loading";
import {
  appendProcessRuntimeLog,
  captureProcessRuntimeChunk,
  clearProcessRuntimePartials,
  flushProcessRuntimePartials,
} from "./process-runtime-logs";

export type { OperatorClosedExit };
export type { BeginGracefulStopResult, FinishGracefulStopResult, GracefulStopHandle };

/** Ports used for this live process (including session-only overrides). */
type ManagedProcess = ProcessStartManaged;

/** Observed child exit that was not an operator stop. */
export interface UnexpectedManagedExit {
  serverId: string;
  exitCode: number | null;
  phase: "starting" | "running";
  lastError: string;
  diagnosis: AsaStartupFailure | null;
}

/** Optional persistent-session RCON path (falls back to one-shot `rconExec`). */
export type ManagedRconExecutor = (serverId: string, command: string) => Promise<string>;

export interface ProcessManagerOptions {
  /** Timeout waiting for readiness (RCON / log). Default 10 minutes. */
  readyTimeoutMs?: number;
  /** Interval between RCON attempts. Default 3s. */
  readyPollMs?: number;
  /**
   * Do not open RCON probes until this long after spawn, unless a startup
   * log signal was already seen. Default 45s.
   */
  readyProbeMinWaitMs?: number;
  /**
   * After the first successful ListPlayers, wait this long and confirm once
   * more before promoting to `running`. Default 15s.
   */
  readySettleMs?: number;
  /** Process factory override for lifecycle tests. */
  spawnProcess?: typeof spawnAsaProcess;
  /** Adopted-PID handle factory (Leave reattach tests). */
  createAdoptedChild?: (pid: number) => ChildProcess;
  /** OS identity probe (crash-recovery checkpoints / Leave snapshot). */
  queryOsIdentity?: (pid: number) => Promise<LiveProcessIdentity | null>;
  /**
   * Detect a visible main window for AsaApi boot UX (#243).
   * Defaults to a Windows MainWindowHandle probe.
   */
  hasMainWindow?: (pid: number) => Promise<boolean>;
  /** Main-window poll interval while asaApiLoading (default 2s). */
  asaApiWindowPollMs?: number;
  /** Persist durable identity while a managed process is active. */
  onProcessCheckpoint?: (record: LeftRunningProcessIdentity) => void;
  /** Clear durable identity after a managed process exits/stops. */
  onProcessCheckpointCleared?: (serverId: string) => void;
  /** Live profile passwords for runtime-console omit/redact (#144). */
  knownSecrets?: () => readonly string[];
}

const RCON_HOST = "127.0.0.1";
const DEFAULT_READY_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_READY_POLL_MS = 3000;

/**
 * Manages ASA server process lifecycle on Windows.
 * Emits "status" with ServerRuntimeInfo on each transition.
 *
 * `running` is only set when the server responds via RCON (or there is
 * a clear full-startup log signal), not when the OS process is created.
 */
export class ProcessManager extends EventEmitter {
  private readonly processes = new Map<string, ManagedProcess>();
  private readonly runtimeLogs = new Map<string, string[]>();
  /** Incomplete trailing line per server+source while chunks arrive mid-line. */
  private readonly runtimePartials = new Map<string, string>();
  private readonly readyTimeoutMs: number;
  private readonly readyPollMs: number;
  private readonly readyProbeMinWaitMs: number;
  private readonly readySettleMs: number;
  private readonly spawnProcess: typeof spawnAsaProcess;
  private readonly createAdoptedChild: (pid: number) => ChildProcess;
  private readonly queryOsIdentity: (pid: number) => Promise<LiveProcessIdentity | null>;
  private readonly hasMainWindow: (pid: number) => Promise<boolean>;
  private readonly onProcessCheckpoint: ((record: LeftRunningProcessIdentity) => void) | null;
  private readonly onProcessCheckpointCleared: ((serverId: string) => void) | null;
  private readonly knownSecrets: () => readonly string[];
  /** Prefer persistent session when wired from InstanceService. */
  private rconExecutor: ManagedRconExecutor | null = null;
  private readonly asaApiWindowPoller: AsaApiWindowPoller;

  constructor(options?: ProcessManagerOptions) {
    super();
    this.readyTimeoutMs = options?.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;
    this.readyPollMs = options?.readyPollMs ?? DEFAULT_READY_POLL_MS;
    this.readyProbeMinWaitMs = options?.readyProbeMinWaitMs ?? DEFAULT_READY_PROBE_MIN_WAIT_MS;
    this.readySettleMs = options?.readySettleMs ?? DEFAULT_READY_SETTLE_MS;
    this.spawnProcess = options?.spawnProcess ?? spawnAsaProcess;
    this.createAdoptedChild = options?.createAdoptedChild ?? createAdoptedChildHandle;
    this.queryOsIdentity = options?.queryOsIdentity ?? ((pid) => queryWindowsProcessIdentity(pid));
    this.hasMainWindow = options?.hasMainWindow ?? ((pid) => windowsProcessHasMainWindow(pid));
    this.onProcessCheckpoint = options?.onProcessCheckpoint ?? null;
    this.onProcessCheckpointCleared = options?.onProcessCheckpointCleared ?? null;
    this.knownSecrets = options?.knownSecrets ?? (() => []);
    this.asaApiWindowPoller = new AsaApiWindowPoller(options?.asaApiWindowPollMs ?? 2_000, {
      processes: this.processes,
      hasMainWindow: (pid) => this.hasMainWindow(pid),
      clearAsaApiLoading: (id, msg) => this.clearAsaApiLoading(id, msg),
    });
  }

  /**
   * Prefer a persistent RCON session (InstanceService) for stop/SaveWorld/DoExit.
   * Readiness probes stay on one-shot `rconExec` until status is `running`.
   */
  setRconExecutor(executor: ManagedRconExecutor | null): void {
    this.rconExecutor = executor;
  }

  private async executeRcon(profile: ServerProfile, command: string): Promise<string> {
    if (this.rconExecutor !== null) {
      return this.rconExecutor(profile.id, command);
    }
    return rconExec(RCON_HOST, profile.rconPort, profile.adminPassword, command);
  }

  /**
   * True when a managed child is still in the OS process table.
   */
  hasLiveProcess(serverId: string): boolean {
    const managed = this.processes.get(serverId);
    if (managed === undefined || managed.spawnFailed === true) return false;
    const { child } = managed;
    // Treat missing props (test fakes / adopted handles) like Node's null = not exited.
    return child.exitCode == null && child.signalCode == null;
  }

  private readonly safeStartupFailures = new Map<string, string>();

  recordSafeStartupFailure(serverId: string, message: string): void {
    this.safeStartupFailures.set(serverId, message);
    this.appendRuntimeLog(serverId, "error", message);
    this.emitStatus(serverId);
  }

  getStatus(serverId: string): ServerRuntimeInfo {
    const managed = this.processes.get(serverId);
    if (managed === undefined) {
      return {
        serverId,
        status: this.safeStartupFailures.has(serverId) ? "error" : "stopped",
        processLive: false,
        pid: null,
        startedAt: null,
        lastError: this.safeStartupFailures.get(serverId) ?? null,
        asaApiLoading: false,
      };
    }
    return {
      serverId,
      status: managed.status,
      processLive: this.hasLiveProcess(serverId),
      pid: managed.child.pid ?? null,
      startedAt: managed.startedAt,
      lastError: managed.lastError,
      asaApiLoading: managed.asaApiLoading === true,
      ...(managed.asaApiMode !== undefined ? { asaApiMode: managed.asaApiMode } : {}),
      ...(managed.asaApiFallback === true ? { asaApiFallback: true } : {}),
    };
  }

  /** Opaque identity survives Loader child adoption, but never a replacement Start. */
  getStartupIdentity(serverId: string): object | undefined {
    return this.processes.get(serverId)?.identity;
  }

  isSafeStartup(serverId: string): boolean {
    const managed = this.processes.get(serverId);
    return managed?.requireStartupAdvertisement === true || managed?.asaApiFallback === true;
  }

  isStartupAdvertised(serverId: string, identity: object): boolean {
    const managed = this.processes.get(serverId);
    return managed?.identity === identity && managed.startupAdvertised === true;
  }

  /** Reuse the normal tree-termination path, and never retry over a live failed process. */
  async discardFailedStartup(serverId: string, identity: object): Promise<void> {
    const managed = this.processes.get(serverId);
    if (managed === undefined) return;
    if (managed.identity !== identity) throw new Error("Startup process was replaced");
    if (this.hasLiveProcess(serverId)) {
      await this.terminateManaged(serverId, managed);
      if (this.hasLiveProcess(serverId) && !(await this.waitForExit(managed.child, 10_000))) {
        throw new Error("Failed startup process is still alive");
      }
    }
    if (this.processes.get(serverId) === managed && !this.hasLiveProcess(serverId)) {
      this.processes.delete(serverId);
      this.clearProcessCheckpoint(serverId);
      this.emitStatus(serverId);
    }
  }

  listStatuses(serverIds: string[]): ServerRuntimeInfo[] {
    return serverIds.map((id) => this.getStatus(id));
  }

  /** Server ids with a managed child (running / starting / stopping / error+live). */
  listManagedServerIds(): string[] {
    return Array.from(this.processes.keys());
  }

  /**
   * Ports the live process was started with (session overrides included).
   * Null when the server is not managed.
   */
  getRuntimePorts(serverId: string): SessionPortSet | null {
    const managed = this.processes.get(serverId);
    if (managed === undefined) return null;
    return { ...managed.runtimePorts };
  }

  /**
   * Overlay live runtime ports (and admin password) onto a saved profile for
   * RCON / conflict checks / post-ready GUS heal while the process is active.
   */
  applyRuntimePorts(profile: ServerProfile): ServerProfile {
    const managed = this.processes.get(profile.id);
    if (managed === undefined) return profile;
    return {
      ...profile,
      gamePort: managed.runtimePorts.gamePort,
      queryPort: managed.runtimePorts.queryPort,
      rconPort: managed.runtimePorts.rconPort,
      adminPassword: managed.adminPassword,
    };
  }

  isActive(serverId: string): boolean {
    if (!this.hasLiveProcess(serverId)) return false;
    const status = this.processes.get(serverId)?.status;
    return status === "starting" || status === "running" || status === "stopping" || status === "error";
  }

  getRuntimeLogSnapshot(serverId: string, limit = 300): string[] {
    const lines = this.runtimeLogs.get(serverId) ?? [];
    const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 300;
    return lines.slice(-safeLimit);
  }

  clearRuntimeLog(serverId: string): void {
    this.runtimeLogs.delete(serverId);
    this.clearRuntimePartials(serverId);
  }

  start(profile: ServerProfile, options?: StartServerOptions): void {
    this.safeStartupFailures.delete(profile.id);
    startManagedProcess(this.startHost(), profile, options);
  }

  /**
   * Result of {@link beginGracefulStop}: `saved` means RCON SaveWorld
   * succeeded and the process is still managed; `killed` means RCON failed
   * and the process was terminated; `absent` means nothing was running.
   */
  async beginGracefulStop(profile: ServerProfile): Promise<BeginGracefulStopResult> {
    return beginGracefulStopForHost(this.gracefulStopHost(), profile);
  }

  /**
   * After a successful {@link beginGracefulStop} (`saved`), send DoExit and
   * wait / force-kill. No-op if the process is already gone.
   */
  async finishGracefulStop(profile: ServerProfile, handle: GracefulStopHandle): Promise<FinishGracefulStopResult> {
    return finishGracefulStopForHost(this.gracefulStopHost(), profile, handle);
  }

  /**
   * Safe stop: SaveWorld, DoExit, wait for Log file closed or process exit, then kill fallback.
   * Prefer {@link InstanceService.stop} for user-initiated stops (pre-stop backup).
   */
  async stop(profile: ServerProfile): Promise<void> {
    const result = await this.beginGracefulStop(profile);
    if (result.phase === "saved") {
      await this.finishGracefulStop(profile, result.handle);
    }
  }

  /** Immediate termination without save (last resort). */
  async kill(serverId: string): Promise<void> {
    const managed = this.processes.get(serverId);
    if (managed === undefined) return;
    managed.readinessGeneration += 1;
    managed.status = "stopping";
    this.appendRuntimeLog(serverId, "warning", "Forcing process shutdown");
    this.emitStatus(serverId);
    await this.terminateManaged(serverId, managed);
    if (this.processes.get(serverId) === managed) {
      this.processes.delete(serverId);
      this.clearProcessCheckpoint(serverId);
      this.emitStatus(serverId);
    }
  }

  /** Stops all active processes (app shutdown). Prefer InstanceService.stopAllForAppQuit. */
  async stopAll(profiles: ServerProfile[]): Promise<void> {
    const stops: Array<Promise<void>> = [];
    for (const profile of profiles) {
      if (this.isActive(profile.id)) {
        stops.push(this.stop(profile));
      }
    }
    await Promise.allSettled(stops);
  }

  /**
   * When Stop/quit arrives while still `"starting"`, cancel readiness immediately
   * and treat the process as running so SaveWorld/DoExit can proceed. Waiting for
   * the full readiness timeout (up to 10 minutes) left Stop stuck on
   * "Waiting for server to finish starting…" whenever RCON never answered
   * (port/password drift after an ASA GUS rewrite).
   */
  async waitWhileStarting(serverId: string): Promise<void> {
    const managed = this.processes.get(serverId);
    if (managed !== undefined && managed.status === "starting") {
      managed.readinessGeneration += 1;
      managed.status = "running";
      managed.lastError = null;
      this.appendRuntimeLog(
        serverId,
        "warning",
        "Stop requested while starting; skipping remaining readiness wait so graceful stop can run",
      );
      this.emitStatus(serverId);
    }
  }

  /**
   * Refresh live RCON port/password used by readiness probes while `"starting"`.
   * No-op when idle or already running/stopping — launch-time credentials stay
   * immutable for graceful SaveWorld/DoExit after ready.
   */
  syncRuntimeAuth(profile: Pick<ServerProfile, "id" | "gamePort" | "queryPort" | "rconPort" | "adminPassword">): void {
    const managed = this.processes.get(profile.id);
    if (managed === undefined || managed.status !== "starting") {
      return;
    }
    const prev = managed.runtimePorts.rconPort;
    managed.runtimePorts = {
      gamePort: profile.gamePort,
      queryPort: profile.queryPort,
      rconPort: profile.rconPort,
    };
    managed.adminPassword = profile.adminPassword;
    if (prev !== profile.rconPort) {
      this.appendRuntimeLog(
        profile.id,
        "system",
        `RCON readiness port updated to ${profile.rconPort} (was ${prev}); continuing probes`,
      );
    }
  }

  /**
   * Snapshot process identities for durable recovery metadata (tests / legacy
   * Leave path). Requires OS creation time so the next launch can reject PID
   * reuse. Does not mutate process state.
   */
  async collectLeaveIdentities(
    profiles: ServerProfile[],
    options?: {
      queryOsIdentity?: (pid: number) => Promise<LiveProcessIdentity | null>;
      leftAt?: string;
    },
  ): Promise<LeftRunningProcessIdentity[]> {
    return collectLeaveIdentitiesForHost(this.leaveHost(), profiles, options);
  }

  /**
   * Detach previously snapshotted Leave processes (after durable metadata write).
   * Stops log capture, disconnects stdio, unrefs, and drops tracking.
   */
  detachAfterLeavePersist(records: LeftRunningProcessIdentity[]): void {
    detachAfterLeavePersistForHost(this.leaveHost(), records);
  }

  /**
   * @deprecated Prefer {@link collectLeaveIdentities} + {@link detachAfterLeavePersist}.
   * Kept for tests that expect a single call; still detaches only after a full snapshot.
   */
  async detachForLeave(
    profiles: ServerProfile[],
    options?: {
      queryOsIdentity?: (pid: number) => Promise<LiveProcessIdentity | null>;
      leftAt?: string;
    },
  ): Promise<LeftRunningProcessIdentity[]> {
    return detachForLeaveForHost(this.leaveHost(), profiles, options);
  }

  /**
   * Reattach to a validated crash-recovery process (same profile + OS identity).
   * Uses a synthetic child handle (PID poll) and Saved/Logs tail — no pipes.
   */
  async reattach(
    profile: ServerProfile,
    record: LeftRunningProcessIdentity,
    options?: {
      skipReadinessCheck?: boolean;
      queryOsIdentity?: (pid: number) => Promise<LiveProcessIdentity | null>;
    },
  ): Promise<void> {
    return reattachManagedProcess(this.leaveHost(), profile, record, options);
  }

  private gracefulStopHost(): ProcessGracefulStopHost {
    return {
      getManaged: (serverId) => this.processes.get(serverId),
      appendRuntimeLog: (serverId, source, message) => this.appendRuntimeLog(serverId, source, message),
      emitStatus: (serverId) => this.emitStatus(serverId),
      executeRcon: (profile, command) => this.executeRcon(profile, command),
      waitForExit: (child, timeoutMs) => this.waitForExit(child, timeoutMs),
      stopManagedCapture: (serverId, managed) => this.stopManagedCapture(serverId, managed),
      deleteManaged: (serverId) => {
        this.processes.delete(serverId);
      },
      clearProcessCheckpoint: (serverId) => this.clearProcessCheckpoint(serverId),
      terminateManaged: (serverId, managed) => this.terminateManaged(serverId, managed),
      captureLogMark: (installDir) => captureAsaLogSessionAnchor(installDir),
      readLogSince: (installDir, mark) => readAsaLogSessionExcerpt(installDir, mark, 256 * 1024),
      readWorldSaveStamp: (profile) => readPrimaryWorldSaveStamp(profile),
    };
  }

  private leaveHost(): ProcessLeaveHost {
    return {
      isActive: (serverId) => this.isActive(serverId),
      getManaged: (serverId) => this.processes.get(serverId),
      queryOsIdentity: (pid) => this.queryOsIdentity(pid),
      appendRuntimeLog: (serverId, source, message) => this.appendRuntimeLog(serverId, source, message),
      stopManagedCapture: (serverId, managed) => this.stopManagedCapture(serverId, managed),
      deleteManaged: (serverId) => {
        this.processes.delete(serverId);
      },
      emitStatus: (serverId) => this.emitStatus(serverId),
      createAdoptedChild: (pid) => this.createAdoptedChild(pid),
      setManaged: (serverId, managed) => {
        this.processes.set(serverId, managed);
      },
      writeProcessCheckpoint: (serverId, managed, live) => this.writeProcessCheckpoint(serverId, managed, live),
      captureRuntimeChunk: (serverId, source, text) => this.captureRuntimeChunk(serverId, source, text),
      onManagedExit: (serverId, managed, code) => this.onManagedExit(serverId, managed, code),
      waitUntilReady: (profile, managed, generation, options) =>
        this.waitUntilReady(profile, managed, generation, options),
    };
  }

  private startHost(): ProcessStartHost {
    return {
      isActive: (serverId) => this.isActive(serverId),
      clearRuntimeLog: (serverId) => this.clearRuntimeLog(serverId),
      spawnProcess: this.spawnProcess,
      appendRuntimeLog: (serverId, source, message) => this.appendRuntimeLog(serverId, source, message),
      registerManaged: (serverId, managed) => {
        this.processes.set(serverId, managed);
        if (managed.asaApiLoading === true) {
          this.asaApiWindowPoller.ensure();
        }
      },
      getManaged: (serverId) => this.processes.get(serverId),
      captureRuntimeChunk: (serverId, source, chunk) => this.captureRuntimeChunk(serverId, source, chunk),
      emitStatus: (serverId) => this.emitStatus(serverId),
      writeProcessCheckpoint: (serverId, managed) => this.writeProcessCheckpoint(serverId, managed),
      waitUntilReady: (profile, managed, generation) => this.waitUntilReady(profile, managed, generation),
      flushRuntimePartials: (serverId) => this.flushRuntimePartials(serverId),
      clearProcessCheckpoint: (serverId) => this.clearProcessCheckpoint(serverId),
      onManagedExit: (serverId, managed, code) => this.onManagedExit(serverId, managed, code),
    };
  }

  private readyWaitHost(managed: ManagedProcess): ReadyWaitHost {
    return {
      getManaged: (serverId) => this.processes.get(serverId),
      getRuntimeLogLines: (serverId) => this.runtimeLogs.get(serverId) ?? [],
      appendRuntimeLog: (serverId, source, message) => this.appendRuntimeLog(serverId, source, message),
      emitStatus: (serverId) => this.emitStatus(serverId),
      clearProcessCheckpoint: (serverId) => this.clearProcessCheckpoint(serverId),
      terminateManaged: async (serverId) => {
        await this.terminateManaged(serverId, managed);
      },
    };
  }

  private async waitUntilReady(
    profile: ServerProfile,
    managed: ManagedProcess,
    generation: number,
    options?: { terminateOnTimeout?: boolean },
  ): Promise<void> {
    return waitUntilManagedReady(
      this.readyWaitHost(managed),
      profile,
      managed,
      generation,
      {
        timeoutMs: managed.requireStartupAdvertisement ? SAFE_UPDATE_STARTUP_TIMEOUT_MS : this.readyTimeoutMs,
        pollMs: this.readyPollMs,
        probeMinWaitMs: this.readyProbeMinWaitMs,
        settleMs: this.readySettleMs,
      },
      options,
    );
  }

  private async writeProcessCheckpoint(
    serverId: string,
    managed: ManagedProcess,
    liveIdentity?: LiveProcessIdentity | null,
  ): Promise<void> {
    if (this.onProcessCheckpoint === null) {
      return;
    }
    try {
      const pid = managed.child.pid;
      if (pid === undefined || !Number.isInteger(pid) || pid <= 0) {
        return;
      }
      // Reuse a just-fetched identity when provided (reattach) to avoid a second
      // PowerShell round-trip during startup (#145 review).
      const live = liveIdentity !== undefined ? liveIdentity : await this.queryOsIdentity(pid);
      const osCreationTime = live?.osCreationTime?.trim() || null;
      if (osCreationTime === null) {
        this.appendRuntimeLog(
          serverId,
          "warning",
          "Could not checkpoint process identity (no OS creation time); crash reattach may be unavailable",
        );
        return;
      }
      const loaderIdentity = await verifiedLoaderIdentity(
        managed.installDir,
        live,
        managed.loaderPid,
        this.queryOsIdentity,
        managed.loaderIdentity,
      );
      if (this.processes.get(serverId) !== managed || managed.child.pid !== pid) return;
      if (loaderIdentity !== undefined) managed.loaderIdentity = loaderIdentity;
      this.onProcessCheckpoint({
        schemaVersion: LEFT_RUNNING_SCHEMA_VERSION,
        serverId,
        pid,
        executablePath: managed.executablePath,
        installDir: managed.installDir,
        startedAt: managed.startedAt,
        expectedCommandLine: managed.expectedCommandLine,
        launchArgs: [...managed.launchArgs],
        runtimePorts: { ...managed.runtimePorts },
        ...(managed.asaApiMode !== undefined ? { asaApiMode: managed.asaApiMode } : {}),
        ...(managed.asaApiFallback === true ? { asaApiFallback: true } : {}),
        ...(loaderIdentity !== undefined ? { loaderIdentity } : {}),
        osCreationTime,
        osExecutablePath: live?.executablePath ?? null,
        leftAt: new Date().toISOString(),
      });
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      this.appendRuntimeLog(serverId, "warning", `Process checkpoint write failed: ${detail}`);
    }
  }

  private clearProcessCheckpoint(serverId: string): void {
    try {
      this.onProcessCheckpointCleared?.(serverId);
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      this.appendRuntimeLog(serverId, "warning", `Process checkpoint clear failed: ${detail}`);
    }
  }

  private async terminateManaged(serverId: string, managed: ManagedProcess): Promise<void> {
    this.stopManagedCapture(serverId, managed);
    const loader = managed.loaderIdentity;
    const liveLoader = loader === undefined ? null : await this.queryOsIdentity(loader.pid);
    if (
      process.platform === "win32" &&
      loader !== undefined &&
      liveLoader !== null &&
      liveLoader.osCreationTime === loader.osCreationTime &&
      liveLoader.executablePath?.replace(/\\/g, "/").toLowerCase() ===
        loader.executablePath.replace(/\\/g, "/").toLowerCase() &&
      (await killWinProcessTreeAsync(loader.pid))
    ) {
      return;
    }
    const pid = managed.child.pid;
    if (process.platform === "win32" && pid !== undefined && (await killWinProcessTreeAsync(pid))) {
      return;
    }
    try {
      managed.child.kill();
    } catch {
      // already exited
    }
  }

  private stopManagedCapture(serverId: string, managed: ManagedProcess): void {
    managed.logTailer?.stop();
    managed.logTailer = null;
    if (this.processes.get(serverId) === managed) {
      this.flushRuntimePartials(serverId);
    }
  }

  private waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
    if (child.exitCode !== null) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        child.removeListener("exit", onExit);
        resolve(false);
      }, timeoutMs);
      const onExit = () => {
        clearTimeout(timer);
        resolve(true);
      };
      child.once("exit", onExit);
    });
  }

  private onManagedExit(serverId: string, managed: ManagedProcess, code: number | null): void {
    handleManagedProcessExit(
      {
        getManaged: (id) => this.processes.get(id),
        flushRuntimePartials: (id) => this.flushRuntimePartials(id),
        appendRuntimeLog: (id, source, message) => this.appendRuntimeLog(id, source, message),
        clearProcessCheckpoint: (id) => this.clearProcessCheckpoint(id),
        getRuntimeLogSnapshot: (id, limit) => this.getRuntimeLogSnapshot(id, limit),
        deleteManagedUnlessError: (id, entry) => {
          if (entry.status !== "error") {
            this.processes.delete(id);
          }
        },
        emitOperatorClosed: (payload) => {
          this.emit("operator-closed", payload);
        },
        emitUnexpectedExit: (payload) => {
          this.emit("unexpected-exit", payload);
        },
        emitStatus: (id) => this.emitStatus(id),
      },
      serverId,
      managed,
      code,
    );
  }

  private emitStatus(serverId: string): void {
    this.emit("status", this.getStatus(serverId));
  }

  private captureRuntimeChunk(serverId: string, source: RuntimeLogSource, chunk: string): void {
    captureProcessRuntimeChunk(
      this.runtimePartials,
      (id, src, message) => this.appendRuntimeLog(id, src, message),
      serverId,
      source,
      chunk,
      () => this.clearAsaApiLoading(serverId, "Ark Server API finished loading; following normal server startup."),
    );
  }

  /** Drop Overview “Loading Ark Server API…” when the console appears or logs write. */
  private clearAsaApiLoading(serverId: string, message: string): void {
    const managed = this.processes.get(serverId);
    if (managed === undefined || managed.asaApiLoading !== true) return;
    managed.asaApiLoading = false;
    this.appendRuntimeLog(serverId, "system", message);
    this.emitStatus(serverId);
    this.asaApiWindowPoller.stopIfIdle();
  }

  private flushRuntimePartials(serverId: string): void {
    flushProcessRuntimePartials(
      this.runtimePartials,
      (id, src, message) => this.appendRuntimeLog(id, src, message),
      serverId,
    );
  }

  private clearRuntimePartials(serverId: string): void {
    clearProcessRuntimePartials(this.runtimePartials, serverId);
  }

  /** Append a line to the in-memory Runtime log (also used by temporary INI lock watch). */
  appendRuntimeLog(serverId: string, source: string, message: string): void {
    const managed = this.processes.get(serverId);
    if (
      managed?.status === "starting" &&
      managed.requireStartupAdvertisement &&
      isStartupAdvertisement(source, message)
    ) {
      managed.startupAdvertised = true;
    }
    appendProcessRuntimeLog(this.runtimeLogs, this.knownSecrets, serverId, source, message);
  }
}
