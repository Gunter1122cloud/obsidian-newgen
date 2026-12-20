import { execFileBounded } from "./exec-file-bounded";

/**
 * Windows 11 (22H2+) ignores a process's `timeBeginPeriod(1)` request while its window is
 * minimized or hidden. ASA's frame limiter then sleeps in 15.625 ms steps: a 33.3 ms frame
 * rounds up to 46.9 ms and the server runs at ~21.3 FPS with almost no game-thread work.
 * `PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION` (ControlMask 0x4, StateMask 0) tells
 * Windows to keep honoring the request. The flag lives on the process and is cleared when it
 * exits, so it is re-applied to each new server process. Nothing else about the process changes.
 */

const SWEEP_TIMEOUT_MS = 30_000;
export const TIMER_RESOLUTION_SWEEP_INTERVAL_MS = 5 * 60_000;
export const TIMER_RESOLUTION_SETTING_KEY = "keepTimerResolutionWhenMinimized";

/** Per-process outcome codes printed by the PowerShell helper. */
export type TimerResolutionOutcome = "already" | "set" | "open_failed" | "set_failed";

export interface TimerResolutionProcessResult {
  pid: number;
  outcome: TimerResolutionOutcome;
}

const OUTCOME_BY_CODE: Record<string, TimerResolutionOutcome> = {
  "0": "already",
  "1": "set",
  "-1": "open_failed",
  "-2": "set_failed",
};

const ENSURE_TYPE = `Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class ObsidianTimerResolution
{
    [StructLayout(LayoutKind.Sequential)]
    private struct PowerThrottlingState { public uint Version; public uint ControlMask; public uint StateMask; }

    [DllImport("kernel32.dll")] private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")] private static extern bool GetProcessInformation(IntPtr h, int cls, ref PowerThrottlingState s, int size);
    [DllImport("kernel32.dll")] private static extern bool SetProcessInformation(IntPtr h, int cls, ref PowerThrottlingState s, int size);
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr h);

    private const int ProcessPowerThrottling = 4;
    private const uint IgnoreTimerResolution = 4;

    // 0 = already set, 1 = set now, -1 = cannot open, -2 = set failed
    public static int Ensure(int pid)
    {
        IntPtr h = OpenProcess(0x0200 | 0x0400, false, pid);
        if (h == IntPtr.Zero) return -1;
        try
        {
            int size = Marshal.SizeOf(typeof(PowerThrottlingState));
            var current = new PowerThrottlingState { Version = 1 };
            if (GetProcessInformation(h, ProcessPowerThrottling, ref current, size)
                && (current.ControlMask & IgnoreTimerResolution) != 0
                && (current.StateMask & IgnoreTimerResolution) == 0) return 0;
            var wanted = new PowerThrottlingState
            {
                Version = 1,
                ControlMask = current.ControlMask | IgnoreTimerResolution,
                StateMask = current.StateMask & ~IgnoreTimerResolution,
            };
            return SetProcessInformation(h, ProcessPowerThrottling, ref wanted, size) ? 1 : -2;
        }
        finally { CloseHandle(h); }
    }
}
'@`;

/**
 * PowerShell for one sweep. `pids` empty means every running `ArkAscendedServer.exe`.
 * Prints one `<pid> <code>` line per process.
 */
export function buildTimerResolutionScript(pids: readonly number[]): string {
  const safePids = pids.filter((pid) => Number.isInteger(pid) && pid > 0);
  const target =
    safePids.length > 0
      ? `@(${safePids.join(",")})`
      : "@(Get-Process -Name ArkAscendedServer -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })";
  return [
    ENSURE_TYPE,
    `foreach ($id in ${target}) { '{0} {1}' -f $id, [ObsidianTimerResolution]::Ensure([int]$id) }`,
  ].join("\n");
}

export function parseTimerResolutionOutput(stdout: string): TimerResolutionProcessResult[] {
  const results: TimerResolutionProcessResult[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(-?\d+)\s*$/.exec(line);
    if (match === null) continue;
    const outcome = OUTCOME_BY_CODE[match[2] ?? ""];
    const pid = Number(match[1]);
    if (outcome === undefined || !Number.isInteger(pid) || pid <= 0) continue;
    results.push({ pid, outcome });
  }
  return results;
}

/** Applies the flag to the given PIDs, or to every ASA server process when `pids` is empty. */
export async function keepTimerResolutionForAsaServers(
  pids: readonly number[] = [],
): Promise<TimerResolutionProcessResult[]> {
  if (process.platform !== "win32") return [];
  const { stdout } = await execFileBounded(
    "powershell.exe",
    ["-NoProfile", "-NoLogo", "-NonInteractive", "-Command", buildTimerResolutionScript(pids)],
    { timeoutMs: SWEEP_TIMEOUT_MS, maxBuffer: 256 * 1024, windowsHide: true },
  );
  return parseTimerResolutionOutput(stdout);
}

export interface TimerResolutionGuardOptions {
  isEnabled: () => boolean;
  sweep?: (pids: readonly number[]) => Promise<TimerResolutionProcessResult[]>;
  log?: (message: string) => void;
  intervalMs?: number;
}

/**
 * Keeps ASA servers on the precise timer: a sweep shortly after launch, one after each server
 * spawn and a periodic safety sweep (servers started outside Obsidian, missed spawns).
 * Logs only changes and failures, never the steady state.
 */
export class TimerResolutionGuard {
  private readonly sweep: (pids: readonly number[]) => Promise<TimerResolutionProcessResult[]>;
  private readonly log: (message: string) => void;
  private readonly intervalMs: number;
  private interval: ReturnType<typeof setInterval> | null = null;
  private running: Promise<void> | null = null;
  private pendingPids = new Set<number>();
  private readonly timeouts = new Set<ReturnType<typeof setTimeout>>();

  constructor(private readonly options: TimerResolutionGuardOptions) {
    this.sweep = options.sweep ?? keepTimerResolutionForAsaServers;
    this.log = options.log ?? ((message) => console.info(`[timer-resolution] ${message}`));
    this.intervalMs = options.intervalMs ?? TIMER_RESOLUTION_SWEEP_INTERVAL_MS;
  }

  start(initialDelayMs = 10_000): void {
    if (this.interval !== null) return;
    this.schedule([], initialDelayMs);
    this.interval = setInterval(() => void this.runOnce([]), this.intervalMs);
    this.interval.unref?.();
  }

  stop(): void {
    if (this.interval !== null) clearInterval(this.interval);
    this.interval = null;
    for (const timeout of this.timeouts) clearTimeout(timeout);
    this.timeouts.clear();
  }

  /** Call after a server process is spawned. */
  onServerSpawned(pid: number | undefined, delayMs = 3_000): void {
    if (pid === undefined || !Number.isInteger(pid) || pid <= 0) return;
    this.schedule([pid], delayMs);
  }

  /** One sweep now; exposed for tests. Concurrent calls queue their PIDs behind the running sweep. */
  async runOnce(pids: readonly number[]): Promise<void> {
    if (!this.options.isEnabled()) return;
    for (const pid of pids) this.pendingPids.add(pid);
    if (pids.length === 0) this.pendingPids.add(0);
    if (this.running !== null) return this.running;
    this.running = (async () => {
      try {
        while (this.pendingPids.size > 0) {
          const batch = [...this.pendingPids];
          this.pendingPids.clear();
          const all = batch.includes(0);
          const results = await this.sweep(all ? [] : batch);
          this.report(results);
        }
      } catch (error: unknown) {
        this.log(`sweep failed: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        this.running = null;
        this.pendingPids.clear();
      }
    })();
    return this.running;
  }

  private schedule(pids: readonly number[], delayMs: number): void {
    const timeout = setTimeout(() => {
      this.timeouts.delete(timeout);
      void this.runOnce(pids);
    }, delayMs);
    timeout.unref?.();
    this.timeouts.add(timeout);
  }

  private report(results: readonly TimerResolutionProcessResult[]): void {
    for (const { pid, outcome } of results) {
      if (outcome === "set")
        this.log(`kept 1 ms timer for ASA server pid ${pid} (minimized windows no longer drop to ~21 FPS)`);
      else if (outcome !== "already") this.log(`could not update ASA server pid ${pid}: ${outcome}`);
    }
  }
}

export function isTimerResolutionGuardEnabled(value: string | undefined | null): boolean {
  return value !== "0";
}
