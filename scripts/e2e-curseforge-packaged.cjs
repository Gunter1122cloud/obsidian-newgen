// Disposable hosted Windows runner only. The test binary is never released or uploaded.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { flipFuses, FuseVersion, FuseV1Options } = require("@electron/fuses");
const { _electron: electron } = require("playwright");
const { waitForOverview, quitElectronApp } = require("./e2e-launch.cjs");

async function setInspectFuse(executable, enabled) {
  await flipFuses(executable, {
    version: FuseVersion.V1,
    [FuseV1Options.EnableNodeCliInspectArguments]: enabled,
  });
}

async function run() {
  assert.equal(process.platform, "win32");
  assert.equal(process.env.GITHUB_ACTIONS, "true", "Run only on a disposable GitHub Windows runner");
  const executable = path.resolve("dist", "win-unpacked", "Obsidian Command NewGen.exe");
  assert.ok(fs.existsSync(executable), "Packaged Windows app missing");
  // DPAPI needs the real disposable runner's Windows profile, not fabricated AppData folders.
  const local = process.env.LOCALAPPDATA;
  assert.ok(local, "Windows user profile missing");
  const file = path.join(local, "ObsidianCommandNewGen", "curseforge-key.dpapi");
  assert.ok(!fs.existsSync(file), "Refuse to overwrite any existing credential");
  const env = { ...process.env, NEWGEN_CURSEFORGE_PROXY_URL: "https://proxy.invalid" };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NEWGEN_E2E_USER_DATA;

  // Playwright requires the main-process inspector. Flip only the disposable
  // test copy, after CI has verified the normal production fuse configuration.
  // The actual packaged ASAR and all app code stay unchanged.
  await setInspectFuse(executable, true);

  const withApp = async (check) => {
    const app = await electron.launch({ executablePath: executable, args: [], env });
    try {
      assert.equal(await app.evaluate(({ app: electronApp }) => electronApp.isPackaged), true);
      const page = await waitForOverview(app);
      await app.evaluate(() => {
        const original = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
          const headers = new Headers(init?.headers);
          if (url.hostname === "api.curseforge.com") {
            if (url.protocol !== "https:" || init?.redirect !== "error") {
              throw new Error("Unexpected CurseForge request transport");
            }
            const key = headers.get("x-api-key");
            if (key === "bad-test-key") return new Response(null, { status: 401 });
            if (key !== "test-only-key" && key !== "legacy-test-key") {
              return new Response(null, { status: 403 });
            }
            return Response.json({
              data: [{ id: 42, gameId: 83374, name: "Fixture", slug: "fixture", categories: [] }],
              pagination: { index: 0, pageSize: 1, totalCount: 1, resultCount: 1 },
            });
          }
          if (url.hostname === "proxy.invalid") {
            if (headers.has("x-api-key")) throw new Error("Unexpected credential on proxy request");
            return Response.json({
              ok: true,
              data: {
                items: [],
                pagination: { index: 0, pageSize: 1, totalCount: 0, resultCount: 0 },
              },
            });
          }
          return original(input, init);
        };
      });
      await check(page);
    } finally {
      await quitElectronApp(app);
    }
  };

  const status = (page) => page.evaluate(() => window.api.getCurseForgeKeyStatus());
  const search = (page) => page.evaluate(() => window.api.searchMods("fixture"));
  const assertDirect = async (page) => {
    const result = await search(page);
    assert.equal(result.ok, true);
    assert.deepEqual(
      result.data.items.map((item) => item.id),
      ["42"],
    );
  };

  try {
    await withApp(async (page) => {
      assert.deepEqual(await status(page), { ok: true, data: false });
      assert.deepEqual(await page.evaluate(() => window.api.saveCurseForgeKey("test-only-key")), {
        ok: true,
        data: true,
      });
      assert.deepEqual(await status(page), { ok: true, data: true });
      assert.ok(fs.existsSync(file));
      assert.ok(!fs.readFileSync(file, "ascii").includes("test-only-key"));
      await assertDirect(page);
      const bad = await page.evaluate(() => window.api.saveCurseForgeKey("bad-test-key"));
      assert.equal(bad.ok, false);
      assert.match(bad.error, /HTTP 401/);
      await assertDirect(page);
    });
    await withApp(async (page) => {
      assert.deepEqual(await status(page), { ok: true, data: true });
      await assertDirect(page);
      assert.deepEqual(await page.evaluate(() => window.api.removeCurseForgeKey()), { ok: true, data: false });
      assert.deepEqual(await status(page), { ok: true, data: false });
      assert.ok(!fs.existsSync(file));
      const proxy = await search(page);
      assert.equal(proxy.ok, true);
      assert.deepEqual(proxy.data.items, []);
    });

    // Reproduce the original PowerShell provisioning script using a dummy key.
    // Do not inherit PowerShell 7 module paths when invoking Windows PowerShell 5.1.
    fs.mkdirSync(path.dirname(file), { recursive: true });
    execFileSync(
      path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$ErrorActionPreference = 'Stop'; $env:PSModulePath = [IO.Path]::Combine($PSHOME, 'Modules'); Import-Module Microsoft.PowerShell.Security; ConvertTo-SecureString 'legacy-test-key' -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $env:OBSIDIAN_KEY_FILE -Encoding ascii",
      ],
      { env: { ...env, OBSIDIAN_KEY_FILE: file }, windowsHide: true, timeout: 10_000 },
    );
    await withApp(async (page) => {
      assert.deepEqual(await status(page), { ok: true, data: true });
      await assertDirect(page);
    });
    console.log("PACKAGED_CURSEFORGE_OK: real Windows DPAPI, packaged Electron IPC, simulated HTTP");
  } finally {
    await setInspectFuse(executable, false);
    fs.rmSync(file, { force: true });
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
