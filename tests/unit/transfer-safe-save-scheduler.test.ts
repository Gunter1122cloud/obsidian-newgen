import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TransferSafeSaveScheduler,
  type TransferSafeSaveDeps,
} from "@backend/domains/backups/transfer-safe-save-scheduler";

function makeDeps(overrides: Partial<TransferSafeSaveDeps> = {}) {
  const exec = vi.fn<TransferSafeSaveDeps["exec"]>().mockResolvedValue("World Saved");
  const isRunning = vi.fn<TransferSafeSaveDeps["isRunning"]>().mockReturnValue(true);
  const addEvent = vi.fn<TransferSafeSaveDeps["addEvent"]>();
  return { exec, isRunning, addEvent, ...overrides };
}

async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

describe("TransferSafeSaveScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T12:00:00.000Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits the delay, then sends one SaveWorld with a long timeout", async () => {
    const deps = makeDeps();
    const scheduler = new TransferSafeSaveScheduler(deps, { delayMs: 60_000, timeoutMs: 120_000 });
    scheduler.request("rag", "Alice");
    await advance(59_000);
    expect(deps.exec).not.toHaveBeenCalled();
    await advance(1_000);
    await scheduler.idle();
    expect(deps.exec).toHaveBeenCalledTimes(1);
    expect(deps.exec).toHaveBeenCalledWith("rag", "SaveWorld", 120_000);
    expect(deps.addEvent).toHaveBeenCalledWith("rag", "info", expect.stringContaining("Alice"));
  });

  it("folds arrivals before the save into one SaveWorld", async () => {
    const deps = makeDeps();
    const scheduler = new TransferSafeSaveScheduler(deps, { delayMs: 60_000 });
    scheduler.request("rag", "Alice");
    await advance(30_000);
    scheduler.request("rag", "Bob");
    await advance(30_000);
    await scheduler.idle();
    expect(deps.exec).toHaveBeenCalledTimes(1);
    const message = vi.mocked(deps.addEvent).mock.calls[0]?.[2] ?? "";
    expect(message).toContain("Alice");
    expect(message).toContain("Bob");
  });

  it("keeps the minimum interval between two saves of one map", async () => {
    const deps = makeDeps();
    const scheduler = new TransferSafeSaveScheduler(deps, { delayMs: 60_000, minIntervalMs: 180_000 });
    scheduler.request("rag", "Alice");
    await advance(60_000);
    await scheduler.idle();
    expect(deps.exec).toHaveBeenCalledTimes(1);
    // Arrival right after the save: a new save is needed, but not before 3 min.
    scheduler.request("rag", "Bob");
    expect(scheduler.hasPending("rag")).toBe(true);
    await advance(170_000);
    expect(deps.exec).toHaveBeenCalledTimes(1);
    await advance(10_000);
    await scheduler.idle();
    expect(deps.exec).toHaveBeenCalledTimes(2);
  });

  it("never saves two maps at the same time", async () => {
    let active = 0;
    let maxActive = 0;
    const resolvers: Array<() => void> = [];
    const deps = makeDeps({
      exec: vi.fn(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise<void>((resolve) => resolvers.push(resolve));
        active -= 1;
        return "World Saved";
      }),
    });
    const scheduler = new TransferSafeSaveScheduler(deps, { delayMs: 1_000 });
    scheduler.request("rag", "Alice");
    scheduler.request("isl", "Bob");
    await advance(1_000);
    expect(deps.exec).toHaveBeenCalledTimes(1);
    resolvers.shift()?.();
    await advance(0);
    expect(deps.exec).toHaveBeenCalledTimes(2);
    resolvers.shift()?.();
    await scheduler.idle();
    expect(maxActive).toBe(1);
  });

  it("skips the save when the map is no longer running", async () => {
    const deps = makeDeps({ isRunning: vi.fn().mockReturnValue(false) });
    const scheduler = new TransferSafeSaveScheduler(deps, { delayMs: 1_000 });
    scheduler.request("rag", "Alice");
    await advance(1_000);
    await scheduler.idle();
    expect(deps.exec).not.toHaveBeenCalled();
  });

  it("retries a failed save once, then warns", async () => {
    const deps = makeDeps({ exec: vi.fn().mockRejectedValue(new Error("RCON timeout")) });
    const scheduler = new TransferSafeSaveScheduler(deps, { delayMs: 1_000, retryDelayMs: 60_000 });
    scheduler.request("rag", "Alice");
    await advance(1_000);
    await scheduler.idle();
    expect(deps.exec).toHaveBeenCalledTimes(1);
    expect(deps.addEvent).toHaveBeenLastCalledWith("rag", "warning", expect.stringContaining("retrying"));
    await advance(60_000);
    await scheduler.idle();
    expect(deps.exec).toHaveBeenCalledTimes(2);
    expect(deps.addEvent).toHaveBeenLastCalledWith("rag", "warning", expect.stringContaining("next ASA autosave"));
    await advance(600_000);
    expect(deps.exec).toHaveBeenCalledTimes(2);
  });

  it("warns when ASA does not confirm the save", async () => {
    const deps = makeDeps({ exec: vi.fn().mockResolvedValue("Server received, But no response!!") });
    const scheduler = new TransferSafeSaveScheduler(deps, { delayMs: 1_000 });
    scheduler.request("rag", "Alice");
    await advance(1_000);
    await scheduler.idle();
    expect(deps.addEvent).toHaveBeenCalledWith("rag", "warning", expect.stringContaining("did not confirm"));
  });

  it("skips the save when an ASA autosave finished well after the arrival", async () => {
    const arrivalAt = Date.now();
    const deps = makeDeps({ lastWorldSaveAt: vi.fn().mockResolvedValue(arrivalAt + 45_000) });
    const scheduler = new TransferSafeSaveScheduler(deps, { delayMs: 60_000 });
    scheduler.request("rag", "Alice");
    await advance(60_000);
    await scheduler.idle();
    expect(deps.exec).not.toHaveBeenCalled();
    expect(deps.addEvent).toHaveBeenCalledWith("rag", "info", expect.stringContaining("autosave already saved"));
  });

  it("still saves when the last world write is too close to (or before) the arrival", async () => {
    const arrivalAt = Date.now();
    const lastWorldSaveAt = vi
      .fn()
      .mockResolvedValueOnce(arrivalAt + 10_000)
      .mockResolvedValueOnce(arrivalAt - 60_000);
    const deps = makeDeps({ lastWorldSaveAt });
    const scheduler = new TransferSafeSaveScheduler(deps, { delayMs: 60_000, minIntervalMs: 0 });
    scheduler.request("rag", "Alice");
    await advance(60_000);
    await scheduler.idle();
    scheduler.request("rag", "Bob");
    await advance(60_000);
    await scheduler.idle();
    expect(deps.exec).toHaveBeenCalledTimes(2);
  });

  it("saves when the save-file check throws", async () => {
    const deps = makeDeps({ lastWorldSaveAt: vi.fn().mockRejectedValue(new Error("EBUSY")) });
    const scheduler = new TransferSafeSaveScheduler(deps, { delayMs: 1_000 });
    scheduler.request("rag", "Alice");
    await advance(1_000);
    await scheduler.idle();
    expect(deps.exec).toHaveBeenCalledTimes(1);
  });

  it("dispose cancels pending saves", async () => {
    const deps = makeDeps();
    const scheduler = new TransferSafeSaveScheduler(deps, { delayMs: 1_000 });
    scheduler.request("rag", "Alice");
    scheduler.dispose();
    await advance(5_000);
    expect(deps.exec).not.toHaveBeenCalled();
    scheduler.request("rag", "Bob");
    await advance(5_000);
    expect(deps.exec).not.toHaveBeenCalled();
  });
});
