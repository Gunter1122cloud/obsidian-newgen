import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, extname, join, relative, sep } from "node:path";
import { tmpdir } from "node:os";
import {
  asaApiPluginBuildIdFromSha256,
  isAsaApiPluginBuildId,
  type AsaApiPluginLibraryEntry,
  type AsaApiPluginLibrarySource,
} from "@shared/asa-api/asa-api-plugin-fleet";
import { isAsaApiPluginName } from "@shared/asa-api/asa-api-plugin-name";
import { extractZip } from "../backups/backup-archive";
import { resolvePluginPayloadFromStaging } from "./asa-api-plugin-install";

const ENTRY_FILE = "entry.json";
const FILES_DIR = "files";
/** Runtime data a plugin writes next to itself; never part of a build. */
const SNAPSHOT_SKIP_EXTENSIONS = new Set([".log", ".db", ".sqlite", ".sqlite3", ".db-wal", ".db-shm", ".new", ".bak"]);
const SNAPSHOT_SKIP_DIRS = new Set(["logs", "log", "backup", "backups"]);
const SNAPSHOT_MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Config files, in the order the fleet view prefers them. */
const CONFIG_CANDIDATES = ["config.json", "Config.json", "config.ini", "settings.json"];

export interface AsaApiPluginFingerprint {
  dllSha256: string;
  dllSizeBytes: number;
  version: string | null;
  configFile: string | null;
  configHash: string | null;
}

async function sha256File(path: string): Promise<string> {
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}

async function readPluginInfoVersion(pluginDir: string): Promise<string | null> {
  const path = join(pluginDir, "PluginInfo.json");
  if (!existsSync(path)) return null;
  try {
    const raw = (await readFile(path, "utf8")).replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw) as { Version?: unknown };
    if (typeof parsed.Version === "number" && Number.isFinite(parsed.Version)) return String(parsed.Version);
    if (typeof parsed.Version === "string" && parsed.Version.trim().length > 0)
      return parsed.Version.trim().slice(0, 40);
    return null;
  } catch {
    return null;
  }
}

async function findConfigFile(pluginDir: string): Promise<string | null> {
  for (const name of CONFIG_CANDIDATES) {
    if (existsSync(join(pluginDir, name))) return name;
  }
  return null;
}

/** DLL hash, PluginInfo version and main config hash of one plugin folder. */
export async function fingerprintPluginDir(pluginDir: string, pluginName: string): Promise<AsaApiPluginFingerprint> {
  const dllPath = join(pluginDir, `${pluginName}.dll`);
  const [dllSha256, dllStat, version, configFile] = await Promise.all([
    sha256File(dllPath),
    stat(dllPath),
    readPluginInfoVersion(pluginDir),
    findConfigFile(pluginDir),
  ]);
  const configHash =
    configFile === null ? null : asaApiPluginBuildIdFromSha256(await sha256File(join(pluginDir, configFile)));
  return { dllSha256, dllSizeBytes: dllStat.size, version, configFile, configHash };
}

function shouldCopyIntoSnapshot(sourceRoot: string, path: string, sizeBytes: number | null): boolean {
  const rel = relative(sourceRoot, path);
  if (rel.length === 0) return true;
  const parts = rel.split(sep);
  if (parts.some((part) => SNAPSHOT_SKIP_DIRS.has(part.toLowerCase()))) return false;
  const ext = extname(path).toLowerCase();
  if (SNAPSHOT_SKIP_EXTENSIONS.has(ext)) return false;
  if (sizeBytes !== null && sizeBytes > SNAPSHOT_MAX_FILE_BYTES) return false;
  return true;
}

async function copyPluginFiles(sourceDir: string, destDir: string, snapshot: boolean): Promise<void> {
  if (!snapshot) {
    await cp(sourceDir, destDir, { recursive: true });
    return;
  }
  await mkdir(destDir, { recursive: true });
  const walk = async (from: string, to: string): Promise<void> => {
    for (const entry of await readdir(from, { withFileTypes: true })) {
      const src = join(from, entry.name);
      const dest = join(to, entry.name);
      if (entry.isDirectory()) {
        if (!shouldCopyIntoSnapshot(sourceDir, src, null)) continue;
        await mkdir(dest, { recursive: true });
        await walk(src, dest);
      } else if (entry.isFile()) {
        const size = (await stat(src)).size;
        if (!shouldCopyIntoSnapshot(sourceDir, src, size)) continue;
        await cp(src, dest);
      }
    }
  };
  await walk(sourceDir, destDir);
}

function parseEntry(raw: unknown, pluginName: string, buildId: string): AsaApiPluginLibraryEntry | null {
  if (raw === null || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (value.pluginName !== pluginName || value.buildId !== buildId) return null;
  if (typeof value.dllSha256 !== "string" || asaApiPluginBuildIdFromSha256(value.dllSha256) !== buildId) return null;
  return {
    pluginName,
    buildId,
    dllSha256: value.dllSha256,
    version: typeof value.version === "string" ? value.version : null,
    dllSizeBytes: typeof value.dllSizeBytes === "number" ? value.dllSizeBytes : 0,
    addedAtUtc: typeof value.addedAtUtc === "string" ? value.addedAtUtc : "",
    source: value.source === "server-snapshot" ? "server-snapshot" : "zip",
    sourceLabel: typeof value.sourceLabel === "string" ? value.sourceLabel : "",
  };
}

/**
 * On-disk library of AsaApi plugin builds:
 * `<root>/<PluginName>/<buildId>/{entry.json, files/…}`.
 * A build is added once; adding the same DLL again returns the existing entry.
 */
export class AsaApiPluginLibrary {
  constructor(
    private readonly root: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  rootDir(): string {
    return this.root;
  }

  private buildDir(pluginName: string, buildId: string): string {
    if (!isAsaApiPluginName(pluginName)) throw new Error("Invalid plugin name");
    if (!isAsaApiPluginBuildId(buildId)) throw new Error("Invalid plugin build id");
    return join(this.root, pluginName, buildId);
  }

  /** Folder holding the plugin files of one build (`<Name>.dll` etc.). */
  filesDir(pluginName: string, buildId: string): string {
    return join(this.buildDir(pluginName, buildId), FILES_DIR);
  }

  async get(pluginName: string, buildId: string): Promise<AsaApiPluginLibraryEntry | null> {
    const dir = this.buildDir(pluginName, buildId);
    const entryPath = join(dir, ENTRY_FILE);
    if (!existsSync(entryPath) || !existsSync(join(dir, FILES_DIR, `${pluginName}.dll`))) return null;
    try {
      return parseEntry(JSON.parse(await readFile(entryPath, "utf8")), pluginName, buildId);
    } catch {
      return null;
    }
  }

  /** All builds of one plugin, newest first. */
  async list(pluginName: string): Promise<AsaApiPluginLibraryEntry[]> {
    if (!isAsaApiPluginName(pluginName)) return [];
    const pluginDir = join(this.root, pluginName);
    if (!existsSync(pluginDir)) return [];
    const out: AsaApiPluginLibraryEntry[] = [];
    for (const entry of await readdir(pluginDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !isAsaApiPluginBuildId(entry.name)) continue;
      const found = await this.get(pluginName, entry.name);
      if (found !== null) out.push(found);
    }
    out.sort((a, b) => b.addedAtUtc.localeCompare(a.addedAtUtc));
    return out;
  }

  /** Plugin names that have at least one folder in the library. */
  async pluginNames(): Promise<string[]> {
    if (!existsSync(this.root)) return [];
    const names: string[] = [];
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      if (entry.isDirectory() && isAsaApiPluginName(entry.name)) names.push(entry.name);
    }
    return names;
  }

  /**
   * Copy a plugin folder into the library. `snapshot` skips runtime data
   * (logs, databases, `.new` files, files over 50 MB) taken from a live server.
   */
  async addFromDir(
    sourceDir: string,
    pluginName: string,
    source: AsaApiPluginLibrarySource,
    sourceLabel: string,
  ): Promise<AsaApiPluginLibraryEntry> {
    if (!isAsaApiPluginName(pluginName)) throw new Error("Invalid plugin name");
    const fingerprint = await fingerprintPluginDir(sourceDir, pluginName);
    const buildId = asaApiPluginBuildIdFromSha256(fingerprint.dllSha256);
    const existing = await this.get(pluginName, buildId);
    if (existing !== null) return existing;

    const finalDir = this.buildDir(pluginName, buildId);
    await mkdir(join(this.root, pluginName), { recursive: true });
    const tempDir = await mkdtemp(join(this.root, pluginName, `.adding-${buildId}-`));
    try {
      await copyPluginFiles(sourceDir, join(tempDir, FILES_DIR), source === "server-snapshot");
      const entry: AsaApiPluginLibraryEntry = {
        pluginName,
        buildId,
        dllSha256: fingerprint.dllSha256,
        version: fingerprint.version,
        dllSizeBytes: fingerprint.dllSizeBytes,
        addedAtUtc: this.now().toISOString(),
        source,
        sourceLabel: sourceLabel.slice(0, 200),
      };
      await writeFile(join(tempDir, ENTRY_FILE), `${JSON.stringify(entry, null, 2)}\n`, "utf8");
      if (existsSync(finalDir)) {
        // A broken earlier copy (no entry or no DLL): replace it.
        await rm(finalDir, { recursive: true, force: true });
      }
      await rename(tempDir, finalDir);
      return entry;
    } catch (error) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  /** Add the plugin from a zip (same layouts as the per-server Add zip). */
  async addFromZip(zipPath: string): Promise<AsaApiPluginLibraryEntry> {
    const staging = await mkdtemp(join(tmpdir(), "newgen-plugin-library-"));
    try {
      await extractZip(zipPath, staging);
      const payload = await resolvePluginPayloadFromStaging(staging);
      return await this.addFromDir(payload.sourceDir, payload.pluginName, "zip", basename(zipPath));
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async remove(pluginName: string, buildId: string): Promise<void> {
    await rm(this.buildDir(pluginName, buildId), { recursive: true, force: true });
  }
}
