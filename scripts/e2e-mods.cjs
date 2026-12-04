const { SERVER_CARD, probeSwitchMotion, assertSwitchMotion } = require("./e2e-dom-hooks.cjs");
/**
 * E2E: Server Workspace Mods tab (add Project ID, enable/disable, cleanup).
 *
 * Isolates SQLite + install dirs via `createE2eFixtureRoots` /
 * `launchElectronApp` (`cwd` is the repo root; `NEWGEN_E2E_USER_DATA` skips
 * splash and the first-run wizard). Default install parent is
 * `C:\asa-e2e\servers\mods-*` on Windows (`os.tmpdir()/yark-e2e/...` elsewhere).
 *
 * Usage: node scripts/e2e-mods.cjs
 * Requires: prior `npm run build`, Playwright as a project `devDependency`, Windows GUI preferred.
 * Unset ELECTRON_RUN_AS_NODE before running.
 *
 * Env (optional):
 *   E2E_MODS_ID              CurseForge Project ID to add (default 947033)
 *   E2E_MODS_INSTALL_ROOT    parent folder for the temporary server install path
 */
const assert = require("node:assert/strict");
const path = require("node:path");
const { leaveWorkspaceToServers } = require("./e2e-leave-workspace.cjs");
const {
  createE2eFixtureRoots,
  launchElectronApp,
  waitForOverview,
  quitElectronApp,
  pickPathField,
  removeFixtureDir,
} = require("./e2e-launch.cjs");

delete process.env.ELECTRON_RUN_AS_NODE;

function envOr(name, fallback) {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : fallback;
}

const DEMO_MOD_ID = envOr("E2E_MODS_ID", "947033");

function uniqueSuffix() {
  return `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

async function dismissOpenMenus(page) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const openMenu = page.locator('[role="menu"]');
    if ((await openMenu.count()) === 0) {
      return;
    }
    await page.keyboard.press("Escape");
    try {
      await openMenu.first().waitFor({ state: "hidden", timeout: 1500 });
      return;
    } catch {
      // Menu still present — try Escape again.
    }
  }
}

async function removeServerIfPresent(page, name) {
  const card = page
    .locator(SERVER_CARD, {
      has: page.getByText(name, { exact: true }),
    })
    .first();
  if ((await card.count()) === 0) {
    return;
  }

  await dismissOpenMenus(page);
  await card.getByRole("button", { name: "More options" }).click();
  await page.getByRole("menu").waitFor({ state: "visible", timeout: 5000 });
  const deleteAction = page.getByRole("menuitem", { name: "Delete server" });
  if ((await deleteAction.count()) === 0) {
    await dismissOpenMenus(page);
    return;
  }

  await deleteAction.click();
  await page.getByRole("radio", { name: "Delete everything" }).click();
  await page.getByRole("button", { name: "Delete everything" }).click();
  await card.waitFor({ state: "detached", timeout: 15000 });
  await dismissOpenMenus(page);
}

async function createServer(app, page, serverName, installDir, ports) {
  await page.getByRole("button", { name: "New server" }).first().click();
  await page.getByRole("heading", { name: "New server" }).waitFor({
    state: "visible",
    timeout: 10000,
  });

  await page.getByRole("textbox", { name: /^Name$/ }).fill(serverName);
  await page.getByRole("textbox", { name: /^Session name$/ }).fill(`Session ${serverName}`);
  await pickPathField(app, page, "Base folder", installDir);

  await page.getByLabel("Game port").fill(String(ports.game));
  await page.getByLabel("Query port").fill(String(ports.query));
  await page.getByLabel("RCON port").fill(String(ports.rcon));
  await page.locator("input[type='password']").last().fill("admin1234");

  await page.getByRole("button", { name: "Create server" }).click();

  const later = page.getByRole("button", { name: /^Later$/i });
  try {
    await later.waitFor({ state: "visible", timeout: 8000 });
    await later.click();
  } catch {
    // onboarding not shown
  }

  await page.getByRole("tab", { name: "Mods" }).waitFor({ state: "visible", timeout: 15000 });
}

async function openModsTab(page) {
  const modsTab = page.getByRole("tab", { name: "Mods" });
  await modsTab.click();
  await page.getByRole("heading", { name: "Mods", exact: true, level: 4 }).waitFor({
    state: "visible",
    timeout: 10000,
  });
}

/** Mantine SegmentedControl radios are visually hidden — click the label text. */
async function clickModsView(page, label) {
  const target =
    label === "Discover mods" ? page.getByText("Discover mods", { exact: true }) : page.getByText(/^Server mods/);
  await target.first().click({ timeout: 10000 });
}

async function clickModSwitch(page, ariaPrefix) {
  const switchInput = page.getByRole("switch", { name: new RegExp(`^${ariaPrefix} `, "i") }).first();
  await switchInput.waitFor({ state: "attached", timeout: 10000 });
  assertSwitchMotion(await probeSwitchMotion(switchInput), "Mods switch");
  return switchInput;
}

async function waitForModSwitchChecked(page, ariaPrefix, checked) {
  await page.waitForFunction(
    ({ prefix, wantChecked }) => {
      const nodes = [...document.querySelectorAll('input[role="switch"][aria-label]')];
      const match = nodes.find((el) =>
        (el.getAttribute("aria-label") ?? "").toLowerCase().startsWith(prefix.toLowerCase()),
      );
      return match instanceof HTMLInputElement && match.checked === wantChecked;
    },
    { prefix: `${ariaPrefix} `, wantChecked: checked },
    { timeout: 10000 },
  );
}

async function run() {
  const projectRoot = path.resolve(__dirname, "..");
  process.chdir(projectRoot);

  const { profileDir, serversDir } = createE2eFixtureRoots("mods");
  const runId = uniqueSuffix();
  const serverName = `E2E-Mods-${runId}`;
  const installDir = envOr("E2E_MODS_INSTALL_ROOT", serversDir);
  console.log(`E2E_MODS_START server=${serverName} modId=${DEMO_MOD_ID} root=${installDir}`);

  let app = null;
  let succeeded = false;
  try {
    app = await launchElectronApp({ profileDir });
    const page = await waitForOverview(app);
    page.on("dialog", async (dialog) => {
      await dialog.accept();
    });

    await page.getByRole("button", { name: "Servers", exact: true }).first().click();
    await page.locator("[data-overview-page]").waitFor({ state: "visible", timeout: 15000 });

    await removeServerIfPresent(page, serverName);

    const ports = {
      game: 23000 + Math.floor(Math.random() * 1000),
      query: 24000 + Math.floor(Math.random() * 1000),
      rcon: 25000 + Math.floor(Math.random() * 1000),
    };

    await createServer(app, page, serverName, path.join(installDir, runId), ports);
    await openModsTab(page);

    const addInput = page.getByRole("textbox", { name: /^Add/ });
    await addInput.fill(DEMO_MOD_ID);
    await page.getByRole("button", { name: "Add", exact: true }).click();

    try {
      await page.getByText(DEMO_MOD_ID, { exact: true }).first().waitFor({
        state: "visible",
        timeout: 30000,
      });
    } catch (error) {
      throw new Error(`Mod ${DEMO_MOD_ID} did not appear after Add mod (Worker/network?). ${error?.message ?? error}`);
    }

    // Row local-files actions (#702): kebab menuitems; disabled until ASA folders exist.
    await page
      .getByRole("button", { name: /More actions /i })
      .first()
      .click();
    const openLocal = page.getByRole("menuitem", { name: "Open local folder", exact: true });
    const clearLocal = page.getByRole("menuitem", { name: "Clear downloaded files", exact: true });
    await openLocal.waitFor({ state: "visible", timeout: 10000 });
    await clearLocal.waitFor({ state: "visible", timeout: 10000 });
    assert.equal(await openLocal.isDisabled(), true, "Open local folder should stay off without ASA folders");
    assert.equal(await clearLocal.isDisabled(), true, "Clear downloaded files should stay off without ASA folders");
    await page.keyboard.press("Escape");
    console.log("E2E_MODS_LOCAL_FILE_ACTIONS_DISABLED_WITHOUT_FILES");

    // Enable/disable: assert the control exists, toggle both ways, assert final states.
    const modSwitch = page.getByRole("switch", { name: /^(Disable|Enable) /i }).first();
    await modSwitch.waitFor({ state: "attached", timeout: 10000 });
    console.log("E2E_MODS_SWITCH_ATTACHED");

    const initiallyEnabled = await modSwitch.isChecked();
    if (initiallyEnabled) {
      await clickModSwitch(page, "Disable");
      await waitForModSwitchChecked(page, "Enable", false);
      assert.equal(
        await page
          .getByRole("switch", { name: /^Enable /i })
          .first()
          .isChecked(),
        false,
      );
      await clickModSwitch(page, "Enable");
      await waitForModSwitchChecked(page, "Disable", true);
      assert.equal(
        await page
          .getByRole("switch", { name: /^Disable /i })
          .first()
          .isChecked(),
        true,
      );
    } else {
      await clickModSwitch(page, "Enable");
      await waitForModSwitchChecked(page, "Disable", true);
      assert.equal(
        await page
          .getByRole("switch", { name: /^Disable /i })
          .first()
          .isChecked(),
        true,
      );
      await clickModSwitch(page, "Disable");
      await waitForModSwitchChecked(page, "Enable", false);
      assert.equal(
        await page
          .getByRole("switch", { name: /^Enable /i })
          .first()
          .isChecked(),
        false,
      );
    }

    // Row selection bulk (#635): select → disable selected → enable selected → clear.
    const selectMod = page.getByRole("checkbox", { name: /^Select mod /i }).first();
    await selectMod.waitFor({ state: "visible", timeout: 10000 });
    await selectMod.check();
    await page.getByText(/^\d+ selected$/).waitFor({ state: "visible", timeout: 5000 });
    await page.getByRole("button", { name: "Disable", exact: true }).click();
    await waitForModSwitchChecked(page, "Enable", false);
    await page.getByRole("button", { name: "Enable", exact: true }).click();
    await waitForModSwitchChecked(page, "Disable", true);
    await page.getByRole("button", { name: "Clear selection", exact: true }).click();
    await page.getByRole("button", { name: "Enable all", exact: true }).waitFor({ state: "visible", timeout: 5000 });
    console.log("E2E_MODS_SELECTION_BULK_OK");

    // Load-order moves without drag (#638): kebab exposes Move actions.
    await page
      .getByRole("button", { name: /More actions /i })
      .first()
      .click();
    await page.getByRole("menuitem", { name: "Move to top", exact: true }).waitFor({ state: "visible", timeout: 5000 });
    await page.getByRole("menuitem", { name: "Move up", exact: true }).waitFor({ state: "visible", timeout: 5000 });
    await page.keyboard.press("Escape");
    console.log("E2E_MODS_REORDER_MENU_OK");

    // Discover polish (#639): Hide already added filters this page; view state survives Server ↔ Discover.
    await clickModsView(page, "Discover mods");
    const hideAdded = page.getByRole("checkbox", { name: "Hide already added" });
    await hideAdded.waitFor({ state: "visible", timeout: 10000 });
    assert.equal(await hideAdded.isChecked(), false, "Hide already added defaults off");
    const discoverSearch = page.getByRole("textbox", { name: "Search", exact: true });
    // CurseForge search matches names, not raw Project IDs — use a known token for DEMO_MOD_ID.
    await discoverSearch.fill("spyglass");
    await page.getByRole("button", { name: "Search mods" }).click();
    // Configured rows expose "Already added …" (name, not Project ID) in Discover.
    const alreadyAdded = page.getByRole("button", { name: /^Already added /i });
    await alreadyAdded.first().waitFor({ state: "visible", timeout: 30000 });
    await hideAdded.check();
    await alreadyAdded.first().waitFor({ state: "detached", timeout: 10000 });
    await hideAdded.uncheck();
    await alreadyAdded.first().waitFor({ state: "visible", timeout: 10000 });
    await discoverSearch.fill("structures");
    await clickModsView(page, "Server mods");
    await clickModsView(page, "Discover mods");
    assert.equal(await discoverSearch.inputValue(), "structures", "Discover search survives Server ↔ Discover");
    console.log("E2E_MODS_DISCOVER_POLISH_OK");
    await clickModsView(page, "Server mods");

    // Header quick actions (#637): one patch each, from the current switch state.
    const hasDisabledMod = (await page.getByRole("switch", { name: /^Enable /i }).count()) > 0;
    if (hasDisabledMod) {
      await page.getByRole("button", { name: "Enable all", exact: true }).click();
      await waitForModSwitchChecked(page, "Disable", true);
    }
    await page.getByRole("button", { name: "Disable all", exact: true }).click();
    await waitForModSwitchChecked(page, "Enable", false);
    await page.getByRole("button", { name: "Remove all disabled", exact: true }).click();
    const removeDisabledDialog = page.getByRole("dialog", { name: /Remove all disabled mods/i });
    await removeDisabledDialog.waitFor({ state: "visible", timeout: 5000 });
    await removeDisabledDialog.getByRole("button", { name: "Remove all disabled", exact: true }).click();
    // Discover stays mounted (hidden) with catalog rows — assert Server empty state, not raw data-mod-row.
    // EmptyState title is Text (not a heading) by default.
    await page.getByText("No mods configured for this server", { exact: true }).waitFor({
      state: "visible",
      timeout: 15000,
    });

    await leaveWorkspaceToServers(page, 10000);
    await removeServerIfPresent(page, serverName);

    console.log("E2E_MODS_OK");
    console.log(`E2E_MODS_SERVER=${serverName}`);
    console.log(`E2E_MODS_ID=${DEMO_MOD_ID}`);
    succeeded = true;
  } finally {
    if (app !== null) {
      try {
        await quitElectronApp(app);
      } catch (error) {
        console.warn(`E2E_MODS_CLOSE_WARN ${error?.message ?? String(error)}`);
        await app.close().catch(() => {});
      }
    }
    if (succeeded) {
      // Recursive delete of the fixture roots. Nested install dirs under
      // serversDir go with it; leftover trees after EBUSY retry exhaustion stay
      // under C:\asa-e2e (or tmp) for the next run to overwrite.
      await removeFixtureDir(profileDir);
      await removeFixtureDir(serversDir);
    } else {
      console.error(`E2E_MODS_PROFILE_PRESERVED ${profileDir}`);
    }
  }
}

run().catch((error) => {
  console.error("E2E_MODS_FAIL");
  console.error(error?.stack ?? String(error));
  process.exit(1);
});
