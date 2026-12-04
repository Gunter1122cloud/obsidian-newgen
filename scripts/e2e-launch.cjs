/**
 * Shared Electron E2E launch helpers (#12).
 *
 * - Clears ELECTRON_RUN_AS_NODE (Playwright `_electron` otherwise misbehaves).
 * - Isolates app data under a disposable NEWGEN_E2E_USER_DATA directory
 *   (skips splash and the first-run setup wizard).
 * - Emits launch diagnostics when firstWindow / overview never appears.
 */
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { _electron: electron } = require("playwright");
const { initProfileDatabase } = require("./e2e-init-profile-db.cjs");

delete process.env.ELECTRON_RUN_AS_NODE;

const projectRoot = path.resolve(__dirname, "..");

/**
 * @param {string} [label]
 * @param {{ createServers?: boolean }} [options]
 * @returns {{ profileDir: string; serversDir: string | null; runId: string; fixtureName: string; root: string }}
 */
function createE2eFixtureRoots(label = "e2e", options = {}) {
  const createServers = options.createServers !== false;
  const runId = `${Date.now()}-${process.pid}`;
  const fixtureName = `${label}-${runId}`;
  const preferAsa = process.platform === "win32";
  const root = preferAsa ? path.resolve("C:\\asa-e2e") : path.join(os.tmpdir(), "yark-e2e");
  const profileDir = path.join(root, "profiles", fixtureName);
  const serversDir = path.join(root, "servers", fixtureName);
  fs.mkdirSync(profileDir, { recursive: true });
  if (createServers) {
    fs.mkdirSync(serversDir, { recursive: true });
  }
  return {
    profileDir,
    serversDir: createServers ? serversDir : null,
    runId,
    fixtureName,
    root,
  };
}

/**
 * Seed the persisted theme family and scheme before launching the app.
 * Initializes a new isolated profile when the database does not exist yet.
 * @param {string} profileDir
 * @param {{ family: "fluent" | "plasma-breeze", scheme: "dark" | "light" }} selection
 */
function seedAppearance(profileDir, selection) {
  const dbPath = path.join(profileDir, "yark-server-manager.db");
  if (!fs.existsSync(dbPath)) {
    initProfileDatabase(dbPath);
  }

  const db = new DatabaseSync(dbPath);
  try {
    db.prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ).run(
      "appearance.v1",
      JSON.stringify({ themeFamily: selection.family, scheme: selection.scheme, panels: "auto" }),
      new Date().toISOString(),
    );
  } finally {
    db.close();
  }
}

/**
 * @param {string} root
 * @param {string} target
 */
function assertUnderFixtureRoot(root, target) {
  const relative = path.relative(root, target);
  assert.ok(
    relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative),
    `Refusing path outside fixture root: ${target}`,
  );
}

/**
 * @param {{ profileDir: string; extraEnv?: Record<string, string> }} options
 */
async function launchElectronApp(options) {
  const { profileDir, extraEnv = {} } = options;
  assert.ok(
    fs.existsSync(path.join(projectRoot, "out", "main", "index.js")),
    "Built app missing (out/main/index.js). Run `npm run build` before E2E.",
  );

  let app;
  try {
    app = await electron.launch({
      args: ["."],
      cwd: projectRoot,
      env: {
        ...process.env,
        NEWGEN_E2E_USER_DATA: profileDir,
        ...extraEnv,
      },
    });
  } catch (error) {
    const detail = error?.stack ?? String(error);
    throw new Error(`Electron failed to launch (check display / ELECTRON_RUN_AS_NODE / build).\n${detail}`);
  }

  return app;
}

/**
 * @param {import('playwright').ElectronApplication} app
 * @param {{ timeoutMs?: number }} [options]
 */
async function pageLooksLikeSplash(page) {
  try {
    return (await page.locator("[data-newgen-splash]").count()) > 0;
  } catch {
    return false;
  }
}

async function waitForOverview(app, options = {}) {
  const timeoutMs = options.timeoutMs ?? 60_000;
  const deadline = Date.now() + timeoutMs;
  let page;
  try {
    page = await app.firstWindow({ timeout: timeoutMs });
  } catch (error) {
    const windows = app.windows();
    throw new Error(
      `Electron launched but no window appeared within ${timeoutMs}ms ` +
        `(windows=${windows.length}). ${error?.message ?? error}`,
    );
  }

  while ((await pageLooksLikeSplash(page)) && Date.now() < deadline) {
    const mainCandidate = [];
    for (const win of app.windows()) {
      if (!(await pageLooksLikeSplash(win))) {
        mainCandidate.push(win);
        break;
      }
    }
    if (mainCandidate.length > 0) {
      page = mainCandidate[0];
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (await pageLooksLikeSplash(page)) {
    throw new Error(`Electron splash was still open after ${timeoutMs}ms ` + `(windows=${app.windows().length}).`);
  }

  await page.waitForLoadState("domcontentloaded");
  try {
    await page.locator("[data-overview-page]").waitFor({
      state: "visible",
      timeout: Math.max(1000, deadline - Date.now()),
    });
  } catch (error) {
    const title = await page.title().catch(() => "(title unavailable)");
    const bodySnippet = await page
      .locator("body")
      .innerText()
      .then((text) => text.slice(0, 240))
      .catch(() => "(body unavailable)");
    throw new Error(
      `Overview did not render within ${timeoutMs}ms (title=${title}). ` +
        `Body starts: ${JSON.stringify(bodySnippet)}. ${error?.message ?? error}`,
    );
  }
  return page;
}

/**
 * Auto-accept Electron dialog.showMessageBox (first button = Stop / OK).
 * @param {import('playwright').ElectronApplication} app
 */
async function autoConfirmNativeDialogs(app) {
  await app.evaluate(async ({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false });
  });
}

/**
 * @param {import('playwright').ElectronApplication} app
 * @param {{ autoConfirmQuitDialog?: boolean }} [options]
 */
async function quitElectronApp(app, options = {}) {
  if (options.autoConfirmQuitDialog) {
    await autoConfirmNativeDialogs(app);
  }
  const proc = app.process();
  const exited =
    proc == null || proc.exitCode != null ? Promise.resolve() : new Promise((resolve) => proc.once("exit", resolve));
  try {
    await app.evaluate(({ app: electronApp }) => electronApp.quit());
  } catch {
    await app.close().catch(() => {});
    return;
  }
  await Promise.race([
    exited,
    new Promise((_, reject) => setTimeout(() => reject(new Error("Electron did not quit within 20 seconds")), 20_000)),
  ]).catch(async () => {
    await app.close().catch(() => {});
  });
}

/**
 * Remove a disposable fixture directory with a few EBUSY/EPERM retries (Windows).
 * @param {string} target
 */
/**
 * Stub Electron `dialog.showOpenDialog` so PathField Browse returns `folderPath`.
 * @param {import('playwright').ElectronApplication} app
 * @param {string} folderPath
 */
async function stubFolderPicker(app, folderPath) {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [chosen],
    });
  }, folderPath);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Fill a browse-only PathField chip (#222): stub the native dialog, click Browse.
 * @param {import('playwright').ElectronApplication} app
 * @param {import('playwright').Page} page
 * @param {string} ariaLabel e.g. "Base folder"
 * @param {string} folderPath
 * @param {{ scope?: import('playwright').Locator }} [options]
 */
async function pickPathField(app, page, ariaLabel, folderPath, options = {}) {
  fs.mkdirSync(folderPath, { recursive: true });
  await stubFolderPicker(app, folderPath);
  const scope = options.scope ?? page;
  const chip = scope.getByRole("textbox", {
    name: new RegExp(`^${escapeRegExp(ariaLabel)}$`, "i"),
  });
  await chip.waitFor({ state: "visible", timeout: 10000 });
  await chip
    .locator("xpath=..")
    .getByRole("button", { name: /^Browse$/i })
    .click();
  const expectedLower = folderPath.replace(/\//g, "\\").toLowerCase();
  await page.waitForFunction(
    ({ label, expected }) => {
      const nodes = [...document.querySelectorAll('[role="textbox"][aria-label]')];
      const el = nodes.find((node) => (node.getAttribute("aria-label") || "").toLowerCase() === label.toLowerCase());
      if (!el) {
        return false;
      }
      const shown = `${el.getAttribute("title") || ""} ${el.textContent || ""}`.replace(/\//g, "\\").toLowerCase();
      return shown.includes(expected);
    },
    { label: ariaLabel, expected: expectedLower },
    { timeout: 10000 },
  );
}

/**
 * Open Settings and a category in the in-page sidebar (#298).
 * Do not click the shell Servers/Logs buttons — those labels collide.
 * @param {import('playwright').Page} page
 * @param {string} categoryLabel General | Profiles | SteamCMD | Log files | About
 */
async function openSettingsCategory(page, categoryLabel) {
  await page.getByRole("button", { name: "Settings", exact: true }).first().click();
  await page.locator("[data-settings-page]").waitFor({
    state: "visible",
    timeout: 10000,
  });
  await page
    .getByRole("navigation", { name: "Settings categories" })
    .getByRole("button", { name: categoryLabel, exact: true })
    .click();
}

/**
 * Remove a disposable fixture directory with a few EBUSY/EPERM retries (Windows).
 * @param {string} target
 */
function forceKillPid(pid, { tree = true } = {}) {
  if (process.platform !== "win32") {
    return;
  }
  const args = tree ? ["/PID", String(pid), "/F", "/T"] : ["/PID", String(pid), "/F"];
  spawnSync("taskkill", args, {
    windowsHide: true,
    stdio: "ignore",
  });
}

/**
 * List PIDs via PowerShell without interpolating paths into -Command.
 * @param {string} envName
 * @param {string} matchValue
 * @param {string} filterScript
 * @returns {number[]}
 */
function listPidsMatchingEnv(envName, matchValue, filterScript) {
  if (process.platform !== "win32") {
    return [];
  }
  try {
    const encoded = Buffer.from(filterScript, "utf16le").toString("base64");
    const listed = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NoLogo", "-NonInteractive", "-EncodedCommand", encoded],
      {
        encoding: "utf8",
        windowsHide: true,
        timeout: 10000,
        env: { ...process.env, [envName]: matchValue },
      },
    )
      .split(/\r?\n/)
      .map((line) => Number(line.trim()))
      .filter((pid) => Number.isInteger(pid) && pid > 0);
    return listed;
  } catch {
    return [];
  }
}

/**
 * Kill leftover Electron/NewGen processes from E2E runs (isolated userData or
 * fixture trees). Uses process trees so renderer/GPU helpers do not linger.
 * @param {{ quiet?: boolean }} [options]
 * @returns {number[]}
 */
function killStrayElectronApps(options = {}) {
  if (process.platform !== "win32") {
    return [];
  }
  const quiet = options.quiet === true;
  const killed = new Set();

  const electronScript = [
    "Get-CimInstance Win32_Process | Where-Object {",
    "$p = $_;",
    "$p.Name -match '^(electron|NewGen)\\.exe$'",
    "-and $null -ne $p.CommandLine",
    "-and (",
    "$p.CommandLine.Contains('NEWGEN_E2E_USER_DATA')",
    "-or $p.CommandLine.Contains('asa-e2e\\\\profiles')",
    "-or $p.CommandLine.Contains('yark-e2e\\\\profiles')",
    ")",
    "} | ForEach-Object { $_.ProcessId }",
  ].join(" ");

  for (const pid of listPidsMatchingEnv("NEWGEN_E2E_KILL_UNUSED", "1", electronScript)) {
    forceKillPid(pid, { tree: true });
    killed.add(pid);
  }

  if (!quiet && killed.size > 0) {
    console.log(`E2E_KILL_LEFTOVER killed ${killed.size} Electron process tree(s): ${[...killed].join(", ")}`);
  }
  return [...killed];
}

async function removeFixtureDir(target) {
  if (!fs.existsSync(target)) return;
  let lastError = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
      return;
    } catch (error) {
      lastError = error;
      const code = error?.code;
      if (code !== "EBUSY" && code !== "EPERM" && code !== "ENOTEMPTY") {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
    }
  }
  throw lastError;
}

/**
 * Open a workspace peer tab.
 * @param {import("playwright").Page} page
 * @param {string} name
 */
async function openWorkspaceTab(page, name) {
  const tab = page.getByRole("tab", { name, exact: true });
  await tab.waitFor({ state: "visible", timeout: 15000 });
  await tab.click();
}

module.exports = {
  projectRoot,
  createE2eFixtureRoots,
  seedAppearance,
  assertUnderFixtureRoot,
  launchElectronApp,
  waitForOverview,
  quitElectronApp,
  autoConfirmNativeDialogs,
  killStrayElectronApps,
  stubFolderPicker,
  pickPathField,
  openSettingsCategory,
  openWorkspaceTab,
  initProfileDatabase,
  removeFixtureDir,
};
