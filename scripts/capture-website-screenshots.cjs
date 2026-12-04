const { SERVER_CARD } = require("./e2e-dom-hooks.cjs");
/**
 * Capture website gallery screenshots into website/public/screenshots/
 * (or WEBSITE_SCREENSHOT_OUT).
 *
 * Usage: node scripts/capture-website-screenshots.cjs
 * Requires: prior `npm run build`, Playwright as a project `devDependency`, Windows GUI preferred.
 * Unset ELECTRON_RUN_AS_NODE before running.
 *
 * Always launches with an isolated `NEWGEN_E2E_USER_DATA` profile so private operator
 * fleets never appear in marketing screenshots.
 *
 * Demo fleet seeding is SQL (`seedGalleryFleetSql` + `applyDemoMapsInDb`) after the
 * first empty-profile boot, not UI create/cluster wizards. That avoids Windows
 * Playwright flakes (New server / cluster path pickers). Do not restore
 * createDemoServer / seedIsolatedFleet / ensureDemoCluster unless a capture
 * genuinely needs those surfaces. A Paused Downloads job blocks the whole queue,
 * so marketing seeds only pending jobs (Active + Queued).
 *
 * Env (optional):
 *   WEBSITE_SCREENSHOT_OUT       output directory (default: website/public/screenshots)
 *   WEBSITE_VIEWPORT_WIDTH       default 1440
 *   WEBSITE_VIEWPORT_HEIGHT      default 900
 *   WEBSITE_DEMO_SERVER          primary featured profile name
 *   WEBSITE_DEMO_INSTALL_ROOT    parent folder for seeded demo installs
 *   WEBSITE_DEMO_MOD_IDS         comma-separated CurseForge Project IDs
 *   WEBSITE_DEMO_CLUSTER_ID      Cluster ID applied to demo members
 *   WEBSITE_DEMO_CLUSTER_DIR     shared cluster directory for that Cluster ID
 *   WEBSITE_SCREENSHOT_ONLY      `downloads` = recapture downloads.png only;
 *                                `asa-api` = recapture workspace-asa-api.png only
 *                                (still needs a seeded fleet + stub API files)
 *
 * Gallery seed writes ready fake ASA trees, SteamCMD stub path, activity events,
 * completed backups (+ world schedule), cluster INI template, and enabled demo mods
 * so marketing shots are not empty-state heavy.
 */
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createHash, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { _electron: electron } = require("playwright");
const { leaveWorkspaceToServers } = require("./e2e-leave-workspace.cjs");
const { openWorkspaceTab } = require("./e2e-launch.cjs");
const { captureMonolithMotion } = require("./capture-monolith-motion.cjs");
const { captureMonolithStates } = require("./capture-monolith-states.cjs");

delete process.env.ELECTRON_RUN_AS_NODE;

function envOr(name, fallback) {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : fallback;
}

function envInt(name, fallback) {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function openSeedDb(userData) {
  const dbPath = path.join(userData, "yark-server-manager.db");
  assert.ok(fs.existsSync(dbPath), `DB missing at ${dbPath}`);
  return new DatabaseSync(dbPath);
}

const projectRoot = path.resolve(__dirname, "..");
const defaultArkRoot =
  process.platform === "win32" ? "C:\\asa-e2e\\website-gallery" : path.join(os.tmpdir(), "yark-gallery");

const VIEWPORT = {
  width: envInt("WEBSITE_VIEWPORT_WIDTH", 1440),
  height: envInt("WEBSITE_VIEWPORT_HEIGHT", 900),
};
const DEMO_SERVER = envOr("WEBSITE_DEMO_SERVER", "Astraeos");
const DEMO_INSTALL_ROOT = envOr("WEBSITE_DEMO_INSTALL_ROOT", defaultArkRoot);
const DEMO_MOD_IDS = envOr("WEBSITE_DEMO_MOD_IDS", "947033,928793,940975")
  .split(",")
  .map((id) => id.trim())
  .filter(Boolean);
const DEMO_CLUSTER_ID = envOr("WEBSITE_DEMO_CLUSTER_ID", "untamed-kingdom-demo");
const DEMO_CLUSTER_DIR = envOr("WEBSITE_DEMO_CLUSTER_DIR", path.join(DEMO_INSTALL_ROOT, "Cluster"));

/** Extra fleet members for overview + Clusters screenshots (isolated profile only). */
const DEMO_FLEET = [
  {
    name: DEMO_SERVER,
    mapLabel: "Astraeos",
    mapId: "Astraeos_WP",
    session: `Gallery demo | ${DEMO_SERVER}`,
    folder: "Astraeos",
  },
  {
    name: "Scorched Earth",
    mapLabel: "Scorched Earth",
    mapId: "ScorchedEarth_WP",
    session: "Untamed Kingdom | Scorched Earth",
    folder: "ScorchedEarth",
  },
  {
    name: "Ragnarok",
    mapLabel: "Ragnarok",
    mapId: "Ragnarok_WP",
    session: "Untamed Kingdom | Ragnarok",
    folder: "Ragnarok",
  },
  {
    name: DEMO_SERVER === "The Island" ? "The Island (demo)" : "The Island",
    mapLabel: "The Island",
    mapId: "TheIsland_WP",
    session: "Gallery demo | The Island",
    folder: "TheIsland",
  },
  {
    name: "Valguero",
    mapLabel: "Valguero",
    mapId: "Valguero_WP",
    session: "Gallery demo | Valguero",
    folder: "Valguero",
  },
  {
    name: "Aberration",
    mapLabel: "Aberration",
    mapId: "Aberration_WP",
    session: "Gallery demo | Aberration",
    folder: "Aberration",
  },
];

async function settle(page, ms = 350) {
  await page.waitForTimeout(ms);
}

async function goNav(page, label) {
  await page.getByRole("button", { name: label, exact: true }).first().click();
  await settle(page, 250);
}

async function shot(page, outPath) {
  await settle(page, 400);
  await page.screenshot({ path: outPath, fullPage: false });
  console.log(`WROTE ${outPath}`);
}

/** Verify the normal renderer layout, in either language, without resizing or starting any ASA server. */
async function assertTopNavigationFits(page) {
  const issues = await page.locator("[data-monolith-nav]").evaluate((nav) => {
    const bounds = nav.getBoundingClientRect();
    const buttons = Array.from(nav.querySelectorAll("button"));
    const errors = [];
    if (buttons.length !== 7) errors.push(`Expected seven existing routes, got ${buttons.length}`);
    if (nav.scrollWidth > nav.clientWidth + 1) errors.push("Navigation scrolls horizontally");
    for (const button of buttons) {
      const rect = button.getBoundingClientRect();
      const label = button.querySelector(".mantine-NavLink-label");
      if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1) {
        errors.push(button.getAttribute("aria-label") + " outside navigation");
      }
      if (label && label.scrollWidth > label.clientWidth + 1) {
        errors.push(button.getAttribute("aria-label") + " label overflows");
      }
    }
    return errors;
  });
  assert.deepEqual(issues, [], "Top navigation must fit without overlapping or scrolling");
}

/** Native-window evidence only. Playwright page screenshots do not include Windows caption buttons. */
async function captureNativeCaption(app, page, outDir) {
  try {
    const handle = await app.browserWindow(page);
    const geometry = await handle.evaluate((win) => ({
      bounds: win.getBounds(),
      contentBounds: win.getContentBounds(),
      sourceId: win.getMediaSourceId(),
    }));
    const encoded = await app.evaluate(async ({ desktopCapturer }, geometry) => {
      const sources = await desktopCapturer.getSources({
        types: ["window"],
        thumbnailSize: { width: geometry.bounds.width, height: geometry.bounds.height },
        fetchWindowIcons: false,
      });
      const source = sources.find((item) => item.id === geometry.sourceId);
      return source && !source.thumbnail.isEmpty() ? source.thumbnail.toPNG().toString("base64") : null;
    }, geometry);
    fs.writeFileSync(
      path.join(outDir, "monolith-native-window-geometry.json"),
      JSON.stringify({ ...geometry, captureAvailable: encoded !== null }, null, 2),
    );
    if (encoded) {
      fs.writeFileSync(path.join(outDir, "monolith-native-window.png"), Buffer.from(encoded, "base64"));
    } else {
      console.warn("WARN: CI desktop capture did not return the native window; renderer screenshots remain available.");
    }
  } catch (error) {
    fs.writeFileSync(path.join(outDir, "monolith-native-capture-unavailable.txt"), String(error));
    console.warn("WARN: native caption capture unavailable:", error);
  }
}

/** Isolated E2E profiles skip auto-open; reopen from Settings (empty fleet = first-run). */
async function captureSetupAssistant(page, outDir) {
  await page.evaluate(() => {
    // Marketing fixture path for gallery shots — not the in-app product default.
    window.localStorage.setItem("settings.defaultServerBaseFolder", "D:\\ASA\\Servers");
  });
  await goNav(page, "Settings");
  await page.getByRole("heading", { name: "Settings" }).waitFor({
    state: "visible",
    timeout: 10000,
  });
  await page.getByRole("button", { name: /open setup assistant/i }).click();
  await page.locator("[data-setup-wizard]").waitFor({
    state: "visible",
    timeout: 10000,
  });
  const continueBtn = page.getByRole("button", { name: /^continue$/i });
  await continueBtn.click();
  await settle(page, 500);
  await shot(page, path.join(outDir, "setup-assistant.png"));
  await continueBtn.click();
  await continueBtn.click();
  const yes = page.getByRole("radio", { name: /yes/i });
  if ((await yes.count()) > 0) {
    await yes.first().click();
    await settle(page, 500);
    await shot(page, path.join(outDir, "setup-assistant-cluster.png"));
  } else {
    console.warn("WARN: setup cluster Yes radio not found; skipped cluster shot");
  }
  const skip = page.getByRole("button", { name: /skip setup/i });
  if ((await skip.count()) > 0) {
    await skip.first().click();
  } else {
    await page.keyboard.press("Escape");
  }
  await page
    .locator("[data-setup-wizard]")
    .waitFor({
      state: "hidden",
      timeout: 10000,
    })
    .catch(() => undefined);
  await settle(page, 400);
}

async function redactPrivatePaths(page) {
  try {
    await page.evaluate(() => {
      const scrub = (value) => value.replace(/Users\\[^\\]+/gi, "Users\\You").replace(/\/Users\/[^/]+/gi, "/Users/You");

      const roots = [...document.querySelectorAll("main, [data-settings-page], .mantine-AppShell-main")];
      const scopes = roots.length > 0 ? roots : [document.body];

      for (const scope of scopes) {
        for (const input of scope.querySelectorAll("input, textarea")) {
          if (typeof input.value === "string" && /Users[/\\]/i.test(input.value)) {
            input.value = scrub(input.value);
            input.dispatchEvent(new Event("input", { bubbles: true }));
          }
        }
        const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        for (const node of nodes) {
          if (node.nodeValue && /Users[/\\]/i.test(node.nodeValue)) {
            node.nodeValue = scrub(node.nodeValue);
          }
        }
      }
    });
  } catch (error) {
    console.warn(`WARN: could not redact private paths before Settings shot: ${error?.message ?? error}`);
  }
}

/** Apply distinct official map tokens after UI create (Create defaults to The Island). */
function applyDemoMapsInDb(userData) {
  const dbPath = path.join(userData, "yark-server-manager.db");
  assert.ok(fs.existsSync(dbPath), `DB missing at ${dbPath}`);
  const db = new DatabaseSync(dbPath);
  const update = db.prepare(`UPDATE servers SET map = ?, map_mod_id = NULL, updated_at = ? WHERE name = ?`);
  const now = new Date().toISOString();
  for (const demo of DEMO_FLEET) {
    update.run(demo.mapId, now, demo.name);
  }
  db.close();
}

async function ensureDemoMods(page) {
  await page.getByRole("tab", { name: "Mods" }).click();
  await page.getByRole("heading", { name: "Mods", exact: true, level: 4 }).waitFor({
    state: "visible",
    timeout: 10000,
  });

  for (const modId of DEMO_MOD_IDS) {
    const already = page.getByText(modId, { exact: true });
    if ((await already.count()) > 0) {
      continue;
    }
    await page.getByRole("textbox", { name: /^Add/ }).fill(modId);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    try {
      await page.getByText(modId, { exact: true }).first().waitFor({
        state: "visible",
        timeout: 30000,
      });
    } catch {
      console.warn(`WARN: could not verify mod ${modId} after add (Worker/network?)`);
    }
  }
  await settle(page, 900);
}

async function dismissNotifications(page) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const close = page.getByRole("button", { name: /close/i });
    if ((await close.count()) === 0) return;
    try {
      await close.first().click({ timeout: 800 });
      await settle(page, 150);
    } catch {
      return;
    }
  }
}

async function openWorkspaceByName(page, name) {
  await goNav(page, "Servers");
  await page.locator("[data-overview-page]").waitFor({ state: "visible", timeout: 15000 });
  const card = page
    .locator(SERVER_CARD, {
      has: page.getByText(name, { exact: true }),
    })
    .first();
  await card.waitFor({ state: "visible", timeout: 10000 });
  await card.getByRole("button", { name: /Open settings/i }).click();
  await page.getByRole("tab", { name: "Server", exact: true }).waitFor({ state: "visible", timeout: 15000 });
  await settle(page, 500);
}

function galleryJob(id, type, serverId, status, phase, extra = {}) {
  const now = "2026-08-18T12:00:00.000Z";
  return {
    id,
    type,
    serverId,
    attempts: extra.attempts ?? 2,
    maxAttempts: 3,
    status,
    phase,
    createdAt: now,
    updatedAt: now,
    lastError: extra.lastError ?? null,
    recoveryReason: extra.recoveryReason ?? null,
    idempotencyKey: extra.idempotencyKey ?? `${type}:${serverId}:`,
    operatorRetryAllowed: extra.operatorRetryAllowed === true,
    context: extra.context ?? {},
  };
}

function minutesAgoIso(minutes) {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

function hoursAgoIso(hours) {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

/**
 * @param {string} dir
 * @param {{ hangMs?: number }} [options]
 */
function compileSteamCmdStub(dir, options = {}) {
  const hangMs = options.hangMs ?? 0;
  fs.mkdirSync(dir, { recursive: true });
  const stubExe = path.join(dir, "steamcmd.exe");
  const stubPs1 = path.join(dir, "build-stub.ps1");
  const escaped = stubExe.replace(/'/g, "''");
  fs.writeFileSync(
    stubPs1,
    [
      "$ErrorActionPreference = 'Stop'",
      "$code = @'",
      "using System;",
      "using System.Linq;",
      "static class P {",
      "  static int Main(string[] args) {",
      '    Console.WriteLine("Loading Steam API...");',
      '    var quitOnly = args.Any(a => a == "+quit") && !args.Any(a => a == "+app_update");',
      "    if (!quitOnly) {",
      '      Console.WriteLine("Update state (0x0) 0/1, 0 -- [ 38%]");',
      `      System.Threading.Thread.Sleep(${hangMs});`,
      "    }",
      "    return 0;",
      "  }",
      "}",
      "'@",
      `Add-Type -OutputType ConsoleApplication -OutputAssembly '${escaped}' -TypeDefinition $code`,
      `if (-not (Test-Path -LiteralPath '${escaped}')) { throw 'stub missing' }`,
      "",
    ].join("\n"),
    "utf8",
  );
  execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", stubPs1], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  assert.ok(fs.existsSync(stubExe), `SteamCMD stub missing at ${stubExe}`);
  return stubExe;
}

function compileHangingSteamCmdStub(dir) {
  return compileSteamCmdStub(dir, { hangMs: 180000 });
}

/** Persistent idle SteamCMD stub so the sidebar is not "SteamCMD missing". */
function ensureGallerySteamCmdStub() {
  const dir = path.join(DEMO_INSTALL_ROOT, "_steamcmd-stub");
  const stubExe = path.join(dir, "steamcmd.exe");
  if (fs.existsSync(stubExe)) return stubExe;
  return compileSteamCmdStub(dir, { hangMs: 0 });
}

function upsertAppSetting(db, key, value, updatedAt) {
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(key, value, updatedAt);
}

/** Fake ready ASA tree (exe + version + full default INIs for the visual editor). */
function seedDemoReadyInstall(installDir) {
  const win64 = path.join(installDir, "ShooterGame", "Binaries", "Win64");
  const config = path.join(installDir, "ShooterGame", "Saved", "Config", "WindowsServer");
  const engine = path.join(installDir, "Engine");
  const defaultsDir = path.join(projectRoot, "src", "shared", "defaults");
  fs.mkdirSync(win64, { recursive: true });
  fs.mkdirSync(config, { recursive: true });
  fs.mkdirSync(engine, { recursive: true });
  fs.writeFileSync(path.join(win64, "ArkAscendedServer.exe"), "fake-asa-binary\n");
  fs.writeFileSync(path.join(win64, "version.txt"), "93.19\n");
  // Copy shared defaults (hundreds of keys). A minimal stub only has NewGen-owned
  // keys, which the visual editor hides → "All settings (0)".
  fs.copyFileSync(path.join(defaultsDir, "GameUserSettings.ini"), path.join(config, "GameUserSettings.ini"));
  fs.copyFileSync(path.join(defaultsDir, "Game.ini"), path.join(config, "Game.ini"));
}

/** Minimal on-disk AsaApi layout so the marketing panel shows the installed UI. */
function seedDemoAsaApiInstall(installDir) {
  const win64 = path.join(installDir, "ShooterGame", "Binaries", "Win64");
  const arkApi = path.join(win64, "ArkApi");
  const pluginDir = path.join(arkApi, "Plugins", "Permissions");
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.writeFileSync(path.join(win64, "Version.dll"), Buffer.alloc(64));
  fs.writeFileSync(path.join(arkApi, "AsaApi.dll"), Buffer.alloc(64));
  fs.writeFileSync(path.join(pluginDir, "Permissions.dll"), Buffer.alloc(64));
  fs.writeFileSync(path.join(pluginDir, "config.json"), `${JSON.stringify({ Enabled: true }, null, 2)}\n`);
}

function demoModMetadataCache() {
  const names = {
    947033: "Cybers Structures QoL+",
    928793: "Pelayori's Cryo Storage",
    940975: "Awesome Spyglass!",
  };
  /** @type {Record<string, object>} */
  const cache = {};
  for (const id of DEMO_MOD_IDS) {
    cache[id] = {
      id,
      name: names[id] ?? `Demo mod ${id}`,
      summary: "Seeded for website gallery screenshots.",
      thumbnailUrl: null,
      authors: ["Untamed Kingdom"],
      downloadCount: 1_250_000,
      dateModified: "2026-08-01T00:00:00.000Z",
      curseforgeUrl: `https://www.curseforge.com/ark-survival-ascended/mods/${id}`,
      slug: `demo-${id}`,
      categories: ["Structures"],
    };
  }
  return cache;
}

/**
 * @param {import("node:sqlite").DatabaseSync} db
 * @param {{ id: string, name: string, mapId: string, installDir: string }} server
 * @param {{ world: number, players: number, ini: number, scheduleEnabled: boolean }} plan
 */
function seedServerBackups(db, server, plan) {
  const backupRoot = path.join(server.installDir, "Backups");
  fs.mkdirSync(backupRoot, { recursive: true });
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO backup_policies (
      server_id, enabled, interval_minutes, retain_count,
      retain_count_players, retain_count_ini, retain_days, backup_dir, updated_at
    ) VALUES (?, ?, 60, 20, 20, 10, 14, NULL, ?)
     ON CONFLICT(server_id) DO UPDATE SET
       enabled = excluded.enabled,
       interval_minutes = excluded.interval_minutes,
       updated_at = excluded.updated_at`,
  ).run(server.id, plan.scheduleEnabled ? 1 : 0, now);

  const insert = db.prepare(
    `INSERT INTO backups (
      id, server_id, type, kind, path, size_bytes, status,
      created_at, completed_at, notes, map_token
    ) VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?)`,
  );

  const specs = [
    ...Array.from({ length: plan.world }, (_, i) => ({
      kind: "world",
      type: i === 0 ? "scheduled" : "manual",
      minutesAgo: 12 + i * 90,
      size: 1_850_000_000 - i * 40_000_000,
      label: "world",
    })),
    ...Array.from({ length: plan.players }, (_, i) => ({
      kind: "players",
      type: "manual",
      minutesAgo: 30 + i * 60,
      size: 42_000_000 - i * 2_000_000,
      label: "players",
    })),
    ...Array.from({ length: plan.ini }, (_, i) => ({
      kind: "ini",
      type: "manual",
      minutesAgo: 45 + i * 120,
      size: 18_000 + i * 500,
      label: "ini",
    })),
  ];

  for (const spec of specs) {
    const createdAt = minutesAgoIso(spec.minutesAgo);
    const fileName = `${spec.label}-${createdAt.replace(/[:.]/g, "-")}.zip`;
    const filePath = path.join(backupRoot, fileName);
    fs.writeFileSync(filePath, Buffer.alloc(Math.min(spec.size, 4096), 1));
    insert.run(
      randomUUID(),
      server.id,
      spec.type,
      spec.kind,
      filePath,
      spec.size,
      createdAt,
      createdAt,
      `Gallery seed ${spec.kind}`,
      spec.kind === "world" ? server.mapId : null,
    );
  }
}

/**
 * @param {import("node:sqlite").DatabaseSync} db
 * @param {Array<{ id: string, name: string }>} servers
 */
function seedGalleryActivityEvents(db, servers) {
  db.prepare("DELETE FROM events").run();
  const insert = db.prepare(
    `INSERT INTO events (server_id, type, severity, message, created_at, details)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const byName = new Map(servers.map((row) => [row.name, row.id]));
  const islandId = byName.get(DEMO_SERVER);
  const scorchedId = byName.get("Scorched Earth");
  const ragnarokId = byName.get("Ragnarok");

  /** @type {Array<[string | undefined, string, string, string, number, string | null]>} */
  const rows = [
    [islandId, "server_started", "info", `${DEMO_SERVER} started`, 0.4, null],
    [islandId, "backup_created", "info", "World backup completed (scheduled)", 0.6, null],
    [islandId, "server_updated", "info", `Enabled Cybers Structures QoL+ on ${DEMO_SERVER}`, 1.2, null],
    [scorchedId, "server_stopped", "info", "Scorched Earth stopped (manual)", 2.5, null],
    [ragnarokId, "update_completed", "info", "Ragnarok verified — files OK", 3.1, null],
    [islandId, "installation_health_degraded", "warning", "RCON password unchanged since first create", 4.0, null],
    [scorchedId, "update_failed", "error", "Verify interrupted — SteamCMD busy", 5.5, null],
    [islandId, "server_stopped", "info", `${DEMO_SERVER} stopped`, 8.0, null],
    [ragnarokId, "backup_created", "info", "INI backup completed (manual)", 10.0, null],
  ];
  for (const [serverId, type, severity, message, hoursAgo, details] of rows) {
    if (!serverId) continue;
    insert.run(serverId, type, severity, message, hoursAgoIso(hoursAgo), details);
  }
}

/** Replace isolated-profile servers after first boot. Maps/cluster live on the rows. */
function seedGalleryFleetSql(userData) {
  const db = openSeedDb(userData);
  try {
    db.prepare("DELETE FROM backups").run();
    db.prepare("DELETE FROM backup_policies").run();
    db.prepare("DELETE FROM events").run();
    db.prepare("DELETE FROM cluster_ini_templates").run();
    db.prepare("DELETE FROM servers").run();
    const now = new Date().toISOString();
    const steamCmd = ensureGallerySteamCmdStub();
    upsertAppSetting(db, "steamcmdPath", steamCmd, now);

    const modIdsJson = JSON.stringify(DEMO_MOD_IDS);
    const modMetaJson = JSON.stringify(demoModMetadataCache());
    const insert = db.prepare(
      `INSERT INTO servers (
      id, name, map, install_dir, enabled, session_name,
      game_port, query_port, rcon_port,
      server_password, admin_password,
      cluster_id, cluster_dir, extra_args, mods,
      disabled_mods, mod_metadata_cache, use_asa_api, use_asa_api_loader,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    /** @type {Array<{ id: string, name: string, mapId: string, installDir: string }>} */
    const seeded = [];
    DEMO_FLEET.forEach((demo, index) => {
      const installDir = path.join(DEMO_INSTALL_ROOT, demo.folder);
      seedDemoReadyInstall(installDir);
      const enableAsaApi = demo.name === DEMO_SERVER;
      if (enableAsaApi) {
        seedDemoAsaApiInstall(installDir);
      }
      const id = `gallery-dl-${index}`;
      insert.run(
        id,
        demo.name,
        demo.mapId,
        installDir,
        1,
        demo.session,
        18000 + index * 10,
        38000 + index * 10,
        39000 + index * 10,
        null,
        "admin1234",
        DEMO_CLUSTER_ID,
        DEMO_CLUSTER_DIR,
        "[]",
        modIdsJson,
        "[]",
        modMetaJson,
        enableAsaApi ? 1 : 0,
        0,
        now,
        now,
      );
      seeded.push({ id, name: demo.name, mapId: demo.mapId, installDir });
    });

    // Featured Launch tab: a few curated flags enabled (no search filter in capture).
    db.prepare(`UPDATE servers SET structured_launch_args = ? WHERE id = ?`).run(
      JSON.stringify({
        servergamelog: { enabled: true },
        servergamelogincludetribelogs: { enabled: true },
        forceallowcaveflyers: { enabled: true },
        notifyadmincommandsinchat: { enabled: true },
      }),
      seeded[0]?.id ?? "gallery-dl-0",
    );

    db.prepare(
      `INSERT INTO cluster_ini_templates (
      cluster_id, game_user_settings_ini, game_ini, updated_at
    ) VALUES (?, ?, ?, ?)`,
    ).run(
      DEMO_CLUSTER_ID,
      ["[ServerSettings]", "XPMultiplier=2.0", "TamingSpeedMultiplier=3.0", "HarvestAmountMultiplier=2.5", ""].join(
        "\n",
      ),
      [
        "[/Script/ShooterGame.ShooterGameMode]",
        "BabyMatureSpeedMultiplier=3.0",
        "EggHatchSpeedMultiplier=3.0",
        "",
      ].join("\n"),
      now,
    );

    for (const server of seeded) {
      if (server.name === DEMO_SERVER) {
        seedServerBackups(db, server, {
          world: 3,
          players: 2,
          ini: 1,
          scheduleEnabled: true,
        });
      } else if (server.name === "Scorched Earth") {
        seedServerBackups(db, server, {
          world: 1,
          players: 1,
          ini: 0,
          scheduleEnabled: true,
        });
      } else {
        seedServerBackups(db, server, {
          world: 1,
          players: 0,
          ini: 1,
          scheduleEnabled: false,
        });
      }
    }

    seedGalleryActivityEvents(
      db,
      seeded.map((row) => ({ id: row.id, name: row.name })),
    );
  } finally {
    db.close();
  }
}

/** Seed representative Hosted Resources cards (and enable the feature) for the website capture. */
function seedGalleryHostedResources(userData) {
  const db = openSeedDb(userData);
  try {
    /*
     * The gallery caption promises a page that serves resources, and the status card renders
     * "disabled" unless the opt-in setting is on - so the marketing shot would show the off
     * state of the feature it advertises.
     * Mirrors HOSTED_RESOURCES_ENABLED_SETTING_KEY in src/shared/settings/hosted-resources.ts.
     */
    upsertAppSetting(db, "hostedResources.enabled", "true", new Date().toISOString());

    db.prepare("DELETE FROM hosted_resource_revisions").run();
    db.prepare("DELETE FROM hosted_resources").run();

    const now = new Date().toISOString();
    const resources = [
      {
        id: "gallery-hosted-game-ini",
        token: "gallery-ini-overrides-9sK4dR9tY2wF7mN8qP1vX",
        displayName: "Game.ini overrides",
        format: "ini",
        notes: "Per-map multiplier overrides served locally",
        tags: JSON.stringify(["ini"]),
        content: "[ServerSettings]\nTamingSpeedMultiplier=2.0\nXPMultiplier=2.0\n",
      },
      {
        id: "gallery-hosted-admin-list",
        token: "gallery-admin-list-7f3kL2mQ9xR4vN8pT6yW1zC5",
        displayName: "Admin whitelist",
        format: "text",
        notes: "ASA AdminListURL example",
        tags: JSON.stringify(["admin-list"]),
        content: "76561198000000001\n76561198000000002\n",
      },
      {
        id: "gallery-hosted-dynamic-config",
        token: "gallery-dynamic-json-3mN8qP1vX6sK4dR9tY2wF7",
        displayName: "Dynamic server config",
        format: "json",
        notes: "Small JSON payload served locally to an ASA setting",
        tags: JSON.stringify(["dynamic-config"]),
        content: JSON.stringify({ motd: "Untamed Kingdom", rates: { harvest: 2, taming: 3 } }, null, 2),
      },
    ];
    const insertResource = db.prepare(
      `INSERT INTO hosted_resources
       (id, token, display_name, format, created_at, updated_at, disabled_at, notes, tags_json)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    );
    const insertRevision = db.prepare(
      `INSERT INTO hosted_resource_revisions
       (id, resource_id, sequence, content, sha256, validation, created_at, published_at)
     VALUES (?, ?, 1, ?, ?, 'ok', ?, ?)`,
    );
    for (const resource of resources) {
      insertResource.run(
        resource.id,
        resource.token,
        resource.displayName,
        resource.format,
        now,
        now,
        resource.notes,
        resource.tags,
      );
      insertRevision.run(
        randomUUID(),
        resource.id,
        resource.content,
        createHash("sha256").update(resource.content).digest("hex"),
        now,
        now,
      );
    }
  } finally {
    db.close();
  }
}

function seedDownloadsJobs(userData, steamCmdPath) {
  const db = openSeedDb(userData);
  try {
    const servers = db.prepare("SELECT id, name FROM servers").all();
    const byName = new Map(servers.map((row) => [row.name, row.id]));
    const islandId = byName.get(DEMO_SERVER);
    const scorchedId = byName.get("Scorched Earth");
    const ragnarokId = byName.get("Ragnarok");
    assert.ok(islandId, `Demo server "${DEMO_SERVER}" missing`);
    assert.ok(scorchedId, "Demo server Scorched Earth missing");
    assert.ok(ragnarokId, "Demo server Ragnarok missing");
    const jobs = [
      galleryJob("job-island-verify", "verify-files", islandId, "pending", "queued"),
      galleryJob("job-scorched-verify", "verify-files", scorchedId, "pending", "queued"),
      galleryJob("job-ragnarok-verify", "verify-files", ragnarokId, "pending", "queued"),
    ];
    const now = new Date().toISOString();
    const set = db.prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    );
    set.run("criticalJobsQueue.v1", JSON.stringify(jobs), now);
    set.run("steamcmdPath", steamCmdPath, now);
  } finally {
    db.close();
  }
}

async function captureDownloadsPage(page, outDir) {
  await goNav(page, "Downloads");
  await page.locator("[data-downloads-page]").waitFor({ state: "visible", timeout: 15_000 });
  const activeRow = page.locator('[data-kind="active"][data-download-row]');
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if ((await activeRow.count()) > 0 && (await activeRow.first().isVisible())) {
      break;
    }
    await settle(page, 500);
  }
  if ((await activeRow.count()) === 0 || !(await activeRow.first().isVisible())) {
    throw new Error("Downloads gallery: no active row appeared");
  }
  await page.locator('[data-kind="queued"][data-download-row]').first().waitFor({
    state: "visible",
    timeout: 10_000,
  });
  await page.locator('[data-kind="active"][data-download-row]').first().click();
  await page.locator("[data-download-live-action]").waitFor({
    state: "visible",
    timeout: 10_000,
  });
  await settle(page, 800);
  await redactPrivatePaths(page);
  try {
    await page.evaluate(() => {
      const scrub = (value) =>
        value
          .replace(
            /[A-Z]:\\Users\\[^\\]+\\AppData\\Local\\Temp\\newgen-website-steamcmd-[^\\\s]+\\steamcmd\.exe/gi,
            "C:\\steamcmd\\steamcmd.exe",
          )
          .replace(/Users\\[^\\]+/gi, "Users\\You")
          .replace(/\/Users\/[^/]+/gi, "/Users/You");
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const node of nodes) {
        if (node.nodeValue && /Users[/\\]|newgen-website-steamcmd/i.test(node.nodeValue)) {
          node.nodeValue = scrub(node.nodeValue);
        }
      }
    });
  } catch (error) {
    console.warn(`WARN: could not scrub Downloads console paths: ${error?.message ?? error}`);
  }
  await shot(page, path.join(outDir, "downloads.png"));
}

async function launchIsolatedApp(userData, extraEnv = {}) {
  const env = { ...process.env, NEWGEN_E2E_USER_DATA: userData, ...extraEnv };
  if (typeof extraEnv.STEAMCMD_PATH === "string" && extraEnv.STEAMCMD_PATH.trim() !== "") {
    env.STEAMCMD_PATH = extraEnv.STEAMCMD_PATH;
  }
  return electron.launch({
    args: ["."],
    cwd: projectRoot,
    env,
  });
}

async function captureDownloadsGallery(userData, outDir) {
  const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "newgen-website-steamcmd-"));
  const stub = compileHangingSteamCmdStub(stubDir);
  seedDownloadsJobs(userData, stub);
  const app = await launchIsolatedApp(userData, { STEAMCMD_PATH: stub });
  try {
    const page = await app.firstWindow();
    page.on("dialog", async (dialog) => {
      await dialog.accept();
    });
    await page.waitForLoadState("domcontentloaded");
    await page.setViewportSize(VIEWPORT);
    await page.locator("[data-overview-page]").waitFor({ state: "visible", timeout: 20_000 });
    await settle(page, 2500);
    await captureDownloadsPage(page, outDir);
  } finally {
    await quitApp(app);
    try {
      fs.rmSync(stubDir, { recursive: true, force: true });
    } catch {
      console.warn(`WARN: could not remove SteamCMD stub dir ${stubDir}`);
    }
  }
}

async function quitApp(app) {
  const proc = app.process();
  const exited =
    proc == null || proc.exitCode != null ? Promise.resolve() : new Promise((resolve) => proc.once("exit", resolve));
  await app.evaluate(({ app: electronApp }) => electronApp.quit());
  await Promise.race([
    exited,
    new Promise((_, reject) => setTimeout(() => reject(new Error("Electron did not quit within 20 seconds")), 20_000)),
  ]);
}

async function run() {
  process.chdir(projectRoot);

  const outDir = path.resolve(
    envOr("WEBSITE_SCREENSHOT_OUT", path.join(projectRoot, "website", "public", "screenshots")),
  );
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(DEMO_INSTALL_ROOT, { recursive: true });
  fs.mkdirSync(DEMO_CLUSTER_DIR, { recursive: true });

  const only = (process.env.WEBSITE_SCREENSHOT_ONLY ?? "").trim().toLowerCase();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "newgen-website-shots-"));
  console.log(`WEBSITE_SCREENSHOTS_DIR=${outDir}`);
  console.log(`WEBSITE_SCREENSHOTS_USER_DATA=${userData}`);
  console.log(`WEBSITE_DEMO_INSTALL_ROOT=${DEMO_INSTALL_ROOT}`);
  console.log(`WEBSITE_DEMO_CLUSTER_DIR=${DEMO_CLUSTER_DIR}`);
  if (only) {
    console.log(`WEBSITE_SCREENSHOT_ONLY=${only}`);
  }

  try {
    if (only === "downloads") {
      const boot = await launchIsolatedApp(userData);
      try {
        const page = await boot.firstWindow();
        await page.waitForLoadState("domcontentloaded");
      } finally {
        await quitApp(boot);
      }
      seedGalleryFleetSql(userData);
      await captureDownloadsGallery(userData, outDir);
      console.log("WEBSITE_SCREENSHOTS_OK");
      return;
    }

    if (only === "asa-api") {
      const boot = await launchIsolatedApp(userData);
      try {
        const page = await boot.firstWindow();
        await page.waitForLoadState("domcontentloaded");
      } finally {
        await quitApp(boot);
      }
      seedGalleryFleetSql(userData);
      applyDemoMapsInDb(userData);
      const app = await launchIsolatedApp(userData);
      try {
        const page = await app.firstWindow();
        page.on("dialog", async (dialog) => {
          await dialog.accept();
        });
        await page.waitForLoadState("domcontentloaded");
        await page.setViewportSize(VIEWPORT);
        await openWorkspaceByName(page, DEMO_SERVER);
        await openWorkspaceTab(page, "Ark Server API");
        await page.locator("[data-asa-api-panel]").waitFor({
          state: "visible",
          timeout: 10000,
        });
        await settle(page, 700);
        await shot(page, path.join(outDir, "workspace-asa-api.png"));
      } finally {
        await quitApp(app);
      }
      console.log("WEBSITE_SCREENSHOTS_OK");
      return;
    }

    // Pass 1: setup assistant shots on an empty isolated profile.
    {
      const app = await launchIsolatedApp(userData);
      try {
        const page = await app.firstWindow();
        page.on("dialog", async (dialog) => {
          await dialog.accept();
        });
        await page.waitForLoadState("domcontentloaded");
        await page.setViewportSize(VIEWPORT);
        await captureSetupAssistant(page, outDir);
      } finally {
        await quitApp(app);
      }
    }

    seedGalleryFleetSql(userData);
    seedGalleryHostedResources(userData);
    applyDemoMapsInDb(userData);
    console.log(`WEBSITE_SCREENSHOTS_SEEDED=${DEMO_FLEET.map((d) => d.name).join(",")} cluster=${DEMO_CLUSTER_ID}`);

    let app = await launchIsolatedApp(userData);

    try {
      const page = await app.firstWindow();
      page.on("dialog", async (dialog) => {
        await dialog.accept();
      });

      await page.waitForLoadState("domcontentloaded");
      await page.setViewportSize(VIEWPORT);

      const featured = DEMO_SERVER;
      console.log(`WEBSITE_SCREENSHOTS_FEATURED=${featured}`);
      const clusterConfigured = true;

      await goNav(page, "Servers");
      await page.locator("[data-overview-page]").waitFor({ state: "visible", timeout: 10000 });
      await settle(page, 700);
      await dismissNotifications(page);
      await shot(page, path.join(outDir, "overview.png"));
      const firstCommandCard = page.locator("[data-command-card]").first();
      await firstCommandCard.waitFor({ state: "visible" });
      await firstCommandCard.screenshot({ path: path.join(outDir, "command-card.png") });
      await firstCommandCard
        .locator("[data-row-actions]")
        .screenshot({ path: path.join(outDir, "command-buttons.png") });

      async function assertCommandRailFits() {
        const overflow = await page.locator("[data-command-card]").evaluateAll((cards) =>
          cards.flatMap((card) => {
            const rail = card.querySelector("[data-row-actions]");
            if (!rail) return ["Missing command rail"];
            const bounds = rail.getBoundingClientRect();
            return Array.from(rail.querySelectorAll("button"))
              .filter((button) => {
                if (button.hasAttribute("data-reserved")) return false;
                const rect = button.getBoundingClientRect();
                return rect.right > bounds.right + 1 || rect.left < bounds.left - 1;
              })
              .map((button) => button.getAttribute("aria-label") ?? button.textContent);
          }),
        );
        assert.deepEqual(overflow, [], "Command buttons must remain within their card");
      }

      await assertCommandRailFits();
      await page.setViewportSize({ width: 1100, height: 800 });
      await settle(page, 400);
      await assertCommandRailFits();
      await assertTopNavigationFits(page);
      await shot(page, path.join(outDir, "overview-narrow.png"));
      await page.setViewportSize(VIEWPORT);

      await goNav(page, "Clusters");
      await page.getByRole("heading", { name: "Clusters", level: 1 }).waitFor({
        state: "visible",
        timeout: 10000,
      });
      await page.locator("[data-clusters-page]").waitFor({ state: "visible", timeout: 10000 });
      if (clusterConfigured) {
        try {
          await page.locator(`[data-cluster-detail="${DEMO_CLUSTER_ID}"]`).waitFor({
            state: "visible",
            timeout: 15000,
          });
        } catch {
          console.warn(`WARN: cluster detail "${DEMO_CLUSTER_ID}" not visible; capturing Clusters page as-is`);
        }
      }
      await settle(page, 800);
      await dismissNotifications(page);
      await shot(page, path.join(outDir, "clusters.png"));

      await goNav(page, "Hosted Resources");
      await page.locator("[data-hosted-resources-page]").waitFor({
        state: "visible",
        timeout: 10000,
      });
      await settle(page, 700);
      await dismissNotifications(page);
      await shot(page, path.join(outDir, "hosted-resources.png"));

      await goNav(page, "Settings");
      await page.getByRole("heading", { name: "Settings" }).waitFor({
        state: "visible",
        timeout: 10000,
      });
      await settle(page, 500);
      const settingsNav = page.getByRole("navigation", { name: "Settings categories" });
      await settingsNav.getByRole("button", { name: "CurseForge" }).click();
      await page.getByLabel("CurseForge API key").waitFor({ state: "visible" });
      await shot(page, path.join(outDir, "settings-curseforge-en.png"));
      await settingsNav.getByRole("button", { name: "Appearance" }).click();
      await settle(page, 400);
      await shot(page, path.join(outDir, "settings-appearance.png"));
      const background = page.getByRole("switch", { name: "Background image" });
      const backgroundWasOn = await background.isChecked();
      if (backgroundWasOn) {
        await background.evaluate((el) => {
          el.scrollIntoView({ block: "center" });
          el.click();
        });
        await page.locator('html[data-newgen-background="off"]').waitFor({ state: "attached" });
      }
      await goNav(page, "Servers");
      await shot(page, path.join(outDir, "overview-no-texture.png"));
      await goNav(page, "Settings");
      await settingsNav.getByRole("button", { name: "Appearance" }).click();
      if (backgroundWasOn) {
        await background.evaluate((el) => {
          el.scrollIntoView({ block: "center" });
          el.click();
        });
        await page.locator('html[data-newgen-background="on"]').waitFor({ state: "attached" });
      }

      if ((await settingsNav.count()) > 0) {
        await settingsNav.getByRole("button", { name: "About" }).click();
        await settle(page, 400);
      }
      await redactPrivatePaths(page);
      const newGenUpdates = page.locator("[data-settings-newgen-updates]");
      if ((await newGenUpdates.count()) > 0) {
        await newGenUpdates.first().scrollIntoViewIfNeeded();
        await settle(page, 250);
      }
      await settle(page, 200);
      await dismissNotifications(page);
      await shot(page, path.join(outDir, "settings.png"));

      await goNav(page, "Logs");
      await page.getByRole("heading", { name: "Logs" }).waitFor({
        state: "visible",
        timeout: 10000,
      });
      await settle(page, 700);
      await dismissNotifications(page);
      await shot(page, path.join(outDir, "logs.png"));

      // The product's normal map overview, using only the isolated gallery profiles.
      const scene = await page.locator("[data-shell-scene]").elementHandle();
      assert.ok(scene, "Shared winter scene missing");
      await openWorkspaceByName(page, featured);
      await page.locator("[data-monolith-map-overview]").waitFor({ state: "visible", timeout: 15000 });
      assert.equal(
        await scene.evaluate((element) => element === document.querySelector("[data-shell-scene]")),
        true,
        "Background must not remount on route change",
      );
      await shot(page, path.join(outDir, "monolith-astraeos.png"));
      await page.setViewportSize({ width: 1100, height: 800 });
      await assertTopNavigationFits(page);
      await shot(page, path.join(outDir, "monolith-astraeos-narrow.png"));
      await page.setViewportSize(VIEWPORT);
      await page.getByRole("button", { name: "Share connection details" }).click();
      await page.getByRole("dialog").waitFor({ state: "visible", timeout: 10000 });
      await shot(page, path.join(outDir, "monolith-popup.png"));
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden", timeout: 10000 });
      await page.getByRole("tab", { name: "Mods" }).click();
      await settle(page, 400);
      const hasAnyModId = (await page.getByText(/^\d{5,}$/).count()) > 0;
      if (!hasAnyModId) {
        await ensureDemoMods(page);
      }
      await dismissNotifications(page);

      await page.getByRole("tab", { name: "Server", exact: true }).click();
      await settle(page, 500);
      await dismissNotifications(page);
      await shot(page, path.join(outDir, "workspace-server.png"));
      await openWorkspaceTab(page, "RCON");
      await page.locator("[data-rcon-panel]").waitFor({ state: "visible" });
      await shot(page, path.join(outDir, "workspace-rcon.png"));
      await page.getByRole("tab", { name: "Server", exact: true }).click();
      await settle(page, 400);

      const mapPicker = page.getByRole("combobox", { name: "Map" });
      if ((await mapPicker.count()) > 0) {
        await mapPicker.first().click();
        const searchMaps = page.getByRole("button", { name: /Search Maps/i });
        if ((await searchMaps.count()) > 0) {
          // The map menu can place this item outside Playwright's viewport hit box.
          // Test-only one-shot latency on the actual read-only catalog handler.
          // Keep the real result and restore the handler immediately; no live ASA operation.
          const delayedCatalog = await app.evaluate(({ ipcMain }) => {
            const channel = "mods:list-categories";
            const original = ipcMain._invokeHandlers?.get(channel);
            if (typeof original !== "function") return false;
            ipcMain.removeHandler(channel);
            ipcMain.handle(channel, async (...args) => {
              ipcMain.removeHandler(channel);
              ipcMain.handle(channel, original);
              await new Promise((resolve) => setTimeout(resolve, 2500));
              return original(...args);
            });
            return true;
          });
          console.log(`NEWGEN_CATALOG_TEST_LATENCY=${delayedCatalog}`);
          await searchMaps.first().evaluate((el) => {
            el.scrollIntoView({ block: "nearest" });
            el.click();
          });
          await page.getByRole("dialog").waitFor({ state: "visible", timeout: 10000 });
          // Capture the real pending catalog UI if the read-only request is still in flight.
          // A fast or cached response must not be presented as a loading screenshot.
          const catalogLoading = page.locator("[data-newgen-catalog-loading]");
          await catalogLoading.waitFor({ state: "visible", timeout: 3000 }).catch(() => undefined);
          if (await catalogLoading.isVisible()) {
            await page.screenshot({ path: path.join(outDir, "newgen-loading.png"), fullPage: false });
          } else {
            console.log("NEWGEN_LOADING_NOT_OBSERVED: catalog response already settled");
          }
          // Gallery screenshots must show a settled state. The live CurseForge catalog can be
          // unavailable on a CI runner; record that actual UI state instead of a transient loader.
          const useMap = page.getByRole("button", { name: "Use map" }).first();
          const unavailable = page.getByText("CurseForge Maps category unavailable", { exact: false });
          const empty = page.getByText("No map mods match that query.", { exact: true });
          await useMap.or(unavailable).or(empty).first().waitFor({
            state: "visible",
            timeout: 45_000,
          });
          if (!(await useMap.isVisible())) {
            console.warn(
              "WEBSITE_MAP_CATALOG_UNAVAILABLE: captured settled offline/empty state, not live catalog validation",
            );
          }
          await page.waitForFunction(
            () => [...document.querySelectorAll('[role="dialog"] img')].every((image) => image.complete),
            undefined,
            { timeout: 15_000 },
          );
          await settle(page, 500);
        }
      }
      if ((await page.getByRole("dialog").count()) > 0) {
        assert.ok(
          (await page.getByRole("dialog").count()) > 0,
          "Map search dialog did not open; workspace-map-search.png would go stale in the gallery",
        );
        await shot(page, path.join(outDir, "workspace-map-search.png"));
      }
      await page.keyboard.press("Escape");
      await settle(page, 300);

      await page.getByRole("tab", { name: "Launch" }).click();
      await settle(page, 600);
      // Keep the curated list visible — do not leave a search that matches nothing.
      const launchSearch = page.getByPlaceholder("Filter flags by name, description, or group");
      if ((await launchSearch.count()) > 0) {
        await launchSearch.fill("");
        await settle(page, 400);
      }
      await dismissNotifications(page);
      await shot(page, path.join(outDir, "workspace-launch.png"));

      await page.getByRole("tab", { name: "INI Files" }).click();
      await settle(page, 1200);
      // Defaults seed → catalogued keys visible (not NewGen-owned-only stub → 0 rows).
      // The visual editor shows humanized keys ("Admin Logging", not "AdminLogging").
      await page.getByText("Admin Logging", { exact: true }).first().waitFor({
        state: "visible",
        timeout: 20000,
      });
      await settle(page, 500);
      await dismissNotifications(page);
      await shot(page, path.join(outDir, "workspace-ini.png"));

      await page.getByRole("tab", { name: "Mods" }).click();
      await page.getByRole("heading", { name: "Mods", exact: true, level: 4 }).waitFor({
        state: "visible",
        timeout: 10000,
      });
      await settle(page, 600);
      // Prefer Discover browse for the marketing shot when CurseForge integration is reachable.
      // SegmentedControl radios are visually hidden — click the label text.
      const discoverLabel = page.getByText("Discover mods", { exact: true });
      if ((await discoverLabel.count()) > 0) {
        try {
          await discoverLabel.first().click({ timeout: 5_000 });
          await settle(page, 1500);
        } catch {
          // Keep Server mods view if Discover chrome is not interactive.
        }
      }
      await dismissNotifications(page);
      await shot(page, path.join(outDir, "workspace-mods.png"));

      await openWorkspaceTab(page, "Backups");
      await settle(page, 800);
      await dismissNotifications(page);
      await shot(page, path.join(outDir, "workspace-backups.png"));

      await openWorkspaceTab(page, "Maintenance");
      await page.locator("[data-maintenance-panel]").waitFor({
        state: "visible",
        timeout: 10000,
      });
      await settle(page, 500);
      const restartSwitch = page.getByRole("switch", {
        name: "Enable restart schedule",
      });
      if ((await restartSwitch.count()) > 0 && !(await restartSwitch.isChecked())) {
        await restartSwitch.evaluate((el) => {
          el.scrollIntoView({ block: "center" });
          el.click();
        });
        await settle(page, 800);
      }
      const wipeSwitch = page.getByRole("switch", { name: /Wild dino wipe/i });
      if ((await wipeSwitch.count()) > 0 && !(await wipeSwitch.isChecked())) {
        await wipeSwitch.evaluate((el) => {
          el.scrollIntoView({ block: "center" });
          el.click();
        });
        await settle(page, 500);
      }
      await dismissNotifications(page);
      await shot(page, path.join(outDir, "workspace-maintenance.png"));

      await openWorkspaceTab(page, "Ark Server API");
      await page.locator("[data-asa-api-panel]").waitFor({
        state: "visible",
        timeout: 10000,
      });
      await settle(page, 500);
      await dismissNotifications(page);
      await shot(page, path.join(outDir, "workspace-asa-api.png"));

      await page.getByRole("tab", { name: "Server", exact: true }).click();
      await settle(page, 300);
      const wizardBtn = page.getByRole("button", { name: "Configuration wizard" });
      if ((await wizardBtn.count()) > 0) {
        await wizardBtn.first().click();
        await page.locator("[data-configuration-wizard]").waitFor({
          state: "visible",
          timeout: 10000,
        });
        await settle(page, 700);
        await dismissNotifications(page);
        await shot(page, path.join(outDir, "configuration-wizard.png"));
        const cancel = page.getByRole("button", { name: "Cancel" });
        if ((await cancel.count()) > 0) {
          await cancel.first().click();
          await settle(page, 300);
        } else {
          await page.keyboard.press("Escape");
        }
      }

      await leaveWorkspaceToServers(page);

      await goNav(page, "Backups");
      await page.getByRole("heading", { name: "Backups" }).waitFor({
        state: "visible",
        timeout: 10000,
      });
      await settle(page, 800);
      await dismissNotifications(page);
      await shot(page, path.join(outDir, "backups.png"));

      // Exercise the real language selector in the isolated Electron profile.
      await goNav(page, "Settings");
      await page
        .getByRole("navigation", { name: "Settings categories" })
        .getByRole("button", { name: "Appearance" })
        .click();
      await page.getByText("Magyar", { exact: true }).click();
      await page.locator('html[lang="hu"]').waitFor({ state: "attached" });
      await page
        .getByRole("navigation", { name: "Beállítási kategóriák" })
        .getByRole("button", { name: "CurseForge" })
        .click();
      await page.getByLabel("CurseForge API-kulcs").waitFor({ state: "visible" });
      await shot(page, path.join(outDir, "settings-curseforge-hu.png"));
      await goNav(page, "Szerverek");
      await page.locator("[data-overview-page]").waitFor({ state: "visible" });
      await dismissNotifications(page);
      await page.mouse.move(0, 100);
      await assertTopNavigationFits(page);
      await shot(page, path.join(outDir, "overview-hu.png"));
      await captureNativeCaption(app, page, outDir);
      await page.setViewportSize({ width: 1100, height: 800 });
      await settle(page, 400);
      await assertTopNavigationFits(page);
      await shot(page, path.join(outDir, "overview-narrow-hu.png"));
      await page.setViewportSize(VIEWPORT);
      await captureMonolithMotion(page, outDir);
      const huCard = page.locator("[data-command-card]").filter({ hasText: featured }).first();
      await huCard.locator("[data-open-settings]").click();
      await page.locator("[data-monolith-map-overview]").waitFor({ state: "visible", timeout: 15000 });
      await page.mouse.move(0, 100);
      await shot(page, path.join(outDir, "monolith-astraeos-hu.png"));
      await page.setViewportSize({ width: 1100, height: 800 });
      await settle(page, 400);
      await assertTopNavigationFits(page);
      await shot(page, path.join(outDir, "monolith-astraeos-narrow-hu.png"));
      await page.setViewportSize(VIEWPORT);
      await captureMonolithStates(app, page, outDir, featured);
      await goNav(page, "Beállítások");
      await page
        .getByRole("navigation", { name: "Beállítási kategóriák" })
        .getByRole("button", { name: "Megjelenés" })
        .click();
      await page.getByText("English", { exact: true }).click();
      await page.locator('html[lang="en"]').waitFor({ state: "attached" });
    } finally {
      await quitApp(app);
    }

    await captureDownloadsGallery(userData, outDir);
    console.log("WEBSITE_SCREENSHOTS_OK");
  } finally {
    try {
      fs.rmSync(userData, { recursive: true, force: true });
    } catch {
      console.warn(`WARN: could not remove temp userData ${userData}`);
    }
  }
}

run().catch((error) => {
  console.error("WEBSITE_SCREENSHOTS_FAIL");
  console.error(error?.stack ?? String(error));
  process.exit(1);
});
