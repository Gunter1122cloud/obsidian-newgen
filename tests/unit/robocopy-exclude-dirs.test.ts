import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { robocopyExcludeDirArgs, robocopyTree } from "@backend/domains/updates/robocopy-tree";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("robocopy /XD arguments (audit N-M5)", () => {
  it("expands relative subtree excludes to full source and dest paths", () => {
    expect(robocopyExcludeDirArgs("C:\\cache", "D:\\srv", ["ShooterGame\\Saved", "logs", "E:\\abs"])).toEqual([
      "C:\\cache\\ShooterGame\\Saved",
      "D:\\srv\\ShooterGame\\Saved",
      "logs",
      "E:\\abs",
    ]);
  });

  it.runIf(process.platform === "win32")("really skips ShooterGame\\Saved in a robocopy run", async () => {
    const root = await mkdtemp(join(tmpdir(), "robocopy-xd-"));
    dirs.push(root);
    const cache = join(root, "cache");
    const install = join(root, "install");
    await mkdir(join(cache, "ShooterGame", "Saved", "Config"), { recursive: true });
    await mkdir(join(cache, "ShooterGame", "Binaries"), { recursive: true });
    await writeFile(join(cache, "ShooterGame", "Saved", "Config", "Game.ini"), "from-cache");
    await writeFile(join(cache, "ShooterGame", "Binaries", "server.exe"), "new");
    await mkdir(join(install, "ShooterGame", "Saved", "Config"), { recursive: true });
    await writeFile(join(install, "ShooterGame", "Saved", "Config", "Game.ini"), "operator");

    await robocopyTree(cache, install, { excludeDirs: ["ShooterGame\\Saved"], threads: 1 });

    expect(await readFile(join(install, "ShooterGame", "Saved", "Config", "Game.ini"), "utf8")).toBe("operator");
    expect(existsSync(join(install, "ShooterGame", "Binaries", "server.exe"))).toBe(true);
  });
});
