import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerProfile } from "@shared/types";
import { threeWayMergeIniText } from "@shared/ini/ini-three-way-merge";
import { IniService } from "@backend/domains/config/ini-service";
import { openDatabase } from "@backend/infra/db/database";
import { PendingServerIniRepository } from "@backend/infra/db/pending-server-ini-repository";
import { InstanceLockManager } from "@backend/orchestration/instance-lock-manager";
import type { ServerRepository } from "@backend/infra/db/server-repository";

describe("threeWayMergeIniText", () => {
  const base = "[ServerSettings]\nDifficultyOffset=1\nXPMultiplier=1\n";

  it("applies only the keys the draft changed and keeps other disk edits", () => {
    const draft = "[ServerSettings]\nDifficultyOffset=1\nXPMultiplier=3\n";
    const disk = "[ServerSettings]\nDifficultyOffset=5\nXPMultiplier=1\nNewKey=manual\n";
    const { text, conflicts } = threeWayMergeIniText(base, draft, disk, "gameUserSettings");
    expect(text).toContain("DifficultyOffset=5");
    expect(text).toContain("XPMultiplier=3");
    expect(text).toContain("NewKey=manual");
    expect(conflicts).toEqual([]);
  });

  it("lets the draft win on a key changed on both sides and reports it", () => {
    const draft = "[ServerSettings]\nDifficultyOffset=1\nXPMultiplier=3\n";
    const disk = "[ServerSettings]\nDifficultyOffset=1\nXPMultiplier=7\n";
    const { text, conflicts } = threeWayMergeIniText(base, draft, disk, "gameUserSettings");
    expect(text).toContain("XPMultiplier=3");
    expect(conflicts).toEqual([{ fileKey: "gameUserSettings", section: "ServerSettings", key: "XPMultiplier" }]);
  });

  it("handles added, removed and duplicate keys", () => {
    const b = "[S]\nA=1\nItem=x\nItem=y\n";
    const d = "[S]\nItem=x\nItem=y\nItem=z\nB=2\n";
    const k = "[S]\nA=1\nItem=x\nItem=y\n; comment kept\n[Other]\nC=3\n";
    const { text } = threeWayMergeIniText(b, d, k, "game");
    expect(text).not.toMatch(/^A=1$/m);
    expect(text.match(/^Item=/gm)).toHaveLength(3);
    expect(text).toContain("Item=z");
    expect(text).toContain("B=2");
    expect(text).toContain("; comment kept");
    expect(text).toContain("C=3");
  });
});

function makeProfile(installDir: string): ServerProfile {
  const now = new Date().toISOString();
  return {
    id: "srv-merge",
    name: "Merge",
    map: "TheIsland_WP",
    installDir,
    enabled: true,
    autoStart: false,
    useAsaApi: false,
    useAsaApiLoader: false,
    sessionName: "Session",
    maxPlayers: 70,
    gamePort: 7777,
    queryPort: 27015,
    rconPort: 27020,
    serverPassword: null,
    adminPassword: "admin1234",
    clusterId: null,
    clusterDir: null,
    extraArgs: [],
    mods: [],
    createdAt: now,
    updatedAt: now,
  };
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("IniService pending flush keeps edits made on disk meanwhile (N-H4)", () => {
  it("does not overwrite a manual Game.ini edit when a Server-tab sync queued a draft", async () => {
    const installDir = mkdtempSync(join(tmpdir(), "yark-merge-"));
    dirs.push(installDir);
    const cfg = join(installDir, "ShooterGame", "Saved", "Config", "WindowsServer");
    mkdirSync(cfg, { recursive: true });
    writeFileSync(join(cfg, "GameUserSettings.ini"), "[ServerSettings]\nXPMultiplier=1\n", "utf8");
    writeFileSync(
      join(cfg, "Game.ini"),
      "[/script/shootergame.shootergamemode]\nbUseSingleplayerSettings=False\n",
      "utf8",
    );

    const profile = makeProfile(installDir);
    const repo = { get: () => profile, addEvent: vi.fn() } as unknown as ServerRepository;
    let active = true;
    const service = new IniService(repo, new InstanceLockManager(), {
      pending: new PendingServerIniRepository(openDatabase(":memory:")),
      isServerActive: () => active,
    });

    await service.syncProfileOwnedKeys(profile.id);
    expect(service.hasPendingServerIni(profile.id)).toBe(true);

    // Operator edits the files by hand while the server runs.
    writeFileSync(
      join(cfg, "Game.ini"),
      "[/script/shootergame.shootergamemode]\nbUseSingleplayerSettings=True\nMaxTamedDinos=5000\n",
      "utf8",
    );
    writeFileSync(join(cfg, "GameUserSettings.ini"), "[ServerSettings]\nXPMultiplier=4\n", "utf8");

    active = false;
    await service.flushPendingServerIni(profile.id);
    const game = readFileSync(join(cfg, "Game.ini"), "utf8");
    const gus = readFileSync(join(cfg, "GameUserSettings.ini"), "utf8");
    expect(game).toContain("bUseSingleplayerSettings=True");
    expect(game).toContain("MaxTamedDinos=5000");
    expect(gus).toContain("XPMultiplier=4");
    expect(gus).toContain("SessionName=Session");
  });

  it("still applies the queued editor change itself", async () => {
    const installDir = mkdtempSync(join(tmpdir(), "yark-merge-"));
    dirs.push(installDir);
    const cfg = join(installDir, "ShooterGame", "Saved", "Config", "WindowsServer");
    mkdirSync(cfg, { recursive: true });
    writeFileSync(
      join(cfg, "GameUserSettings.ini"),
      "[ServerSettings]\nXPMultiplier=1\nTamingSpeedMultiplier=1\n",
      "utf8",
    );
    writeFileSync(join(cfg, "Game.ini"), "", "utf8");

    const profile = makeProfile(installDir);
    const repo = { get: () => profile, addEvent: vi.fn() } as unknown as ServerRepository;
    let active = true;
    const service = new IniService(repo, new InstanceLockManager(), {
      pending: new PendingServerIniRepository(openDatabase(":memory:")),
      isServerActive: () => active,
    });

    const snapshot = await service.readServerIni(profile.id);
    await service.saveServerIni(
      profile.id,
      {
        gameUserSettings: snapshot.payload.gameUserSettings.replace("XPMultiplier=1", "XPMultiplier=2"),
        game: snapshot.payload.game,
      },
      snapshot.fingerprints,
    );
    writeFileSync(
      join(cfg, "GameUserSettings.ini"),
      "[ServerSettings]\nXPMultiplier=1\nTamingSpeedMultiplier=9\n",
      "utf8",
    );
    active = false;
    await service.flushPendingServerIni(profile.id);
    const gus = readFileSync(join(cfg, "GameUserSettings.ini"), "utf8");
    expect(gus).toContain("XPMultiplier=2");
    expect(gus).toContain("TamingSpeedMultiplier=9");
  });
});

describe("IniService.transformGameUserSettings (N-M6 admin list)", () => {
  it("queues a draft while running and leaves the live file alone", async () => {
    const installDir = mkdtempSync(join(tmpdir(), "yark-merge-"));
    dirs.push(installDir);
    const cfg = join(installDir, "ShooterGame", "Saved", "Config", "WindowsServer");
    mkdirSync(cfg, { recursive: true });
    writeFileSync(join(cfg, "GameUserSettings.ini"), "[ServerSettings]\nXPMultiplier=1\n", "utf8");
    writeFileSync(join(cfg, "Game.ini"), "", "utf8");

    const profile = makeProfile(installDir);
    const repo = { get: () => profile, addEvent: vi.fn() } as unknown as ServerRepository;
    let active = true;
    const service = new IniService(repo, new InstanceLockManager(), {
      pending: new PendingServerIniRepository(openDatabase(":memory:")),
      isServerActive: () => active,
    });

    await service.transformGameUserSettings(profile.id, (text) => `${text}AdminListURL="https://x/list.txt"\n`);
    expect(service.hasPendingServerIni(profile.id)).toBe(true);
    expect(readFileSync(join(cfg, "GameUserSettings.ini"), "utf8")).not.toContain("AdminListURL");

    active = false;
    await service.flushPendingServerIni(profile.id);
    expect(readFileSync(join(cfg, "GameUserSettings.ini"), "utf8")).toContain('AdminListURL="https://x/list.txt"');
  });
});
