/**
 * Safety rails for every place that removes backup archives from disk
 * (retention, fleet cleanup, manual delete, failed-row cleanup) and for disk
 * reconcile adoption. Catalog paths come from SQLite / disk scans, so they are
 * never trusted to be "just a backup".
 */

import { parse, resolve, sep } from "node:path";
import { rm } from "node:fs/promises";
import type { BackupRecord } from "@shared/types";

export interface BackupGuardInstall {
  id: string;
  installDir: string;
}

/** Live ASA trees under an install that must never be treated as a backup. */
const LIVE_INSTALL_SUBDIRS = [
  ["ShooterGame", "Saved"],
  ["ShooterGame", "Binaries"],
  ["ShooterGame", "Content"],
  ["ShooterGame", "Plugins"],
  ["Engine"],
] as const;

function normalizeForCompare(path: string): string {
  const resolved = resolve(path);
  const root = parse(resolved).root;
  const trimmed = resolved.length > root.length ? resolved.replace(/[\\/]+$/, "") : resolved;
  return process.platform === "win32" ? trimmed.toLowerCase() : trimmed;
}

function isSameOrInside(candidate: string, parent: string): boolean {
  return candidate === parent || candidate.startsWith(parent.endsWith(sep) ? parent : parent + sep);
}

/** True when `target` is `parent` or lies below it (case-insensitive on Windows). */
export function isPathSameOrInside(target: string, parent: string): boolean {
  if (target.trim().length === 0 || parent.trim().length === 0) return false;
  return isSameOrInside(normalizeForCompare(target), normalizeForCompare(parent));
}

/**
 * True when `target` is a drive/filesystem root, a server install folder (or one
 * of its ancestors), or lies inside / contains a live game tree such as
 * `ShooterGame\Saved`. Such paths are never deleted or adopted as backups.
 */
export function isProtectedLiveServerPath(target: string, installs: readonly BackupGuardInstall[]): boolean {
  if (target.trim().length === 0) return true;
  const candidate = normalizeForCompare(target);
  if (candidate === normalizeForCompare(parse(resolve(target)).root)) return true;

  for (const install of installs) {
    if (install.installDir.trim().length === 0) continue;
    const installRoot = normalizeForCompare(install.installDir);
    // The install itself or any ancestor of it.
    if (isSameOrInside(installRoot, candidate)) return true;
    for (const parts of LIVE_INSTALL_SUBDIRS) {
      const live = normalizeForCompare(resolve(install.installDir, ...parts));
      if (isSameOrInside(candidate, live) || isSameOrInside(live, candidate)) return true;
    }
  }
  return false;
}

export interface BackupRemovalDeps {
  installs: () => readonly BackupGuardInstall[];
  otherServerRowsForPath: (path: string, excludeServerId: string) => readonly BackupRecord[];
}

export type BackupRemovalOutcome = "removed" | "kept-live-path" | "kept-shared";

/**
 * Removes the archive behind `backup` from disk unless doing so would destroy
 * live server data or another server's archive. The caller still drops the
 * catalog row in every case — the files simply stay where they are.
 */
export async function removeBackupFilesSafely(
  backup: BackupRecord,
  deps: BackupRemovalDeps,
): Promise<BackupRemovalOutcome> {
  // A single .zip archive is never live game data, wherever the backup root is.
  // Folders (legacy snapshots / disk-adopted rows) get the live-tree check.
  if (!/\.zip$/i.test(backup.path) && isProtectedLiveServerPath(backup.path, deps.installs())) {
    return "kept-live-path";
  }
  if (deps.otherServerRowsForPath(backup.path, backup.serverId).length > 0) {
    return "kept-shared";
  }
  await rm(backup.path, { recursive: true, force: true });
  return "removed";
}

export function describeKeptBackupFiles(outcome: Exclude<BackupRemovalOutcome, "removed">): string {
  return outcome === "kept-live-path"
    ? "files kept on disk: the path is live server data, not a backup archive"
    : "files kept on disk: another server's backup history uses this archive";
}
