import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServerHangWatchdog, type HangWatchdogDeps } from "@backend/domains/instances/server-hang-watchdog";
import type { HangWatchdogMode } from "@shared/settings/hang-watchdog";

const MIN = 60_000;

function setup(options: { mode?: HangWatchdogMode; logAgeMs?: number | null; busy?: boolean } = {}) {
  let mode: HangWatchdogMode = options.mode ?? "restart";
  let logAt: number | null = options.logAgeMs === null ? null : Date.now() - (options.logAgeMs ?? 0);
  let busy = options.busy ?? false;
  const restart = vi.fn<HangWatchdogDeps["restart"]>().mockResolvedValue(undefined);
  const addEvent = vi.fn<HangWatchdogDeps["addEvent"]>();
  const notify = vi.fn<NonNullable<HangWatchdogDeps["notify"]>>();
  const deps: HangWatchdogDeps = {
    listRunning: () => [{ id: "rag", name: "Ragnarok" }],
    logWrittenAt: async () => logAt,
    getMode: () => mode,
    isBusy: () => busy,
    addEvent,
    notify,
    restart,
  };
  const watchdog = new ServerHangWatchdog(deps);
  return {
    watchdog,
    restart,
    addEvent,
    notify,
    freezeLog: () => {
      // log stays at its current timestamp from now on
    },
    writeLog: () => {
      logAt = Date.now();
    },
    setLogAt: (value: number | null) => {
      logAt = value;
    },
    setMode: (value: HangWatchdogMode) => {
      mode = value;
    },
    setBusy: (value: boolean) => {
      busy = value;
    },
  };
}

async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

describe("ServerHangWatchdog", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T12:00:00.000Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does nothing while RCON answers", async () => {
    const h = setup();
    for (let i = 0; i < 30; i += 1) {
      h.watchdog.noteRcon("rag", true);
      await advance(MIN);
      await h.watchdog.check();
    }
    expect(h.addEvent).not.toHaveBeenCalled();
    expect(h.restart).not.toHaveBeenCalled();
  });

  it("reports a frozen server after 3 min and restarts it once after 10 min", async () => {
    const h = setup();
    h.watchdog.noteRcon("rag", true);
    h.writeLog();
    await advance(2 * MIN);
    await h.watchdog.check();
    expect(h.addEvent).not.toHaveBeenCalled();
    await advance(1 * MIN);
    await h.watchdog.check();
    expect(h.addEvent).toHaveBeenCalledWith("rag", "error", expect.stringContaining("looks frozen"));
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.restart).not.toHaveBeenCalled();
    await advance(7 * MIN);
    await h.watchdog.check();
    expect(h.restart).toHaveBeenCalledTimes(1);
    await advance(5 * MIN);
    await h.watchdog.check();
    expect(h.restart).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledTimes(1);
  });

  it("never restarts when only RCON is stuck but the log is still written", async () => {
    const h = setup();
    h.watchdog.noteRcon("rag", true);
    for (let i = 0; i < 15; i += 1) {
      await advance(MIN);
      h.writeLog();
      h.watchdog.noteRcon("rag", false);
      await h.watchdog.check();
    }
    expect(h.restart).not.toHaveBeenCalled();
    const warnings = h.addEvent.mock.calls.filter((call) => call[2].includes("only RCON is stuck"));
    expect(warnings).toHaveLength(1);
  });

  it("treats an unknown log time as alive", async () => {
    const h = setup({ logAgeMs: null });
    h.watchdog.noteRcon("rag", true);
    await advance(20 * MIN);
    await h.watchdog.check();
    expect(h.restart).not.toHaveBeenCalled();
    expect(h.addEvent).not.toHaveBeenCalledWith("rag", "error", expect.anything());
  });

  it("alert mode reports but never restarts", async () => {
    const h = setup({ mode: "alert" });
    h.watchdog.noteRcon("rag", true);
    h.writeLog();
    await advance(20 * MIN);
    await h.watchdog.check();
    expect(h.addEvent).toHaveBeenCalledWith("rag", "error", expect.stringContaining("looks frozen"));
    expect(h.restart).not.toHaveBeenCalled();
  });

  it("off mode does nothing", async () => {
    const h = setup({ mode: "off" });
    h.watchdog.noteRcon("rag", true);
    h.writeLog();
    await advance(20 * MIN);
    await h.watchdog.check();
    expect(h.addEvent).not.toHaveBeenCalled();
    expect(h.restart).not.toHaveBeenCalled();
  });

  it("ignores servers that are busy with a stop, restart or maintenance", async () => {
    const h = setup({ busy: true });
    h.watchdog.noteRcon("rag", true);
    h.writeLog();
    await advance(20 * MIN);
    await h.watchdog.check();
    h.setBusy(false);
    await h.watchdog.check();
    expect(h.addEvent).not.toHaveBeenCalled();
    expect(h.restart).not.toHaveBeenCalled();
  });

  it("logs recovery when RCON answers again", async () => {
    const h = setup({ mode: "alert" });
    h.watchdog.noteRcon("rag", true);
    h.writeLog();
    await advance(4 * MIN);
    await h.watchdog.check();
    h.watchdog.noteRcon("rag", true);
    expect(h.addEvent).toHaveBeenLastCalledWith("rag", "info", expect.stringContaining("responding again"));
  });

  it("reports a failed restart", async () => {
    const h = setup();
    h.restart.mockRejectedValue(new Error("Server stop and backup are still in progress"));
    h.watchdog.noteRcon("rag", true);
    h.writeLog();
    await advance(11 * MIN);
    await h.watchdog.check();
    await advance(0);
    expect(h.addEvent).toHaveBeenLastCalledWith("rag", "error", expect.stringContaining("failed"));
  });
});
