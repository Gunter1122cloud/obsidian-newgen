import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { diagnoseCrashContext, parseCrashContext, type CrashDoctorDiagnosis } from "@shared/asa/asa-crash-doctor";

const CRASH_CONTEXT_FILE = "CrashContext.runtime-xml";
const CRASH_CONTEXT_MAX_BYTES = 2 * 1024 * 1024;
/** A crash report older than this when the process exits belongs to an earlier crash. */
const CRASH_REPORT_MAX_AGE_MS = 15 * 60_000;

export function asaCrashesDir(installDir: string): string {
  return join(installDir, "ShooterGame", "Saved", "Crashes");
}

/**
 * Newest `UECC-*` crash folder written after `notBeforeMs` (this session's
 * start) and within the last 15 minutes. Only reads that one folder level.
 */
export function findLatestCrashContextPath(installDir: string, notBeforeMs: number, nowMs = Date.now()): string | null {
  const root = asaCrashesDir(installDir);
  if (!existsSync(root)) return null;
  let best: { path: string; mtimeMs: number } | null = null;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith("UECC-")) continue;
    const file = join(root, entry.name, CRASH_CONTEXT_FILE);
    if (!existsSync(file)) continue;
    const mtimeMs = statSync(file).mtimeMs;
    if (mtimeMs < notBeforeMs || nowMs - mtimeMs > CRASH_REPORT_MAX_AGE_MS) continue;
    if (best === null || mtimeMs > best.mtimeMs) best = { path: file, mtimeMs };
  }
  return best?.path ?? null;
}

/** Crash Doctor diagnosis for the crash that just ended this session, if ASA wrote a report. */
export function diagnoseLatestAsaCrash(
  installDir: string,
  notBeforeMs: number,
  nowMs = Date.now(),
): (CrashDoctorDiagnosis & { reportPath: string }) | null {
  try {
    const path = findLatestCrashContextPath(installDir, notBeforeMs, nowMs);
    if (path === null) return null;
    if (statSync(path).size > CRASH_CONTEXT_MAX_BYTES) return null;
    const diagnosis = diagnoseCrashContext(parseCrashContext(readFileSync(path, "utf8")));
    return diagnosis === null ? null : { ...diagnosis, reportPath: path };
  } catch {
    return null;
  }
}
