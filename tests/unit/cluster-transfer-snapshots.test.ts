import { mkdir, mkdtemp, readdir, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ClusterTransferSnapshotter } from "@backend/domains/backups/cluster-transfer-snapshots";

const PLAYER = "0002abcdef0123456789abcdef012345";

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "transfer-snap-"));
  const cluster = join(root, "clusters", "Kova");
  const snapshots = join(root, "snapshots");
  await mkdir(cluster, { recursive: true });
  // scanMs 0: every call scans
  const snapper = new ClusterTransferSnapshotter(snapshots, {}, 0);
  return { cluster, snapshots, snapper };
}

async function writeAt(file: string, content: string, seconds: number): Promise<void> {
  await writeFile(file, content);
  await utimes(file, seconds, seconds);
}

async function copies(snapshots: string): Promise<string[]> {
  try {
    return await readdir(join(snapshots, "Kova", PLAYER));
  } catch {
    return [];
  }
}

describe("ClusterTransferSnapshotter", () => {
  it("seeds on the first pass and copies nothing", async () => {
    const { cluster, snapshots, snapper } = await setup();
    await writeAt(join(cluster, PLAYER), "upload", 1_000);
    await snapper.maybeScan("Kova", cluster);
    await snapper.maybeScan("Kova", cluster);
    expect(await copies(snapshots)).toEqual([]);
  });

  it("copies a changed file once it is stable, never a file still being written", async () => {
    const { cluster, snapshots, snapper } = await setup();
    await writeAt(join(cluster, PLAYER), "old", 1_000);
    await snapper.maybeScan("Kova", cluster);
    await writeAt(join(cluster, PLAYER), "new upload part", 2_000);
    await snapper.maybeScan("Kova", cluster); // changed: not stable yet
    expect(await copies(snapshots)).toEqual([]);
    await writeAt(join(cluster, PLAYER), "new upload done", 3_000);
    await snapper.maybeScan("Kova", cluster); // changed again
    expect(await copies(snapshots)).toEqual([]);
    await snapper.maybeScan("Kova", cluster); // stable now
    expect(await copies(snapshots)).toHaveLength(1);
    await snapper.maybeScan("Kova", cluster); // same mtime: no second copy
    expect(await copies(snapshots)).toHaveLength(1);
  });

  it("skips emptied (downloaded) files", async () => {
    const { cluster, snapshots, snapper } = await setup();
    await writeAt(join(cluster, PLAYER), "upload", 1_000);
    await snapper.maybeScan("Kova", cluster);
    await writeAt(join(cluster, PLAYER), "", 2_000);
    await snapper.maybeScan("Kova", cluster);
    await snapper.maybeScan("Kova", cluster);
    expect(await copies(snapshots)).toEqual([]);
  });

  it("keeps the newest ten copies per player", async () => {
    const { cluster, snapshots, snapper } = await setup();
    const now = Math.floor(Date.now() / 1000);
    await writeAt(join(cluster, PLAYER), "seed", now - 100);
    await snapper.maybeScan("Kova", cluster);
    for (let i = 0; i < 12; i += 1) {
      await writeAt(join(cluster, PLAYER), `upload ${i}`, now - 50 + i);
      await snapper.maybeScan("Kova", cluster);
      await snapper.maybeScan("Kova", cluster);
    }
    expect(await copies(snapshots)).toHaveLength(10);
  });

  it("does not throw when the cluster folder is missing", async () => {
    const { snapshots, snapper } = await setup();
    await expect(snapper.maybeScan("Kova", join(snapshots, "missing"))).resolves.toBeUndefined();
  });
});
