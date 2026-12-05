import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { zipDirectory } from "@backend/domains/backups/backup-archive";
import {
  isPathSameOrInside,
  isProtectedLiveServerPath,
  removeBackupFilesSafely,
} from "@backend/domains/backups/backup-delete-guard";
import { BackupReconciler } from "@backend/domains/backups/backup-reconcile";
import { BackupRetention } from "@backend/domains/backups/backup-retention";
import { openDatabase } from "@backend/infra/db/database";
import { BackupRepository } from "@backend/infra/db/backup-repository";
import { ServerRepository } from "@backend/infra/db/server-repository";
import type { BackupRecord } from "@shared/types";

function profileInput(name: string, installDir: string, port: number) {
  return {
    name,
    map: "TheIsland_WP",
    installDir,
    sessionName: name,
    maxPlayers: 70,
    gamePort: port,
    queryPort: port + 100,
    rconPort: port + 200,
    serverPassword: null,
    adminPassword: "admin1234",
    clusterId: null,
    clusterDir: null,
    extraArgs: [],
    mods: [],
    autoStart: false,
    useAsaApi: false,
    useAsaApiLoader: false,
  };
}

function policy(serverId: string, backupDir: string | null) {
  return {
    serverId,
    enabled: false,
    intervalMinutes: 60,
    retainCountWorld: 1,
    retainCountPlayers: 5,
    retainCountIni: 5,
    backupDir,
    protectNewManualWorld: false,
    protectNewManualIni: false,
  };
}

const dirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows may still hold a handle briefly; temp dirs are cleaned by the OS.
    }
  }
});

async function worldZip(staging: string, zipPath: string, manifest: object | null): Promise<number> {
  mkdirSync(join(staging, "SavedArks", "TheIsland_WP"), { recursive: true });
  writeFileSync(join(staging, "SavedArks", "TheIsland_WP", "TheIsland_WP.ark"), "world");
  if (manifest !== null) writeFileSync(join(staging, "manifest.json"), JSON.stringify(manifest));
  return zipDirectory(staging, zipPath);
}

function openRepos(dir: string) {
  const db = openDatabase(join(dir, "profile.db"), { takeSnapshots: false });
  return { db, servers: new ServerRepository(db), backups: new BackupRepository(db) };
}

describe("backup delete guard", () => {
  const install = join(tmpdir(), "guard-install", "Server1");
  const installs = [{ id: "s1", installDir: install }];

  it("protects install roots, their ancestors and live game trees", () => {
    expect(isProtectedLiveServerPath(install, installs)).toBe(true);
    expect(isProtectedLiveServerPath(join(install, ".."), installs)).toBe(true);
    expect(isProtectedLiveServerPath(join(install, "ShooterGame", "Saved"), installs)).toBe(true);
    expect(isProtectedLiveServerPath(join(install, "ShooterGame", "Saved", "SavedArks"), installs)).toBe(true);
    expect(isProtectedLiveServerPath(join(install, "ShooterGame"), installs)).toBe(true);
    expect(isProtectedLiveServerPath("", installs)).toBe(true);
  });

  it("allows normal backup folders, including the default <install>\\Backups root", () => {
    expect(isProtectedLiveServerPath(join(install, "Backups", "World", "snap-1"), installs)).toBe(false);
    expect(isProtectedLiveServerPath(join(tmpdir(), "guard-backups", "World", "snap-1"), installs)).toBe(false);
  });

  it("compares paths case-insensitively on Windows", () => {
    const upper = join(tmpdir(), "Guard-Root", "World");
    const lower = join(tmpdir(), "guard-root", "world", "a.zip");
    expect(isPathSameOrInside(lower, upper)).toBe(process.platform === "win32");
  });

  it("keeps live folders and archives another server still lists", async () => {
    const dir = tempDir("yark-guard-");
    const live = join(dir, "Server1", "ShooterGame", "Saved");
    mkdirSync(live, { recursive: true });
    const shared = join(dir, "shared.zip");
    writeFileSync(shared, "zip");
    const own = join(dir, "own.zip");
    writeFileSync(own, "zip");

    const base = { serverId: "s1" } as BackupRecord;
    const deps = {
      installs: () => [{ id: "s1", installDir: join(dir, "Server1") }],
      otherServerRowsForPath: (path: string) => (path === shared ? [{ serverId: "s2" } as BackupRecord] : []),
    };

    await expect(removeBackupFilesSafely({ ...base, path: live }, deps)).resolves.toBe("kept-live-path");
    await expect(removeBackupFilesSafely({ ...base, path: shared }, deps)).resolves.toBe("kept-shared");
    await expect(removeBackupFilesSafely({ ...base, path: own }, deps)).resolves.toBe("removed");
    expect(existsSync(live)).toBe(true);
    expect(existsSync(shared)).toBe(true);
    expect(existsSync(own)).toBe(false);
  });
});

describe("backup root ownership", () => {
  it("does not adopt or prune another server's archive in a shared backup folder", async () => {
    const dir = tempDir("yark-shared-root-");
    const { db, servers, backups } = openRepos(dir);
    const a = servers.create(profileInput("A", join(dir, "A"), 7777));
    const b = servers.create(profileInput("B", join(dir, "B"), 7800));
    const shared = join(dir, "SharedBackups");
    backups.setPolicy(policy(a.id, shared));
    backups.setPolicy(policy(b.id, shared));

    const bZip = join(shared, "World", "B-world-manual-old.zip");
    const bSize = await worldZip(join(dir, "stageB"), bZip, {
      server: { id: b.id, name: "B", map: "TheIsland_WP" },
      backup: { id: "b-manifest", type: "manual", kind: "world", createdAt: "2020-01-01T00:00:00.000Z" },
    });
    utimesSync(bZip, new Date("2020-01-01"), new Date("2020-01-01"));
    const bRow = backups.createBackupStart({
      serverId: b.id,
      type: "manual",
      kind: "world",
      path: bZip,
      notes: null,
      mapToken: "TheIsland_WP",
    });
    backups.completeBackup(bRow.id, bSize, "2020-01-01T00:00:00.000Z");

    const aZip = join(shared, "World", "A-world-manual-new.zip");
    const aSize = await worldZip(join(dir, "stageA"), aZip, {
      server: { id: a.id, name: "A", map: "TheIsland_WP" },
      backup: { id: "a-manifest", type: "manual", kind: "world", createdAt: "2099-01-01T00:00:00.000Z" },
    });
    const aRow = backups.createBackupStart({
      serverId: a.id,
      type: "manual",
      kind: "world",
      path: aZip,
      notes: null,
      mapToken: "TheIsland_WP",
    });
    backups.completeBackup(aRow.id, aSize, "2099-01-01T00:00:00.000Z");

    const reconciler = new BackupReconciler({ servers, backups, creatingBackupIds: new Set(), emitChanged: vi.fn() });
    await reconciler.reconcileDiskBackups(a.id);
    expect(backups.listCompleted(a.id, "world").map((row) => row.path)).toEqual([aZip]);

    await new BackupRetention({ servers, backups, emitChanged: vi.fn() }).applyRetention(a.id, backups.getPolicy(a.id));
    expect(existsSync(bZip)).toBe(true);
    expect(backups.getBackup(bRow.id)).not.toBeNull();
    db.close();
  });

  it("still adopts a foreign archive the operator copied into this server's own backup folder", async () => {
    const dir = tempDir("yark-copied-archive-");
    const { db, servers, backups } = openRepos(dir);
    const a = servers.create(profileInput("A", join(dir, "A"), 7777));
    const b = servers.create(profileInput("B", join(dir, "B"), 7800));
    backups.setPolicy(policy(a.id, join(dir, "BackupsA")));
    backups.setPolicy(policy(b.id, join(dir, "BackupsB")));

    const copied = join(dir, "BackupsA", "World", "from-B.zip");
    await worldZip(join(dir, "stage"), copied, {
      server: { id: b.id, name: "B", map: "TheIsland_WP" },
      backup: { id: "b-copy", type: "manual", kind: "world" },
    });

    const reconciler = new BackupReconciler({ servers, backups, creatingBackupIds: new Set(), emitChanged: vi.fn() });
    await reconciler.reconcileDiskBackups(a.id);
    expect(backups.listCompleted(a.id, "world").map((row) => row.path)).toEqual([copied]);
    db.close();
  });

  it("drops a previously adopted foreign row from the list without touching the file", async () => {
    const dir = tempDir("yark-misadopted-");
    const { db, servers, backups } = openRepos(dir);
    const a = servers.create(profileInput("A", join(dir, "A"), 7777));
    const b = servers.create(profileInput("B", join(dir, "B"), 7800));
    const shared = join(dir, "SharedBackups");
    backups.setPolicy(policy(a.id, shared));
    backups.setPolicy(policy(b.id, shared));

    const bZip = join(shared, "World", "B.zip");
    const size = await worldZip(join(dir, "stage"), bZip, {
      server: { id: b.id, name: "B", map: "TheIsland_WP" },
      backup: { id: "b-own", type: "manual", kind: "world" },
    });
    const own = backups.createBackupStart({
      serverId: b.id,
      type: "manual",
      kind: "world",
      path: bZip,
      notes: null,
      mapToken: "TheIsland_WP",
    });
    backups.completeBackup(own.id, size);
    // What an older version left behind: A's catalog also lists B's archive.
    const stray = backups.insertCompletedBackup({
      serverId: a.id,
      type: "manual",
      kind: "world",
      path: bZip,
      sizeBytes: size,
      createdAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      notes: "Imported from disk: B.zip",
      mapToken: "TheIsland_WP",
    });

    const reconciler = new BackupReconciler({ servers, backups, creatingBackupIds: new Set(), emitChanged: vi.fn() });
    await reconciler.reconcileDiskBackups(a.id);
    expect(backups.getBackup(stray.id)).toBeNull();
    expect(backups.getBackup(own.id)).not.toBeNull();
    expect(existsSync(bZip)).toBe(true);

    // B's own reconcile keeps its row.
    await reconciler.reconcileDiskBackups(b.id);
    expect(backups.getBackup(own.id)).not.toBeNull();
    db.close();
  });

  it("never adopts the live Saved folder when backupDir points inside the install", async () => {
    const dir = tempDir("yark-live-saved-");
    const { db, servers, backups } = openRepos(dir);
    const installDir = join(dir, "Server1");
    const s1 = servers.create(profileInput("S1", installDir, 7777));
    const liveSaved = join(installDir, "ShooterGame", "Saved");
    mkdirSync(join(liveSaved, "SavedArks", "TheIsland_WP"), { recursive: true });
    writeFileSync(join(liveSaved, "SavedArks", "TheIsland_WP", "TheIsland_WP.ark"), "LIVE");
    backups.setPolicy(policy(s1.id, join(installDir, "ShooterGame")));

    // A row an older version may already have adopted.
    const stray = backups.insertCompletedBackup({
      serverId: s1.id,
      type: "manual",
      kind: "world",
      path: liveSaved,
      sizeBytes: 4,
      createdAt: "2020-01-01T00:00:00.000Z",
      completedAt: "2020-01-01T00:00:00.000Z",
      notes: "Imported from disk: Saved",
      mapToken: null,
    });

    const reconciler = new BackupReconciler({ servers, backups, creatingBackupIds: new Set(), emitChanged: vi.fn() });
    await reconciler.reconcileDiskBackups(s1.id);
    expect(backups.getBackup(stray.id)).toBeNull();
    expect(backups.listCompleted(s1.id, "world").map((row) => row.path)).not.toContain(liveSaved);
    expect(existsSync(join(liveSaved, "SavedArks", "TheIsland_WP", "TheIsland_WP.ark"))).toBe(true);
    db.close();
  });
});
