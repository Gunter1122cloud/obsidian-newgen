/**
 * Per-kind / per-map / per-player retention pruning for BackupService.
 */

import { basename } from "node:path";
import { playersRetentionKey } from "@shared/backups/backup-player-meta";
import type { BackupPolicy, BackupRecord } from "@shared/types";
import type { BackupRepository } from "../../infra/db/backup-repository";
import type { ServerRepository } from "../../infra/db/server-repository";
import { ALL_BACKUP_KINDS, retainCountForKind, worldRetentionKey } from "./backup-policy-helpers";
import { describeKeptBackupFiles, removeBackupFilesSafely, type BackupRemovalDeps } from "./backup-delete-guard";

/** Live install trees + cross-server ownership for {@link removeBackupFilesSafely}. */
export function backupRemovalDeps(host: {
  servers: Pick<ServerRepository, "list">;
  backups: Pick<BackupRepository, "listOtherServerRowsForPath">;
}): BackupRemovalDeps {
  return {
    installs: () => host.servers.list().map((server) => ({ id: server.id, installDir: server.installDir })),
    otherServerRowsForPath: (path, excludeServerId) => host.backups.listOtherServerRowsForPath(path, excludeServerId),
  };
}

export interface BackupRetentionHost {
  servers: ServerRepository;
  backups: BackupRepository;
  emitChanged: (serverId: string) => void;
}

export class BackupRetention {
  constructor(private readonly host: BackupRetentionHost) {}

  /** Retain last N completed unprotected backups; world uses per-map pools; players use per-player pools. */
  async applyRetention(serverId: string, policy: BackupPolicy): Promise<void> {
    for (const kind of ALL_BACKUP_KINDS) {
      const retain = retainCountForKind(policy, kind);
      // listCompleted already excludes disk_missing; keep the filter explicit for retention.
      const completed = this.host.backups.listCompleted(serverId, kind).filter((backup) => !backup.diskMissing);

      if (kind === "players") {
        const byPlayer = new Map<string, BackupRecord[]>();
        for (const backup of completed) {
          const key = playersRetentionKey(backup);
          const list = byPlayer.get(key) ?? [];
          list.push(backup);
          byPlayer.set(key, list);
        }
        for (const [, list] of byPlayer) {
          const unprotected = list.filter((backup) => !backup.isProtected);
          if (unprotected.length <= retain) continue;
          for (const backup of unprotected.slice(retain)) {
            await this.removeRetainedBackup(serverId, backup);
          }
        }
        continue;
      }

      if (kind === "world") {
        const byMap = new Map<string, BackupRecord[]>();
        for (const backup of completed) {
          const key = worldRetentionKey(backup);
          const list = byMap.get(key) ?? [];
          list.push(backup);
          byMap.set(key, list);
        }
        for (const [, list] of byMap) {
          const unprotected = list.filter((backup) => !backup.isProtected);
          if (unprotected.length <= retain) continue;
          for (const backup of unprotected.slice(retain)) {
            await this.removeRetainedBackup(serverId, backup);
          }
        }
        continue;
      }

      const unprotected = completed.filter((backup) => !backup.isProtected);
      if (unprotected.length <= retain) continue;
      for (const backup of unprotected.slice(retain)) {
        await this.removeRetainedBackup(serverId, backup);
      }
    }
  }

  async removeRetainedBackup(serverId: string, backup: BackupRecord): Promise<void> {
    const outcome = await removeBackupFilesSafely(backup, backupRemovalDeps(this.host));
    this.host.backups.deleteBackupRecord(backup.id);
    this.host.servers.addEvent(
      serverId,
      "backup_deleted",
      "info",
      outcome === "removed"
        ? `Old ${backup.kind} backup removed by retention: ${basename(backup.path)}`
        : `Old ${backup.kind} backup entry dropped by retention (${describeKeptBackupFiles(outcome)}): ${backup.path}`,
    );
    this.host.emitChanged(serverId);
  }
}
