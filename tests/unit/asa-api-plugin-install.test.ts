import { createWriteStream } from "node:fs";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";
import yazl from "yazl";
import {
  installAsaApiPluginFromZip,
  resolvePluginPayloadFromStaging,
} from "@backend/domains/asa-api/asa-api-plugin-install";

let root: string | null = null;

afterEach(() => {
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

describe("asa-api-plugin-install", () => {
  it("resolves a single plugin folder with matching dll", async () => {
    root = await mkdtemp(join(tmpdir(), "yark-asa-plugin-stage-"));
    const pluginDir = join(root, "AdvancedMessages");
    await mkdir(pluginDir, { recursive: true });
    await writeFile(join(pluginDir, "AdvancedMessages.dll"), "x");
    await writeFile(join(pluginDir, "config.json"), "{}");

    const payload = await resolvePluginPayloadFromStaging(root);
    expect(payload.pluginName).toBe("AdvancedMessages");
    expect(payload.flatLayout).toBe(false);
  });

  it("installs a foldered plugin zip into ArkApi\\Plugins", async () => {
    root = await mkdtemp(join(tmpdir(), "yark-asa-plugin-inst-"));
    const installDir = join(root, "install");
    const zipPath = join(root, "AdvancedMessages.zip");
    await writeZip(zipPath, [
      { name: "AdvancedMessages/AdvancedMessages.dll", body: "dll" },
      { name: "AdvancedMessages/config.json", body: "{}" },
    ]);

    const status = await installAsaApiPluginFromZip(installDir, zipPath);
    expect(status.plugins).toHaveLength(1);
    expect(status.plugins[0]?.name).toBe("AdvancedMessages");
    expect(status.plugins[0]?.enabled).toBe(true);
    expect(
      existsSync(
        join(
          installDir,
          "ShooterGame",
          "Binaries",
          "Win64",
          "ArkApi",
          "Plugins",
          "AdvancedMessages",
          "AdvancedMessages.dll",
        ),
      ),
    ).toBe(true);
  });

  it("reinstall keeps the operator's config and data files and replaces binaries", async () => {
    root = await mkdtemp(join(tmpdir(), "yark-asa-plugin-re-"));
    const installDir = join(root, "install");
    const pluginDir = join(installDir, "ShooterGame", "Binaries", "Win64", "ArkApi", "Plugins", "Shop");
    await mkdir(join(pluginDir, "data"), { recursive: true });
    await writeFile(join(pluginDir, "Shop.dll"), "old-dll");
    await writeFile(join(pluginDir, "Old.pdb"), "old-pdb");
    await writeFile(join(pluginDir, "config.json"), '{"db":"secret"}');
    await writeFile(join(pluginDir, "data", "shop.db"), "rows");
    await writeFile(join(pluginDir, "readme.txt"), "old readme");

    const zipPath = join(root, "Shop.zip");
    await writeZip(zipPath, [
      { name: "Shop/Shop.dll", body: "new-dll" },
      { name: "Shop/config.json", body: '{"db":""}' },
      { name: "Shop/readme.txt", body: "new readme" },
    ]);

    await installAsaApiPluginFromZip(installDir, zipPath);

    expect(readFileSync(join(pluginDir, "Shop.dll"), "utf8")).toBe("new-dll");
    expect(existsSync(join(pluginDir, "Old.pdb"))).toBe(false);
    expect(readFileSync(join(pluginDir, "config.json"), "utf8")).toBe('{"db":"secret"}');
    expect(readFileSync(join(pluginDir, "config.json.new"), "utf8")).toBe('{"db":""}');
    expect(readFileSync(join(pluginDir, "data", "shop.db"), "utf8")).toBe("rows");
    expect(readFileSync(join(pluginDir, "readme.txt"), "utf8")).toBe("new readme");
    const arkApi = join(installDir, "ShooterGame", "Binaries", "Win64", "ArkApi");
    expect(readdirSync(arkApi).filter((n) => n.startsWith(".yark-plugin-swap-"))).toEqual([]);
  });

  it("reinstall of a parked plugin keeps its config and stays disabled (N-L10)", async () => {
    root = await mkdtemp(join(tmpdir(), "yark-asa-plugin-park-"));
    const installDir = join(root, "install");
    const arkApi = join(installDir, "ShooterGame", "Binaries", "Win64", "ArkApi");
    const parked = join(arkApi, "Disabled_Plugins", "Shop");
    await mkdir(parked, { recursive: true });
    await writeFile(join(parked, "Shop.dll"), "old-dll");
    await writeFile(join(parked, "config.json"), '{"db":"secret"}');

    const zipPath = join(root, "Shop.zip");
    await writeZip(zipPath, [{ name: "Shop/Shop.dll", body: "new-dll" }]);

    const status = await installAsaApiPluginFromZip(installDir, zipPath);
    expect(status.plugins).toHaveLength(1);
    expect(status.plugins[0]?.enabled).toBe(false);
    expect(existsSync(join(arkApi, "Plugins", "Shop"))).toBe(false);
    expect(readFileSync(join(parked, "Shop.dll"), "utf8")).toBe("new-dll");
    expect(readFileSync(join(parked, "config.json"), "utf8")).toBe('{"db":"secret"}');
    expect(existsSync(join(parked, "config.json.new"))).toBe(false);
  });

  it("installs a flat zip with a single dll at the root", async () => {
    root = await mkdtemp(join(tmpdir(), "yark-asa-plugin-flat-"));
    const installDir = join(root, "install");
    const zipPath = join(root, "flat.zip");
    await writeZip(zipPath, [
      { name: "CrossChat.dll", body: "dll" },
      { name: "config.json", body: "{}" },
    ]);

    const status = await installAsaApiPluginFromZip(installDir, zipPath);
    expect(status.plugins[0]?.name).toBe("CrossChat");
    expect(
      existsSync(
        join(installDir, "ShooterGame", "Binaries", "Win64", "ArkApi", "Plugins", "CrossChat", "CrossChat.dll"),
      ),
    ).toBe(true);
  });

  it("replaces an existing Plugins folder of the same name", async () => {
    root = await mkdtemp(join(tmpdir(), "yark-asa-plugin-replace-"));
    const installDir = join(root, "install");
    const firstZip = join(root, "v1.zip");
    const secondZip = join(root, "v2.zip");
    await writeZip(firstZip, [
      { name: "ArkShop/ArkShop.dll", body: "v1" },
      { name: "ArkShop/config.json", body: "{}" },
    ]);
    await writeZip(secondZip, [
      { name: "ArkShop/ArkShop.dll", body: "v2-dll" },
      { name: "ArkShop/config.json", body: '{"n":2}' },
    ]);

    await installAsaApiPluginFromZip(installDir, firstZip);
    const status = await installAsaApiPluginFromZip(installDir, secondZip);
    expect(status.plugins).toHaveLength(1);
    expect(status.plugins[0]?.name).toBe("ArkShop");
    const dllPath = join(installDir, "ShooterGame", "Binaries", "Win64", "ArkApi", "Plugins", "ArkShop", "ArkShop.dll");
    expect(await readFile(dllPath, "utf8")).toBe("v2-dll");
  });
});
