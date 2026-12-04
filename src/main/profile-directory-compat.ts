import { existsSync } from "node:fs";
import { join } from "node:path";

/** Preserve the on-disk database name for old installs and portable backups. */
const PROFILE_DATABASE = "yark-server-manager.db";

/** Select an existing profile without moving or copying any operator data. */
export function resolveExistingProfileDirectory(
  current: string,
  appData: string,
  exists: (file: string) => boolean = existsSync,
): string {
  if (exists(join(current, PROFILE_DATABASE))) return current;

  // Packaged and unpackaged releases previously derived paths from different names.
  for (const name of ["Obsidian Command NewGen", "yark-server-manager"]) {
    const candidate = join(appData, name);
    if (candidate !== current && exists(join(candidate, PROFILE_DATABASE))) return candidate;
  }
  return current;
}
