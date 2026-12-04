# Visual testing protocol

This guide is mandatory when a change modifies layout, styles, navigation,
visible components, or responsive behavior of the renderer.

## Required window sizes

Review must run, at minimum, at these three renderer viewports:

| Profile      | Viewport (CSS pixels) | Goal                                                                               |
| ------------ | --------------------: | ---------------------------------------------------------------------------------- |
| HD / compact |          `1280 × 720` | Catch clipping, actions out of view, missing scrolls, and overly dense layouts.    |
| Full HD      |         `1920 × 1080` | Validate the primary desktop experience.                                           |
| QHD / 2K     |         `2560 × 1440` | Catch excessive widths, content that does not grow, and unintentional empty space. |

In this project, **2K means QHD `2560 × 1440`**. Measurements correspond to the
Electron content viewport, not the monitor’s physical resolution. Playwright
must set them explicitly with `page.setViewportSize`.

If the change affects a specific breakpoint, add a resolution near that
breakpoint; it does not replace any of the three required sizes.

## Requirements

- Native Windows or an environment capable of opening Windows GUI applications.
- Node.js 20 or newer and npm.
- Dependencies installed via `npm install`.
- Electron and Playwright available from the project dependencies.
- An up-to-date build generated with `npm run build`.
- Permission to temporarily open the Electron window and save screenshots.
- Enough local data to represent the reviewed flow. For the workspace, at least
  one server and content that produces scroll are required; for INI files there
  must be enough settings to validate the long table.

Some environments have `ELECTRON_RUN_AS_NODE=1`. Electron will not open its
window correctly while that variable is active. Remove it only for the test
process:

```powershell
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
```

```bash
unset ELECTRON_RUN_AS_NODE
```

In an isolated Node script this can be done before launching Electron:

```js
delete process.env.ELECTRON_RUN_AS_NODE;
```

On Cursor Cloud / Linux agents, also use a real desktop display (not a headless
process). See [AGENTS.md](../AGENTS.md) for benign dbus/GPU warnings and other
VM pitfalls.

## Playwright procedure

1. Run `npm run build`.
2. Launch the compiled project with `_electron.launch`.
3. Wait for `domcontentloaded` and a stable element on the screen.
4. Record `console` and `pageerror` errors.
5. Walk `1280×720`, `1920×1080`, and `2560×1440` via `page.setViewportSize`.
6. Capture the initial screen and relevant states after interacting.
7. Test scroll with the mouse wheel, not only by setting `scrollTop` via
   JavaScript.
8. Close Electron even if the test fails.

Minimal template:

```js
const os = require("node:os");
const path = require("node:path");
const { _electron: electron } = require("playwright");

delete process.env.ELECTRON_RUN_AS_NODE;

async function run() {
  const sizes = [
    { name: "hd", width: 1280, height: 720 },
    { name: "full-hd", width: 1920, height: 1080 },
    { name: "qhd-2k", width: 2560, height: 1440 },
  ];

  const app = await electron.launch({ args: ["."], cwd: process.cwd() });

  try {
    const page = await app.firstWindow();
    const errors = [];

    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));

    await page.waitForLoadState("domcontentloaded");

    for (const size of sizes) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.screenshot({
        path: path.join(os.tmpdir(), `visual-${size.name}.png`),
        fullPage: false,
      });
    }

    if (errors.length > 0) {
      throw new Error(errors.join("\n"));
    }
  } finally {
    await app.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
```

The template is a starting point. Each review must navigate and interact with
the modified screen, not only capture the initial screen.

## What to review

At each resolution:

- The primary action is visible and does not compete with secondary actions.
- There is no clipped content or inaccessible controls.
- All long content has an obvious, working scroll.
- No unexpected horizontal overflow appears.
- Surfaces that should grow use the available height and width.
- Sticky headers, toolbars, and actions do not cover content.
- Text is not truncated unless there is an alternative way to read it.
- Hover, focus, disabled, loading, error, and empty states remain readable when
  they are part of the change.
- There are no console errors or renderer exceptions.

The review must include the full screen — shell, sidebar, and adjacent panels —
in addition to the modified component. If the change affects the server
workspace, review at least the Server, Launch, Mods, `INI Files` (`Game.ini` /
`GameUserSettings.ini`), Backups, and Logs tabs.

## Helper scripts

These are not npm scripts; invoke with Node after a build when a display is
available. Unset `ELECTRON_RUN_AS_NODE` first (see [AGENTS.md](../AGENTS.md)).

| Script                                           | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node scripts/visual-backups.cjs`                | Playwright review of sidebar / workspace Backups                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `node scripts/visual-logs.cjs`                   | Playwright review of sidebar / workspace Logs (expanded event details)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `node scripts/visual-clusters.cjs`               | Playwright review of Clusters page (sidebar nav + compliance UI)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `node scripts/visual-workspace-tabs.cjs`         | Workspace tab coverage: walks all nine tabs (Server, INI Files, Mods, Launch, Backups, Logs, RCON, Maintenance, Ark Server API) at HD / Full HD. Asserts the shell content box does not overflow and nothing is covered by the SteamCMD footer - the two shapes of the "view sized against the viewport" bug. `NEWGEN_VISUAL_THEME=light` runs the same walk on the light theme (no grain, so elevation and hairlines carry the separation); `NEWGEN_VISUAL_DENSITY=comfortable` runs it in the other display size (Compact is the product default, so it is what a plain run captures). |
| `node scripts/visual-hosted-resources.cjs`       | Hosted Resources page at HD / Full HD: status card, diagnostics panel, and the same content-box / footer-overlap contract. Deliberately does not touch the enable toggle, because switching it on binds a listener.                                                                                                                                                                                                                                                                                                                                                                      |
| `node scripts/visual-setup-wizard.cjs`           | Isolated first-run setup assistant at HD / Full HD / QHD                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `node scripts/visual-configuration-wizard.cjs`   | Configuration wizard Profile / Pace / selected card at HD / Full HD / QHD (#224)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `node scripts/visual-serverform.cjs`             | Playwright review of Create ServerForm (empty / filled / cluster) at HD / Full HD / QHD (#292)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `node scripts/visual-downloads.cjs`              | Isolated Downloads: Needs attention auto-opens Advanced log on first view; happy path keeps it collapsed with a one-line status; HD / Full HD / QHD (#201)                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `node scripts/visual-overview.cjs`               | Overview (empty / small / populated fleet, Compact + Comfortable) at HD / Full HD / QHD                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `node scripts/visual-settings.cjs`               | Settings category rail and sections at HD / Full HD / QHD                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `node scripts/visual-light-theme.cjs`            | Light theme pass: seeds `appearance.v1`, asserts the mounted scheme, captures Overview / Settings / Appearance at HD / Full HD / QHD                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `node scripts/visual-plasma-breeze.cjs`          | Plasma Breeze pass (#PUX-005-B): for Breeze Dark and Breeze Light, asserts the exact `#3daee9` accent and Noto Sans typography, captures Overview / Settings / Appearance / sidebar routes / New server overlay at HD / Full HD / QHD, and the setup assistant welcome overlay at QHD. Workspace tabs run with `NEWGEN_VISUAL_FAMILY=plasma-breeze node scripts/visual-workspace-tabs.cjs`.                                                                                                                                                                                              |
| `node scripts/visual-ini-editor-nav.cjs`         | INI editor nav (file tabs + Visual/Text) layout alignment at HD / Full HD / QHD                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `node scripts/visual-ini-table-scroll.cjs`       | INI settings table min-width + horizontal scroll, no description/restore overlap (1100 / 1280 / 1920)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `node scripts/visual-server-card-align.cjs`      | Overview server-card meta column alignment across install states (max 2px drift) at HD / Full HD / QHD                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `node scripts/visual-cluster-ini-modal.cjs`      | Cluster INI modal pinned footer + full-height text editor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `node scripts/seed-server-logs.cjs [serverName]` | Clear + seed events/update logs into Electron userData (override with `NEWGEN_USER_DATA`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

Also: `npm run e2e:smoke` / `npm run e2e` launch the compiled app via Playwright
`_electron` and need a display + `ELECTRON_RUN_AS_NODE` unset. If this visual
change also moves copy, roles, or `data-*` that Playwright clicks, update the
affected `scripts/e2e-*.cjs` in the same PR
([e2e-validation.md](e2e-validation.md#ui-changes-and-e2e)).

## Evidence and closure

Before closing the change, record:

- Resolutions reviewed.
- Screens and states walked.
- Console and `pageerror` results.
- Problems found and fixes applied.
- Any limitation that prevented completing a resolution.

Temporary screenshots do not need to be versioned. If a visual decision must be
kept as a product reference, its documentation should be added to `docs/` or the
corresponding plan.

## Packaged helper scripts

These are convenience launchers under `scripts/`. They are **not** substitutes
for the mandatory three-viewport protocol above unless noted.

| Script                            | How to run                                                                                             | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `visual-backups.cjs`              | `npm run build && node scripts/visual-backups.cjs`                                                     | HD / Full HD / QHD matrix for workspace Backups; clears `ELECTRON_RUN_AS_NODE`; needs ≥1 server (may create a temp profile)                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `visual-logs.cjs`                 | Prefer `node scripts/seed-server-logs.cjs` first, then `npm run build && node scripts/visual-logs.cjs` | Fleet + server Logs at **1280×720 / 1920×1080 / 2560×1440**; clears `ELECTRON_RUN_AS_NODE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `visual-overview.cjs`             | `npm run build && node scripts/visual-overview.cjs`                                                    | Isolated `NEWGEN_E2E_USER_DATA` + SQLite seeds for empty/small/populated; Compact + Comfortable; install-check toolbar cohesion at HD / Full HD / QHD                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `visual-downloads.cjs`            | `npm run build && node scripts/visual-downloads.cjs`                                                   | Two isolated launches (#201). **Needs attention** (no SteamCMD): boot-blocked pending, cancelled, failed retry/dismiss, missing profile, crash/ambiguous, then operator cancel of Paused; Advanced log auto-opens. **Happy path** (hanging SteamCMD stub): pending leftovers resume to Active on launch; Queued/Paused stay live; SteamCMD bar only on the active job; Advanced log stays collapsed with a one-line status; Install replaces queued Verify with no leftover attention; Cancel download / Cancel SteamCMD _do_ move those rows to Needs attention. HD / Full HD / QHD. |
| `visual-setup-wizard.cjs`         | `npm run build && node scripts/visual-setup-wizard.cjs`                                                | Isolated empty fleet; every setup step, suggested cluster folder, scroll, and console errors at HD / Full HD / QHD                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `visual-configuration-wizard.cjs` | `npm run build && node scripts/visual-configuration-wizard.cjs`                                        | Isolated workspace Configuration wizard (#224): Profile + Pace, selected card, Compact density, HD / Full HD / QHD                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `visual-serverform.cjs`           | `npm run build && node scripts/visual-serverform.cjs`                                                  | Isolated Create form audit (#292): empty / filled PathField / cluster; HD / Full HD / QHD; no Create server submit                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `seed-server-logs.cjs`            | `node scripts/seed-server-logs.cjs [serverName]`                                                       | Seeds events + update log files for Logs UI review. Resolves DB via `%APPDATA%/yark-server-manager` — **Windows `APPDATA`**; on Linux set `APPDATA` to the Electron `userData` parent (often `~/.config`) or the script exits with “DB not found”                                                                                                                                                                                                                                                                                                                                     |
| `e2e:smoke` / `e2e`               | `npm run build && npm run e2e:smoke` / `npm run e2e`                                                   | `e2e` is **PR CI** on `windows-latest` (#12); `e2e:smoke` is local empty-fleet. Isolated `NEWGEN_E2E_USER_DATA`; clears `ELECTRON_RUN_AS_NODE`. Matrix: [e2e-validation.md](e2e-validation.md).                                                                                                                                                                                                                                                                                                                                                                                       |
| `e2e:move-install`                | `npm run build && npm run e2e:move-install`                                                            | Move installation (#56): same-volume rename/verify/commit UI + disk assertions under `C:\asa-e2e`; clears `ELECTRON_RUN_AS_NODE`                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `e2e:import-install`              | `npm run build && npm run e2e:import-install`                                                          | Import existing ASA install (#254): nested/ready/Already managed wizard, profile-only (INI hashes unchanged), SQLite mods disabled; `C:\asa-e2e`; clears `ELECTRON_RUN_AS_NODE`                                                                                                                                                                                                                                                                                                                                                                                                       |
| `e2e:copy-configuration`          | `npm run build && npm run e2e:copy-configuration`                                                      | Copy configuration (#95): create source with INI/mods/args, copy to two targets, assert disk + SQLite; isolated `NEWGEN_E2E_USER_DATA`                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `e2e:clone-copy`                  | `npm run build && npm run e2e:clone-copy`                                                              | Clone (#160): INI seed vs full-folder copy on a fake ASA tree; always deletes `C:\asa-e2e` fixtures                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `e2e:launch-args`                 | `npm run build && npm run e2e:launch-args`                                                             | Structured + raw Launch args on Runtime `Commandline` (#93); console-on-start off; fake ready install under `C:\asa-e2e`                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

Related domain context: [updates-steamcmd.md](updates-steamcmd.md), [AGENTS.md](../AGENTS.md).
