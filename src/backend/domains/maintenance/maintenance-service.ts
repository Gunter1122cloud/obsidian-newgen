import type { MaintenancePolicy, MaintenancePolicyStatus, ServerRuntimeInfo } from "@shared/types";
import type { MaintenanceRepository } from "../../infra/db/maintenance-repository";
import type { ServerRepository } from "../../infra/db/server-repository";
import type { ProcessManager } from "../../infra/process/process-manager";
import type { InstanceService } from "../instances/instance-service";
import type { UpdateService } from "../updates/update-service";
import { MaintenanceRestartRuntime, type MaintenanceRunOutcome } from "./maintenance-restart-runtime";
import { MaintenanceUpdateRuntime } from "./maintenance-update-runtime";
import type { UpdateGateRuntime } from "./update-gate-runtime";
import type { UpdateGateStatus } from "@shared/maintenance/update-gate";

/**
 * Maintenance policies, restart countdown (#487), wipe hook (#488 when present),
 * and Steam-newer auto-update (#489).
 */
export class MaintenanceService {
  private readonly restartRuntime: MaintenanceRestartRuntime;
  private readonly updateRuntime: MaintenanceUpdateRuntime;
  private updateGate: UpdateGateRuntime | null = null;

  constructor(
    private readonly repo: MaintenanceRepository,
    private readonly servers: ServerRepository,
    processes: ProcessManager,
    instances: InstanceService,
    updates: UpdateService,
  ) {
    this.restartRuntime = new MaintenanceRestartRuntime(repo, servers, processes, instances);
    this.updateRuntime = new MaintenanceUpdateRuntime(
      repo,
      servers,
      processes,
      instances,
      updates,
      this.restartRuntime,
    );
    this.restartRuntime.setPeerBusyCheck((serverId) => this.updateRuntime.hasActiveCountdown(serverId));
    this.restartRuntime.setPeerPauseNotify((serverId) => {
      this.updateRuntime.pauseScheduleFromPeer(serverId);
    });
    this.updateRuntime.setPeerPauseNotify((serverId) => {
      this.restartRuntime.pauseScheduleFromPeer(serverId);
    });
  }

  async getPolicy(serverId: string): Promise<MaintenancePolicyStatus> {
    this.repo.ensurePolicy(serverId);
    const base = this.restartRuntime.enrichStatus(this.repo.getPolicy(serverId));
    const steamUpdateAvailable = await this.updateRuntime.isSteamUpdateAvailable(serverId);
    return this.updateRuntime.mergeStatus(base, steamUpdateAvailable);
  }

  async setPolicy(
    serverId: string,
    patch: Omit<MaintenancePolicy, "serverId" | "updatedAt">,
  ): Promise<MaintenancePolicyStatus> {
    if (this.servers.get(serverId) === null) {
      throw new Error("Server does not exist");
    }
    let restartEnabled = patch.restartEnabled;
    let wipeEnabled = patch.wipeEnabled;
    if (!restartEnabled) {
      wipeEnabled = false;
    } else if (wipeEnabled) {
      restartEnabled = true;
    }
    this.repo.setPolicy({
      serverId,
      ...patch,
      restartEnabled,
      wipeEnabled,
    });
    return this.getPolicy(serverId);
  }

  async clearSchedulePause(serverId: string): Promise<MaintenancePolicyStatus> {
    this.restartRuntime.clearSchedulePause(serverId);
    this.updateRuntime.clearSchedulePause(serverId);
    return this.getPolicy(serverId);
  }

  /**
   * True while a restart or auto-update warning/execution window owns this
   * server. Crash recovery must not restart into an active maintenance window.
   */
  isMaintenanceActive(serverId: string): boolean {
    return this.restartRuntime.hasActiveCountdown(serverId) || this.updateRuntime.hasActiveCountdown(serverId);
  }

  /** Live countdown changes (arm/teardown) so main can re-push runtime status. */
  /** Restart-window results (restart + wipe) for Discord and other listeners. */
  setOutcomeNotify(notify: (outcome: MaintenanceRunOutcome) => void): void {
    this.restartRuntime.setOutcomeNotify(notify);
  }

  /** Canary update gate (#11), or null to let every server auto-update on its own. */
  setUpdateGate(gate: UpdateGateRuntime | null): void {
    this.updateGate = gate;
    this.updateRuntime.setUpdateGate(gate);
  }

  /** Null when `update-gate.json` is not set up on this machine. */
  updateGateStatus(): UpdateGateStatus | null {
    return this.updateGate?.status() ?? null;
  }

  async releaseUpdateGate(build: string): Promise<UpdateGateStatus | null> {
    if (this.updateGate === null) throw new Error("The update gate is not set up on this machine");
    await this.updateGate.releaseManually(build);
    return this.updateGate.status();
  }

  setRuntimeChangeNotify(notify: (serverId: string) => void): void {
    this.restartRuntime.setRuntimeChangeNotify(notify);
  }

  /** Manual-restart opt-in + live countdown for ServerRuntimeInfo (#573). */
  annotateStatus(info: ServerRuntimeInfo): ServerRuntimeInfo {
    return this.restartRuntime.annotateStatus(info);
  }

  async runRestartNow(serverId: string): Promise<MaintenancePolicyStatus> {
    await this.restartRuntime.runRestartNow(serverId);
    return this.getPolicy(serverId);
  }

  async runManualRestartWarning(serverId: string): Promise<MaintenancePolicyStatus> {
    await this.restartRuntime.runManualRestartWarning(serverId);
    return this.getPolicy(serverId);
  }

  async runUpdateNow(serverId: string): Promise<MaintenancePolicyStatus> {
    await this.updateRuntime.runUpdateNow(serverId);
    return this.getPolicy(serverId);
  }

  async cancelUpcoming(serverId: string): Promise<MaintenancePolicyStatus> {
    this.restartRuntime.cancelUpcoming(serverId);
    this.updateRuntime.cancelUpcoming(serverId);
    return this.getPolicy(serverId);
  }

  async runScheduledCycle(): Promise<void> {
    this.repo.ensurePoliciesForServers(this.servers.list().map((s) => s.id));
    await this.restartRuntime.runScheduledCycle();
    await this.updateRuntime.runScheduledCycle();
  }
}
