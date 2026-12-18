import {
  evaluateCanary,
  followerMayUpdate,
  gateBuildFromSteamLabel,
  gateWriteForVerdict,
  type CanaryVerdict,
  type UpdateGateConfig,
  type UpdateGateState,
  type UpdateGateStatus,
} from "@shared/maintenance/update-gate";
import type {
  AppEvent,
  AppEventDetails,
  ServerInstallationInfo,
  ServerProfile,
  ServerRuntimeInfo,
} from "@shared/types";
import { isServerUpdateAvailable } from "@shared/server/server-update-status";
import type { UpdateGateStore } from "./update-gate-store";

export interface UpdateGateDeps {
  config: UpdateGateConfig;
  store: UpdateGateStore;
  /** Reported in the table's `reported_by` column. */
  hostName: string;
  servers: () => ServerProfile[];
  installation: () => Promise<{ officialSteamBuild: string | null; servers: ServerInstallationInfo[] }>;
  runtime: (serverId: string) => ServerRuntimeInfo | null;
  /** True while crash recovery has its own restart pending for the server. */
  recoveryPending: (serverId: string) => boolean;
  /** RCON answers (server is really up, not only the process). */
  rconAlive: (serverId: string) => Promise<boolean>;
  startServer: (serverId: string) => Promise<void>;
  addEvent: (
    serverId: string | null,
    type: Extract<AppEvent["type"], "update_gate">,
    severity: AppEvent["severity"],
    message: string,
    details: AppEventDetails,
  ) => void;
  now?: () => number;
}

/**
 * Canary update gate (#11). `tick()` runs on every maintenance cycle but does its
 * work at most once per `checkIntervalMs` (10 minutes by default).
 */
export class UpdateGateRuntime {
  private readonly now: () => number;
  private lastCheckMs = 0;
  private build: string | null = null;
  private state: UpdateGateState = "unknown";
  private verdict: CanaryVerdict | null = null;
  private lastError: string | null = null;
  private lastCheckedUtc: string | null = null;
  /** Builds whose "waiting" event was already written, so the log is not flooded. */
  private readonly announcedWait = new Set<string>();
  private readonly announcedFailure = new Set<string>();
  private ticking: Promise<void> | null = null;

  constructor(private readonly deps: UpdateGateDeps) {
    this.now = deps.now ?? Date.now;
  }

  get checkIntervalMs(): number {
    return this.deps.config.checkIntervalMs;
  }

  canaryServerId(): string | null {
    const name = this.deps.config.canaryServerName;
    if (this.deps.config.role !== "canary" || name === null) return null;
    const lower = name.toLowerCase();
    return this.deps.servers().find((server) => server.name.toLowerCase() === lower)?.id ?? null;
  }

  isCanary(serverId: string): boolean {
    return this.canaryServerId() === serverId;
  }

  /**
   * May this server auto-update to `officialSteamBuild` now? The canary always may;
   * every other server only when the canary reported that build green.
   */
  mayAutoUpdate(serverId: string, officialSteamBuild: string | null): boolean {
    if (this.isCanary(serverId)) return true;
    const build = gateBuildFromSteamLabel(officialSteamBuild);
    if (build === null || build !== this.build) return false;
    const allowed = followerMayUpdate(this.state);
    if (!allowed && !this.announcedWait.has(build)) {
      this.announcedWait.add(build);
      const canary = this.deps.config.canaryServerName ?? "the canary map";
      this.deps.addEvent(null, "update_gate", "info", `Update to build ${build} waits for ${canary} to run it green`, {
        what: `Maps on this manager update to build ${build} only after ${canary} runs it without problems.`,
        suggestion: "Nothing to do. The gate is checked every few minutes.",
        context: { build, state: this.state },
      });
    }
    return allowed;
  }

  status(): UpdateGateStatus {
    return {
      role: this.deps.config.role,
      canaryServerName: this.deps.config.canaryServerName,
      build: this.build,
      state: this.state,
      verdict: this.verdict,
      lastCheckedUtc: this.lastCheckedUtc,
      lastError: this.lastError,
    };
  }

  /** Runs the gate check when it is due. Overlapping calls share one run. */
  async tick(force = false): Promise<void> {
    if (this.ticking !== null) return this.ticking;
    if (!force && this.lastCheckMs !== 0 && this.now() - this.lastCheckMs < this.deps.config.checkIntervalMs) return;
    this.ticking = this.check().finally(() => {
      this.ticking = null;
    });
    return this.ticking;
  }

  /** Operator override: mark the current build green so every map may update. */
  async releaseManually(build: string): Promise<void> {
    if (gateBuildFromSteamLabel(`build ${build}`) !== build) throw new Error("Invalid build id");
    await this.deps.store.write(build, "green", "Released by hand", `${this.deps.hostName} (manual)`);
    this.deps.addEvent(null, "update_gate", "warning", `Update gate released by hand for build ${build}`, {
      what: "An operator allowed every map to update without waiting for the canary.",
      context: { build, state: "green", source: "ui" },
    });
    if (build === this.build) this.state = "green";
    await this.tick(true);
  }

  private async check(): Promise<void> {
    this.lastCheckMs = this.now();
    this.lastCheckedUtc = new Date(this.lastCheckMs).toISOString();
    try {
      const snapshot = await this.deps.installation();
      const build = gateBuildFromSteamLabel(snapshot.officialSteamBuild);
      if (build === null) {
        this.lastError = "The current Steam build is not known yet";
        return;
      }
      if (build !== this.build) {
        this.build = build;
        this.state = "unknown";
        this.verdict = null;
      }
      const row = await this.deps.store.read(build);
      this.state = row?.state ?? "unknown";
      this.lastError = null;
      if (this.deps.config.role === "canary") await this.checkCanary(build, snapshot);
    } catch (error) {
      // Database or probe trouble: followers keep waiting (state stays as last read, never assumed green).
      this.lastError = error instanceof Error ? error.message : String(error);
      if (this.state !== "green") this.state = "unknown";
    }
  }

  private async checkCanary(
    build: string,
    snapshot: { officialSteamBuild: string | null; servers: ServerInstallationInfo[] },
  ): Promise<void> {
    const canaryId = this.canaryServerId();
    if (canaryId === null) {
      this.lastError = `Canary map "${this.deps.config.canaryServerName ?? ""}" is not a server on this manager`;
      return;
    }
    const install = snapshot.servers.find((row) => row.serverId === canaryId);
    const runtime = this.deps.runtime(canaryId);
    const running = runtime?.status === "running" && runtime.processLive;
    const startedMs = runtime?.startedAt ? Date.parse(runtime.startedAt) : Number.NaN;
    let verdict = evaluateCanary({
      onOfficialBuild: install !== undefined && !isServerUpdateAvailable(install, snapshot.officialSteamBuild),
      running,
      uptimeMs: Number.isFinite(startedMs) ? Math.max(0, this.now() - startedMs) : null,
      stableMs: this.deps.config.stableMs,
    });
    if (verdict === "green" && !(await this.deps.rconAlive(canaryId).catch(() => false))) verdict = "settling";
    this.verdict = verdict;

    const next = gateWriteForVerdict(verdict, this.state);
    if (next !== null && next !== "unknown") {
      const canary = this.deps.config.canaryServerName ?? canaryId;
      const detail =
        next === "green"
          ? `${canary} runs build ${build}`
          : next === "failed"
            ? `${canary} is not running on build ${build}`
            : `${canary} is updating to build ${build}`;
      await this.deps.store.write(build, next, detail, this.deps.hostName);
      this.state = next;
      if (next === "green") {
        this.deps.addEvent(canaryId, "update_gate", "info", `${canary} runs build ${build} — other maps may update`, {
          what: "The canary map runs the new build, so the other maps update now.",
          context: { build, state: next },
        });
      } else if (next === "failed" && !this.announcedFailure.has(build)) {
        this.announcedFailure.add(build);
        this.deps.addEvent(canaryId, "update_gate", "error", `${canary} is not running on build ${build}`, {
          what: "The canary map is down on the new build. The other maps keep waiting.",
          suggestion: `NewGen tries to start ${canary} again every ${Math.round(this.deps.config.checkIntervalMs / 60_000)} minutes. Check its crash report.`,
          context: { build, state: next },
        });
      }
    }

    // No fixed retry limit: a crashed canary is started again on every check,
    // unless crash recovery is already about to do that or someone stopped it on purpose.
    if (
      verdict === "down" &&
      runtime?.status === "error" &&
      !runtime.processLive &&
      !this.deps.recoveryPending(canaryId)
    ) {
      await this.deps.startServer(canaryId).catch((error: unknown) => {
        this.lastError = error instanceof Error ? error.message : String(error);
      });
    }
  }
}
