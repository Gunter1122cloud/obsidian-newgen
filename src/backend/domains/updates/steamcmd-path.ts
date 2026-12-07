import { join } from "node:path";
import type { UpdateCriticalJob } from "./update-critical-jobs";

export const STEAMCMD_MISSING_MESSAGE =
  "SteamCMD is not installed on this PC. Open Settings and install SteamCMD, then try again.";

/**
 * Ordered SteamCMD.exe candidates for disk discovery.
 * Isolated searches skip host Program Files / drive-root defaults.
 */
export function buildSteamCmdCandidatePaths(input: {
  configured?: string | null;
  envPath?: string | null;
  steamcmdDir: string;
  isolated: boolean;
  programFilesX86?: string;
  programFiles?: string;
  localAppData?: string;
}): string[] {
  const candidates: Array<string | null | undefined> = [
    input.configured,
    input.envPath,
    join(input.steamcmdDir, "steamcmd.exe"),
  ];
  if (input.isolated) {
    return candidates.filter((value): value is string => value != null && value.trim().length > 0);
  }
  const programFilesX86 = input.programFilesX86 ?? "C:\\Program Files (x86)";
  const programFiles = input.programFiles ?? "C:\\Program Files";
  return [
    ...candidates,
    "C:\\steamcmd\\steamcmd.exe",
    "D:\\steamcmd\\steamcmd.exe",
    join(programFilesX86, "SteamCMD", "steamcmd.exe"),
    join(programFiles, "SteamCMD", "steamcmd.exe"),
    join(programFilesX86, "Steam", "steamcmd.exe"),
    input.localAppData !== undefined ? join(input.localAppData, "Programs", "steamcmd", "steamcmd.exe") : null,
  ].filter((value): value is string => value != null && value.trim().length > 0);
}

/**
 * Status/cache path for polls — memory + settings/env only (no disk I/O, #145).
 * Callers apply any "remember configured path" side effects themselves.
 */
export function resolveSteamCmdExecutableCached(input: {
  confirmedMissing: boolean;
  lastKnownPath: string | null;
  configured: string | null | undefined;
  envPath: string | null | undefined;
}): string | null {
  if (input.confirmedMissing) {
    return null;
  }
  if (input.lastKnownPath != null && input.lastKnownPath.trim().length > 0) {
    return input.lastKnownPath;
  }
  if (input.configured != null && input.configured.trim().length > 0) {
    return input.configured.trim();
  }
  if (input.envPath != null && input.envPath.trim().length > 0) {
    return input.envPath.trim();
  }
  return null;
}

export function normalizeSteamCmdExecutablePath(exePath: string): string {
  const normalized = exePath.trim();
  if (normalized.length === 0) {
    throw new Error("SteamCMD path is empty");
  }
  return normalized;
}

/** PowerShell -Command body that downloads and extracts steamcmd.zip into `steamcmdDir`. */
export function buildSteamCmdInstallPowerShell(steamcmdDir: string): string {
  const zipPath = join(steamcmdDir, "steamcmd.zip");
  const extractDir = join(steamcmdDir, "_extract");
  // PowerShell treats U+2018/U+2019/U+201A/U+201B as single-quote delimiters too;
  // double every one of them so a profile path like `C:\Users\O’Brien` stays literal.
  const q = (value: string): string => value.replace(/['\u2018\u2019\u201A\u201B]/g, "$&$&");
  return [
    "$ErrorActionPreference='Stop'",
    `$target='${q(steamcmdDir)}'`,
    `$zip='${q(zipPath)}'`,
    `$extract='${q(extractDir)}'`,
    "$url='https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip'",
    "if (Test-Path -LiteralPath $extract) { Remove-Item -LiteralPath $extract -Recurse -Force }",
    "if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }",
    "Invoke-WebRequest -Uri $url -OutFile $zip",
    "Expand-Archive -LiteralPath $zip -DestinationPath $extract -Force",
    "$candidateExe = Join-Path $target 'steamcmd.exe'",
    "if (Test-Path -LiteralPath $candidateExe) {",
    "  $backupExe = Join-Path $target 'steamcmd.exe.bak'",
    "  if (Test-Path -LiteralPath $backupExe) { Remove-Item -LiteralPath $backupExe -Force -ErrorAction SilentlyContinue }",
    "  try { Rename-Item -LiteralPath $candidateExe -NewName 'steamcmd.exe.bak' -Force -ErrorAction Stop } catch {}",
    "}",
    // -Path would treat [ ] in the folder name as wildcards; enumerate literally instead.
    // A failed copy must not leave the PC without steamcmd.exe: put the old one back.
    "try { Get-ChildItem -LiteralPath $extract -Force | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $target -Recurse -Force } } catch {",
    "  $restoreExe = Join-Path $target 'steamcmd.exe.bak'",
    "  if ((Test-Path -LiteralPath $restoreExe) -and -not (Test-Path -LiteralPath $candidateExe)) { Rename-Item -LiteralPath $restoreExe -NewName 'steamcmd.exe' -Force -ErrorAction SilentlyContinue }",
    "  throw",
    "}",
    "if (Test-Path -LiteralPath $extract) { Remove-Item -LiteralPath $extract -Recurse -Force }",
    "if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }",
    "$backupExe = Join-Path $target 'steamcmd.exe.bak'",
    "if (Test-Path -LiteralPath $backupExe) { Remove-Item -LiteralPath $backupExe -Force -ErrorAction SilentlyContinue }",
  ].join("; ");
}

export function isSteamCmdVerifyExitAcceptable(code: number | null, sawOutput: boolean): boolean {
  return (code ?? 1) === 0 || sawOutput;
}

/** True when this job still needs steamcmd.exe (not a post-SteamCMD recovery phase). */
export function updateJobNeedsSteamCmdExecutable(job: Pick<UpdateCriticalJob, "type" | "phase">): boolean {
  if (job.phase === "files-applied" || job.phase === "restarting-server") {
    return false;
  }
  if (job.phase.startsWith("rollback-") && job.phase !== "rollback-complete") {
    return false;
  }
  return job.type === "install-files" || job.type === "update" || job.type === "verify-files";
}
