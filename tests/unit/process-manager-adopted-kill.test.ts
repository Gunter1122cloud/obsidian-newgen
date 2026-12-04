import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChildProcess } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerProfile } from "@shared/types";
import { LEFT_RUNNING_SCHEMA_VERSION, type LiveProcessIdentity } from "@shared/settings/left-running";

const killTree = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@backend/infra/process/kill-win-process-tree", () => ({ killWinProcessTreeAsync: killTree }));

const { ProcessManager } = await import("@backend/infra/process/process-manager");

const CREATED = "20261204100000.000000+060";

function adoptedChild(pid: number): ChildProcess & { markGone: () => void } {
  const child = new EventEmitter() as ChildProcess & { markGone: () => void };
  let exitCode: number | null = null;
  Object.defineProperty(child, "pid", { get: () => pid });
  Object.defineProperty(child, "exitCode", { get: () => exitCode });
  Object.assign(child, {
    stdout: null,
    stderr: null,
    kill: vi.fn(() => true),
    unref: vi.fn(),
    markGone: vi.fn(() => {
      exitCode = 0;
      child.emit("exit", 0, null);
    }),
  });
  return child;
}

function profileFor(installDir: string): ServerProfile {
  const now = new Date().toISOString();
  return {
    id: "adopted-server",
    name: "Adopted",
    map: "TheIsland_WP",
    installDir,
    enabled: true,
    autoStart: false,
    useAsaApi: false,
    useAsaApiLoader: false,
    sessionName: "Adopted",
    maxPlayers: 70,
    gamePort: 7777,
    queryPort: 27015,
    rconPort: 27020,
    serverPassword: null,
    adminPassword: "admin-pass",
    clusterId: null,
    clusterDir: null,
    extraArgs: [],
    mods: [],
    createdAt: now,
    updatedAt: now,
  };
}

describe("ProcessManager force-stop of a reattached process", () => {
  let root: string | null = null;

  afterEach(async () => {
    killTree.mockClear();
    if (root !== null) await rm(root, { recursive: true, force: true });
    root = null;
  });

  async function reattached(liveAfter: () => LiveProcessIdentity | null) {
    root = await mkdtemp(join(tmpdir(), "yark-adopted-kill-"));
    const binaryDir = join(root, "ShooterGame", "Binaries", "Win64");
    await mkdir(binaryDir, { recursive: true });
    const binary = join(binaryDir, "ArkAscendedServer.exe");
    await writeFile(binary, "");

    let reattachDone = false;
    const child = adoptedChild(48_000);
    const query = async (pid: number): Promise<LiveProcessIdentity | null> =>
      reattachDone
        ? liveAfter()
        : { pid, executablePath: binary, commandLine: `${binary} -port=7777`, osCreationTime: CREATED };
    const manager = new ProcessManager({ createAdoptedChild: () => child, queryOsIdentity: query });
    const profile = profileFor(root);
    await manager.reattach(
      profile,
      {
        schemaVersion: LEFT_RUNNING_SCHEMA_VERSION,
        serverId: profile.id,
        pid: 48_000,
        executablePath: binary,
        installDir: root,
        startedAt: new Date().toISOString(),
        expectedCommandLine: `${binary} -port=7777`,
        launchArgs: [],
        osCreationTime: CREATED,
        osExecutablePath: binary,
        leftAt: new Date().toISOString(),
      },
      { skipReadinessCheck: true, queryOsIdentity: query },
    );
    reattachDone = true;
    return { manager, profile, child, binary };
  }

  it("does not kill a PID that now belongs to a different process", async () => {
    const { manager, profile, child, binary } = await reattached(() => ({
      pid: 48_000,
      executablePath: binary,
      commandLine: "notepad.exe",
      osCreationTime: "20261204120000.000000+060",
    }));
    await manager.kill(profile.id);
    expect(killTree).not.toHaveBeenCalled();
    expect(child.kill).not.toHaveBeenCalled();
    expect(child.markGone).toHaveBeenCalled();
    expect(manager.isActive(profile.id)).toBe(false);
  });

  it("still force-stops the verified server process", async () => {
    const { manager, profile, binary } = await reattached(() => ({
      pid: 48_000,
      executablePath: binary,
      commandLine: `${binary} -port=7777`,
      osCreationTime: CREATED,
    }));
    await manager.kill(profile.id);
    if (process.platform === "win32") expect(killTree).toHaveBeenCalledWith(48_000);
    expect(manager.isActive(profile.id)).toBe(false);
  });
});
