/**
 * SteamCMD `app_update` failure classification (NewGen #10).
 *
 * SteamCMD fails now and then for reasons that pass on their own: a dropped
 * CDN connection (`state is 0x602/0x606/0x6`), "Missing configuration" or
 * "No subscription" right after an anonymous login, a login timeout, or a crash
 * of steamcmd.exe itself (0xC0000005). Those are retried. Out of disk space,
 * a write failure or a locked install are not: retrying them only repeats the
 * same error, so the job fails at once with a clear reason.
 */

export interface SteamCmdFailure {
  retryable: boolean;
  /** Short operator-facing reason. */
  reason: string;
}

/** Retries after the first attempt (3 attempts in total). */
export const STEAMCMD_MAX_RETRIES = 2;

/** Wait before retry n (1-based). */
export function steamCmdRetryDelayMs(retry: number): number {
  return retry <= 1 ? 30_000 : 90_000;
}

/** steamcmd.exe access violation, as an unsigned or signed exit code. */
const ACCESS_VIOLATION_CODES = new Set([3221225477, -1073741819]);

const NON_RETRYABLE: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /state is 0x202\b/i, reason: "Not enough disk space (SteamCMD state 0x202)" },
  { pattern: /not enough (?:free )?disk space/i, reason: "Not enough disk space" },
  { pattern: /disk write failure/i, reason: "Disk write failure (files locked or no permission)" },
  { pattern: /state is 0x(?:10[0-9a-f]|20[0-9a-f])\b/i, reason: "SteamCMD could not write the install folder" },
  { pattern: /invalid platform/i, reason: "Invalid platform for this app" },
];

const RETRYABLE: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /state is 0x6\d\d\b/i, reason: "Download interrupted (SteamCMD state 0x6xx)" },
  { pattern: /state is 0x6\b/i, reason: "Download interrupted (SteamCMD state 0x6)" },
  { pattern: /missing configuration/i, reason: "SteamCMD reported Missing configuration" },
  { pattern: /no subscription/i, reason: "SteamCMD reported No subscription after anonymous login" },
  { pattern: /timeout|timed out/i, reason: "SteamCMD timed out" },
  { pattern: /no connection|failed to connect|connection (?:lost|reset)|network/i, reason: "Network error" },
  { pattern: /login failure|failed to log ?in/i, reason: "Steam login failed" },
  { pattern: /steam needs to be online/i, reason: "Steam was offline" },
];

/** Classify a finished SteamCMD run that did not exit with 0. */
export function classifySteamCmdFailure(code: number, output: string): SteamCmdFailure {
  for (const { pattern, reason } of NON_RETRYABLE) {
    if (pattern.test(output)) return { retryable: false, reason };
  }
  if (ACCESS_VIOLATION_CODES.has(code)) {
    return { retryable: true, reason: "steamcmd.exe crashed (0xC0000005)" };
  }
  for (const { pattern, reason } of RETRYABLE) {
    if (pattern.test(output)) return { retryable: true, reason };
  }
  // SteamCMD's generic failure exit codes without a known message: one more
  // try is cheap and often succeeds (self-update just finished, CDN hiccup).
  if (code === 7 || code === 8 || code === 6) {
    return { retryable: true, reason: `SteamCMD exited with code ${code}` };
  }
  return { retryable: false, reason: `SteamCMD exited with code ${code}` };
}
