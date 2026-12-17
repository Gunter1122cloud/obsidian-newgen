import { mkdir, mkdtemp, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { latestWorldSaveWriteAt } from "@backend/domains/backups/world-save-time";
import type { ServerProfile } from "@shared/types";

function profile(installDir: string, map: string): ServerProfile {
  return {
    id: "srv",
    name: "Ragnarok",
    map,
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
    extraArgs: [],
    mods: [],
    createdAt: "2026-12-17T00:00:00.000Z",
    updatedAt: "2026-12-17T00:00:00.000Z",
  };
}

describe("latestWorldSaveWriteAt", () => {
  it("returns the newest .ark / .arkrbf write in the map save folder", async () => {
    const root = await mkdtemp(join(tmpdir(), "world-save-time-"));
    const dir = join(root, "ShooterGame", "Saved", "SavedArks", "Ragnarok_WP");
    await mkdir(dir, { recursive: true });
    const files: Array<[string, number]> = [
      ["Ragnarok_WP.ark", 1_000],
      ["Ragnarok_WP.arkrbf", 3_000],
      ["0002abc.arktributetribe", 9_000],
    ];
    for (const [name, at] of files) {
      await writeFile(join(dir, name), "x");
      await utimes(join(dir, name), at, at);
    }
    expect(await latestWorldSaveWriteAt(profile(root, "Ragnarok_WP"))).toBe(3_000_000);
  });

  it("returns null when the save folder is missing", async () => {
    const root = await mkdtemp(join(tmpdir(), "world-save-time-"));
    expect(await latestWorldSaveWriteAt(profile(root, "Ragnarok_WP"))).toBeNull();
  });
});
