import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { classifySteamCmdFailure } from "@backend/domains/updates/steamcmd-retry";

const spawnResults: Array<{ code: number; stdout: string }> = [];

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    spawn: vi.fn(() => {
      const next = spawnResults.shift() ?? { code: 0, stdout: "" };
      const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter };
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      setTimeout(() => {
        child.stdout.emit("data", next.stdout);
        child.emit("exit", next.code);
      }, 0);
      return child;
    }),
  };
});

const { SteamCmdRunner } = await import("@backend/domains/updates/steamcmd-run");

function runner(): { run: () => Promise<{ code: number }>; console: string[] } {
  const console: string[] = [];
  const instance = new SteamCmdRunner(
    {
      resolveSteamCmdExecutable: async () => "steamcmd.exe",
      appendSteamCmdConsole: (line) => console.push(line),
      assertNotCancelled: () => undefined,
      beginFileSync: () => undefined,
      endFileSync: () => undefined,
      setProgress: () => undefined,
      isCancelRequested: () => false,
      isPauseRequested: () => false,
      setActiveSyncChild: () => undefined,
      beginSteamCmdProcess: () => undefined,
      endSteamCmdProcess: () => undefined,
      startDiskProgressMonitor: () => undefined,
      stopDiskProgressMonitor: () => undefined,
      captureSteamCmdOutput: () => undefined,
    },
    () => 1,
  );
  const invoke = (
    instance as unknown as {
      invokeSteamCmdAppUpdate: (
        exe: string,
        home: string,
        dir: string,
        op: "update",
        serverId: string,
      ) => Promise<{ code: number }>;
    }
  ).invokeSteamCmdAppUpdate.bind(instance);
  return { run: () => invoke("steamcmd.exe", "C:/steamcmd", "C:/install", "update", "s1"), console };
}

describe("classifySteamCmdFailure", () => {
  it("retries interrupted downloads and SteamCMD hiccups", () => {
    expect(classifySteamCmdFailure(8, "Error! App '2430930' state is 0x602 after update job.").retryable).toBe(true);
    expect(classifySteamCmdFailure(8, "Error! App '2430930' state is 0x6 after update job.").retryable).toBe(true);
    expect(classifySteamCmdFailure(8, "ERROR! Failed to install app '2430930' (Missing configuration)").retryable).toBe(
      true,
    );
    expect(classifySteamCmdFailure(3221225477, "").reason).toContain("0xC0000005");
    expect(classifySteamCmdFailure(7, "").retryable).toBe(true);
  });

  it("does not retry disk space or write failures", () => {
    expect(classifySteamCmdFailure(8, "Error! App '2430930' state is 0x202 after update job.")).toEqual({
      retryable: false,
      reason: "Not enough disk space (SteamCMD state 0x202)",
    });
    expect(classifySteamCmdFailure(8, "ERROR! Failed to install app '2430930' (Disk write failure)").retryable).toBe(
      false,
    );
    expect(classifySteamCmdFailure(1, "something else").retryable).toBe(false);
  });
});

describe("SteamCmdRunner retries", () => {
  it("retries a transient failure and returns the successful run", async () => {
    spawnResults.push({ code: 8, stdout: "state is 0x602 after update job" }, { code: 0, stdout: "Success!" });
    const { run, console } = runner();

    const result = await run();

    expect(result.code).toBe(0);
    expect(console.some((line) => line.includes("Retry 1/2"))).toBe(true);
    expect(console.some((line) => line.includes("succeeded on retry 1"))).toBe(true);
  });

  it("gives up after two retries", async () => {
    spawnResults.push(
      { code: 8, stdout: "Missing configuration" },
      { code: 8, stdout: "Missing configuration" },
      { code: 8, stdout: "Missing configuration" },
    );
    const { run, console } = runner();

    const result = await run();

    expect(result.code).toBe(8);
    expect(console.some((line) => line.includes("Gave up after 2 retries"))).toBe(true);
  });

  it("fails at once on disk space", async () => {
    spawnResults.push({ code: 8, stdout: "state is 0x202 after update job" }, { code: 0, stdout: "never reached" });
    const { run, console } = runner();

    const result = await run();

    expect(result.code).toBe(8);
    expect(console.some((line) => line.includes("Not retried"))).toBe(true);
    spawnResults.length = 0;
  });
});
