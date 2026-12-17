import { copyFile, mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";

/**
 * Keeps small copies of cross-ARK transfer files (uploaded characters,
 * dinos and items) so a character that vanishes between upload and download
 * can be put back by hand. Copies are taken only once a file has been stable
 * for one scan, so a half-written upload is never captured. Read-only towards
 * the cluster folder: it never writes, moves or deletes the live files.
 */

const TRANSFER_SNAPSHOT_SCAN_MS = 30_000;
const TRANSFER_SNAPSHOTS_PER_PLAYER = 10;
const TRANSFER_SNAPSHOT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const PLAYER_FILE_RE = /^[a-z0-9_-]{8,64}$/i;

interface Seen {
  mtimeMs: number;
  size: number;
  /** mtime already copied (or seeded) — copy only when this changes. */
  capturedMtimeMs: number;
}

export interface TransferSnapshotDeps {
  onError?(message: string): void;
}

export class ClusterTransferSnapshotter {
  private readonly seen = new Map<string, Map<string, Seen>>();
  private readonly lastScanAt = new Map<string, number>();
  private readonly running = new Set<string>();

  constructor(
    private readonly snapshotRoot: string,
    private readonly deps: TransferSnapshotDeps = {},
    private readonly scanMs = TRANSFER_SNAPSHOT_SCAN_MS,
  ) {}

  /** Scan one cluster folder if its interval elapsed. Never throws. */
  async maybeScan(clusterId: string, clusterPath: string): Promise<void> {
    const now = Date.now();
    const last = this.lastScanAt.get(clusterPath);
    if (last !== undefined && now - last < this.scanMs) return;
    if (this.running.has(clusterPath)) return;
    this.lastScanAt.set(clusterPath, now);
    this.running.add(clusterPath);
    try {
      await this.scan(clusterId, clusterPath);
    } catch (error) {
      this.deps.onError?.(error instanceof Error ? error.message : String(error));
    } finally {
      this.running.delete(clusterPath);
    }
  }

  private async scan(clusterId: string, clusterPath: string): Promise<void> {
    let names: string[];
    try {
      names = (await readdir(clusterPath, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && PLAYER_FILE_RE.test(entry.name))
        .map((entry) => entry.name);
    } catch {
      return; // share offline / folder missing: try again next interval
    }
    const firstPass = !this.seen.has(clusterPath);
    const previous = this.seen.get(clusterPath) ?? new Map<string, Seen>();
    const next = new Map<string, Seen>();
    for (const name of names) {
      let info;
      try {
        info = await stat(join(clusterPath, name));
      } catch {
        continue;
      }
      const prior = previous.get(name);
      const entry: Seen = {
        mtimeMs: info.mtimeMs,
        size: info.size,
        // First pass only seeds: existing files are not copied on manager start.
        capturedMtimeMs: firstPass ? info.mtimeMs : (prior?.capturedMtimeMs ?? 0),
      };
      next.set(name, entry);
      const stable = prior !== undefined && prior.mtimeMs === info.mtimeMs && prior.size === info.size;
      if (!firstPass && stable && info.size > 0 && entry.capturedMtimeMs !== info.mtimeMs) {
        if (await this.capture(clusterId, clusterPath, name, info.mtimeMs)) {
          entry.capturedMtimeMs = info.mtimeMs;
        }
      }
    }
    this.seen.set(clusterPath, next);
  }

  private async capture(clusterId: string, clusterPath: string, name: string, mtimeMs: number): Promise<boolean> {
    const dir = join(this.snapshotRoot, safeSegment(clusterId), name);
    const stamp = new Date(mtimeMs).toISOString().replace(/[:.]/g, "-");
    try {
      await mkdir(dir, { recursive: true });
      await copyFile(join(clusterPath, name), join(dir, `${stamp}.bin`));
      await this.prune(dir);
      return true;
    } catch (error) {
      this.deps.onError?.(
        `Transfer snapshot of ${name} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  private async prune(dir: string): Promise<void> {
    const files = (await readdir(dir)).filter((file) => file.endsWith(".bin")).sort();
    const cutoff = Date.now() - TRANSFER_SNAPSHOT_MAX_AGE_MS;
    const keep = new Set(files.slice(-TRANSFER_SNAPSHOTS_PER_PLAYER));
    for (const file of files) {
      const full = join(dir, file);
      let old = false;
      try {
        old = (await stat(full)).mtimeMs < cutoff;
      } catch {
        continue;
      }
      // Always keep the newest copy, even if it is old.
      if (file === files[files.length - 1]) continue;
      if (!keep.has(file) || old) await rm(full, { force: true });
    }
  }
}

function safeSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 64) || "cluster";
}
