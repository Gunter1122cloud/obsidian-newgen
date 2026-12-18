import type { AsaStartupFailure } from "@shared/asa/asa-startup-failure";
import { diagnoseAsaStartupFailure } from "@shared/asa/asa-startup-failure";
import { diagnoseLatestAsaCrash } from "./asa-crash-report";
import { readAsaLogSessionExcerpt, type AsaLogSessionAnchor } from "./asa-log-tail";
import {
  formatProcessExitLogLine,
  isOperatorClosedExit,
  isOperatorClosedManagedPhase,
  isUnexpectedManagedExit,
  OPERATOR_CLOSED_NOTICE,
  planManagedExitLastError,
  type OperatorClosedExit,
} from "./process-stop";

export interface ManagedExitProcess {
  status: "stopped" | "starting" | "running" | "stopping" | "error";
  lastError: string | null;
  readinessGeneration: number;
  logTailer: { stop(): void } | null;
  installDir: string;
  logSessionAnchor: AsaLogSessionAnchor;
  /** See ReadyWaitManaged.readinessTimedOut. */
  readinessTimedOut?: boolean;
}

export interface ManagedExitHost {
  getManaged(serverId: string): ManagedExitProcess | undefined;
  flushRuntimePartials(serverId: string): void;
  appendRuntimeLog(serverId: string, source: string, message: string): void;
  clearProcessCheckpoint(serverId: string): void;
  getRuntimeLogSnapshot(serverId: string, limit?: number): string[];
  deleteManagedUnlessError(serverId: string, managed: ManagedExitProcess): void;
  emitOperatorClosed(payload: OperatorClosedExit): void;
  emitUnexpectedExit(payload: {
    serverId: string;
    exitCode: number | null;
    phase: "starting" | "running";
    lastError: string;
    diagnosis: AsaStartupFailure | null;
  }): void;
  emitStatus(serverId: string): void;
}

/** Shared exit path for managed ASA children (clean stop, operator-closed, crash). */
export function handleManagedProcessExit(
  host: ManagedExitHost,
  serverId: string,
  managed: ManagedExitProcess,
  code: number | null,
): void {
  const wasStopping = managed.status === "stopping";
  // A readiness timeout flips the status to "error" before YARK kills the
  // process; that exit is still a failed start and must reach crash recovery.
  const readinessTimedOut = managed.readinessTimedOut === true && managed.status === "error";
  const timeoutError = readinessTimedOut ? managed.lastError : null;
  const wasStarting = managed.status === "starting" || readinessTimedOut;
  const wasRunning = managed.status === "running";
  managed.readinessGeneration += 1;
  managed.logTailer?.stop();
  managed.logTailer = null;
  if (host.getManaged(serverId) !== managed) return;
  host.flushRuntimePartials(serverId);
  host.appendRuntimeLog(serverId, "system", formatProcessExitLogLine(code));
  host.clearProcessCheckpoint(serverId);
  const unexpected = isUnexpectedManagedExit({
    wasStopping,
    wasStarting,
    wasRunning,
    exitCode: code,
  });
  if (!unexpected) {
    if (isOperatorClosedManagedPhase(wasStarting, wasRunning) && isOperatorClosedExit(code)) {
      managed.status = "stopped";
      managed.lastError = OPERATOR_CLOSED_NOTICE;
      host.appendRuntimeLog(serverId, "system", OPERATOR_CLOSED_NOTICE);
      host.emitOperatorClosed({
        serverId,
        exitCode: code,
        phase: wasStarting ? "starting" : "running",
      });
      host.emitStatus(serverId);
      return;
    }
    host.deleteManagedUnlessError(serverId, managed);
    host.emitStatus(serverId);
    return;
  }

  const diagnosis =
    diagnoseAsaStartupFailure(
      [
        host.getRuntimeLogSnapshot(serverId, 400).join("\n"),
        readAsaLogSessionExcerpt(managed.installDir, managed.logSessionAnchor),
      ].join("\n"),
    ) ?? crashDoctorDiagnosis(managed);
  if (diagnosis !== null) {
    host.appendRuntimeLog(serverId, "error", diagnosis.summary);
    for (const line of diagnosis.excerpt.split("\n")) {
      host.appendRuntimeLog(serverId, "log", line);
    }
  }
  managed.status = "error";
  managed.lastError =
    diagnosis === null && timeoutError !== null
      ? timeoutError
      : planManagedExitLastError({
          wasStarting,
          exitCode: code,
          diagnosisSummary: diagnosis?.summary ?? null,
        });
  host.emitUnexpectedExit({
    serverId,
    exitCode: code,
    phase: wasStarting ? "starting" : "running",
    lastError: managed.lastError,
    diagnosis,
  });
  host.emitStatus(serverId);
}

/** Crash Doctor (#14): the Unreal crash report of this session, as a startup-failure diagnosis. */
function crashDoctorDiagnosis(managed: ManagedExitProcess): AsaStartupFailure | null {
  const crash = diagnoseLatestAsaCrash(managed.installDir, managed.logSessionAnchor.mtimeMs);
  if (crash === null) return null;
  const plugins = crash.pluginsInStack.length > 0 ? `\nPlugins in stack: ${crash.pluginsInStack.join(", ")}` : "";
  return {
    kind: "crash",
    summary: crash.summary,
    cause: crash.cause,
    suggestion: `${crash.suggestion} Report: ${crash.reportPath}`,
    excerpt: `${crash.excerpt}${plugins}\nConfidence: ${crash.confidence}`,
    missingModIds: [],
  };
}
