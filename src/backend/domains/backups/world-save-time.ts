import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ServerProfile } from "@shared/types";
import { resolveWorldMapSaveDir } from "./world-snapshot";

const SAVE_FILE_RE = /\.(ark|arkrbf)$/i;

/**
 * Newest write time (epoch ms) of the map's world save files: the `.ark`
 * (with `-usestore` it holds players and tribes too) and ASA's rolling
 * `.arkrbf` copies, both rewritten on every world save. Null when unknown.
 */
export async function latestWorldSaveWriteAt(server: ServerProfile): Promise<number | null> {
  const savedArks = join(server.installDir, "ShooterGame", "Saved", "SavedArks");
  const resolved = await resolveWorldMapSaveDir(savedArks, server.map, server.mapSaveFolder);
  if (resolved === null) return null;
  let newest: number | null = null;
  for (const name of await readdir(resolved.dir)) {
    if (!SAVE_FILE_RE.test(name)) continue;
    try {
      const mtimeMs = (await stat(join(resolved.dir, name))).mtimeMs;
      if (newest === null || mtimeMs > newest) newest = mtimeMs;
    } catch {
      // rotated away mid-scan
    }
  }
  return newest;
}
