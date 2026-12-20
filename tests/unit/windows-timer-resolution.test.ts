import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildTimerResolutionScript,
  isTimerResolutionGuardEnabled,
  keepTimerResolutionForAsaServers,
  parseTimerResolutionOutput,
  TimerResolutionGuard,
  type TimerResolutionProcessResult,
} from "../../src/backend/infra/process/windows-timer-resolution";

describe("buildTimerResolutionScript", () => {
  it("targets only valid integer PIDs", () => {
    const script = buildTimerResolutionScript([123, -4, 0, 5.5, 456]);
    expect(script).toContain("foreach ($id in @(123,456))");
    expect(script).toContain("ControlMask = current.ControlMask | IgnoreTimerResolution");
  });

  it("sweeps every ArkAscendedServer process when no PID is given", () => {
    const script = buildTimerResolutionScript([]);
    expect(script).toContain("Get-Process -Name ArkAscendedServer");
  });
});

describe("parseTimerResolutionOutput", () => {
  it("maps outcome codes and ignores noise", () => {
    const parsed = parseTimerResolutionOutput("100 0\r\n200 1\nwarning text\n300 -1\n400 -2\n500 7\n0 1\n");
    expect(parsed).toEqual([
      { pid: 100, outcome: "already" },
      { pid: 200, outcome: "set" },
      { pid: 300, outcome: "open_failed" },
      { pid: 400, outcome: "set_failed" },
    ]);
  });
});

describe("isTimerResolutionGuardEnabled", () => {
  it("defaults to on and is off only for an explicit 0", () => {
    expect(isTimerResolutionGuardEnabled(undefined)).toBe(true);
    expect(isTimerResolutionGuardEnabled(null)).toBe(true);
    expect(isTimerResolutionGuardEnabled("1")).toBe(true);
    expect(isTimerResolutionGuardEnabled("0")).toBe(false);
  });
});

describe("keepTimerResolutionForAsaServers", () => {
  it.skipIf(process.platform === "win32")("is a no-op off Windows", async () => {
    await expect(keepTimerResolutionForAsaServers([1])).resolves.toEqual([]);
  });
});

describe("TimerResolutionGuard", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function makeGuard(results: TimerResolutionProcessResult[] = [], enabled = true) {
    const sweep = vi.fn(async (_pids: readonly number[]) => results);
    const log = vi.fn();
    const guard = new TimerResolutionGuard({ isEnabled: () => enabled, sweep, log, intervalMs: 60_000 });
    return { guard, sweep, log };
  }

  it("does nothing while disabled", async () => {
    const { guard, sweep } = makeGuard([], false);
    await guard.runOnce([]);
    expect(sweep).not.toHaveBeenCalled();
  });

  it("logs only changes and failures", async () => {
    const { guard, log } = makeGuard([
      { pid: 1, outcome: "already" },
      { pid: 2, outcome: "set" },
      { pid: 3, outcome: "open_failed" },
    ]);
    await guard.runOnce([]);
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls[0]?.[0]).toContain("pid 2");
    expect(log.mock.calls[1]?.[0]).toContain("pid 3: open_failed");
  });

  it("sweeps the spawned PID after the delay and all servers on start and interval", async () => {
    vi.useFakeTimers();
    const { guard, sweep } = makeGuard();
    guard.start(1_000);
    guard.onServerSpawned(4242, 500);
    guard.onServerSpawned(undefined);
    await vi.advanceTimersByTimeAsync(600);
    expect(sweep).toHaveBeenLastCalledWith([4242]);
    await vi.advanceTimersByTimeAsync(500);
    expect(sweep).toHaveBeenLastCalledWith([]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sweep).toHaveBeenCalledTimes(3);
    guard.stop();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sweep).toHaveBeenCalledTimes(3);
  });

  it("queues PIDs requested while a sweep is running", async () => {
    let release: () => void = () => undefined;
    const calls: number[][] = [];
    const sweep = vi.fn(async (pids: readonly number[]) => {
      calls.push([...pids]);
      if (calls.length === 1) await new Promise<void>((resolve) => (release = resolve));
      return [];
    });
    const guard = new TimerResolutionGuard({ isEnabled: () => true, sweep, log: vi.fn() });
    const first = guard.runOnce([10]);
    const second = guard.runOnce([20]);
    release();
    await Promise.all([first, second]);
    expect(calls).toEqual([[10], [20]]);
  });

  it("reports a failed sweep without throwing", async () => {
    const log = vi.fn();
    const guard = new TimerResolutionGuard({
      isEnabled: () => true,
      sweep: async () => {
        throw new Error("powershell timed out");
      },
      log,
    });
    await expect(guard.runOnce([])).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith("sweep failed: powershell timed out");
  });
});
