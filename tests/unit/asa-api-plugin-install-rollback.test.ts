import { createWriteStream, existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import yazl from "yazl";

const failRenameTo = vi.hoisted(() => ({ target: null as string | null }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  const rename: typeof actual.rename = async (from, to) => {
    // Fail only the staged copy moving in; the restore rename must still work.
    if (failRenameTo.target !== null && String(to) === failRenameTo.target && /[\\/]new$/.test(String(from))) {
      throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
    }
    return actual.rename(from, to);
  };
  return { ...actual, default: { ...actual, rename }, rename };
});

const { installAsaApiPluginFromZip } = await import("@backend/domains/asa-api/asa-api-plugin-install");

let root: string | null = null;

afterEach(() => {
  failRenameTo.target = null;
  if (root !== null) {
    rmSync(root, { recursive: true, force: true });
    root = null;
  }
});

async function writeZip(zipPath: string, entries: Array<{ name: string; body: string }>): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const zip = new yazl.ZipFile();
    for (const entry of entries) {
      zip.addBuffer(Buffer.from(entry.body, "utf8"), entry.name);
    }
    zip.outputStream
      .pipe(createWriteStream(zipPath))
      .on("close", () => resolve())
      .on("error", reject);
    zip.end();
  });
}

describe("asa-api-plugin-install rollback", () => {
  it("restores the previous plugin folder when the final swap fails", async () => {
    root = await mkdtemp(join(tmpdir(), "yark-asa-plugin-rb-"));
    const installDir = join(root, "install");
    const arkApi = join(installDir, "ShooterGame", "Binaries", "Win64", "ArkApi");
    const pluginDir = join(arkApi, "Plugins", "Shop");
    await mkdir(pluginDir, { recursive: true });
    await writeFile(join(pluginDir, "Shop.dll"), "old-dll");
    await writeFile(join(pluginDir, "config.json"), '{"db":"secret"}');

    const zipPath = join(root, "Shop.zip");
    await writeZip(zipPath, [{ name: "Shop/Shop.dll", body: "new-dll" }]);

    failRenameTo.target = pluginDir;
    await expect(installAsaApiPluginFromZip(installDir, zipPath)).rejects.toThrow(/previous copy is unchanged/);

    expect(readFileSync(join(pluginDir, "Shop.dll"), "utf8")).toBe("old-dll");
    expect(readFileSync(join(pluginDir, "config.json"), "utf8")).toBe('{"db":"secret"}');
    expect(readdirSync(arkApi).filter((n) => n.startsWith(".yark-plugin-swap-"))).toEqual([]);
    expect(existsSync(join(arkApi, "Disabled_Plugins", "Shop"))).toBe(false);
  });
});
