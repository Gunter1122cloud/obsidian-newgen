import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { openDatabase } from "@backend/infra/db/database";
import { rebaseInstallPath, ServerRepository } from "@backend/infra/db/server-repository";
import type { ServerProfileInput } from "@shared/types";

function input(): ServerProfileInput {
  return {
    name: "Island",
    map: "TheIsland_WP",
    installDir: "C:\\asa\\island",
    sessionName: "My Island",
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
    autoStart: false,
    useAsaApi: false,
    useAsaApiLoader: false,
  };
}

describe("rebaseInstallPath", () => {
  it("re-roots paths inside the old install only", () => {
    expect(rebaseInstallPath("C:\\asa\\island\\Backups\\World\\a.zip", "C:\\asa\\island", "D:\\new")).toBe(
      "D:\\new\\Backups\\World\\a.zip",
    );
    expect(rebaseInstallPath("c:/ASA/Island/Backups/a.zip", "C:\\asa\\island\\", "D:\\new")).toBe(
      "D:\\new\\Backups\\a.zip",
    );
    expect(rebaseInstallPath("C:\\asa\\island2\\Backups\\a.zip", "C:\\asa\\island", "D:\\new")).toBeNull();
    expect(rebaseInstallPath("E:\\backups\\a.zip", "C:\\asa\\island", "D:\\new")).toBeNull();
  });
});

describe("ServerRepository.updateInstallDir keeps backups attached (N-H5)", () => {
  let db: DatabaseSync;
  let repo: ServerRepository;

  beforeEach(() => {
    db = openDatabase(":memory:");
    repo = new ServerRepository(db);
  });

  afterEach(() => {
    db.close();
  });

  it("re-points backup rows and a backup folder under the old install", () => {
    const server = repo.create(input());
    const insert = db.prepare(
      "INSERT INTO backups (id, server_id, type, path, size_bytes, status, created_at) VALUES (?, ?, 'manual', ?, 1, 'completed', ?)",
    );
    const now = new Date().toISOString();
    insert.run("inside", server.id, "C:\\asa\\island\\Backups\\World\\w.zip", now);
    insert.run("outside", server.id, "E:\\ext\\w.zip", now);
    db.prepare(
      "INSERT INTO backup_policies (server_id, enabled, interval_minutes, retain_count, retain_days, updated_at, backup_dir) VALUES (?, 1, 60, 5, 0, ?, ?)",
    ).run(server.id, now, "C:\\asa\\island\\MyBackups");

    repo.updateInstallDir(server.id, "D:\\servers\\island");

    const rows = db.prepare("SELECT id, path FROM backups ORDER BY id").all() as Array<{ id: string; path: string }>;
    expect(rows).toEqual([
      { id: "inside", path: "D:\\servers\\island\\Backups\\World\\w.zip" },
      { id: "outside", path: "E:\\ext\\w.zip" },
    ]);
    const policy = db.prepare("SELECT backup_dir FROM backup_policies WHERE server_id = ?").get(server.id) as {
      backup_dir: string;
    };
    expect(policy.backup_dir).toBe("D:\\servers\\island\\MyBackups");
    expect(repo.get(server.id)?.installDir).toBe("D:\\servers\\island");
  });
});
