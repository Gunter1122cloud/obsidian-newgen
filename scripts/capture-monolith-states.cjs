const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

/**
 * Visual contract only: send representative runtime pushes to the real, isolated
 * Electron renderer. No server executable is started and no lifecycle/RCON
 * command is invoked. Never use these captures as proof of a real ASA restart.
 */
async function captureMonolithStates(app, page, outDir, name) {
  const snapshot = await page.evaluate(async (serverName) => {
    const [profiles, statuses] = await Promise.all([window.api.listServers(), window.api.getStatuses()]);
    if (!profiles.ok || !statuses.ok) throw new Error("Cannot read isolated gallery profile");
    const profile = profiles.data.find((item) => item.name === serverName);
    if (!profile) throw new Error("Gallery profile missing");
    return {
      serverId: profile.id,
      original: statuses.data.find((item) => item.serverId === profile.id) ?? {
        serverId: profile.id,
        status: "stopped",
        processLive: false,
        pid: null,
        startedAt: null,
        lastError: null,
      },
    };
  }, name);
  assert.equal(snapshot.original.status, "stopped", "Visual fixtures require an isolated stopped profile");

  const push = (runtime, progress) =>
    app.evaluate(
      ({ BrowserWindow }, payload) => {
        for (const window of BrowserWindow.getAllWindows()) {
          window.webContents.send("push:server-status", payload.runtime);
          if (payload.progress) window.webContents.send("push:server-stop-progress", payload.progress);
        }
      },
      { runtime, progress },
    );
  const deck = page.locator("[data-monolith-map-overview]");
  const running = { ...snapshot.original, status: "running", processLive: true };
  const progress = {
    serverId: snapshot.serverId,
    active: true,
    phase: "saving",
    label: "Tesztállapot – újraindítás előtti világmentés",
    percent: null,
    reason: "user",
  };
  try {
    await push(running, null);
    await page.waitForFunction(
      () =>
        Array.from(document.querySelectorAll("[data-monolith-map-overview] button")).some(
          (button) => button.textContent?.trim() === "Leállítás" && !button.disabled,
        ),
      null,
      { timeout: 5000 },
    );
    await page.screenshot({ path: path.join(outDir, "monolith-astraeos-running-fixture.png"), fullPage: false });
    await push({ ...running, status: "stopping" }, progress);
    await deck.locator('[role="status"][data-active]').waitFor({ state: "visible", timeout: 5000 });
    await page.screenshot({ path: path.join(outDir, "monolith-astraeos-restart-fixture.png"), fullPage: false });
    fs.writeFileSync(
      path.join(outDir, "monolith-state-fixture-notice.txt"),
      "Real Electron renderer captures with synthetic runtime pushes on isolated stopped profiles. No actual ASA process or restart was executed. Missing telemetry remains unknown.\n",
    );
  } finally {
    await push(snapshot.original, { ...progress, active: false, phase: null, label: "" });
  }
}

module.exports = { captureMonolithStates };
