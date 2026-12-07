import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { zipDirectory } from "@backend/domains/backups/backup-archive";
import {
  extractZipPreservingConfigs,
  isOperatorConfigFile,
} from "@backend/domains/asa-api/asa-api-config-preserve";

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "asaapi-preserve-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("extractZipPreservingConfigs (audit N-H7)", () => {
  it("replaces binaries but keeps edited configs, writing the release copy as .new", async () => {
    const root = await tempDir();
    const src = join(root, "src");
    await mkdir(join(src, "ArkApi", "Plugins", "Permissions"), { recursive: true });
    await writeFile(join(src, "AsaApiLoader.exe"), "new-binary");
    await writeFile(join(src, "config.json"), '{"default":true}');
    await writeFile(join(src, "ArkApi", "Plugins", "Permissions", "config.json"), '{"perm":"default"}');
    await writeFile(join(src, "fresh.ini"), "a=1");
    const zip = join(root, "release.zip");
    await zipDirectory(src, zip);

    const win64 = join(root, "Win64");
    await mkdir(join(win64, "ArkApi", "Plugins", "Permissions"), { recursive: true });
    await writeFile(join(win64, "AsaApiLoader.exe"), "old-binary");
    await writeFile(join(win64, "config.json"), '{"operator":"mysql"}');
    await writeFile(join(win64, "ArkApi", "Plugins", "Permissions", "config.json"), '{"perm":"default"}');

    const result = await extractZipPreservingConfigs(zip, win64);

    expect(await readFile(join(win64, "AsaApiLoader.exe"), "utf8")).toBe("new-binary");
    expect(await readFile(join(win64, "config.json"), "utf8")).toBe('{"operator":"mysql"}');
    expect(await readFile(join(win64, "config.json.new"), "utf8")).toBe('{"default":true}');
    expect(await readFile(join(win64, "fresh.ini"), "utf8")).toBe("a=1");
    expect(result.preservedConfigs).toEqual(["config.json"]);
  });

  it("classifies config extensions", () => {
    expect(isOperatorConfigFile("x/config.JSON")).toBe(true);
    expect(isOperatorConfigFile("x/AsaApi.dll")).toBe(false);
  });
});
