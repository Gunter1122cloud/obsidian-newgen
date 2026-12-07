import { afterEach, describe, expect, it, vi } from "vitest";
import { createAdoptedChildHandle } from "@backend/infra/process/adopted-child";

afterEach(() => {
  vi.useRealTimers();
});

describe("adopted child identity check (audit N-L3)", () => {
  it("reports exit when the PID now belongs to a process with another creation time", async () => {
    vi.useFakeTimers();
    const queryIdentity = vi.fn(async (pid: number) => ({
      pid,
      executablePath: null,
      commandLine: null,
      osCreationTime: "20261207120000.000000+060",
    }));
    // Our own PID is alive, so only the identity check can detect "death".
    const child = createAdoptedChildHandle(process.pid, {
      expectedOsCreationTime: "20261201080000.000000+060",
      queryIdentity,
    });
    const onExit = vi.fn();
    child.on("exit", onExit);

    await vi.advanceTimersByTimeAsync(58_000);
    expect(queryIdentity).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(queryIdentity).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(1, null);
  });

  it("keeps tracking when the identity matches or cannot be read", async () => {
    vi.useFakeTimers();
    let created: string | null = "20261201080000.000000+060";
    const queryIdentity = vi.fn(async (pid: number) => ({
      pid,
      executablePath: null,
      commandLine: null,
      osCreationTime: created,
    }));
    const child = createAdoptedChildHandle(process.pid, {
      expectedOsCreationTime: "20261201080000.000000+060",
      queryIdentity,
    });
    const onExit = vi.fn();
    child.on("exit", onExit);

    await vi.advanceTimersByTimeAsync(60_000);
    created = null;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(queryIdentity).toHaveBeenCalledTimes(2);
    expect(onExit).not.toHaveBeenCalled();
    (child as unknown as { markGone(): void }).markGone();
  });
});
