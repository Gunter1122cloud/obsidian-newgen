import { closeSync, lstatSync, openSync, realpathSync, writeSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { CriticalJobStatus } from "@shared/types";
import type { BackupKind } from "@shared/types";
import type { UpdateCriticalJobContext, UpdateCriticalJobType } from "./update-critical-jobs";

export type UpdateStartupWaitResult =
  | { outcome: "running"; status: string; processLive: boolean | null }
  | { outcome: "failed"; status: string; processLive: boolean | null }
  | { outcome: "timeout"; status: string; processLive: boolean | null };

/** A bounded update-start wait expired without proving that the process exited. */
export class UpdateStartupUnconfirmedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UpdateStartupUnconfirmedError";
  }
}

export function isUpdateStartupUnconfirmedError(error: unknown): error is UpdateStartupUnconfirmedError {
  return error instanceof UpdateStartupUnconfirmedError;
}

const PRE_UPDATE_BACKUP_PROGRESS_BASE_PERCENT = 5;
const PRE_UPDATE_BACKUP_PROGRESS_SPAN_PERCENT = 20;

export function shouldBlockUpdateWhileServerRunning(input: {
  isCurrentlyRunning: boolean;
  hasDurableJob: boolean;
  jobWasRunning: boolean | undefined;
}): boolean {
  return input.isCurrentlyRunning && input.hasDurableJob && input.jobWasRunning !== true;
}

export function shouldResumeFromPreUpdateBackup(preUpdateBackupIds: readonly string[] | undefined): boolean {
  return (preUpdateBackupIds?.length ?? 0) > 0;
}

export function isPreUpdateBackupEvidenceComplete(
  persistedIds: readonly string[],
  completedBackupsCount: number,
  requiredKindCount: number,
): boolean {
  return persistedIds.length > 0 && completedBackupsCount === requiredKindCount;
}

export function resolveUpdateWasRunning(jobWasRunning: boolean | undefined, isCurrentlyRunning: boolean): boolean {
  return jobWasRunning ?? isCurrentlyRunning;
}

export function captureWasRunningOnJob(context: UpdateCriticalJobContext, isCurrentlyRunning: boolean): void {
  if (context.wasRunning === undefined) {
    context.wasRunning = isCurrentlyRunning;
  }
}

export function updateInstallMayHaveChanged(input: {
  phase: string;
  steamCmdExitCode?: number;
  appliedBuildId?: string | null;
}): boolean {
  return (
    input.phase === "applying-files" ||
    input.phase === "files-applied" ||
    input.phase === "restarting-server" ||
    typeof input.steamCmdExitCode === "number" ||
    input.appliedBuildId != null
  );
}

export function shouldRestartServerAfterPreSteamCmdAbort(input: {
  wasRunning: boolean;
  installMayHaveChanged: boolean;
  serverIsActive: boolean;
}): boolean {
  return input.wasRunning && !input.installMayHaveChanged && !input.serverIsActive;
}

export function formatPreUpdateBackupKindLabel(kind: BackupKind | string): string {
  if (kind === "world") return "world save";
  if (kind === "ini") return "INI files";
  return "player profiles";
}

export function computePreUpdateBackupProgressPercent(index: number, total: number): number {
  return Math.round(
    PRE_UPDATE_BACKUP_PROGRESS_BASE_PERCENT +
      ((index + 0.5) / Math.max(total, 1)) * PRE_UPDATE_BACKUP_PROGRESS_SPAN_PERCENT,
  );
}

export function buildUpdateLogPath(updatesLogDir: string, serverId: string, startedAt: Date): string {
  const timestamp = startedAt.toISOString().replace(/[:.]/g, "-");
  return join(updatesLogDir, `${serverId}-${timestamp}.log`);
}

/** Keep a persisted job path inside this server's update-logs folder. Otherwise mint a new file. */
export function resolveCancelledUpdateLogPath(
  updatesLogDir: string,
  serverId: string,
  startedAt: Date,
  candidate: string | null,
): string {
  const fallback = buildUpdateLogPath(updatesLogDir, serverId, startedAt);
  if (candidate === null || candidate.trim().length === 0) return fallback;
  const root = resolve(updatesLogDir);
  const resolved = resolve(candidate);
  const rel = relative(root, resolved);
  const fileName = basename(resolved);
  if (
    rel.length === 0 ||
    rel.startsWith("..") ||
    isAbsolute(rel) ||
    !fileName.startsWith(`${serverId}-`) ||
    !fileName.toLowerCase().endsWith(".log")
  ) {
    return fallback;
  }
  return resolved;
}

/** Stamp embedded by `buildUpdateLogPath`, or null when the name is not one of ours. */
export function startedAtFromUpdateLogPath(serverId: string, logPath: string | null | undefined): Date | null {
  if (logPath === null || logPath === undefined || logPath.trim().length === 0) return null;
  const fileName = basename(logPath);
  const prefix = `${serverId}-`;
  if (!fileName.startsWith(prefix) || !fileName.toLowerCase().endsWith(".log")) return null;
  const stamp = fileName.slice(prefix.length, -".log".length);
  const match = /^(\d{4}-\d{2}-\d{2}T)(\d{2})-(\d{2})-(\d{2})-(\d{3}Z)$/.exec(stamp);
  if (match === null) return null;
  const parsed = new Date(`${match[1]}${match[2]}:${match[3]}:${match[4]}.${match[5]}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function realUpdateLogFile(updatesLogDir: string, candidate: string): string | null {
  let rootReal: string;
  try {
    rootReal = realpathSync(resolve(updatesLogDir));
  } catch {
    return null;
  }
  let parentReal: string;
  try {
    parentReal = realpathSync(dirname(candidate));
  } catch {
    return null;
  }
  const rel = relative(rootReal, parentReal);
  if (rel.startsWith("..") || isAbsolute(rel)) return null;
  const finalPath = join(parentReal, basename(candidate));
  try {
    if (lstatSync(finalPath).isSymbolicLink()) return null;
  } catch {
    // The file is not there yet. The real parent is still inside the log folder.
  }
  return finalPath;
}

/**
 * Path we may create for a cancel log. A persisted path that leaves the folder,
 * or a symlink inside it, is replaced with a new file so the write cannot follow
 * a link out of update-logs.
 */
export function confineCancelledUpdateLogPath(
  updatesLogDir: string,
  serverId: string,
  startedAt: Date,
  candidate: string | null,
): string | null {
  const lexical = resolveCancelledUpdateLogPath(updatesLogDir, serverId, startedAt, candidate);
  const safe = realUpdateLogFile(updatesLogDir, lexical);
  if (safe !== null) return safe;
  const fallback = resolveCancelledUpdateLogPath(updatesLogDir, serverId, startedAt, null);
  if (resolve(fallback) === resolve(lexical)) return null;
  return realUpdateLogFile(updatesLogDir, fallback);
}

/** Create the cancel log without following a symlink that wins the race (`wx` / O_EXCL). */
export function writeCancelledUpdateLogExclusive(logPath: string, content: string): "created" | "kept" | "rejected" {
  let fd: number;
  try {
    fd = openSync(logPath, "wx");
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    if (code !== "EEXIST") throw error;
    try {
      if (!lstatSync(logPath).isSymbolicLink()) return "kept";
    } catch {
      return "rejected";
    }
    return "rejected";
  }
  try {
    writeSync(fd, content, 0, "utf8");
  } finally {
    closeSync(fd);
  }
  return "created";
}

export function formatUpdateLogContent(input: {
  serverName: string;
  installDir: string;
  /** Omit when the process never returned a code (operator cancel). */
  exitCode: number | null;
  /** Wins over `exitCode` when Logs classifies the file (#86). */
  outcome?: "cancelled";
  startedAt: Date;
  durationMs: number;
  stdout: string;
  stderr: string;
}): string {
  const lines = [`time=${new Date().toISOString()}`, `server=${input.serverName}`, `installDir=${input.installDir}`];
  if (input.exitCode !== null) {
    lines.push(`exitCode=${input.exitCode}`);
  }
  if (input.outcome === "cancelled") {
    lines.push("outcome=cancelled");
  }
  lines.push(
    `startedAt=${input.startedAt.toISOString()}`,
    `durationMs=${input.durationMs}`,
    "--- stdout ---",
    input.stdout,
    "--- stderr ---",
    input.stderr,
  );
  return lines.join("\n");
}

export function queuedFilesJobProgressLabel(type: UpdateCriticalJobType): string {
  if (type === "install-files") return "Queued: install files…";
  if (type === "verify-files") return "Queued: verify integrity…";
  return "Queued: update…";
}

export interface InterruptedUpdateJobRecovery {
  status: CriticalJobStatus;
  operatorRetryAllowed: boolean;
  recoveryReason: string;
  restartInterrupted?: true;
}

export function planInterruptedUpdateJobRecovery(input: {
  wasInterrupted: boolean;
  phase: string;
  interruptedIsAmbiguous: boolean;
  serverExists: boolean;
}): InterruptedUpdateJobRecovery | null {
  if (!input.wasInterrupted) {
    return null;
  }
  if (input.interruptedIsAmbiguous && input.serverExists) {
    return {
      status: "failed",
      operatorRetryAllowed: true,
      recoveryReason: `NewGen closed during phase "${input.phase}". Retry to continue.`,
      restartInterrupted: true,
    };
  }
  if (input.phase === "files-applied") {
    return {
      status: "pending",
      operatorRetryAllowed: false,
      recoveryReason:
        "SteamCMD completion was checkpointed before restart; resuming only the remaining runtime transition.",
    };
  }
  if (input.phase === "rollback-complete") {
    return {
      status: "failed",
      operatorRetryAllowed: true,
      recoveryReason:
        "The update failed and its rollback was checkpointed as complete. Review the update log before retrying.",
    };
  }
  return null;
}

export function planDuplicateRecoveredUpdateJob(
  serverExists: boolean,
): Pick<InterruptedUpdateJobRecovery, "status" | "operatorRetryAllowed" | "recoveryReason"> | null {
  if (!serverExists) {
    return null;
  }
  return {
    status: "blocked",
    operatorRetryAllowed: true,
    recoveryReason: "Duplicate durable job records were recovered. Review the preserved phase before retrying.",
  };
}
