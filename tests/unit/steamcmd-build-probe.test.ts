import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  parseSteamCmdAppInfoPublicBuild,
  SteamCmdBuildProbe,
  STEAMCMD_APP_INFO_ARGS,
} from "@backend/domains/updates/steamcmd-build-probe";

const APP_INFO_OUTPUT = `
Connecting anonymously to Steam Public...OK
AppID : 2430930, change number : 42267984/0, last change : Wed Dec 16 01:24:49 2026
"2430930"
{
\t"common"
\t{
\t\t"name"\t\t"ARK: Survival Ascended Dedicated Server"
\t}
\t"depots"
\t{
\t\t"2430931"
\t\t{
\t\t\t"manifests"
\t\t\t{
\t\t\t\t"public"
\t\t\t\t{
\t\t\t\t\t"gid"\t\t"111"
\t\t\t\t}
\t\t\t}
\t\t}
\t\t"branches"
\t\t{
\t\t\t"public"
\t\t\t{
\t\t\t\t"buildid"\t\t"27425485"
\t\t\t\t"timeupdated"\t\t"1797380689"
\t\t\t}
\t\t\t"public_test_realm"
\t\t\t{
\t\t\t\t"buildid"\t\t"26164521"
\t\t\t}
\t\t}
\t}
}
Unloading Steam API...OK
`;

describe("parseSteamCmdAppInfoPublicBuild", () => {
  it("reads the public branch buildid, not a manifest or test branch", () => {
    expect(parseSteamCmdAppInfoPublicBuild(APP_INFO_OUTPUT)).toBe("build 27425485");
  });

  it("returns null without a branches block", () => {
    expect(parseSteamCmdAppInfoPublicBuild("Connecting anonymously...FAILED")).toBeNull();
    expect(parseSteamCmdAppInfoPublicBuild("")).toBeNull();
  });
});

class FakeChild extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  kill = vi.fn(() => {
    this.emit("close", null);
    return true;
  });
}

describe("SteamCmdBuildProbe", () => {
  let dir: string;
  let sourceExe: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "newgen-build-probe-"));
    sourceExe = join(dir, "steamcmd", "steamcmd.exe");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function makeSource(): void {
    mkdirSync(join(dir, "steamcmd"), { recursive: true });
    writeFileSync(sourceExe, "exe");
  }

  it("copies steamcmd into its own home and parses the public build", async () => {
    makeSource();
    const probeHome = join(dir, "probe");
    const spawnFn = vi.fn((_cmd: string, _args: readonly string[]) => {
      const child = new FakeChild();
      setImmediate(() => {
        child.stdout.emit("data", APP_INFO_OUTPUT);
        child.emit("close", 0);
      });
      return child as never;
    });
    const probe = new SteamCmdBuildProbe({ probeHome, findSteamCmdExecutable: () => sourceExe, spawnFn });

    await expect(probe.readPublicBuild()).resolves.toBe("build 27425485");
    expect(existsSync(join(probeHome, "steamcmd.exe"))).toBe(true);
    expect(spawnFn).toHaveBeenCalledTimes(1);
    expect(spawnFn.mock.calls[0]?.[0]).toBe(join(probeHome, "steamcmd.exe"));
    expect(spawnFn.mock.calls[0]?.[1]).toEqual(STEAMCMD_APP_INFO_ARGS);
  });

  it("shares one run between concurrent callers", async () => {
    makeSource();
    const spawnFn = vi.fn(() => {
      const child = new FakeChild();
      setImmediate(() => {
        child.stdout.emit("data", APP_INFO_OUTPUT);
        child.emit("close", 0);
      });
      return child as never;
    });
    const probe = new SteamCmdBuildProbe({
      probeHome: join(dir, "probe"),
      findSteamCmdExecutable: () => sourceExe,
      spawnFn,
    });
    const [a, b] = await Promise.all([probe.readPublicBuild(), probe.readPublicBuild()]);
    expect(a).toBe("build 27425485");
    expect(b).toBe("build 27425485");
    expect(spawnFn).toHaveBeenCalledTimes(1);
  });

  it("returns null without spawning when SteamCMD is not configured", async () => {
    const spawnFn = vi.fn();
    const probe = new SteamCmdBuildProbe({
      probeHome: join(dir, "probe"),
      findSteamCmdExecutable: () => null,
      spawnFn,
    });
    await expect(probe.readPublicBuild()).resolves.toBeNull();
    expect(spawnFn).not.toHaveBeenCalled();
  });

  it("kills a hung SteamCMD and resolves null on timeout", async () => {
    makeSource();
    const child = new FakeChild();
    const probe = new SteamCmdBuildProbe({
      probeHome: join(dir, "probe"),
      findSteamCmdExecutable: () => sourceExe,
      spawnFn: () => child as never,
      timeoutMs: 20,
    });
    await expect(probe.readPublicBuild()).resolves.toBeNull();
    expect(child.kill).toHaveBeenCalled();
  });

  it("resolves null when spawning fails", async () => {
    makeSource();
    const probe = new SteamCmdBuildProbe({
      probeHome: join(dir, "probe"),
      findSteamCmdExecutable: () => sourceExe,
      spawnFn: () => {
        const child = new FakeChild();
        setImmediate(() => child.emit("error", new Error("ENOENT")));
        return child as never;
      },
    });
    await expect(probe.readPublicBuild()).resolves.toBeNull();
  });
});
