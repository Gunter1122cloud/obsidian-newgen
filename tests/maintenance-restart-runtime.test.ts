import { describe, expect, it, vi } from "vitest";
import { defaultMaintenancePolicy, normalizeManualRestartWarnings } from "../src/shared/maintenance/maintenance-policy";
import { MAINTENANCE_RCON_SOFT_FAIL_LIMIT } from "../src/shared/maintenance/maintenance-schedule";
import { MaintenanceRestartRuntime } from "../src/backend/domains/maintenance/maintenance-restart-runtime";
import type { MaintenancePolicy } from "../src/shared/types";

function makeRuntime(policy: MaintenancePolicy) {
  const repo = {
    getPolicy: vi.fn(() => policy),
    listPolicies: vi.fn(() => [policy]),
    setPolicy: vi.fn(),
  };
  const servers = {
    get: vi.fn(() => ({
      id: policy.serverId,
      name: "Test",
      enabled: true,
    })),
    addEvent: vi.fn(),
  };
  const processes = {
    isActive: vi.fn(() => true),
    getStatus: vi.fn(() => ({
      serverId: policy.serverId,
      status: "running" as "running" | "stopping" | "stopped" | "error" | "starting",
      processLive: true,
      pid: 1,
      startedAt: null,
      lastError: null,
    })),
  };
  const instances = {
    execRcon: vi.fn(
      async (_id: string, _command: string, _options?: { recordEvent?: boolean; timeoutMs?: number }) => "ok",
    ),
    restart: vi.fn(async () => undefined),
    retryRconConnection: vi.fn(async () => undefined),
    isStopInProgress: vi.fn(() => false),
  };
  const runtime = new MaintenanceRestartRuntime(
    repo as never,
    servers as never,
    processes as never,
    instances as never,
  );
  return { runtime, instances, servers, processes };
}

describe("MaintenanceRestartRuntime", () => {
  it("uses the manual restart warning cadence instead of the weekly schedule cadence", async () => {
    const policy = {
      ...defaultMaintenancePolicy("s1", "2026-01-01T00:00:00.000Z"),
      manualRestartWarningsEnabled: true,
    };
    const { runtime } = makeRuntime(policy);
    const armed = await runtime.runManualRestartWarning("s1");
    expect(armed.nextRestartAt).not.toBeNull();
    expect(Date.parse(armed.nextRestartAt!) - Date.now()).toBeGreaterThan(4 * 60_000);
    expect(Date.parse(armed.nextRestartAt!) - Date.now()).toBeLessThan(6 * 60_000);
  });

  it("keeps a manual countdown running when the renderer notification throws", async () => {
    const policy = {
      ...defaultMaintenancePolicy("s1", "2026-01-01T00:00:00.000Z"),
      manualRestartWarningsEnabled: true,
    };
    const { runtime, instances } = makeRuntime(policy);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    runtime.setRuntimeChangeNotify(() => {
      throw new Error("renderer unavailable");
    });

    try {
      const armed = await runtime.runManualRestartWarning("s1");
      expect(armed.countdownKind).toBe("manual");
      await vi.waitFor(() => {
        expect(instances.execRcon).toHaveBeenCalledWith("s1", "ServerChat Server restart in 5 minutes", {
          recordEvent: false,
        });
      });
      expect(errorSpy).toHaveBeenCalled();
      runtime.cancelUpcoming("s1");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("normalizes legacy custom manual warnings to the Standard cadence", async () => {
    const policy = {
      ...defaultMaintenancePolicy("s1", "2026-01-01T00:00:00.000Z"),
      manualRestartWarningsEnabled: true,
      manualRestartWarnings: {
        ...defaultMaintenancePolicy("s1", "t").manualRestartWarnings,
        preset: "custom" as const,
        customOffsets: ["30m"],
        lastMinuteChat: false,
      },
    };
    const { runtime, instances } = makeRuntime(policy);
    const armed = await runtime.runManualRestartWarning("s1");
    expect(Date.parse(armed.nextRestartAt!) - Date.now()).toBeGreaterThan(4 * 60_000);
    expect(Date.parse(armed.nextRestartAt!) - Date.now()).toBeLessThan(6 * 60_000);
    expect(normalizeManualRestartWarnings(policy.manualRestartWarnings)).toMatchObject({
      preset: "standard",
      customOffsets: ["5m", "1m"],
      lastMinuteChat: false,
    });
    expect(instances.execRcon).toHaveBeenCalledWith("s1", "ServerChat Server restart in 5 minutes", {
      recordEvent: false,
    });
    runtime.cancelUpcoming("s1");
  });

  it("cancels a queued manual restart before it reaches the target", async () => {
    const policy = {
      ...defaultMaintenancePolicy("s1", "2026-01-01T00:00:00.000Z"),
      manualRestartWarningsEnabled: true,
    };
    const { runtime, instances } = makeRuntime(policy);
    const armed = await runtime.runManualRestartWarning("s1");
    expect(armed.countdownKind).toBe("manual");
    await vi.waitFor(() => {
      expect(instances.execRcon).toHaveBeenCalledWith("s1", "ServerChat Server restart in 5 minutes", {
        recordEvent: false,
      });
    });
    const cancelled = runtime.cancelUpcoming("s1");
    expect(cancelled.countdownKind).toBeNull();
    expect(cancelled.cancelable).toBe(false);
    expect(instances.restart).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(instances.execRcon).toHaveBeenCalledWith(
        "s1",
        "ServerChat Server restart canceled. The server will remain online.",
        { recordEvent: false },
      );
    });
  });

  it("runRestartNow arms a short countdown and cancel clears it", async () => {
    const policy = {
      ...defaultMaintenancePolicy("s1", "2026-01-01T00:00:00.000Z"),
      restartEnabled: true,
    };
    const { runtime, instances } = makeRuntime(policy);

    const armed = await runtime.runRestartNow("s1");
    expect(armed.countdownPhase).toBe("last_minute");
    expect(armed.cancelable).toBe(true);
    expect(armed.countdownRemainingMs).not.toBeNull();
    expect(armed.countdownRemainingMs!).toBeLessThanOrEqual(10_000);

    const cancelled = runtime.cancelUpcoming("s1");
    expect(cancelled.countdownPhase).toBe("idle");
    expect(cancelled.cancelable).toBe(false);
    expect(instances.restart).not.toHaveBeenCalled();
  });

  it("rejects runRestartNow when the server is not running", async () => {
    const policy = defaultMaintenancePolicy("s1", "t");
    const { runtime, processes } = makeRuntime(policy);
    processes.isActive.mockReturnValue(false);
    await expect(runtime.runRestartNow("s1")).rejects.toThrow(/not running/i);
  });

  it("does not fail-streak when the operator stops during countdown", async () => {
    vi.useFakeTimers();
    try {
      const policy = {
        ...defaultMaintenancePolicy("s1", "2026-01-01T00:00:00.000Z"),
        restartEnabled: true,
      };
      const { runtime, processes, instances, servers } = makeRuntime(policy);
      await runtime.runRestartNow("s1");

      // Still "active" while stopping — intentional abort must catch this path.
      processes.isActive.mockReturnValue(true);
      processes.getStatus.mockReturnValue({
        serverId: "s1",
        status: "stopping",
        processLive: true,
        pid: 1,
        startedAt: null,
        lastError: null,
      });
      instances.isStopInProgress.mockReturnValue(true);

      await vi.advanceTimersByTimeAsync(1_100);

      expect(runtime.enrichStatus(policy).countdownPhase).toBe("idle");
      expect(servers.addEvent).not.toHaveBeenCalled();
      expect(runtime.isSchedulePaused("s1")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the countdown after a transient Broadcast failure", async () => {
    vi.useFakeTimers();
    try {
      const policy = {
        ...defaultMaintenancePolicy("s1", "2026-01-01T00:00:00.000Z"),
        restartEnabled: true,
      };
      const { runtime, instances, servers } = makeRuntime(policy);
      instances.execRcon.mockRejectedValueOnce(new Error("RCON down"));
      await runtime.runRestartNow("s1");
      await vi.advanceTimersByTimeAsync(50);

      const status = runtime.enrichStatus(policy);
      expect(status.countdownPhase).toBe("last_minute");
      expect(status.cancelable).toBe(true);
      expect(servers.addEvent).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("hard-fails after consecutive RCON Broadcast failures", async () => {
    vi.useFakeTimers();
    try {
      const policy = {
        ...defaultMaintenancePolicy("s1", "2026-01-01T00:00:00.000Z"),
        restartEnabled: true,
      };
      const { runtime, instances, servers } = makeRuntime(policy);
      instances.execRcon.mockRejectedValue(new Error("RCON permanently down"));
      await runtime.runRestartNow("s1");

      for (let i = 0; i < MAINTENANCE_RCON_SOFT_FAIL_LIMIT; i++) {
        await vi.advanceTimersByTimeAsync(1_100);
      }

      expect(runtime.enrichStatus(policy).countdownPhase).toBe("idle");
      expect(servers.addEvent).toHaveBeenCalled();
      expect(String(servers.addEvent.mock.calls[0]?.[3] ?? "")).toMatch(/Maintenance restart failed/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("runs SaveWorld + DestroyWildDinos after a successful restart when wipe is On", async () => {
    vi.useFakeTimers();
    try {
      const policy = {
        ...defaultMaintenancePolicy("s1", "2026-01-01T00:00:00.000Z"),
        restartEnabled: true,
        wipeEnabled: true,
        wipeSaveWorldFirst: true,
      };
      const { runtime, instances, processes } = makeRuntime(policy);
      const outcomes: unknown[] = [];
      runtime.setOutcomeNotify((outcome) => outcomes.push(outcome));
      instances.restart.mockImplementation(async () => {
        processes.getStatus.mockReturnValue({
          serverId: "s1",
          status: "running",
          processLive: true,
          pid: 1,
          startedAt: null,
          lastError: null,
        });
      });

      await runtime.runRestartNow("s1");
      // Wait for restart and verify no wipe before the ten-minute settle period.
      await vi.advanceTimersByTimeAsync(12_000);
      await vi.advanceTimersByTimeAsync(590_000);
      expect(instances.execRcon).not.toHaveBeenCalledWith("s1", "DestroyWildDinos", expect.anything());
      await vi.advanceTimersByTimeAsync(10_000);

      expect(instances.restart).toHaveBeenCalled();
      const cmds = instances.execRcon.mock.calls.map((c: unknown[]) => String(c[1] ?? ""));
      expect(cmds.some((c: string) => c === "SaveWorld")).toBe(true);
      expect(cmds.some((c: string) => c === "DestroyWildDinos")).toBe(true);
      const status = runtime.enrichStatus(policy);
      expect(status.lastRestartOk).toBe(true);
      expect(status.lastWipeOk).toBe(true);
      expect(status.countdownPhase).toBe("idle");
      expect(outcomes).toEqual([{ serverId: "s1", restartOk: true, wipe: "ok", detail: "" }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { mode: "reconnect", saveFirst: true, expected: ["SaveWorld", "DestroyWildDinos"], ok: true },
    { mode: "unavailable", saveFirst: true, expected: [], ok: false },
    { mode: "slow-save", saveFirst: true, expected: ["SaveWorld", "DestroyWildDinos"], ok: true },
    { mode: "save-timeout", saveFirst: true, expected: ["SaveWorld"], ok: false },
    { mode: "wipe-timeout", saveFirst: true, expected: ["SaveWorld", "DestroyWildDinos"], ok: false },
    { mode: "no-save", saveFirst: false, expected: ["DestroyWildDinos"], ok: true },
  ])("post-restart wipe: $mode", async ({ mode, saveFirst, expected, ok }) => {
    vi.useFakeTimers();
    try {
      const policy = {
        ...defaultMaintenancePolicy("s1", "t"),
        restartEnabled: true,
        wipeEnabled: true,
        wipeSaveWorldFirst: saveFirst,
      };
      const { runtime, instances, servers } = makeRuntime(policy);
      let probes = 0;
      const mutationCommands = () =>
        instances.execRcon.mock.calls
          .map((call) => call[1])
          .filter((cmd) => cmd === "SaveWorld" || cmd === "DestroyWildDinos");
      instances.execRcon.mockImplementation(async (_id, command, options) => {
        if (command === "ListPlayers") {
          probes++;
          if (probes > 1 && (mode === "unavailable" || (mode === "reconnect" && probes === 2))) {
            throw new Error("RCON not connected");
          }
        }
        if (command === "SaveWorld" && mode === "slow-save") {
          expect(options?.timeoutMs).toBe(120_000);
          await new Promise((resolve) => setTimeout(resolve, 6_000));
        }
        if (
          (command === "SaveWorld" && mode === "save-timeout") ||
          (command === "DestroyWildDinos" && mode === "wipe-timeout")
        ) {
          await new Promise((resolve) => setTimeout(resolve, options?.timeoutMs));
          throw new Error("Timeout waiting for RCON response");
        }
        return "ok";
      });

      await runtime.runRestartNow("s1");
      await vi.advanceTimersByTimeAsync(12_000);
      expect(probes).toBe(1);
      expect(mutationCommands()).toEqual([]);
      await vi.advanceTimersByTimeAsync(590_000);
      expect(mutationCommands()).toEqual([]);
      await vi.advanceTimersByTimeAsync(10_000);
      if (mode === "slow-save") expect(mutationCommands()).toEqual(["SaveWorld"]);
      await vi.advanceTimersByTimeAsync(240_000);

      expect(mutationCommands()).toEqual(expected);
      expect(probes).toBeGreaterThanOrEqual(2);
      expect(runtime.enrichStatus(policy)).toMatchObject({
        lastRestartOk: true,
        lastWipeOk: ok,
        countdownPhase: "idle",
        schedulePaused: false,
      });
      expect(instances.restart).toHaveBeenCalledTimes(1);
      expect(runtime.isSchedulePaused("s1")).toBe(false);
      const logs = JSON.stringify(servers.addEvent.mock.calls);
      if (mode === "unavailable") expect(logs).toContain("DestroyWildDinos not sent");
      if (mode === "save-timeout") {
        expect(logs).toContain("SaveWorld: execution unconfirmed (response timeout)");
        expect(logs).toContain("DestroyWildDinos not sent");
      }
      if (mode === "wipe-timeout") expect(logs).toContain("DestroyWildDinos: execution unconfirmed (response timeout)");
      if (mode === "reconnect") expect(probes).toBe(3);
      if (expected.includes("DestroyWildDinos")) {
        expect(instances.execRcon).toHaveBeenCalledWith("s1", "DestroyWildDinos", {
          recordEvent: false,
          timeoutMs: 180_000,
        });
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("arms a scheduled restart when player warnings are Off", async () => {
    vi.useFakeTimers();
    try {
      // 30s before local noon so nextLocalRestartAt (second=0) is still today.
      const now = new Date(2026, 5, 1, 11, 59, 30, 0);
      vi.setSystemTime(now);
      const policy = {
        ...defaultMaintenancePolicy("s1", "t"),
        restartEnabled: true,
        restartDaysOfWeek: [now.getDay()],
        restartTimeLocal: "12:00",
        restartWarnings: {
          preset: "none" as const,
          customOffsets: [],
          lastMinuteChat: true,
          template: "Server restart in {time}",
        },
      };
      const { runtime } = makeRuntime(policy);
      await runtime.runScheduledCycle();
      const status = runtime.enrichStatus(policy);
      expect(status.countdownPhase).not.toBe("idle");
      expect(status.cancelable).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("announces only the nearest due offset when the countdown arms late (N-L2)", async () => {
    vi.useFakeTimers();
    try {
      // Armed 4 min before restart: 30m/15m/10m/5m are all past due.
      const now = new Date(2026, 5, 1, 11, 56, 0, 0);
      vi.setSystemTime(now);
      const policy = {
        ...defaultMaintenancePolicy("s1", "t"),
        restartEnabled: true,
        restartDaysOfWeek: [now.getDay()],
        restartTimeLocal: "12:00",
        restartWarnings: {
          preset: "custom" as const,
          customOffsets: ["30m", "15m", "10m", "5m", "2m"],
          lastMinuteChat: false,
          template: "Restart in {time}",
        },
      };
      const { runtime, instances } = makeRuntime(policy);
      await runtime.runScheduledCycle();
      await vi.advanceTimersByTimeAsync(1_000);
      const chats = instances.execRcon.mock.calls.filter(([, cmd]) => cmd.startsWith("ServerChat"));
      expect(chats).toHaveLength(1);
      runtime.cancelUpcoming("s1");
    } finally {
      vi.useRealTimers();
    }
  });

  it("runs an additional daily timer without the primary timer's wipe", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 5, 1, 14, 59, 30));
      const policy = {
        ...defaultMaintenancePolicy("s1", "t"),
        restartEnabled: true,
        primaryRestartEnabled: false,
        wipeEnabled: true,
        additionalRestartTimers: [{ timeLocal: "15:00", enabled: true, wipeEnabled: false }],
        restartWarnings: { preset: "none" as const, customOffsets: [], lastMinuteChat: false, template: "Restart" },
      };
      const { runtime, instances } = makeRuntime(policy);
      await runtime.runScheduledCycle();
      await vi.advanceTimersByTimeAsync(31_000);
      expect(instances.restart).toHaveBeenCalledTimes(1);
      expect(instances.execRcon).not.toHaveBeenCalledWith("s1", "DestroyWildDinos", expect.anything());
      expect(runtime.enrichStatus(policy).countdownPhase).toBe("idle");
    } finally {
      vi.useRealTimers();
    }
  });

  it("runs the daily 04:25 restart exactly once without a wild wipe", async () => {
    vi.useFakeTimers();
    try {
      const now = new Date(2026, 10, 30, 4, 24, 30);
      vi.setSystemTime(now);
      const policy = {
        ...defaultMaintenancePolicy("s1", "t"),
        restartEnabled: true,
        restartDaysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        restartTimeLocal: "04:25",
        wipeEnabled: false,
        restartWarnings: { preset: "none" as const, customOffsets: [], lastMinuteChat: false, template: "Restart" },
      };
      const { runtime, instances } = makeRuntime(policy);
      const outcomes: unknown[] = [];
      runtime.setOutcomeNotify((outcome) => outcomes.push(outcome));
      await runtime.runScheduledCycle();
      await vi.advanceTimersByTimeAsync(31_000);
      await runtime.runScheduledCycle();
      await vi.advanceTimersByTimeAsync(610_000);
      expect(instances.restart).toHaveBeenCalledTimes(1);
      expect(outcomes).toEqual([{ serverId: "s1", restartOk: true, wipe: "off", detail: "" }]);
      expect(instances.execRcon).not.toHaveBeenCalledWith("s1", "DestroyWildDinos", expect.anything());
      expect(runtime.enrichStatus(policy).lastRestartOk).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("notifies the peer runtime when fail-streak pauses schedules", async () => {
    vi.useFakeTimers();
    try {
      const policy = {
        ...defaultMaintenancePolicy("s1", "2026-01-01T00:00:00.000Z"),
        restartEnabled: true,
      };
      const { runtime, instances } = makeRuntime(policy);
      const peer = vi.fn();
      runtime.setPeerPauseNotify(peer);
      instances.restart.mockRejectedValue(new Error("restart boom"));

      for (let i = 0; i < 3; i++) {
        await runtime.runRestartNow("s1");
        await vi.advanceTimersByTimeAsync(12_000);
      }

      expect(runtime.isSchedulePaused("s1")).toBe(true);
      expect(peer).toHaveBeenCalledWith("s1");
    } finally {
      vi.useRealTimers();
    }
  });
});
