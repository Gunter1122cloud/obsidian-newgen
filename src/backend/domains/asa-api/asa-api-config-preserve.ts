import { randomBytes } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";
import { extractZip } from "../backups/backup-archive";

/** File types an operator edits by hand inside the AsaApi tree. */
const OPERATOR_CONFIG_EXTENSIONS = new Set([".json", ".ini", ".cfg", ".conf", ".yaml", ".yml", ".toml"]);

export function isOperatorConfigFile(path: string): boolean {
  return OPERATOR_CONFIG_EXTENSIONS.has(extname(path).toLowerCase());
}

export interface PreservingExtractResult {
  /** Relative paths of operator configs that were kept; the archive copy went to `<file>.new`. */
  preservedConfigs: string[];
}

async function listFiles(root: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) out.push(full);
    }
  };
  await walk(root);
  return out;
}

async function sameContent(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([readFile(a), readFile(b)]);
  return left.equals(right);
}

/**
 * Extract an archive over `destDir` without clobbering operator-edited
 * configs: binaries are replaced, but an existing config file whose content
 * differs from the archive copy is kept, and the archive copy is written next
 * to it as `<file>.new` for the operator to compare.
 */
export async function extractZipPreservingConfigs(zipPath: string, destDir: string): Promise<PreservingExtractResult> {
  const staging = join(dirname(destDir), `.yark-extract-${randomBytes(6).toString("hex")}`);
  const preservedConfigs: string[] = [];
  await mkdir(staging, { recursive: true });
  try {
    await extractZip(zipPath, staging);
    for (const staged of await listFiles(staging)) {
      const rel = relative(staging, staged);
      const target = join(destDir, rel);
      await mkdir(dirname(target), { recursive: true });
      if (isOperatorConfigFile(target) && existsSync(target)) {
        if (await sameContent(staged, target)) continue;
        await copyFile(staged, `${target}.new`);
        preservedConfigs.push(rel);
        continue;
      }
      await copyFile(staged, target);
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return { preservedConfigs };
}
