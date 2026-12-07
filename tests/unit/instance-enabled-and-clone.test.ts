import { beforeEach, describe, expect, it, vi } from "vitest";
import { InstanceService } from "@backend/domains/instances/instance-service";
import { InstanceLockManager } from "@backend/orchestration/instance-lock-manager";
import type { BackupService } from "@backend/domains/backups/backup-service";
import type { ProcessManager } from "@backend/infra/process/process-manager";
import type { ServerRepository } from "@backend/infra/db/server-repository";
import type { ServerProfile, ServerProfileInput } from "@shared/types";
import { inspectServerInstallation } from "@backend/domains/instances/server-installation";
import { syncProfileSettingsToIni, applyProfileOwnedIni } from "@backend/domains/instances/sync-profile-ini";
import { seedCloneIniFiles } from "@backend/domains/instances/clone-ini-seed";
import {
  assertEnoughFreeSpaceForCopy,
  copyInstallTreeWithProgress,
  estimateDirectoryBytes,
} from "@backend/domains/instances/clone-install-copy";

vi.mock("@backend/domains/instances/server-installation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/domains/instances/server-installation")>();
  const inspectServerInstallation = vi.fn();
  return {
    ...actual,
    inspectServerInstallation,
    inspectServerInstallationAsync: vi.fn(
      async (
        serverId: string,
        installDir: string,
        options?: Parameters<typeof actual.inspectServerInstallationAsync>[2],
      ) => inspectServerInstallation(serverId, installDir, options),
    ),
  };
});

vi.mock("@backend/domains/instances/sync-profile-ini", () => {
  const syncProfileSettingsToIni = vi.fn(async (_profile?: unknown) => undefined);
  return {
    syncProfileSettingsToIni,
    applyProfileOwnedIni: vi.fn(
      async (profile: { id: string }, syncVia?: (serverId: string, profile?: unknown) => Promise<void>) => {
        if (syncVia !== undefined) {
          await syncVia(profile.id, profile);
          return;
        }
        await syncProfileSettingsToIni(profile);
      },
    ),
  };
});

vi.mock("@backend/domains/instances/clone-ini-seed", () => ({
  seedCloneIniFiles: vi.fn(async () => undefined),
}));

vi.mock("@backend/domains/instances/clone-install-copy", () => ({
  estimateDirectoryBytes: vi.fn(async () => 1024),
  assertEnoughFreeSpaceForCopy: vi.fn(async () => undefined),
  copyInstallTreeWithProgress: vi.fn(async () => 1),
}));

vi.mock("@backend/infra/process/host-port-probe", () => ({
  assertHostPortsAvailable: vi.fn(async () => undefined),
}));

function profile(overrides: Partial<ServerProfile> = {}): ServerProfile {
  return {
    id: "srv-1",
    name: "Island",
    map: "TheIsland_WP",
    installDir: "C:\\ARK\\Island",
    enabled: true,
    autoStart: false,
    useAsaApi: false,
    useAsaApiLoader: false,
    sessionName: "Island Session",
    maxPlayers: 70,
    gamePort: 7777,
    queryPort: 27015,
    rconPort: 27020,
    serverPassword: null,
    adminPassword: "admin",
    clusterId: null,
    clusterDir: null,
    extraArgs: [],
    mods: [],
    disabledMods: [],
    modMetadataCache: {},
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...overrides,
  };
}

function harness(initialProfiles: ServerProfile[]) {
  let profiles = initialProfiles;
  const repo = {
    get: vi.fn((id: string) => profiles.find((item) => item.id === id) ?? null),
    list: vi.fn(() => profiles),
    setEnabled: vi.fn((id: string, enabled: boolean) => {
      const current = profiles.find((item) => item.id === id);
      if (current === undefined) return null;
      const updated = { ...current, enabled };
      profiles = profiles.map((item) => (item.id === id ? updated : item));
      return updated;
    }),
    create: vi.fn((input: ServerProfileInput, enabled = true) => {
      const created = profile({
        ...input,
        id: `srv-${profiles.length + 1}`,
        enabled,
      });
      profiles = [...profiles, created];
      return created;
    }),
    addEvent: vi.fn(),
    delete: vi.fn((id: string) => {
      profiles = profiles.filter((item) => item.id !== id);
    }),
  } as unknown as ServerRepository;
  const processes = {
    on: vi.fn(),
    isActive: vi.fn(() => false),
    start: vi.fn(),
  } as unknown as ProcessManager;
  const backups = {
    hasServerWork: vi.fn(() => false),
  } as unknown as BackupService;
  const locks = new InstanceLockManager();
  const service = new InstanceService(repo, processes, backups, locks);
  vi.spyOn(
    service as unknown as { ensureDefaultIniFiles(path: string): Promise<void> },
    "ensureDefaultIniFiles",
  ).mockResolvedValue(undefined);
  return { service, repo, processes, backups, locks };
}

beforeEach(() => {
  vi.mocked(inspectServerInstallation).mockReturnValue({
    serverId: "srv",
    installed: true,
    health: "ready",
    reasonCodes: ["ready"],
    guidance: "Installation looks ready to start.",
    build: null,
    steamBuild: null,
    arkVersion: null,
    version: null,
    binaryPath: "C:\\ARK\\ArkAscendedServer.exe",
    checkedAt: new Date().toISOString(),
  } as ReturnType<typeof inspectServerInstallation>);
  vi.mocked(syncProfileSettingsToIni).mockResolvedValue(undefined);
  vi.mocked(seedCloneIniFiles).mockReset();
  vi.mocked(seedCloneIniFiles).mockResolvedValue(undefined);
  vi.mocked(estimateDirectoryBytes).mockReset();
  vi.mocked(assertEnoughFreeSpaceForCopy).mockReset();
  vi.mocked(copyInstallTreeWithProgress).mockReset();
  vi.mocked(estimateDirectoryBytes).mockResolvedValue(1024);
  vi.mocked(assertEnoughFreeSpaceForCopy).mockResolvedValue(undefined);
  vi.mocked(copyInstallTreeWithProgress).mockResolvedValue(1);
});

describe("InstanceService enabled state", () => {
  it("rejects disabling a running server without changing persistence", async () => {
    const source = profile();
    const { service, repo, processes } = harness([source]);
    vi.mocked(processes.isActive).mockReturnValue(true);

    await expect(service.setServerEnabled(source.id, false)).rejects.toThrow(/while it is running/);
    expect(repo.setEnabled).not.toHaveBeenCalled();
  });

  it("rejects disabling while backup work is active without changing persistence", async () => {
    const source = profile();
    const { service, repo, backups } = harness([source]);
    vi.mocked(backups.hasServerWork).mockReturnValue(true);

    await expect(service.setServerEnabled(source.id, false)).rejects.toThrow(
      /backup or restore job is still in progress/,
    );
    expect(repo.setEnabled).not.toHaveBeenCalled();
  });

  it("enables a disabled profile even when installation is not ready", async () => {
    const source = profile({ enabled: false });
    const { service, repo } = harness([source]);
    vi.mocked(inspectServerInstallation).mockReturnValue({
      serverId: source.id,
      installed: false,
      health: "missing",
      reasonCodes: ["path_missing"],
      guidance: "Create the folder or correct the install path, then install server files.",
      build: null,
      steamBuild: null,
      arkVersion: null,
      version: null,
      binaryPath: "C:\\missing\\ArkAscendedServer.exe",
      checkedAt: new Date().toISOString(),
    } as ReturnType<typeof inspectServerInstallation>);

    const updated = await service.setServerEnabled(source.id, true);
    expect(updated.enabled).toBe(true);
    expect(repo.setEnabled).toHaveBeenCalledWith(source.id, true);
    expect(repo.addEvent).toHaveBeenCalledWith(source.id, "server_enabled", "info", expect.stringContaining("enabled"));
  });

  it("still rejects Start when installation is not ready", async () => {
    const source = profile({ enabled: true });
    const { service, processes } = harness([source]);
    vi.mocked(inspectServerInstallation).mockReturnValue({
      serverId: source.id,
      installed: false,
      health: "missing",
      reasonCodes: ["path_missing"],
      guidance: "Create the folder or correct the install path, then install server files.",
      build: null,
      steamBuild: null,
      arkVersion: null,
      version: null,
      binaryPath: "C:\\missing\\ArkAscendedServer.exe",
      checkedAt: new Date().toISOString(),
    } as ReturnType<typeof inspectServerInstallation>);

    await expect(service.start(source.id)).rejects.toThrow(/files are not ready/);
    expect(processes.start).not.toHaveBeenCalled();
  });

  it("rejects enable when another saved profile owns one of its ports", async () => {
    const source = profile({ enabled: false });
    const other = profile({
      id: "srv-2",
      name: "Scorched",
      installDir: "C:\\ARK\\Scorched",
      gamePort: source.gamePort,
      queryPort: 27016,
      rconPort: 27021,
    });
    const { service, repo } = harness([source, other]);

    await expect(service.setServerEnabled(source.id, true)).rejects.toThrow(/port conflict/);
    expect(repo.setEnabled).not.toHaveBeenCalled();
  });

  it("guards the common start path for disabled profiles", async () => {
    const source = profile({ enabled: false });
    const { service, processes } = harness([source]);

    await expect(service.start(source.id)).rejects.toThrow(/is disabled/);
    expect(processes.start).not.toHaveBeenCalled();
  });

  it("keeps Disable out while manual Start owns the operational lock", async () => {
    const source = profile();
    const { service, repo } = harness([source]);
    let releaseSync!: () => void;
    const syncGate = new Promise<void>((resolve) => {
      releaseSync = resolve;
    });
    vi.mocked(applyProfileOwnedIni).mockImplementation(async () => syncGate);

    const startPromise = service.start(source.id);
    await vi.waitFor(() => expect(applyProfileOwnedIni).toHaveBeenCalled());
    await expect(service.setServerEnabled(source.id, false)).rejects.toThrow(/running job \(start\)/);
    expect(repo.setEnabled).not.toHaveBeenCalled();

    releaseSync();
    await startPromise;
  });

  it("reports the owning operation when Start is blocked by the instance lock", async () => {
    const source = profile();
    const { service, locks } = harness([source]);
    let releaseUpdate!: () => void;
    const updateGate = new Promise<void>((resolve) => {
      releaseUpdate = resolve;
    });
    const updatePromise = locks.withLock(source.id, "update", () => updateGate);

    await expect(service.start(source.id)).rejects.toThrow(/running job \(update\); cannot start start/);

    releaseUpdate();
    await updatePromise;
  });
});

describe("InstanceService cloning", () => {
  it("creates automatic clones in a unique sibling install directory", async () => {
    const source = profile();
    const { service, repo } = harness([source]);

    const clone = await service.clone(source.id);

    expect(clone.installDir).toBe("C:\\ARK\\Island (copy)");
    expect(clone.installDir).not.toBe(source.installDir);
    expect(repo.create).toHaveBeenCalled();
  });

  it("avoids case-only collisions when deriving an automatic clone name", async () => {
    const source = profile({ name: "Island" });
    const existingCopy = profile({
      id: "srv-2",
      name: "island (copy)",
      installDir: "C:\\ARK\\island-copy-existing",
      gamePort: 7787,
      queryPort: 27025,
      rconPort: 27030,
    });
    const { service } = harness([source, existingCopy]);

    const clone = await service.clone(source.id);

    expect(clone.name).toBe("Island (copy 2)");
  });

  it("advances the automatic clone suffix for a case-only install-dir collision", async () => {
    const source = profile({ name: "Island" });
    const existingFolderOwner = profile({
      id: "srv-2",
      name: "Archive",
      installDir: "c:\\ark\\ISLAND (COPY)",
      gamePort: 7787,
      queryPort: 27025,
      rconPort: 27030,
    });
    const { service } = harness([source, existingFolderOwner]);

    const clone = await service.clone(source.id);

    expect(clone.name).toBe("Island (copy 2)");
    expect(clone.installDir).toBe("C:\\ARK\\Island (copy 2)");
  });

  it("treats a customized parameterized clone install directory as the final path", async () => {
    const source = profile();
    const { service } = harness([source]);

    const clone = await service.cloneWithParams(source.id, {
      name: "Winter",
      sessionName: "Winter Session",
      gamePort: 7787,
      queryPort: 27025,
      rconPort: 27030,
      installDir: "D:/Custom/Clone/",
    });

    expect(clone.installDir).toBe("D:\\Custom\\Clone");
    expect(seedCloneIniFiles).toHaveBeenCalledWith(source.installDir, clone);
  });

  it("rejects duplicate clone names with an actionable error", async () => {
    const source = profile();
    const duplicate = profile({
      id: "srv-2",
      name: "Winter",
      installDir: "D:\\ARK Servers\\Existing",
      gamePort: 7797,
      queryPort: 27035,
      rconPort: 27040,
    });
    const { service } = harness([source, duplicate]);

    await expect(
      service.cloneWithParams(source.id, {
        name: "winter",
        sessionName: "Winter Session",
        gamePort: 7787,
        queryPort: 27025,
        rconPort: 27030,
        installDir: "D:\\ARK Servers\\Winter Clone",
      }),
    ).rejects.toThrow(/server named "winter" already exists/i);
  });

  it("rejects a clone whose normalized install directory is already owned", async () => {
    const source = profile();
    const existing = profile({
      id: "srv-2",
      name: "Existing",
      installDir: "D:\\ARK Servers\\Winter",
      gamePort: 7797,
      queryPort: 27035,
      rconPort: 27040,
    });
    const { service } = harness([source, existing]);

    await expect(
      service.cloneWithParams(source.id, {
        name: "Winter",
        sessionName: "Winter Session",
        gamePort: 7787,
        queryPort: 27025,
        rconPort: 27030,
        installDir: "D:\\ARK Servers\\Winter",
      }),
    ).rejects.toThrow(/already uses folder/i);
  });

  it("does not copy the install tree when copyInstallFolder is omitted", async () => {
    const source = profile();
    const { service } = harness([source]);

    await service.cloneWithParams(source.id, {
      name: "Winter",
      sessionName: "Winter Session",
      gamePort: 7787,
      queryPort: 27025,
      rconPort: 27030,
      installDir: "D:/Custom/Clone/",
    });

    expect(copyInstallTreeWithProgress).not.toHaveBeenCalled();
    expect(seedCloneIniFiles).toHaveBeenCalled();
  });

  it("copies the source install folder and syncs INI when copyInstallFolder is on", async () => {
    const source = profile();
    const { service } = harness([source]);

    const clone = await service.cloneWithParams(source.id, {
      name: "Winter",
      sessionName: "Winter Session",
      gamePort: 7787,
      queryPort: 27025,
      rconPort: 27030,
      installDir: "D:/Custom/Clone/",
      copyInstallFolder: true,
    });

    expect(copyInstallTreeWithProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceDir: source.installDir,
        destDir: clone.installDir,
      }),
    );
    expect(syncProfileSettingsToIni).toHaveBeenCalledWith(clone);
    expect(seedCloneIniFiles).not.toHaveBeenCalled();
  });

  it("starts a clone with auto-start off and keeps a copied world out of the cluster (N-M2)", async () => {
    const source = profile({ autoStart: true, clusterId: "uk", clusterDir: "D:\\Cluster" });
    const { service, repo } = harness([source]);
    const params = {
      sessionName: "Winter Session",
      gamePort: 7787,
      queryPort: 27025,
      rconPort: 27030,
    };

    const plain = await service.cloneWithParams(source.id, {
      ...params,
      name: "Plain",
      installDir: "D:/Custom/CloneA/",
    });
    expect(plain.autoStart).toBe(false);
    expect(plain.clusterId).toBe("uk");

    const copied = await service.cloneWithParams(source.id, {
      ...params,
      name: "Copied",
      gamePort: 7797,
      queryPort: 27035,
      rconPort: 27040,
      installDir: "D:/Custom/CloneB/",
      copyInstallFolder: true,
    });
    expect(copied.autoStart).toBe(false);
    expect(copied.clusterId).toBeNull();
    expect(copied.clusterDir).toBeNull();
    expect(repo.create).toHaveBeenCalledTimes(2);
  });

  it("rejects copying the install folder while the source server is running", async () => {
    const source = profile();
    const { service, processes, repo } = harness([source]);
    vi.mocked(processes.isActive).mockReturnValue(true);

    await expect(
      service.cloneWithParams(source.id, {
        name: "Winter",
        sessionName: "Winter Session",
        gamePort: 7787,
        queryPort: 27025,
        rconPort: 27030,
        installDir: "D:/Custom/Clone/",
        copyInstallFolder: true,
      }),
    ).rejects.toThrow(/stop the server before copying/i);
    expect(copyInstallTreeWithProgress).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("rejects copying when the source install folder has no server files", async () => {
    const source = profile();
    const { service, repo } = harness([source]);
    vi.mocked(inspectServerInstallation).mockReturnValue({
      serverId: source.id,
      installed: false,
      health: "empty",
      reasonCodes: ["empty"],
      guidance: "Folder is empty.",
      build: null,
      steamBuild: null,
      arkVersion: null,
      version: null,
      binaryPath: "C:\\ARK\\ArkAscendedServer.exe",
      checkedAt: new Date().toISOString(),
    } as ReturnType<typeof inspectServerInstallation>);

    await expect(
      service.cloneWithParams(source.id, {
        name: "Winter",
        sessionName: "Winter Session",
        gamePort: 7787,
        queryPort: 27025,
        rconPort: 27030,
        installDir: "D:/Custom/Clone/",
        copyInstallFolder: true,
      }),
    ).rejects.toThrow(/no server files to copy/i);
    expect(copyInstallTreeWithProgress).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("removes the incomplete clone when the folder copy fails", async () => {
    const source = profile();
    const { service, repo } = harness([source]);
    vi.mocked(copyInstallTreeWithProgress).mockRejectedValue(new Error("robocopy blew up"));

    await expect(
      service.cloneWithParams(source.id, {
        name: "Winter",
        sessionName: "Winter Session",
        gamePort: 7787,
        queryPort: 27025,
        rconPort: 27030,
        installDir: "D:/Custom/Clone/",
        copyInstallFolder: true,
      }),
    ).rejects.toThrow(/incomplete clone was removed/i);
    expect(repo.delete).toHaveBeenCalled();
  });
});

describe("InstanceService exclusive file work (audit N-H6 / N-M9)", () => {
  it("refuses restore/AsaApi work while the server runs", async () => {
    const source = profile();
    const { service, processes } = harness([source]);
    vi.mocked(processes.isActive).mockReturnValue(true);
    const work = vi.fn(async () => "done");

    await expect(service.withExclusiveServerFiles(source.id, "restore", work)).rejects.toThrow(/Stop the server first/);
    expect(work).not.toHaveBeenCalled();
  });

  it("holds the instance lock so a concurrent locked operation fails fast", async () => {
    const source = profile();
    const { service, locks } = harness([source]);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const running = service.withExclusiveServerFiles(source.id, "restore", () => gate.then(() => "ok"));

    await expect(locks.withLock(source.id, "start", async () => "started")).rejects.toThrow();
    release();
    await expect(running).resolves.toBe("ok");
  });

  it("blocks app quit while restore/AsaApi/move file work holds the lock (N-L7)", async () => {
    const source = profile();
    const { service, locks } = harness([source]);
    expect(service.shouldBlockAppQuit()).toBe(false);
    // SteamCMD jobs are durable and resume on the next launch; a download may run
    // for hours, so they must never hold quit.
    for (const purpose of ["install-files", "update", "verify-files"]) {
      let release: () => void = () => undefined;
      const held = locks.withLock(
        source.id,
        purpose,
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );
      expect(service.shouldBlockAppQuit()).toBe(false);
      release();
      await held;
    }
    for (const purpose of ["restore", "asa-api-install", "move-install", "delete"]) {
      let release: () => void = () => undefined;
      const held = locks.withLock(
        source.id,
        purpose,
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );
      expect(service.shouldBlockAppQuit()).toBe(true);
      release();
      await held;
      expect(service.shouldBlockAppQuit()).toBe(false);
    }
  });

  it("refuses delete while another job for the server is queued", async () => {
    const source = profile();
    const { service, repo } = harness([source]);

    await expect(service.delete(source.id, { deleteInstallFiles: false }, { hasOtherJob: () => true })).rejects.toThrow(
      /install\/update job/,
    );
    expect(repo.delete).not.toHaveBeenCalled();
  });

  it("refuses delete while backup work runs and deletes once idle", async () => {
    const source = profile();
    const { service, repo, backups } = harness([source]);
    vi.mocked(backups.hasServerWork).mockReturnValue(true);
    await expect(service.delete(source.id, { deleteInstallFiles: false })).rejects.toThrow(/backup or restore job/);
    expect(repo.delete).not.toHaveBeenCalled();

    vi.mocked(backups.hasServerWork).mockReturnValue(false);
    await service.delete(source.id, { deleteInstallFiles: false });
    expect(repo.delete).toHaveBeenCalledWith(source.id);
  });
});
