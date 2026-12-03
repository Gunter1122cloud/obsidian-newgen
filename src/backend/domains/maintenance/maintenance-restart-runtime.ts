/**
 * Per-server scheduled restart countdown + InstanceService.restart (#487)
 * and optional post-restart wild wipe (#488).
 */

import {
  MAINTENANCE_MANUAL_RESTART_PRESET_OFFSETS,
  MAINTENANCE_RESTART_PRESET_OFFSETS,
  normalizeManualRestartWarnings,
} from "@shared/maintenance/maintenance-policy";
import {
  MAINTENANCE_FAIL_LIMIT,
  MAINTENANCE_RCON_SOFT_FAIL_LIMIT,
  MAINTENANCE_RUN_NOW_LEAD_MS,
  MAINTENANCE_SCHEDULER_TICK_MS,
  MAINTENANCE_WIPE_POST_READY_MS,
  MAINTENANCE_WIPE_READY_TIMEOUT_MS,
  maxWarningLeadMs,
  nextLocalRestartAt,
  parseMaintenanceOffsetToMs,
  renderLastMinuteRestart,
  renderWarningTemplate,
  resolveWarningOffsetLabels,
  shouldUseLastMinuteChat,
} from "@shared/maintenance/maintenance-schedule";
import type {
  MaintenanceCountdownPhase,
  MaintenanceJobWarnings,
  MaintenancePolicy,
  MaintenancePolicyStatus,
  ServerMaintenanceRuntime,
  ServerRuntimeInfo,
} from "@shared/types";
import type { InstanceService } from "../instances/instance-service";
import type { ProcessManager } from "../../infra/process/process-manager";
import type { ServerRepository } from "../../infra/db/server-repository";
import type { MaintenanceRepository } from "../../infra/db/maintenance-repository";
import { RconCommandNotSentError } from "../../infra/rcon/rcon-session-manager";

interface ActiveCountdown {
  serverId: string;
  targetAtMs: number;
  /**
   * ISO of the scheduled local target from `nextLocalRestartAt` (schedule only).
   * Used so Cancel / skip mark the same occurrence `considerSchedule` checks.
   */
  scheduleTargetKey: string | null;
  /** Offset labels already Broadcast for this window. */
  firedOffsets: Set<string>;
  /** Consecutive Broadcast failures in this window (soft-fail → hard-fail). */
  rconFailStreak: number;
  cancelRequested: boolean;
  phase: MaintenanceCountdownPhase;
  timer: NodeJS.Timeout | null;
  /**
   * Bumped whenever the timer is cleared so a queued setTimeout callback that
   * races with cancel / reschedule is ignored even if `active` still matches.
   */
  timerGeneration: number;
  runPromise: Promise<void> | null;
  source: "schedule" | "run_now" | "manual";
  scheduledAtMs: number | null;
}

interface LastRestartMemory {
  atIso: string;
  ok: boolean;
}

interface LastWipeMemory {
  atIso: string;
  ok: boolean;
}

// Per-command RCON response budgets; other callers retain the client's default.
const WIPE_RCON_READY_TIMEOUT_MS = 60_000;
const WIPE_SAVE_WORLD_TIMEOUT_MS = 120_000;
const WIPE_DESTROY_DINOS_TIMEOUT_MS = 180_000;

const MANUAL_RESTART_CANCELED_CHAT = "Server restart canceled. The server will remain online.";

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms).unref?.();
  });
}

export class MaintenanceRestartRuntime {
  /**
   * Session-only pause / fail streak / completed schedule keys / last outcome.
   * Cleared when YARK quits — intentional (same honesty as backup schedule
   * requiring the app open). See docs/maintenance.md § Session runtime state.
   */
  private readonly pausedServerIds = new Set<string>();
  private readonly failStreak = new Map<string, number>();
  private readonly active = new Map<string, ActiveCountdown>();
  private readonly lastRestart = new Map<string, LastRestartMemory>();
  private readonly lastWipe = new Map<string, LastWipeMemory>();
  /** Scheduled target keys already completed/skipped this process. */
  private readonly completedTargets = new Set<string>();

  private peerBusy: ((serverId: string) => boolean) | null = null;
  private peerPauseNotify: ((serverId: string) => void) | null = null;
  /** Called when a countdown arms/tears down so main can re-push status (#573). */
  private runtimeChange: (serverId: string) => void = () => {};

  constructor(
    private readonly repo: MaintenanceRepository,
    private readonly servers: ServerRepository,
    private readonly processes: ProcessManager,
    private readonly instances: InstanceService,
  ) {}

  /** Avoid overlapping restart + auto-update windows on the same server. */
  setPeerBusyCheck(check: (serverId: string) => boolean): void {
    this.peerBusy = check;
  }

  /** When this runtime hits the fail-streak pause, pause the peer job too. */
  setPeerPauseNotify(notify: (serverId: string) => void): void {
    this.peerPauseNotify = notify;
  }

  /** Called when the live countdown state changes so main can re-push status. */
  setRuntimeChangeNotify(notify: (serverId: string) => void): void {
    this.runtimeChange = notify;
  }

  /** Renderer updates are observational and must never own the countdown. */
  private notifyRuntimeChange(serverId: string): void {
    try {
      this.runtimeChange(serverId);
    } catch (error) {
      console.error(`Maintenance runtime status update failed for ${serverId}`, error);
    }
  }

  private isPeerBusy(serverId: string): boolean {
    return this.peerBusy?.(serverId) === true;
  }

  /** Warning config that owns a window: manual restart uses its own job. */
  private warningsForSource(policy: MaintenancePolicy, source: ActiveCountdown["source"]): MaintenanceJobWarnings {
    return source === "manual" ? normalizeManualRestartWarnings(policy.manualRestartWarnings) : policy.restartWarnings;
  }

  private presetTableForSource(
    source: ActiveCountdown["source"],
  ): Record<"quiet" | "standard" | "strict", readonly string[]> {
    return source === "manual" ? MAINTENANCE_MANUAL_RESTART_PRESET_OFFSETS : MAINTENANCE_RESTART_PRESET_OFFSETS;
  }

  isSchedulePaused(serverId: string): boolean {
    return this.pausedServerIds.has(serverId);
  }

  /** True while a restart warning / restart / wipe window is active. */
  hasActiveCountdown(serverId: string): boolean {
    return this.active.has(serverId);
  }

  /** Pause from the peer runtime (fail-streak) without bumping this job's streak. */
  pauseScheduleFromPeer(serverId: string): void {
    this.pausedServerIds.add(serverId);
  }

  clearSchedulePause(serverId: string): void {
    this.pausedServerIds.delete(serverId);
    this.failStreak.delete(serverId);
  }

  private nextScheduledOccurrence(policy: MaintenancePolicy, fromMs: number): { at: Date; wipe: boolean } | null {
    if (!policy.restartEnabled) return null;
    const timers = [
      ...(policy.primaryRestartEnabled !== false
        ? [{ days: policy.restartDaysOfWeek, timeLocal: policy.restartTimeLocal, wipe: policy.wipeEnabled }]
        : []),
      ...(policy.additionalRestartTimers ?? [])
        .filter((timer) => timer.enabled)
        .map((timer) => ({ days: [0, 1, 2, 3, 4, 5, 6], timeLocal: timer.timeLocal, wipe: timer.wipeEnabled })),
    ];
    let next: { at: Date; wipe: boolean } | null = null;
    for (const timer of timers) {
      let at = nextLocalRestartAt(timer.days, timer.timeLocal, fromMs);
      while (at !== null && this.completedTargets.has(`${policy.serverId}:${at.toISOString()}`)) {
        at = nextLocalRestartAt(timer.days, timer.timeLocal, at.getTime());
      }
      if (at !== null && (next === null || at < next.at)) next = { at, wipe: timer.wipe };
    }
    return next;
  }

  enrichStatus(policy: MaintenancePolicy): MaintenancePolicyStatus {
    const active = this.active.get(policy.serverId);
    const last = this.lastRestart.get(policy.serverId);
    const wipe = this.lastWipe.get(policy.serverId);
    const now = Date.now();
    const paused = this.pausedServerIds.has(policy.serverId);
    let nextRestartAt: string | null = null;
    if (policy.restartEnabled && active === undefined && !paused) {
      const next = this.nextScheduledOccurrence(policy, now);
      if (next !== null) nextRestartAt = next.at.toISOString();
    } else if (active !== undefined) {
      nextRestartAt = new Date(active.targetAtMs).toISOString();
    }

    return {
      ...policy,
      schedulePaused: this.pausedServerIds.has(policy.serverId),
      nextRestartAt,
      countdownRemainingMs:
        active !== undefined && (active.phase === "warning" || active.phase === "last_minute")
          ? Math.max(0, active.targetAtMs - now)
          : active !== undefined
            ? 0
            : null,
      countdownPhase: active?.phase ?? "idle",
      countdownKind: active !== undefined ? (active.source === "manual" ? "manual" : "restart") : null,
      lastRestartAt: last?.atIso ?? null,
      lastRestartOk: last?.ok ?? null,
      lastUpdateAt: null,
      lastUpdateOk: null,
      steamUpdateAvailable: false,
      lastWipeAt: wipe?.atIso ?? null,
      lastWipeOk: wipe?.ok ?? null,
      cancelable:
        active !== undefined &&
        (active.phase === "warning" || active.phase === "last_minute") &&
        !active.cancelRequested,
    };
  }

  /** Manual-restart opt-in + live countdown for ServerRuntimeInfo (#573). */
  annotateStatus(info: ServerRuntimeInfo): ServerRuntimeInfo {
    const policy = this.repo.getPolicy(info.serverId);
    const status = this.enrichStatus(policy);
    const countdownKind =
      status.countdownKind === "restart" || status.countdownKind === "manual" ? status.countdownKind : null;
    const maintenance: ServerMaintenanceRuntime = {
      manualRestartWarningsEnabled: policy.manualRestartWarningsEnabled,
      countdown:
        countdownKind !== null && status.nextRestartAt !== null
          ? {
              kind: countdownKind,
              phase: status.countdownPhase,
              targetAtMs: Date.parse(status.nextRestartAt),
            }
          : null,
    };
    return { ...info, maintenance };
  }

  async runScheduledCycle(): Promise<void> {
    const policies = this.repo.listPolicies();
    for (const policy of policies) {
      try {
        await this.considerSchedule(policy);
      } catch (error) {
        console.error(`Maintenance schedule tick failed for ${policy.serverId}`, error);
      }
    }
  }

  async runRestartNow(serverId: string): Promise<MaintenancePolicyStatus> {
    const policy = this.repo.getPolicy(serverId);
    const server = this.servers.get(serverId);
    if (server === null) throw new Error("Server does not exist");
    if (!server.enabled) throw new Error("Server is disabled");
    if (!this.processes.isActive(serverId)) {
      throw new Error("Server is not running");
    }
    if (this.pausedServerIds.has(serverId)) {
      throw new Error("Maintenance schedules are paused for this server");
    }
    if (this.active.has(serverId)) {
      // Scheduler already armed this window — return live status (UI may have
      // been idle until the next poll).
      return this.enrichStatus(policy);
    }
    if (this.isPeerBusy(serverId)) {
      throw new Error("An auto-update countdown is already active — Cancel it first, or wait");
    }
    const targetAtMs = Date.now() + MAINTENANCE_RUN_NOW_LEAD_MS;
    this.startCountdown(policy, targetAtMs, "run_now", null);
    return this.enrichStatus(policy);
  }

  /**
   * Manual "Restart with player warning" (#573): opt-in per server. The configured
   * warning offsets define both the cadence and the window length (longest
   * offset), then the same graceful restart path as Run now.
   */
  async runManualRestartWarning(serverId: string): Promise<MaintenancePolicyStatus> {
    const policy = this.repo.getPolicy(serverId);
    if (!policy.manualRestartWarningsEnabled) {
      throw new Error("Manual restart warnings are off for this server");
    }
    // Manual warnings intentionally expose only the three short presets. If a
    // policy written by an earlier build still says `custom`, keep the manual
    // action safe and predictable by using the Standard cadence rather than a
    // legacy 30-minute custom window.
    const manualWarnings = this.warningsForSource(policy, "manual");
    const offsets = resolveWarningOffsetLabels(manualWarnings, MAINTENANCE_MANUAL_RESTART_PRESET_OFFSETS);
    const leadMs = maxWarningLeadMs(offsets);
    if (leadMs <= 0) {
      throw new Error("Add at least one warning time in Maintenance → Manual restart warnings");
    }
    const server = this.servers.get(serverId);
    if (server === null) throw new Error("Server does not exist");
    if (!server.enabled) throw new Error("Server is disabled");
    if (!this.processes.isActive(serverId)) {
      throw new Error("Server is not running");
    }
    if (this.pausedServerIds.has(serverId)) {
      throw new Error("Maintenance schedules are paused for this server");
    }
    if (this.isIntentionalStop(serverId)) {
      throw new Error("A stop is already in progress for this server");
    }
    const active = this.active.get(serverId);
    if (active !== undefined) {
      if (active.source !== "manual") {
        throw new Error("Another maintenance countdown is already active");
      }
      return this.enrichStatus(policy);
    }
    if (this.isPeerBusy(serverId)) {
      throw new Error("An auto-update countdown is already active — Cancel it first, or wait");
    }
    this.startCountdown(policy, Date.now() + leadMs, "manual", null);
    return this.enrichStatus(policy);
  }

  cancelUpcoming(serverId: string): MaintenancePolicyStatus {
    const active = this.active.get(serverId);
    if (active !== undefined) {
      const shouldNotifyPlayers = active.source === "manual" && active.firedOffsets.size > 0;
      active.cancelRequested = true;
      this.clearTimer(active);
      this.markOccurrenceDone(active);
      this.active.delete(serverId);
      this.notifyRuntimeChange(serverId);
      if (shouldNotifyPlayers) {
        void this.instances
          .execRcon(serverId, `ServerChat ${MANUAL_RESTART_CANCELED_CHAT}`, { recordEvent: false })
          .catch(() => {
            // The restart is already cancelled. A disconnected RCON session
            // must not turn that operator action back into an active window.
          });
      }
    }
    return this.enrichStatus(this.repo.getPolicy(serverId));
  }

  private markOccurrenceDone(state: ActiveCountdown): void {
    if (state.scheduleTargetKey !== null) {
      this.completedTargets.add(state.scheduleTargetKey);
    }
  }

  private isCurrentTick(serverId: string, expectedTargetAtMs: number): ActiveCountdown | null {
    const state = this.active.get(serverId);
    if (state === undefined) return null;
    if (state.cancelRequested) return null;
    if (state.targetAtMs !== expectedTargetAtMs) return null;
    return state;
  }

  private async considerSchedule(policy: MaintenancePolicy): Promise<void> {
    if (!policy.restartEnabled) return;
    if (this.pausedServerIds.has(policy.serverId)) return;
    if (this.active.has(policy.serverId)) return;
    if (this.isPeerBusy(policy.serverId)) return;

    const server = this.servers.get(policy.serverId);
    if (server === null || !server.enabled) return;
    if (!this.processes.isActive(policy.serverId)) return;
    if (this.isIntentionalStop(policy.serverId)) return;

    const now = Date.now();
    const occurrence = this.nextScheduledOccurrence(policy, now);
    if (occurrence === null) return;
    const next = occurrence.at;
    const targetKey = `${policy.serverId}:${next.toISOString()}`;

    const offsets = resolveWarningOffsetLabels(policy.restartWarnings, MAINTENANCE_RESTART_PRESET_OFFSETS);
    // Warnings Off → lead 0; still arm within one scheduler tick so T0 runs.
    const armWindowMs = Math.max(maxWarningLeadMs(offsets), MAINTENANCE_SCHEDULER_TICK_MS);
    const remaining = next.getTime() - now;
    if (remaining > armWindowMs) return;

    this.startCountdown(policy, Math.max(now + 1_000, next.getTime()), "schedule", targetKey, next.getTime());
  }

  private startCountdown(
    policy: MaintenancePolicy,
    targetAtMs: number,
    source: "schedule" | "run_now" | "manual",
    scheduleTargetKey: string | null,
    scheduledAtMs: number | null = null,
  ): void {
    const remaining = targetAtMs - Date.now();
    const warnings = this.warningsForSource(policy, source);
    const state: ActiveCountdown = {
      serverId: policy.serverId,
      targetAtMs,
      scheduleTargetKey,
      scheduledAtMs,
      firedOffsets: new Set(),
      rconFailStreak: 0,
      cancelRequested: false,
      phase: shouldUseLastMinuteChat(remaining, warnings, source) ? "last_minute" : "warning",
      timer: null,
      timerGeneration: 0,
      runPromise: null,
      source,
    };
    this.active.set(policy.serverId, state);
    this.notifyRuntimeChange(policy.serverId);
    void this.tickCountdown(policy.serverId, targetAtMs);
  }

  private clearTimer(state: ActiveCountdown): void {
    if (state.timer !== null) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    state.timerGeneration += 1;
  }

  private scheduleNextTick(serverId: string, expectedTargetAtMs: number, delayMs: number): void {
    const state = this.isCurrentTick(serverId, expectedTargetAtMs);
    if (state === null) return;
    this.clearTimer(state);
    const generation = state.timerGeneration;
    state.timer = setTimeout(() => {
      // Re-check immediately: clearTimeout does not dequeue an already-queued
      // macrotask, and cancel/reschedule may have raced past clearTimer.
      const current = this.isCurrentTick(serverId, expectedTargetAtMs);
      if (current === null || current.timerGeneration !== generation) return;
      void this.tickCountdown(serverId, expectedTargetAtMs);
    }, delayMs);
    // unref: do not keep Node alive for idle countdown timers alone. The Electron
    // main process always has other refs, so ticks still fire in normal desktop use.
    state.timer.unref();
  }

  /**
   * Operator/YARK shutdown in progress or just finished — not an unexpected death.
   * `isActive` stays true while status is `stopping`, so this must be checked
   * before Broadcast / restart work, not only after `!isActive`.
   */
  private isIntentionalStop(serverId: string): boolean {
    if (this.instances.isStopInProgress(serverId)) return true;
    const status = this.processes.getStatus(serverId).status;
    return status === "stopping" || status === "stopped";
  }

  private abortWindowQuiet(state: ActiveCountdown): void {
    this.clearTimer(state);
    this.markOccurrenceDone(state);
    this.active.delete(state.serverId);
    this.notifyRuntimeChange(state.serverId);
  }

  private abortWindowHard(state: ActiveCountdown, message: string): void {
    this.clearTimer(state);
    this.markOccurrenceDone(state);
    this.active.delete(state.serverId);
    this.recordFail(state.serverId, message);
    this.notifyRuntimeChange(state.serverId);
  }

  /** Soft-fail Broadcast; hard-fail after consecutive tick failures. */
  private noteRconOutcome(state: ActiveCountdown, ok: boolean, errorMessage: string): "continue" | "abort" {
    if (ok) {
      state.rconFailStreak = 0;
      return "continue";
    }
    state.rconFailStreak += 1;
    if (state.rconFailStreak >= MAINTENANCE_RCON_SOFT_FAIL_LIMIT) {
      this.abortWindowHard(state, `RCON ServerChat failed ${state.rconFailStreak} times: ${errorMessage}`);
      return "abort";
    }
    return "continue";
  }

  private async tickCountdown(serverId: string, expectedTargetAtMs: number): Promise<void> {
    const state = this.isCurrentTick(serverId, expectedTargetAtMs);
    if (state === null) {
      const orphan = this.active.get(serverId);
      if (orphan?.cancelRequested === true) this.active.delete(serverId);
      return;
    }

    // Catch UI/stop-all while process is still live (status `stopping`).
    if (this.isIntentionalStop(serverId)) {
      this.abortWindowQuiet(state);
      return;
    }

    if (!this.processes.isActive(serverId)) {
      // Unexpected exit (typically status `error`) — count toward fail-streak.
      this.abortWindowHard(state, "Server stopped during maintenance countdown");
      return;
    }

    const policy = this.repo.getPolicy(serverId);
    const now = Date.now();
    if (state.scheduledAtMs !== null) {
      const occurrence = this.nextScheduledOccurrence(policy, state.scheduledAtMs - 1);
      if (occurrence?.at.getTime() !== state.scheduledAtMs) {
        this.abortWindowQuiet(state);
        return;
      }
    }
    const remainingMs = state.targetAtMs - now;

    if (remainingMs <= 0) {
      state.phase = "restarting";
      await this.executeRestart(policy, state);
      return;
    }

    const warnings = this.warningsForSource(policy, state.source);

    if (shouldUseLastMinuteChat(remainingMs, warnings, state.source)) {
      state.phase = "last_minute";
      const sec = remainingMs / 1_000;
      let broadcastOk = true;
      let broadcastError = "";
      try {
        await this.instances.execRcon(serverId, `ServerChat ${renderLastMinuteRestart(sec)}`, { recordEvent: false });
      } catch (error) {
        broadcastOk = false;
        broadcastError = error instanceof Error ? error.message : String(error);
      }
      const still = this.isCurrentTick(serverId, expectedTargetAtMs);
      if (still === null) return;
      if (this.noteRconOutcome(still, broadcastOk, broadcastError) === "abort") {
        return;
      }
      this.scheduleNextTick(serverId, expectedTargetAtMs, 1_000);
      return;
    }

    if (remainingMs <= 60_000) {
      state.phase = "warning";
      this.scheduleNextTick(serverId, expectedTargetAtMs, Math.max(250, remainingMs));
      return;
    }

    state.phase = "warning";
    const offsets = resolveWarningOffsetLabels(warnings, this.presetTableForSource(state.source));
    for (const label of offsets) {
      const offsetMs = parseMaintenanceOffsetToMs(label);
      if (offsetMs === null) continue;
      if (state.firedOffsets.has(label)) continue;
      if (remainingMs > offsetMs) continue;

      let broadcastOk = true;
      let broadcastError = "";
      try {
        await this.instances.execRcon(serverId, `ServerChat ${renderWarningTemplate(warnings.template, remainingMs)}`, {
          recordEvent: false,
        });
      } catch (error) {
        broadcastOk = false;
        broadcastError = error instanceof Error ? error.message : String(error);
      }
      const still = this.isCurrentTick(serverId, expectedTargetAtMs);
      if (still === null) return;
      if (this.noteRconOutcome(still, broadcastOk, broadcastError) === "abort") {
        return;
      }
      if (broadcastOk) still.firedOffsets.add(label);
    }

    // Wake near next offset or last-minute boundary.
    let wakeIn = Math.min(remainingMs - 60_000, 15_000);
    for (const label of offsets) {
      const offsetMs = parseMaintenanceOffsetToMs(label);
      if (offsetMs === null || state.firedOffsets.has(label)) continue;
      const untilFire = remainingMs - offsetMs;
      if (untilFire > 0 && untilFire < wakeIn) wakeIn = untilFire;
    }
    if (this.isCurrentTick(serverId, expectedTargetAtMs) === null) return;
    this.scheduleNextTick(serverId, expectedTargetAtMs, Math.max(250, wakeIn));
  }

  private async executeRestart(policy: MaintenancePolicy, state: ActiveCountdown): Promise<void> {
    if (state.runPromise !== null) return;
    const serverId = policy.serverId;
    const expectedTargetAtMs = state.targetAtMs;
    state.runPromise = (async () => {
      try {
        if (this.isCurrentTick(serverId, expectedTargetAtMs) === null) return;
        if (this.isIntentionalStop(serverId)) {
          this.abortWindowQuiet(state);
          return;
        }
        const wipe =
          state.scheduledAtMs === null
            ? policy.wipeEnabled
            : this.nextScheduledOccurrence(policy, state.scheduledAtMs - 1)?.wipe === true;
        await this.instances.restart(serverId);
        const atIso = new Date().toISOString();
        this.lastRestart.set(serverId, { atIso, ok: true });
        this.failStreak.delete(serverId);
        this.markOccurrenceDone(state);

        if (wipe) {
          const still = this.isCurrentTick(serverId, expectedTargetAtMs);
          if (still === null) return;
          still.phase = "wiping";
          try {
            await this.runPostRestartWipe(serverId, policy);
            this.lastWipe.set(serverId, {
              atIso: new Date().toISOString(),
              ok: true,
            });
          } catch (wipeError) {
            const message = wipeError instanceof Error ? wipeError.message : String(wipeError);
            this.lastWipe.set(serverId, {
              atIso: new Date().toISOString(),
              ok: false,
            });
            // Restart already succeeded — do not inflate restart fail-streak.
            this.servers.addEvent(serverId, "error", "error", "Maintenance wild wipe failed", {
              what: "Post-restart wild wipe did not complete or could not be confirmed.",
              cause: message,
              suggestion:
                "Check the individual RCON results. If a command was sent but unconfirmed, verify its effect before any manual retry.",
            });
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.lastRestart.set(serverId, {
          atIso: new Date().toISOString(),
          ok: false,
        });
        this.markOccurrenceDone(state);
        this.recordFail(serverId, message);
      } finally {
        this.clearTimer(state);
        const current = this.active.get(serverId);
        if (current !== undefined && current.targetAtMs === expectedTargetAtMs) {
          this.active.delete(serverId);
        }
        this.notifyRuntimeChange(serverId);
      }
    })();
    await state.runPromise;
  }

  /**
   * After a successful maintenance restart: wait for ready, settle, optional
   * SaveWorld, then DestroyWildDinos (#488). Launch ForceRespawnDinos is unchanged.
   */
  private async runPostRestartWipe(serverId: string, policy: MaintenancePolicy): Promise<void> {
    await this.waitUntilRunningForWipe(serverId);
    const readyProcess = this.processes.getStatus(serverId);
    await this.ensureRconForWipe(serverId);
    await delay(MAINTENANCE_WIPE_POST_READY_MS);
    this.assertWipeProcess(serverId, readyProcess);
    await this.ensureRconForWipe(serverId);
    this.assertWipeProcess(serverId, readyProcess);
    if (policy.wipeSaveWorldFirst) {
      try {
        await this.execWipeCommand(serverId, "SaveWorld", WIPE_SAVE_WORLD_TIMEOUT_MS);
      } catch {
        throw new Error("SaveWorld failed or unconfirmed; DestroyWildDinos not sent");
      }
    }
    this.assertWipeProcess(serverId, readyProcess);
    await this.execWipeCommand(serverId, "DestroyWildDinos", WIPE_DESTROY_DINOS_TIMEOUT_MS);
  }

  private assertWipeProcess(serverId: string, readyProcess: ServerRuntimeInfo): void {
    const currentProcess = this.processes.getStatus(serverId);
    if (
      this.isIntentionalStop(serverId) ||
      !this.processes.isActive(serverId) ||
      currentProcess.status !== "running" ||
      readyProcess.pid === null ||
      currentProcess.pid !== readyProcess.pid ||
      currentProcess.startedAt !== readyProcess.startedAt
    ) {
      throw new Error("Server process changed or stop in progress; DestroyWildDinos not sent");
    }
  }

  private logWipeRconResult(
    serverId: string,
    command: string,
    outcome: string,
    startedAt: number,
    timeoutMs: number,
    ok: boolean,
  ): void {
    const server = this.servers.get(serverId);
    const map = server?.name ?? serverId;
    this.servers.addEvent(
      serverId,
      "rcon_command",
      ok ? "info" : "warning",
      `Maintenance wild wipe [${map}] ${command}: ${outcome}; elapsedMs=${Date.now() - startedAt}; timeoutMs=${timeoutMs}`,
    );
  }

  private async execWipeCommand(
    serverId: string,
    command: "SaveWorld" | "DestroyWildDinos",
    timeoutMs: number,
  ): Promise<void> {
    const startedAt = Date.now();
    try {
      // The persistent client owns the response timer. Never race or retry a mutation.
      const response = await this.instances.execRcon(serverId, command, { recordEvent: false, timeoutMs });
      if (
        /^(?:error\b|failed\b|unknown command\b|unrecognized command\b|not authorized\b|permission denied\b)/i.test(
          response.trim(),
        )
      ) {
        throw new Error("RCON command rejected");
      }
      this.logWipeRconResult(serverId, command, "response received", startedAt, timeoutMs, true);
    } catch (error) {
      const outcome = error instanceof RconCommandNotSentError ? "not sent" : "execution unconfirmed";
      const reason =
        error instanceof Error && error.message === "Timeout waiting for RCON response" ? " (response timeout)" : "";
      this.logWipeRconResult(serverId, command, outcome + reason, startedAt, timeoutMs, false);
      throw new Error(`${command}: ${outcome}${reason}`);
    }
  }

  private async waitUntilRunningForWipe(serverId: string): Promise<void> {
    const deadline = Date.now() + MAINTENANCE_WIPE_READY_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (this.isIntentionalStop(serverId)) {
        throw new Error("Stop in progress while waiting for post-restart ready");
      }
      const status = this.processes.getStatus(serverId).status;
      if (status === "running") return;
      if (status === "error" || status === "stopped") {
        throw new Error(`Server left starting (${status}) before post-restart wipe`);
      }
      await delay(500);
    }
    throw new Error("Timed out waiting for server ready after restart (wipe)");
  }

  private async ensureRconForWipe(serverId: string): Promise<void> {
    const startedAt = Date.now();
    const deadline = startedAt + WIPE_RCON_READY_TIMEOUT_MS;
    // execRcon reconnects the existing persistent session if disconnected. Only
    // the read-only probe may be retried; never queue SaveWorld/wipe on failure.
    let timer: NodeJS.Timeout | undefined;
    try {
      const ready = await Promise.race([
        (async () => {
          while (Date.now() < deadline && !this.isIntentionalStop(serverId)) {
            try {
              await this.instances.execRcon(serverId, "ListPlayers", { recordEvent: false });
              return Date.now() < deadline && !this.isIntentionalStop(serverId);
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
        this.logWipeRconResult(serverId, "RCON/ListPlayers", "ready", startedAt, WIPE_RCON_READY_TIMEOUT_MS, true);
        return;
      }
    } finally {
      clearTimeout(timer);
    }
    this.logWipeRconResult(
      serverId,
      "RCON/ListPlayers",
      "unavailable; SaveWorld and DestroyWildDinos not sent",
      startedAt,
      WIPE_RCON_READY_TIMEOUT_MS,
      false,
    );
    throw new Error("RCON not ready for wipe; SaveWorld and DestroyWildDinos not sent");
  }

  private recordFail(serverId: string, message: string): void {
    const streak = (this.failStreak.get(serverId) ?? 0) + 1;
    this.failStreak.set(serverId, streak);
    this.servers.addEvent(serverId, "error", "error", "Maintenance restart failed", {
      what: "A maintenance restart did not complete.",
      cause: message,
      suggestion:
        streak >= MAINTENANCE_FAIL_LIMIT
          ? "Automatic maintenance is paused for this YARK session — resume when ready."
          : "Check RCON, locks, and server health, then retry or wait for the next window.",
    });
    if (streak >= MAINTENANCE_FAIL_LIMIT) {
      this.pausedServerIds.add(serverId);
      this.peerPauseNotify?.(serverId);
    }
  }
}
