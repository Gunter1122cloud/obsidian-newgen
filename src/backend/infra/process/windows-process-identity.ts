import type { LiveProcessIdentity } from "@shared/settings/left-running";
import { execFileBounded } from "./exec-file-bounded";

interface WmiProcessRow {
  ProcessId?: number;
  ParentProcessId?: number;
  ExecutablePath?: string | null;
  CommandLine?: string | null;
  CreationDate?: string | null;
}

/** Per-attempt timeouts: a busy WMI service right after boot can take well over 5 s. */
const QUERY_ATTEMPT_TIMEOUTS_MS = [5_000, 10_000, 20_000] as const;

export type ProcessIdentityRunner = (script: string, timeoutMs: number) => Promise<string>;

const runPowerShell: ProcessIdentityRunner = async (script, timeoutMs) => {
  const { stdout } = await execFileBounded(
    "powershell.exe",
    ["-NoProfile", "-NoLogo", "-NonInteractive", "-Command", script],
    {
      timeoutMs,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    },
  );
  return stdout;
};

/**
 * Identity for a PID whose OS details could not be read. Classifies as
 * "inaccessible" (keep the checkpoint, never kill, never reattach) instead of
 * "missing" — a slow WMI query must not make a running server look gone.
 */
function unknownIdentity(pid: number): LiveProcessIdentity {
  return { pid, executablePath: null, commandLine: null, osCreationTime: null };
}

/**
 * Best-effort Windows process identity for crash-recovery reattach validation.
 * Returns null only when Windows answers that the PID does not exist. When the
 * query itself fails (timeout, WMI error, unreadable output) it is retried, and
 * after the last attempt an identity without OS details is returned.
 *
 * Only a validated integer PID is interpolated into PowerShell — never paths or
 * free-form strings — so quoting/escaping issues from install dirs cannot break
 * the filter. Output is forced to UTF-8 so non-ASCII install paths survive.
 *
 * Uses async exec so the Electron main process is not blocked (#145).
 */
export async function queryWindowsProcessIdentity(
  pid: number,
  runner: ProcessIdentityRunner = runPowerShell,
  platform: NodeJS.Platform = process.platform,
): Promise<LiveProcessIdentity | null> {
  if (platform !== "win32" || !Number.isInteger(pid) || pid <= 0) {
    return null;
  }
  const safePid = pid;

  // Build the script with only the numeric PID embedded (no path interpolation).
  // Get-CimInstance with -ErrorAction Stop: a WMI failure exits non-zero instead of
  // printing nothing, so "query failed" is never mistaken for "process not found".
  const script = [
    `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8`,
    `$ErrorActionPreference = 'Stop'`,
    `$ProcessId = ${safePid}`,
    `$p = Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId=' + $ProcessId)`,
    `if ($null -eq $p) { '' } else { $p | Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine,CreationDate | ConvertTo-Json -Compress }`,
  ].join("; ");

  let lastError = "unknown error";
  for (const timeoutMs of QUERY_ATTEMPT_TIMEOUTS_MS) {
    try {
      const raw = (await runner(script, timeoutMs)).trim();
      if (raw.length === 0) {
        return null;
      }
      const parsed = JSON.parse(raw) as WmiProcessRow;
      if (typeof parsed.ProcessId !== "number" || parsed.ProcessId !== safePid) {
        lastError = "unexpected query output";
        continue;
      }
      return {
        pid: safePid,
        ...(typeof parsed.ParentProcessId === "number" ? { parentPid: parsed.ParentProcessId } : {}),
        executablePath:
          typeof parsed.ExecutablePath === "string" && parsed.ExecutablePath.trim() !== ""
            ? parsed.ExecutablePath
            : null,
        commandLine:
          typeof parsed.CommandLine === "string" && parsed.CommandLine.trim() !== "" ? parsed.CommandLine : null,
        osCreationTime:
          typeof parsed.CreationDate === "string" && parsed.CreationDate.trim() !== "" ? parsed.CreationDate : null,
      };
    } catch (error: unknown) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  console.warn(`[yark] queryWindowsProcessIdentity could not read pid ${safePid}: ${lastError}`);
  return unknownIdentity(safePid);
}
