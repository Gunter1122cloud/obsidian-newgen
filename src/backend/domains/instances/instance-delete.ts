import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { EMPTY_WIPE_STALE_MESSAGE } from "@shared/types";
import type { BackupService } from "../backups/backup-service";
import type { InstanceLockManager } from "../../orchestration/instance-lock-manager";
import type { ServerRepository } from "../../infra/db/server-repository";
import type { ProcessManager } from "../../infra/process/process-manager";
import { assertSafeInstallDirForWipe, installDirsOverlap } from "./install-dir-safety";
import { inspectServerInstallationAsync } from "./server-installation";

export interface DeleteServerOptions {
  deleteInstallFiles: boolean;
  requireEmptyInstall?: boolean;
}

/**
 * Lock purposes whose file work (robocopy children, half-extracted archives,
 * half-restored saves) must finish before the app quits (audit N-L7).
 *
 * SteamCMD jobs (install-files, update, verify-files, rollback recovery) are
 * deliberately not listed: they are durable critical jobs that resume on the
 * next launch, and a download can run for hours, so they must not hold quit.
 */
export const QUIT_BLOCKING_LOCK_PURPOSES = [
  "move-install",
  "move-install-cleanup",
  "restore",
  "delete",
  "asa-api-install",
  "asa-api-uninstall",
  "asa-api-plugin",
] as const;

export interface InstanceDeleteDeps {
  repo: ServerRepository;
  processes: Pick<ProcessManager, "isActive">;
  backups: Pick<BackupService, "hasServerWork">;
  locks: InstanceLockManager;
  isStopInProgress: (id: string) => boolean;
  isCloneCopyBusy: () => boolean;
}

/** Delete and other exclusive file work for one server profile (audit N-H6 / N-M9). */
export class InstanceDelete {
  constructor(private readonly deps: InstanceDeleteDeps) {}

  /**
   * Run file-level work (restore, AsaApi install, …) under the per-server lock
   * so Start, crash recovery, maintenance, Move or Delete cannot run at the same
   * time. Refuses while the process is live or stopping.
   */
  async withExclusiveServerFiles<T>(id: string, purpose: string, work: () => Promise<T>): Promise<T> {
    if (this.deps.repo.get(id) === null) {
      throw new Error("Server does not exist");
    }
    if (this.deps.isStopInProgress(id)) {
      throw new Error("Server stop and backup are still in progress");
    }
    return this.deps.locks.withLock(id, purpose, async () => {
      if (this.deps.processes.isActive(id)) {
        throw new Error("Stop the server first");
      }
      return work();
    });
  }

  async delete(
    id: string,
    options: DeleteServerOptions,
    busy?: { hasOtherJob?: (id: string) => boolean },
  ): Promise<void> {
    if (this.deps.processes.isActive(id)) {
      throw new Error("Cannot delete a server while it is running");
    }
    if (this.deps.repo.get(id) === null) return;
    if (this.deps.isStopInProgress(id)) {
      throw new Error("Cannot delete a server while its stop and backup are still in progress");
    }
    if (this.deps.backups.hasServerWork(id)) {
      throw new Error("Cannot delete a server while a backup or restore job is running");
    }
    if (this.deps.isCloneCopyBusy()) {
      throw new Error("Cannot delete a server while a clone copy is running");
    }
    if (busy?.hasOtherJob?.(id) === true) {
      throw new Error("Cannot delete a server while an install/update job for it is queued or running");
    }
    // The lock keeps Start, Move, restore and updates out while files and the
    // profile are removed.
    await this.deleteUnderLock(id, options);
  }

  /**
   * Lock + delete without the busy guards. Clone rollback uses it to remove
   * its own half-made profile while the clone-copy flag is still set.
   */
  deleteUnderLock(id: string, options: DeleteServerOptions): Promise<void> {
    return this.deps.locks.withLock(id, "delete", () => this.deleteLocked(id, options));
  }

  private async deleteLocked(id: string, options: DeleteServerOptions): Promise<void> {
    const { repo } = this.deps;
    if (this.deps.processes.isActive(id)) {
      throw new Error("Cannot delete a server while it is running");
    }
    const profile = repo.get(id);
    if (profile === null) return;

    if (!options.deleteInstallFiles) {
      repo.delete(id);
      repo.addEvent(
        null,
        "server_deleted",
        "info",
        `Server "${profile.name}" removed from YARK (files kept at ${profile.installDir})`,
      );
      return;
    }

    if (options.requireEmptyInstall === true) {
      const installation = await inspectServerInstallationAsync(id, profile.installDir, { bypassCache: true });
      if (installation.health !== "empty") {
        throw new Error(EMPTY_WIPE_STALE_MESSAGE);
      }
    }

    const installDir = assertSafeInstallDirForWipe(profile.installDir);
    const shared = repo.list().filter((item) => item.id !== id && installDirsOverlap(item.installDir, installDir));
    if (shared.length > 0) {
      const names = shared.map((item) => item.name).join(", ");
      throw new Error(
        `Cannot delete "${installDir}" from disk: also used by: ${names}. Remove or change those profiles first.`,
      );
    }

    if (existsSync(installDir)) {
      await rm(installDir, { recursive: true, force: true });
    }

    repo.delete(id);
    repo.addEvent(
      null,
      "server_deleted",
      "info",
      `Server "${profile.name}" deleted (profile + files at ${installDir})`,
    );
  }
}
