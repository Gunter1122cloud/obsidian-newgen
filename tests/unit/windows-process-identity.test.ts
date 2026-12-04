import { describe, expect, it, vi } from "vitest";
import { classifyLeaveCandidate, type LeftRunningProcessIdentity } from "@shared/settings/left-running";
import { pidAlive } from "@backend/infra/process/adopted-child";
import { queryWindowsProcessIdentity } from "@backend/infra/process/windows-process-identity";

const row = JSON.stringify({
  ProcessId: 4242,
  ParentProcessId: 10,
  ExecutablePath: "C:\\Szerverek\\Árva\\ArkAscendedServer.exe",
  CommandLine: "ArkAscendedServer.exe TheIsland_WP",
  CreationDate: "20261204100000.000000+060",
});

const record = {
  pid: 4242,
  osCreationTime: "20261204100000.000000+060",
  executablePath: "C:\\Szerverek\\Árva\\ArkAscendedServer.exe",
  osExecutablePath: "C:\\Szerverek\\Árva\\ArkAscendedServer.exe",
} as LeftRunningProcessIdentity;

describe("queryWindowsProcessIdentity", () => {
  it("returns null only when Windows reports no such process", async () => {
    const runner = vi.fn().mockResolvedValue("\r\n");
    await expect(queryWindowsProcessIdentity(4242, runner, "win32")).resolves.toBeNull();
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it("retries a failed query with longer timeouts and then succeeds", async () => {
    const runner = vi.fn().mockRejectedValueOnce(new Error("timed out")).mockResolvedValueOnce(row);
    const live = await queryWindowsProcessIdentity(4242, runner, "win32");
    expect(live?.executablePath).toBe("C:\\Szerverek\\Árva\\ArkAscendedServer.exe");
    expect(runner.mock.calls.map((call) => call[1])).toEqual([5_000, 10_000]);
    expect(classifyLeaveCandidate(record, live)).toBe("match");
  });

  it("reports an unreadable process as inaccessible, never as missing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const runner = vi.fn().mockRejectedValue(new Error("WMI busy"));
    const live = await queryWindowsProcessIdentity(4242, runner, "win32");
    expect(runner).toHaveBeenCalledTimes(3);
    expect(live).toEqual({ pid: 4242, executablePath: null, commandLine: null, osCreationTime: null });
    expect(classifyLeaveCandidate(record, live)).toBe("inaccessible");
    warn.mockRestore();
  });

  it("forces UTF-8 output and embeds only the numeric pid", async () => {
    const runner = vi.fn().mockResolvedValue("");
    await queryWindowsProcessIdentity(4242, runner, "win32");
    const script = runner.mock.calls[0]?.[0] as string;
    expect(script).toContain("[Console]::OutputEncoding = [System.Text.Encoding]::UTF8");
    expect(script).toContain("$ProcessId = 4242");
  });
});

describe("pidAlive", () => {
  it("treats EPERM as alive and ESRCH as gone", () => {
    const fail = (code: string) => () => {
      throw Object.assign(new Error(code), { code });
    };
    expect(pidAlive(1, () => undefined)).toBe(true);
    expect(pidAlive(1, fail("EPERM"))).toBe(true);
    expect(pidAlive(1, fail("ESRCH"))).toBe(false);
  });
});
