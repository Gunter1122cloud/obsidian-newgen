import { EventEmitter } from "node:events";
import { appendFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { ChildProcess } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProcessManager } from "@backend/infra/process/process-manager";
import { AsaSavedLogsTailer } from "@backend/infra/process/asa-log-tail";
import type { ServerProfile } from "@shared/types";

function fakeChild(): ChildProcess {
  const child = new EventEmitter() as ChildProcess;
  let exitCode: number | null = null;
  let signalCode: NodeJS.Signals | null = null;
  child.on("exit", (code, signal) => {
    exitCode = code;
    signalCode = signal;
  });
  Object.assign(child, {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn(() => true),
  });
  Object.defineProperty(child, "exitCode", {
    configurable: true,
    get: () => exitCode,
    set: (value: number | null) => {
      exitCode = value;
    },
  });
  Object.defineProperty(child, "signalCode", {
    configurable: true,
    get: () => signalCode,
    set: (value: NodeJS.Signals | null) => {
      signalCode = value;
    },
  });
  Object.assign(child, {
    resetExitObservation: () => {
      exitCode = null;
      signalCode = null;
    },
  });
  return child;
}

function makeProfile(installDir: string): ServerProfile {
  const now = new Date().toISOString();
  return {
    id: "lifecycle-server",
    name: "Lifecycle Server",
    map: "TheIsland_WP",
    installDir,
    enabled: true,
    autoStart: false,
    useAsaApi: false,
    useAsaApiLoader: false,
    sessionName: "Lifecycle Session",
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

async function waitForRuntimeLine(manager: ProcessManager, serverId: string, expected: string): Promise<void> {
  const deadline = Date.now() + 1_000;
  while (!manager.getRuntimeLogSnapshot(serverId).join("\n").includes(expected)) {
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for Runtime line: ${expected}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("ProcessManager lifecycle ownership", () => {
  let cleanupRoot: string | null = null;

  afterEach(async () => {
    vi.restoreAllMocks();
    if (cleanupRoot !== null) {
      await rm(cleanupRoot, { recursive: true, force: true });
      cleanupRoot = null;
    }
  });

  it("stops capture and ignores late events when a killed server restarts quickly", async () => {
    cleanupRoot = await mkdtemp(join(tmpdir(), "yark-process-lifecycle-"));
    const binaryDir = join(cleanupRoot, "ShooterGame", "Binaries", "Win64");
    await mkdir(binaryDir, { recursive: true });
    await writeFile(join(binaryDir, "ArkAscendedServer.exe"), "");

    const first = fakeChild();
    const second = fakeChild();
    const children = [first, second];
    const stopTailer = vi.spyOn(AsaSavedLogsTailer.prototype, "stop");
    const manager = new ProcessManager({
      spawnProcess: () => children.shift()!,
    });
    const profile = makeProfile(cleanupRoot);

    manager.start(profile, { skipReadinessCheck: true });
    first.emit("spawn");
    expect(manager.getStatus(profile.id).status).toBe("running");

    const stopsBeforeKill = stopTailer.mock.calls.length;
    await manager.kill(profile.id);
    expect(stopTailer).toHaveBeenCalledTimes(stopsBeforeKill + 1);

    manager.start(profile, { skipReadinessCheck: true });
    second.emit("spawn");
    expect(manager.getStatus(profile.id).status).toBe("running");

    first.stdout?.emit("data", "late output from old process\n");
    first.emit("exit", 0);

    expect(manager.getStatus(profile.id).status).toBe("running");
    expect(manager.getRuntimeLogSnapshot(profile.id)).not.toEqual(
      expect.arrayContaining([expect.stringContaining("late output from old process")]),
    );

    await manager.kill(profile.id);
  });

  it("requires a fresh full startup advertisement for protected launches", async () => {
    cleanupRoot = await mkdtemp(join(tmpdir(), "yark-protected-log-"));
    const binaryDir = join(cleanupRoot, "ShooterGame", "Binaries", "Win64");
    const logsDir = join(cleanupRoot, "ShooterGame", "Saved", "Logs");
    await mkdir(binaryDir, { recursive: true });
    await mkdir(logsDir, { recursive: true });
    await writeFile(join(binaryDir, "ArkAscendedServer.exe"), "");
    const logPath = join(logsDir, "ShooterGame.log");
    const message = "Server has completed startup and is now advertising for join.";
    await writeFile(logPath, `${message}\n`);
    const child = fakeChild();
    const manager = new ProcessManager({ spawnProcess: () => child, readyPollMs: 10 });
    const profile = makeProfile(cleanupRoot);
    manager.start(profile, { requireStartupAdvertisement: true });
    child.emit("spawn");
    try {
      await appendFile(logPath, "RCON listening\n");
      await vi.waitFor(
        () => {
          expect(manager.getRuntimeLogSnapshot(profile.id).join("\n")).toContain("RCON listening");
        },
        { timeout: 3000 },
      );
      expect(manager.getStatus(profile.id).status).toBe("starting");
      await appendFile(logPath, `${message}\n`);
      await vi.waitFor(() => expect(manager.getStatus(profile.id).status).toBe("running"), { timeout: 3000 });
    } finally {
      await manager.kill(profile.id);
    }
  });

  it("tails ShooterGame.log with native console and keeps Runtime until the next start", async () => {
    cleanupRoot = await mkdtemp(join(tmpdir(), "yark-process-lifecycle-"));
    const binaryDir = join(cleanupRoot, "ShooterGame", "Binaries", "Win64");
    await mkdir(binaryDir, { recursive: true });
    await writeFile(join(binaryDir, "ArkAscendedServer.exe"), "");
    const logsDir = join(cleanupRoot, "ShooterGame", "Saved", "Logs");
    await mkdir(logsDir, { recursive: true });
    const logPath = join(logsDir, "ShooterGame.log");
    await writeFile(logPath, "ARK Version: 92.37\n");

    const first = fakeChild();
    const second = fakeChild();
    const children = [first, second];
    const startTailer = vi.spyOn(AsaSavedLogsTailer.prototype, "start");
    const manager = new ProcessManager({
      spawnProcess: () => children.shift()!,
    });
    const profile = makeProfile(cleanupRoot);

    manager.start(profile, { openNativeConsole: true });
    expect(startTailer).toHaveBeenCalled();
    await appendFile(
      logPath,
      [
        "ASAMods: Error: Not all mods were installed. Check the log for CFCore errors.",
        "If you have any Custom Cosmetics in the mod list please remove them.",
        "Attempting to install pc-only mods on a cross-platform server will also fail to install.",
        "Mods not installed: 1039450",
        "",
      ].join("\n"),
    );
    first.emit("spawn");
    first.emit("exit", 0);

    expect(manager.getStatus(profile.id).status).toBe("error");
    expect(manager.getStatus(profile.id).processLive).toBe(false);
    expect(manager.getStatus(profile.id).lastError).toContain("1039450");
    expect(manager.getRuntimeLogSnapshot(profile.id).join("\n")).toContain("Not all mods were installed");

    manager.start(profile, { openNativeConsole: true });
    expect(manager.getRuntimeLogSnapshot(profile.id).join("\n")).not.toContain("Not all mods were installed");
    second.emit("spawn");
    await manager.kill(profile.id);
  });

  it("captures log bytes written between process creation and tailer start", async () => {
    cleanupRoot = await mkdtemp(join(tmpdir(), "yark-process-spawn-log-"));
    const binaryDir = join(cleanupRoot, "ShooterGame", "Binaries", "Win64");
    await mkdir(binaryDir, { recursive: true });
    await writeFile(join(binaryDir, "ArkAscendedServer.exe"), "");
    const logsDir = join(cleanupRoot, "ShooterGame", "Saved", "Logs");
    await mkdir(logsDir, { recursive: true });
    const logPath = join(logsDir, "ShooterGame.log");
    await writeFile(logPath, "previous-run\n");

    const child = fakeChild();
    const manager = new ProcessManager({
      spawnProcess: () => {
        appendFileSync(logPath, "written-during-spawn\n", "utf8");
        return child;
      },
    });
    const profile = makeProfile(cleanupRoot);

    manager.start(profile, { skipReadinessCheck: true });
    child.emit("spawn");
    await waitForRuntimeLine(manager, profile.id, "written-during-spawn");

    const runtime = manager.getRuntimeLogSnapshot(profile.id).join("\n");
    expect(runtime).toContain("written-during-spawn");
    expect(runtime).not.toContain("previous-run");

    await manager.kill(profile.id);
  });

  it("does not diagnose a previous run's ShooterGame.log when this start writes nothing", async () => {
    cleanupRoot = await mkdtemp(join(tmpdir(), "yark-process-stale-log-"));
    const binaryDir = join(cleanupRoot, "ShooterGame", "Binaries", "Win64");
    await mkdir(binaryDir, { recursive: true });
    await writeFile(join(binaryDir, "ArkAscendedServer.exe"), "");
    const logsDir = join(cleanupRoot, "ShooterGame", "Saved", "Logs");
    await mkdir(logsDir, { recursive: true });
    await writeFile(
      join(logsDir, "ShooterGame.log"),
      [
        "ASAMods: Error: Not all mods were installed. Check the log for CFCore errors.",
        "Mods not installed: 1039450",
        "",
      ].join("\n"),
    );

    const child = fakeChild();
    const unexpected = vi.fn();
    const manager = new ProcessManager({
      spawnProcess: () => child,
    });
    manager.on("unexpected-exit", unexpected);
    const profile = makeProfile(cleanupRoot);

    manager.start(profile, { openNativeConsole: true });
    child.emit("spawn");
    child.emit("exit", 0);

    expect(manager.getStatus(profile.id).status).toBe("error");
    expect(manager.getStatus(profile.id).lastError).toMatch(/exited during startup/i);
    expect(manager.getStatus(profile.id).lastError).not.toContain("1039450");
    expect(unexpected).toHaveBeenCalledWith(
      expect.objectContaining({
        serverId: profile.id,
        phase: "starting",
        diagnosis: null,
      }),
    );
  });

  it("does not emit unexpected-exit when spawn fails without a process exit", async () => {
    cleanupRoot = await mkdtemp(join(tmpdir(), "yark-process-spawn-error-"));
    const binaryDir = join(cleanupRoot, "ShooterGame", "Binaries", "Win64");
    await mkdir(binaryDir, { recursive: true });
    await writeFile(join(binaryDir, "ArkAscendedServer.exe"), "");

    const child = fakeChild();
    const unexpected = vi.fn();
    const manager = new ProcessManager({
      spawnProcess: () => child,
    });
    manager.on("unexpected-exit", unexpected);
    const profile = makeProfile(cleanupRoot);

    manager.start(profile);
    child.emit("error", new Error("spawn ENOENT"));

    expect(manager.getStatus(profile.id).status).toBe("error");
    expect(unexpected).not.toHaveBeenCalled();

    child.emit("exit", 1);
    expect(unexpected).not.toHaveBeenCalled();
    expect(manager.getStatus(profile.id).status).toBe("error");
    expect(manager.getStatus(profile.id).lastError).toContain("spawn ENOENT");
  });

  it("treats operator-closed exit while running as stopped with Closed by user notice", async () => {
    cleanupRoot = await mkdtemp(join(tmpdir(), "yark-process-operator-closed-"));
    const binaryDir = join(cleanupRoot, "ShooterGame", "Binaries", "Win64");
    await mkdir(binaryDir, { recursive: true });
    await writeFile(join(binaryDir, "ArkAscendedServer.exe"), "");

    const child = fakeChild();
    const unexpected = vi.fn();
    const operatorClosed = vi.fn();
    const manager = new ProcessManager({
      spawnProcess: () => child,
    });
    manager.on("unexpected-exit", unexpected);
    manager.on("operator-closed", operatorClosed);
    const profile = makeProfile(cleanupRoot);

    manager.start(profile, { skipReadinessCheck: true });
    child.emit("spawn");
    expect(manager.getStatus(profile.id).status).toBe("running");

    // Node may surface STATUS_CONTROL_C_EXIT as a signed Int32.
    child.emit("exit", 0xc000013a | 0);

    expect(unexpected).not.toHaveBeenCalled();
    expect(operatorClosed).toHaveBeenCalledWith(
      expect.objectContaining({
        serverId: profile.id,
        phase: "running",
      }),
    );
    expect(manager.getStatus(profile.id)).toMatchObject({
      status: "stopped",
      processLive: false,
      lastError: "Closed by user",
    });
    expect(manager.getRuntimeLogSnapshot(profile.id).join("\n")).toContain("Closed by user");
  });

  it("treats operator-closed exit while starting as stopped with Closed by user notice", async () => {
    cleanupRoot = await mkdtemp(join(tmpdir(), "yark-process-operator-closed-start-"));
    const binaryDir = join(cleanupRoot, "ShooterGame", "Binaries", "Win64");
    await mkdir(binaryDir, { recursive: true });
    await writeFile(join(binaryDir, "ArkAscendedServer.exe"), "");

    const child = fakeChild();
    const unexpected = vi.fn();
    const operatorClosed = vi.fn();
    const manager = new ProcessManager({
      spawnProcess: () => child,
    });
    manager.on("unexpected-exit", unexpected);
    manager.on("operator-closed", operatorClosed);
    const profile = makeProfile(cleanupRoot);

    manager.start(profile);
    expect(manager.getStatus(profile.id).status).toBe("starting");
    child.emit("exit", 0x40010004);

    expect(unexpected).not.toHaveBeenCalled();
    expect(operatorClosed).toHaveBeenCalledWith(
      expect.objectContaining({
        serverId: profile.id,
        phase: "starting",
        exitCode: 0x40010004,
      }),
    );
    expect(manager.getStatus(profile.id)).toMatchObject({
      status: "stopped",
      processLive: false,
      lastError: "Closed by user",
    });
    expect(manager.getRuntimeLogSnapshot(profile.id).join("\n")).toContain("Closed by user");
  });

  it("reports asaApiLoading until ShooterGame.log produces new lines", async () => {
    cleanupRoot = await mkdtemp(join(tmpdir(), "yark-process-asaapi-"));
    const binaryDir = join(cleanupRoot, "ShooterGame", "Binaries", "Win64");
    await mkdir(binaryDir, { recursive: true });
    await writeFile(join(binaryDir, "ArkAscendedServer.exe"), "");
    await writeFile(join(binaryDir, "Version.dll"), "v");
    const logsDir = join(cleanupRoot, "ShooterGame", "Saved", "Logs");
    await mkdir(logsDir, { recursive: true });
    const logPath = join(logsDir, "ShooterGame.log");
    await writeFile(logPath, "pre-start line\n");

    const child = fakeChild();
    const manager = new ProcessManager({
      spawnProcess: () => child,
      hasMainWindow: async () => false,
    });
    const profile = { ...makeProfile(cleanupRoot), useAsaApi: true };

    manager.start(profile);
    expect(manager.getStatus(profile.id).asaApiLoading).toBe(true);
    expect(manager.getRuntimeLogSnapshot(profile.id).join("\n")).toContain("Loading Ark Server API");

    child.emit("spawn");
    expect(manager.getStatus(profile.id).asaApiLoading).toBe(true);

    await appendFile(logPath, "post-start line from ASA\n");
    await vi.waitFor(() => {
      expect(manager.getStatus(profile.id).asaApiLoading).toBe(false);
    });
    expect(manager.getRuntimeLogSnapshot(profile.id).join("\n")).toContain("Ark Server API finished loading");

    await manager.kill(profile.id);
  });

  it("clears asaApiLoading when the process main window appears", async () => {
    cleanupRoot = await mkdtemp(join(tmpdir(), "yark-process-asaapi-win-"));
    const binaryDir = join(cleanupRoot, "ShooterGame", "Binaries", "Win64");
    await mkdir(binaryDir, { recursive: true });
    await writeFile(join(binaryDir, "ArkAscendedServer.exe"), "");
    await writeFile(join(binaryDir, "Version.dll"), "v");

    const child = fakeChild();
    Object.assign(child, { pid: 4242 });
    let windowUp = false;
    const manager = new ProcessManager({
      spawnProcess: () => child,
      hasMainWindow: async () => windowUp,
      asaApiWindowPollMs: 50,
    });
    const profile = { ...makeProfile(cleanupRoot), useAsaApi: true };

    manager.start(profile);
    child.emit("spawn");
    expect(manager.getStatus(profile.id).asaApiLoading).toBe(true);
    expect(manager.getStatus(profile.id).status).toBe("starting");

    windowUp = true;
    await vi.waitFor(() => {
      expect(manager.getStatus(profile.id).asaApiLoading).toBe(false);
    });
    expect(manager.getRuntimeLogSnapshot(profile.id).join("\n")).toContain("server console is up");

    await manager.kill(profile.id);
  });

  it("promotes starting to running immediately when Stop waits on readiness", async () => {
    cleanupRoot = await mkdtemp(join(tmpdir(), "yark-process-stop-starting-"));
    const binaryDir = join(cleanupRoot, "ShooterGame", "Binaries", "Win64");
    await mkdir(binaryDir, { recursive: true });
    await writeFile(join(binaryDir, "ArkAscendedServer.exe"), "");

    const child = fakeChild();
    const manager = new ProcessManager({
      spawnProcess: () => child,
      readyTimeoutMs: 60_000,
    });
    const profile = makeProfile(cleanupRoot);

    manager.start(profile);
    child.emit("spawn");
    expect(manager.getStatus(profile.id).status).toBe("starting");

    await manager.waitWhileStarting(profile.id);
    expect(manager.getStatus(profile.id).status).toBe("running");
    expect(manager.getRuntimeLogSnapshot(profile.id).join("\n")).toContain(
      "Stop requested while starting; skipping remaining readiness wait",
    );

    await manager.kill(profile.id);
  });

  it("refreshes live RCON port for readiness after syncRuntimeAuth while starting", async () => {
    cleanupRoot = await mkdtemp(join(tmpdir(), "yark-process-sync-auth-"));
    const binaryDir = join(cleanupRoot, "ShooterGame", "Binaries", "Win64");
    await mkdir(binaryDir, { recursive: true });
    await writeFile(join(binaryDir, "ArkAscendedServer.exe"), "");

    const child = fakeChild();
    const manager = new ProcessManager({
      spawnProcess: () => child,
    });
    const profile = makeProfile(cleanupRoot);

    manager.start(profile);
    child.emit("spawn");
    expect(manager.getRuntimePorts(profile.id)?.rconPort).toBe(27020);

    manager.syncRuntimeAuth({ ...profile, rconPort: 27030, adminPassword: "new-admin" });
    expect(manager.getRuntimePorts(profile.id)?.rconPort).toBe(27030);
    expect(manager.applyRuntimePorts(profile).rconPort).toBe(27030);
    expect(manager.applyRuntimePorts(profile).adminPassword).toBe("new-admin");
    expect(manager.getRuntimeLogSnapshot(profile.id).join("\n")).toContain(
      "RCON readiness port updated to 27030 (was 27020)",
    );

    await manager.waitWhileStarting(profile.id);
    manager.syncRuntimeAuth({ ...profile, rconPort: 27040, adminPassword: "ignored" });
    expect(manager.getRuntimePorts(profile.id)?.rconPort).toBe(27030);
    expect(manager.applyRuntimePorts(profile).adminPassword).toBe("new-admin");

    await manager.kill(profile.id);
  });
});
