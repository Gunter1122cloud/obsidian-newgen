import { mkdir, mkdtemp, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayerSessionWatcher } from "@backend/domains/backups/player-session-watcher";
import type { BackupService } from "@backend/domains/backups/backup-service";
import type { ProcessManager } from "@backend/infra/process/process-manager";
import type { ServerRepository } from "@backend/infra/db/server-repository";
import type { ServerProfile, ServerRuntimeInfo } from "@shared/types";
import type { PlayerSessionSaveMode } from "@shared/settings/player-session-save-mode";
import * as rconClient from "@backend/infra/rcon/rcon-client";

const ALICE = "0002aaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const BOB = "0002bbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function makeProfile(installDir: string, overrides: Partial<ServerProfile> = {}): ServerProfile {
  return {
    id: "srv-1",
    name: "Ragnarok",
    map: "Ragnarok_WP",
    installDir,
    enabled: true,
    autoStart: false,
    useAsaApi: false,
    useAsaApiLoader: false,
    sessionName: "Ragnarok",
    maxPlayers: 70,
    gamePort: 7777,
    queryPort: 27015,
    rconPort: 27020,
    serverPassword: null,
    adminPassword: "admin",
    clusterId: null,
    clusterDir: null,
    extraArgs: ["-usestore"],
    mods: [],
    createdAt: "2026-12-17T00:00:00.000Z",
    updatedAt: "2026-12-17T00:00:00.000Z",
    ...overrides,
  };
}

function status(serverId: string, value: ServerRuntimeInfo["status"]): ServerRuntimeInfo {
  return { serverId, status: value, processLive: value === "running", pid: 1, startedAt: null, lastError: null };
}

interface Harness {
  watcher: PlayerSessionWatcher;
  request: ReturnType<typeof vi.fn>;
  maybeScan: ReturnType<typeof vi.fn>;
  createPlayerSessionBackup: ReturnType<typeof vi.fn>;
  listPlayers: ReturnType<typeof vi.fn>;
  setStatus: (value: ServerRuntimeInfo["status"]) => void;
  setMode: (mode: PlayerSessionSaveMode) => void;
}

function harness(profile: ServerProfile, initialMode: PlayerSessionSaveMode = "transfer-safe"): Harness {
  let mode = initialMode;
  let current: ServerRuntimeInfo["status"] = "running";
  const createPlayerSessionBackup = vi.fn().mockResolvedValue(null);
  const backups = { createPlayerSessionBackup } as unknown as BackupService;
  const servers = { list: vi.fn(() => [profile]), addEvent: vi.fn() } as unknown as ServerRepository;
  const processes = Object.assign(new EventEmitter(), {
    applyRuntimePorts: vi.fn((p: ServerProfile) => p),
    getStatus: vi.fn(() => status(profile.id, current)),
  }) as unknown as ProcessManager;
  const watcher = new PlayerSessionWatcher(backups, servers, processes, 60_000, 60_000);
  const listPlayers = vi.fn<(serverId: string) => Promise<string>>();
  watcher.setListPlayersExecutor(listPlayers);
  const request = vi.fn();
  const maybeScan = vi.fn().mockResolvedValue(undefined);
  watcher.configureSessionSaves({ getMode: () => mode, transferSaves: { request }, snapshots: { maybeScan } });
  return {
    watcher,
    request,
    maybeScan,
    createPlayerSessionBackup,
    listPlayers,
    setStatus: (value) => {
      current = value;
    },
    setMode: (value) => {
      mode = value;
    },
  };
}

function players(...keys: string[]): string {
  if (keys.length === 0) return "No Players Connected";
  return keys.map((key, index) => `${index}. P${index}, ${key}`).join("\n");
}

describe("PlayerSessionWatcher transfer-safe saves", () => {
  let root: string;
  let clusterDir: string;
  let clusterPath: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "transfer-safe-"));
    clusterDir = join(root, "ClusterRoot");
    clusterPath = join(clusterDir, "clusters", "Kova");
    await mkdir(clusterPath, { recursive: true });
    await mkdir(join(root, "ShooterGame", "Saved", "SavedArks"), { recursive: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const clustered = (overrides: Partial<ServerProfile> = {}) =>
    makeProfile(root, { clusterId: "Kova", clusterDir, ...overrides });

  async function touchTransfer(key: string, secondsAgo: number): Promise<void> {
    const file = join(clusterPath, key);
    await writeFile(file, "");
    const at = Date.now() / 1000 - secondsAgo;
    await utimes(file, at, at);
  }

  it("never sends SaveWorld or backs up store-mode players on plain join and leave", async () => {
    const rcon = vi.spyOn(rconClient, "rconExec").mockResolvedValue("World Saved");
    const h = harness(clustered());
    h.listPlayers
      .mockResolvedValueOnce(players())
      .mockResolvedValueOnce(players(ALICE))
      .mockResolvedValueOnce(players());
    await h.watcher.tick();
    await h.watcher.tick();
    await h.watcher.tick();
    expect(h.createPlayerSessionBackup).not.toHaveBeenCalled();
    expect(h.request).not.toHaveBeenCalled();
    expect(rcon).not.toHaveBeenCalled();
  });

  it("requests one save when the joining player's transfer file was just rewritten", async () => {
    const h = harness(clustered());
    h.listPlayers.mockResolvedValueOnce(players()).mockResolvedValue(players(ALICE));
    await h.watcher.tick();
    await h.watcher.tick(); // Alice appears, no download yet
    expect(h.request).not.toHaveBeenCalled();
    await touchTransfer(ALICE, 0); // survivor downloaded
    await h.watcher.tick();
    expect(h.request).toHaveBeenCalledTimes(1);
    expect(h.request).toHaveBeenCalledWith("srv-1", "P0");
    await h.watcher.tick();
    expect(h.request).toHaveBeenCalledTimes(1);
  });

  it("ignores an old transfer file (plain login)", async () => {
    const h = harness(clustered());
    await touchTransfer(ALICE, 3_600);
    h.listPlayers.mockResolvedValueOnce(players()).mockResolvedValue(players(ALICE));
    await h.watcher.tick();
    await h.watcher.tick();
    await h.watcher.tick();
    expect(h.request).not.toHaveBeenCalled();
  });

  it("stops watching after the arrival window", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const h = harness(clustered());
      h.listPlayers.mockResolvedValueOnce(players()).mockResolvedValue(players(ALICE));
      await h.watcher.tick();
      await h.watcher.tick();
      vi.setSystemTime(Date.now() + 11 * 60_000);
      await h.watcher.tick(); // window over, tracking dropped
      await touchTransfer(ALICE, 0);
      await h.watcher.tick();
      expect(h.request).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does nothing for servers outside a cluster", async () => {
    const h = harness(makeProfile(root));
    h.listPlayers.mockResolvedValueOnce(players()).mockResolvedValue(players(ALICE));
    await h.watcher.tick();
    await h.watcher.tick();
    expect(h.request).not.toHaveBeenCalled();
    expect(h.maybeScan).not.toHaveBeenCalled();
  });

  it("saves on every arrival when the cluster folder cannot be found", async () => {
    const h = harness(clustered({ clusterDir: join(root, "missing") }));
    h.listPlayers.mockResolvedValueOnce(players()).mockResolvedValue(players(ALICE));
    await h.watcher.tick();
    await h.watcher.tick();
    expect(h.request).toHaveBeenCalledWith("srv-1", "P0");
  });

  it("catches a transfer that landed while NewGen was away (seed tick)", async () => {
    const h = harness(clustered());
    await touchTransfer(ALICE, 60);
    await touchTransfer(BOB, 3_600);
    h.listPlayers.mockResolvedValue(players(ALICE, BOB));
    await h.watcher.tick();
    expect(h.request).toHaveBeenCalledTimes(1);
    expect(h.request).toHaveBeenCalledWith("srv-1", "P0");
    expect(h.createPlayerSessionBackup).not.toHaveBeenCalled();
  });

  it("scans the shared cluster folder for transfer snapshots", async () => {
    const h = harness(clustered());
    h.listPlayers.mockResolvedValue(players());
    await h.watcher.tick();
    expect(h.maybeScan).toHaveBeenCalledWith("Kova", clusterPath);
  });

  it("off mode does nothing at all", async () => {
    const rcon = vi.spyOn(rconClient, "rconExec").mockResolvedValue("World Saved");
    const h = harness(clustered({ extraArgs: [] }), "off");
    h.listPlayers.mockResolvedValueOnce(players()).mockResolvedValueOnce(players(ALICE)).mockResolvedValue(players());
    await touchTransfer(ALICE, 0);
    await h.watcher.tick();
    await h.watcher.tick();
    await h.watcher.tick();
    expect(h.request).not.toHaveBeenCalled();
    expect(h.maybeScan).not.toHaveBeenCalled();
    expect(h.createPlayerSessionBackup).not.toHaveBeenCalled();
    expect(rcon).not.toHaveBeenCalled();
  });

  it("legacy mode keeps the old flush-on-every-join behaviour", async () => {
    const h = harness(clustered(), "legacy");
    h.listPlayers.mockResolvedValueOnce(players()).mockResolvedValueOnce(players(ALICE)).mockResolvedValue(players());
    await h.watcher.tick();
    await h.watcher.tick();
    await h.watcher.tick();
    expect(h.createPlayerSessionBackup).toHaveBeenNthCalledWith(1, "srv-1", "connect", ALICE, "P0");
    expect(h.createPlayerSessionBackup).toHaveBeenNthCalledWith(2, "srv-1", "disconnect", ALICE, "P0");
    expect(h.request).not.toHaveBeenCalled();
  });

  it("non-store servers keep profile backups but without SaveWorld", async () => {
    const h = harness(clustered({ extraArgs: [] }));
    h.listPlayers.mockResolvedValueOnce(players()).mockResolvedValueOnce(players(ALICE)).mockResolvedValue(players());
    await h.watcher.tick();
    await h.watcher.tick();
    await h.watcher.tick();
    expect(h.createPlayerSessionBackup).toHaveBeenNthCalledWith(1, "srv-1", "connect", ALICE, "P0", { flush: false });
    expect(h.createPlayerSessionBackup).toHaveBeenNthCalledWith(2, "srv-1", "disconnect", ALICE, "P0", {
      flush: false,
    });
  });

  it("does not save per player while the server stops", async () => {
    const h = harness(clustered());
    h.listPlayers.mockResolvedValue(players(ALICE, BOB));
    await h.watcher.tick();
    h.setStatus("stopping");
    await h.watcher.tick();
    expect(h.createPlayerSessionBackup).not.toHaveBeenCalled();
  });
});
