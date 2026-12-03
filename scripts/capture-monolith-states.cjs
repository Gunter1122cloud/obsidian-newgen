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

  const push = (runtime, progress, telemetry = null) =>
    app.evaluate(
      ({ BrowserWindow }, payload) => {
        for (const window of BrowserWindow.getAllWindows()) {
          window.webContents.send("push:server-status", payload.runtime);
          if (payload.progress) window.webContents.send("push:server-stop-progress", payload.progress);
          if (payload.telemetry) {
            window.webContents.send("push:player-list-updated", payload.telemetry.players);
            window.webContents.send("push:process-metrics-updated", payload.telemetry.metrics);
          }
        }
      },
      { runtime, progress, telemetry },
    );
  const deck = page.locator("[data-monolith-map-overview]");
  const running = {
    ...snapshot.original,
    status: "running",
    processLive: true,
    startedAt: new Date(Date.now() - 3 * 86400000 - 14 * 3600000).toISOString(),
  };
  const telemetry = {
    players: {
      serverId: snapshot.serverId,
      players: Array.from({ length: 24 }, (_, i) => ({ key: `fixture-${i}`, name: `Test survivor ${i + 1}` })),
      timestamp: new Date().toISOString(),
      error: null,
    },
    metrics: {
      serverId: snapshot.serverId,
      pid: 12345,
      workingSetBytes: Math.round(19.4 * 1024 ** 3),
      cpuPercent: 22,
      sampledAt: new Date().toISOString(),
      error: null,
    },
  };
  const progress = {
    serverId: snapshot.serverId,
    active: true,
    phase: "saving",
    label: "Tesztállapot – újraindítás előtti világmentés",
    percent: null,
    reason: "user",
  };
  try {
    await push(running, null, telemetry);
    await page.waitForFunction(
      () =>
        Array.from(document.querySelectorAll("[data-monolith-map-overview] button")).some(
          (button) => button.textContent?.trim() === "Leállítás" && !button.disabled,
        ),
      null,
      { timeout: 5000 },
    );
    await page.waitForFunction(
      () =>
        ["Játékosok", "CPU", "RAM", "Üzemidő"].every((name) => {
          const metric = document.querySelector(`[data-telemetry-metric="${name}"]`);
          return metric && !metric.textContent.trim().endsWith("–");
        }),
      null,
      { timeout: 5000 },
    );
    await page.screenshot({ path: path.join(outDir, "monolith-astraeos-running-fixture.png"), fullPage: false });
    await push({ ...running, status: "stopping" }, progress);
    await deck.locator('[role="status"][data-active]').waitFor({ state: "visible", timeout: 5000 });
    await page.screenshot({ path: path.join(outDir, "monolith-astraeos-restart-fixture.png"), fullPage: false });
    fs.writeFileSync(
      path.join(outDir, "monolith-state-fixture-notice.txt"),
      "Real Electron renderer captures with synthetic runtime pushes on isolated stopped profiles. No actual ASA process or restart was executed. Running fixture uses synthetic 24 players, 22% CPU, 19.4 GiB RAM and 3d 14h uptime, through existing renderer IPC subscriptions. Other unknown telemetry remains unknown.\n",
    );
  } finally {
    await push(
      snapshot.original,
      { ...progress, active: false, phase: null, label: "" },
      {
        players: { ...telemetry.players, players: [] },
        metrics: { ...telemetry.metrics, pid: 0, workingSetBytes: null, cpuPercent: null },
      },
    );
  }
}

module.exports = { captureMonolithStates };
