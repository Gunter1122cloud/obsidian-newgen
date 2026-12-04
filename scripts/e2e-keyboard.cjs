const { SERVER_CARD, STEAMCMD_PATH, probeSwitchMotion, assertSwitchMotion } = require("./e2e-dom-hooks.cjs");
/**
 * Keyboard smoke: Spotlight, Overview card menu, dismissible modal (#476),
 * search Escape, fleet strip, workspace tabs, Settings categories (#477).
 *
 * Local (not PR CI). Isolated NEWGEN_E2E_USER_DATA.
 *
 * Usage: npm run build && npm run e2e:keyboard
 */
const assert = require("node:assert/strict");
const path = require("node:path");
const { leaveWorkspaceToServers } = require("./e2e-leave-workspace.cjs");
const {
  projectRoot,
  createE2eFixtureRoots,
  assertUnderFixtureRoot,
  launchElectronApp,
  waitForOverview,
  quitElectronApp,
  pickPathField,
  removeFixtureDir,
} = require("./e2e-launch.cjs");

async function waitForCardByName(page, name, timeout = 15000) {
  const card = page.locator(SERVER_CARD, {
    has: page.getByText(name, { exact: true }),
  });
  await card.first().waitFor({ state: "visible", timeout });
  return card.first();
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
  await leaveWorkspaceToServers(page);
  return waitForCardByName(page, serverName);
}

async function run() {
  process.chdir(projectRoot);
  assert.equal(process.platform, "win32", "Keyboard E2E requires Windows paths");

  const { profileDir, serversDir, runId, root } = createE2eFixtureRoots("keyboard");
  assertUnderFixtureRoot(path.join(root, "profiles"), profileDir);
  assertUnderFixtureRoot(path.join(root, "servers"), serversDir);

  const serverName = `KB-${runId}`;
  let app = null;
  let succeeded = false;

  try {
    app = await launchElectronApp({ profileDir });
    const page = await waitForOverview(app);
    await page.setViewportSize({ width: 1280, height: 720 });

    await page.keyboard.press("Control+K");
    await page.getByLabel("Quick jump search").waitFor({
      state: "visible",
      timeout: 8000,
    });
    await page.keyboard.press("Escape");
    await page.getByLabel("Quick jump search").waitFor({
      state: "hidden",
      timeout: 5000,
    });

    const ports = {
      game: 22000 + (process.pid % 700),
      query: 23000 + (process.pid % 700),
      rcon: 24000 + (process.pid % 700),
    };
    const installDir = path.join(serversDir, "kb-install");
    const card = await createServer(app, page, serverName, installDir, ports);

    await card.focus();
    await page.keyboard.press("Shift+F10");
    await page.getByRole("menu").waitFor({ state: "visible", timeout: 5000 });
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "hidden", timeout: 5000 });

    await card.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "Delete server" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor({ state: "visible", timeout: 8000 });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden", timeout: 8000 });

    const search = page.getByRole("textbox", { name: "Search servers" });
    await search.fill("no-match-zzzz");
    await search.press("Escape");
    assert.equal(await search.inputValue(), "");

    const running = page.getByRole("button", { name: /^Running/ }).first();
    await running.focus();
    await page.keyboard.press("Enter");
    // Restore All: Enter on Running filters to running-only and hides a new stopped server.
    await page.keyboard.press("Enter");

    const openSettings = card.getByRole("button", { name: /Open settings for/ });
    await openSettings.waitFor({ state: "visible", timeout: 15000 });
    await openSettings.click();
    const serverTab = page.getByRole("tab", { name: "Server", exact: true });
    await serverTab.waitFor({ state: "visible", timeout: 10000 });
    await serverTab.focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.getByRole("tab", { name: "INI Files" }).getAttribute("aria-selected"), "true");

    // Anchored to the INI settings table: an unanchored `getByRole("switch").first()` would
    // toggle whatever switch comes first and still pass.
    const iniPanel = page.locator("[data-ini-settings-scroll]");
    await iniPanel.waitFor({ state: "visible", timeout: 15000 });
    const iniSwitch = iniPanel.getByRole("switch").first();
    await iniSwitch.waitFor({ state: "attached", timeout: 10000 });
    assertSwitchMotion(await probeSwitchMotion(iniSwitch), "INI switch");

    // The editor only marks itself dirty once the deferred update propagates; clicking
    // Discard before that waits 30s and fails with an "element is disabled" timeout that
    // says nothing about the switch.
    await page.waitForFunction(
      () => {
        const button = [...document.querySelectorAll("button")].find(
          (el) => el.textContent?.trim() === "Discard changes",
        );
        return button instanceof HTMLButtonElement && !button.disabled;
      },
      null,
      { timeout: 10000 },
    );
    await page.getByRole("button", { name: "Discard changes" }).click();

    // The discard has to actually revert the toggle, not merely close the editor: without this
    // the probe passes even when the revert silently fails and the INI stays dirty with the
    // switch reading a value the profile does not have.
    await page.waitForFunction(
      () => {
        const root = document.querySelector("[data-ini-settings-scroll]");
        const input = root?.querySelector('input[role="switch"]');
        return input instanceof HTMLInputElement && input.checked === false;
      },
      null,
      { timeout: 10000 },
    );

    await leaveWorkspaceToServers(page);
    await page.getByRole("button", { name: "Settings", exact: true }).first().click();
    await page.getByRole("heading", { name: "Settings", level: 1 }).waitFor({
      state: "visible",
      timeout: 10000,
    });
    const steamCmd = page
      .getByRole("navigation", { name: "Settings categories" })
      .getByRole("button", { name: "SteamCMD" });
    await steamCmd.focus();
    await page.keyboard.press("Enter");
    await page.locator(STEAMCMD_PATH).waitFor({
      state: "visible",
      timeout: 8000,
    });

    succeeded = true;
    console.log("E2E_OK");
    console.log(`E2E_PROFILE=${profileDir}`);
  } finally {
    if (app !== null) {
      try {
        await quitElectronApp(app);
      } catch (error) {
        console.error("quit failed", error);
      }
    }
    if (succeeded) {
      await removeFixtureDir(profileDir);
      await removeFixtureDir(serversDir);
    } else {
      console.error(`E2E_KEEP_PROFILE ${profileDir}`);
      console.error(`E2E_KEEP_SERVERS ${serversDir}`);
    }
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
