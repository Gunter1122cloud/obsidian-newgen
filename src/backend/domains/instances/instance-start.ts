import type { ServerInstallationInfo, ServerProfile, StartServerOptions } from "@shared/types";
import { isInstallationReady } from "@shared/server/installation-health";
import type { ServerRepository } from "../../infra/db/server-repository";
import type { ProcessManager } from "../../infra/process/process-manager";
import { assertHostPortsAvailable } from "../../infra/process/host-port-probe";
import { SAFE_UPDATE_STARTUP_TIMEOUT_MS } from "../../infra/process/process-readiness";
import { awaitSafeStartCheck, runAsaApiSafeStart, SafeStartCancelledError, type SafeStartResult } from "./asa-api-safe-start";
import { ENRICHED_INSTALL_INSPECT } from "./instance-fleet-install";
import { inspectServerInstallationAsync } from "./server-installation";
import { findPortConflicts } from "./validation";
import { applyProfileOwnedIni } from "./sync-profile-ini";
import { applySessionPortsToProfile } from "./instance-profile";
import { withOpenNativeConsolePref, type InstanceServiceOptions } from "./instance-start-options";

interface InstanceStartHost {
  repo: ServerRepository;
  processes: ProcessManager;
  mustGet: (id: string) => ServerProfile;
  recordInstallHealth: (info: ServerInstallationInfo) => void;
  assertValidInput: (profile: ServerProfile) => void;
  assertMapIdentityReadyForStart: (profile: ServerProfile) => void;
  flushPendingIni: (id: string) => Promise<void>;
  syncProfileOwnedKeys?: InstanceServiceOptions["syncProfileOwnedKeys"];
  resolveOpenNativeConsole: () => boolean;
}

/** Existing launch validation and the opt-in protected startup coordinator. */
export class InstanceStart {
  private readonly safeStarts = new Map<string, AbortController>();

  constructor(private readonly host: InstanceStartHost) {}

  cancelSafeStart(id: string): boolean {
    const controller = this.safeStarts.get(id);
    controller?.abort();
    return controller !== undefined;
  }

  async cancelAndWait(id: string): Promise<boolean> {
    if (!this.cancelSafeStart(id)) return false;
    const deadline = Date.now() + 30_000;
    while (this.safeStarts.has(id)) {
      if (Date.now() >= deadline) throw new Error("Cancellation requested; previous startup has not exited yet.");
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
    }
    return true;
  }

  /** Launch through the existing YARK start path, with a session-only API fallback. */
  async startForSafeUpdate(
    id: string,
    options?: StartServerOptions,
    isCancelled?: () => boolean,
  ): Promise<SafeStartResult> {
    const profile = this.host.mustGet(id);
    if (this.safeStarts.has(id)) throw new Error("A safe startup is already running");
    const controller = new AbortController();
    this.safeStarts.set(id, controller);
    const cancelled = () => controller.signal.aborted || isCancelled?.() === true;
    let identity: object | undefined;
    try {
      return await runAsaApiSafeStart({
        useApi: profile.useAsaApi,
        attempt: async (withoutAsaApi) => {
          identity = undefined;
          if (cancelled() || this.host.processes.isActive(id)) return "cancelled";
          try {
            await this.start(
              id,
              { ...options, requireStartupAdvertisement: true, withoutAsaApi, skipReadinessCheck: false },
              cancelled,
            );
            identity = this.host.processes.getStartupIdentity(id);
          } catch (error) {
            if (cancelled()) return "cancelled";
            this.host.processes.appendRuntimeLog(id, "error", String(error));
            return "failed";
          }
          if (identity === undefined) return "failed";
          const deadline = Date.now() + SAFE_UPDATE_STARTUP_TIMEOUT_MS + 5_000;
          while (Date.now() < deadline) {
            if (cancelled()) return "cancelled";
            const current = this.host.processes.getStartupIdentity(id);
            if (current === undefined) return "failed";
            if (current !== identity) return "cancelled";
            const state = this.host.processes.getStatus(id);
            if (
              state.status === "running" &&
              state.processLive &&
              this.host.processes.isStartupAdvertised(id, identity)
            ) {
              return "ready";
            }
            if (state.status === "stopping" || (state.status === "stopped" && state.lastError === "Closed by user")) {
              return "cancelled";
            }
            if (state.status === "stopped") return "failed";
            if (state.status === "error" || !state.processLive) return "failed";
            await new Promise<void>((resolve) => setTimeout(resolve, 1_000));
          }
          return "failed";
        },
        discardFailedAttempt: async () => {
          if (cancelled()) throw new SafeStartCancelledError();
          if (identity !== undefined) await this.host.processes.discardFailedStartup(id, identity);
          if (this.host.processes.isActive(id)) throw new Error("Cannot retry over a live server process");
        },
      });
    } catch (error) {
      if (error instanceof SafeStartCancelledError) {
        // Downloads Cancel has no subsequent manual lifecycle action to own cleanup.
        if (!controller.signal.aborted && isCancelled?.() && identity !== undefined) {
          await this.host.processes.discardFailedStartup(id, identity);
        }
      } else {
        this.host.processes.recordSafeStartupFailure(id, String(error));
      }
      throw error;
    } finally {
      if (this.safeStarts.get(id) === controller) this.safeStarts.delete(id);
    }
  }

  async start(id: string, options?: StartServerOptions, cancelled?: () => boolean): Promise<void> {
    const profile = this.host.mustGet(id);
    if (!profile.enabled) {
      throw new Error(`Server "${profile.name}" is disabled`);
    }
    const installation = await awaitSafeStartCheck(
      inspectServerInstallationAsync(profile.id, profile.installDir, ENRICHED_INSTALL_INSPECT),
      cancelled,
    );
    this.host.recordInstallHealth(installation);
    if (!isInstallationReady(installation)) {
      throw new Error(`Server files are not ready (${installation.health}): ${installation.guidance}`);
    }
    const launchProfile = this.effectiveStartProfile(profile, options);
    const effective =
      options?.withoutAsaApi === true ? { ...launchProfile, useAsaApi: false, useAsaApiLoader: false } : launchProfile;
    this.host.assertValidInput(effective);
    this.host.assertMapIdentityReadyForStart(effective);
    const running = this.host.repo
      .list()
      .filter((p) => p.id !== id && this.host.processes.isActive(p.id))
      .map((p) => this.host.processes.applyRuntimePorts(p));
    const conflicts = findPortConflicts(running, { ...effective });
    if (conflicts.length > 0) {
      const c = conflicts[0]!;
      throw new Error(
        `Port conflict ${c.kind} ${c.port} with active server "${c.serverA === profile.name ? c.serverB : c.serverA}"`,
      );
    }
    const others = this.host.repo.list().filter((p) => p.id !== id);
    await awaitSafeStartCheck(
      assertHostPortsAvailable(effective, others, {
        allowInconclusive: options?.skipPortValidation === true,
      }),
      cancelled,
    );
    if (!options?.requireStartupAdvertisement) {
      await this.host.flushPendingIni(id);
      await applyProfileOwnedIni(effective, this.host.syncProfileOwnedKeys);
    }
    if (cancelled?.()) throw new SafeStartCancelledError();
    const startOptions = withOpenNativeConsolePref(options, this.host.resolveOpenNativeConsole);
    this.host.processes.start(effective, startOptions);
    const sessionNote =
      startOptions.sessionPorts != null
        ? ` (session ports game ${effective.gamePort} / query ${effective.queryPort} / RCON ${effective.rconPort}; saved profile unchanged)`
        : "";
    this.host.repo.addEvent(
      id,
      "server_started",
      "info",
      `Server "${profile.name}" starting (waiting for readiness)${sessionNote}`,
    );
  }

  /** Applies session-only port overrides without mutating the saved profile. */
  private effectiveStartProfile(profile: ServerProfile, options?: StartServerOptions): ServerProfile {
    const session = options?.sessionPorts;
    if (session == null) {
      return profile;
    }
    return applySessionPortsToProfile(profile, session);
  }
}
