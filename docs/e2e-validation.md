# Windows E2E and real-host validation (#12)

How NewGen splits **automated PR gates** (Electron UI / diagnostics on
`windows-latest`) from **prepared-host / manual release** evidence (real ASA
binaries, SteamCMD, backups, rollback).

## Matrix

| Scenario                                      | Command                                                            | Gate                       | Notes                                                                                                                                          |
| --------------------------------------------- | ------------------------------------------------------------------ | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Electron launch + empty Overview              | `npm run build && npm run e2e:smoke`                               | Local                      | Isolated `NEWGEN_E2E_USER_DATA`; CRUD already covers launch + shell nav in CI                                                                  |
| Cold start → Overview timing snapshot         | `npm run build && npm run e2e:perf`                                | Local                      | Informational timing only; no CI budget gate or real ASA files (#219)                                                                          |
| Renderer production bundle inventory          | `npm run build:report`                                             | CI artifact / local        | Raw + gzip chunk/module report; not a RAM gate                                                                                                 |
| Keyboard smoke (Spotlight, card menu, Escape) | `npm run build && npm run e2e:keyboard`                            | Local                      | Ctrl+K, Shift+F10, Escape on Delete; search Escape; **Open settings** identity control; workspace arrows; Settings category Enter (#476, #477) |
| Create / clone / delete UI                    | `npm run build && npm run e2e`                                     | **PR CI**                  | Disposable dirs under `C:\asa-e2e\…`                                                                                                           |
| Install-health badges                         | `npm run build && npm run e2e:install-health`                      | **PR CI**                  | Fake FS fixtures only                                                                                                                          |
| Host port probe modal                         | `npm run build && npm run e2e:host-port-probe`                     | **PR CI**                  | Occupies UDP then asserts modal                                                                                                                |
| Downloads Pause → Resume                      | `npm run build && npm run e2e:downloads-pause-resume`              | Local / release audit      | Hanging SteamCMD stub; queued Install stays queued (#201)                                                                                      |
| Cancelled update log                          | `npm run build && npm run e2e:cancelled-update-log`                | Local / release audit      | Seeded cancel log + leftover; Open in Logs shows Cancelled, missing file explains itself (#86)                                                 |
| Persona walkthrough + viewport matrix         | `npm run build && npm run e2e:personas`                            | Local                      | Beginner/experienced flows at HD / Full HD / QHD                                                                                               |
| Clone INI seed / folder copy                  | `npm run build && npm run e2e:clone-copy`                          | Local / release audit      | Fake ASA tree; profile-only vs robocopy (#160); always deletes fixtures                                                                        |
| Clone after real SteamCMD install             | `npm run build && npm run e2e:clone-copy-real`                     | **Manual real-host**       | Installs ASA into `C:\asa-e2e`, then config-only + full-folder clone (#160); deletes fixtures unless `NEWGEN_E2E_KEEP=1`                       |
| Import install wizard                         | `npm run build && npm run e2e:import-install`                      | Local / release audit      | Nested / ready / Already managed; profile-only INI (#254)                                                                                      |
| Move install                                  | `npm run build && npm run e2e:move-install`                        | Local / release audit      | Same-volume rename                                                                                                                             |
| Launch args on Runtime                        | `npm run build && npm run e2e:launch-args`                         | Local / release audit      | Fake ready install                                                                                                                             |
| RCON console (mock)                           | `npm run build && npm run e2e:rcon`                                | Local / release audit      | `NEWGEN_E2E_RCON_MOCK=1`                                                                                                                       |
| Game.ini Visual Engrams, Loot, file values    | `npm run build && npm run e2e:ini-visual`                          | Local                      | Seeds a drifted game port, then saves one engram and one crate                                                                                 |
| INI Save conflict review                      | `npm run build && npm run e2e:ini-conflict`                        | Local / release audit      | Settings, engrams, and loot: Accept keeps the file value and an unrelated disk key (#696)                                                      |
| Cluster tribute Save and apply                | `npm run build && npm run e2e:cluster-tribute`                     | Local                      | Applies survivor expiration and keeps an unrelated GUS key                                                                                     |
| World backup create and restore               | `npm run build && npm run e2e:backup-restore`                      | Local                      | Fake `TheIsland_WP.ark` under `C:\asa-e2e`. Real worlds stay on the manual runbook                                                             |
| Hosted Resources assign BanListURL            | `npm run build && npm run e2e:hosted-resources`                    | Local                      | Creates a ban list resource and saves that URL into GameUserSettings.ini                                                                       |
| Safe-update A–F                               | `node scripts/validation/validate-safe-update.cjs --confirm`       | **Manual real-host**       | See [updates-steamcmd.md](updates-steamcmd.md#real-host-validation-windows); evidence linked from #12 / #14                                    |
| Start → RCON ready → stop/restart on real ASA | Operator runbook (below)                                           | **Manual real-host**       | Not downloaded in CI                                                                                                                           |
| Backup restore (test-owned)                   | Operator Backups UI + disposable profile                           | **Manual real-host**       | Never operator production worlds                                                                                                               |
| Cluster survivor / item / dino transfers      | Operator client + two NewGen servers                               | **Manual real-host**       | [spikes/22-cluster-live-transfers.md](spikes/22-cluster-live-transfers.md) (#22)                                                               |
| ProcessManager real spawn                     | `npm test -- tests/integration/process-manager-real-start.test.ts` | Unit/integration (Windows) | Fake `ArkAscendedServer.exe` via `PING.EXE`; cleanup retries `EBUSY`                                                                           |

## PR CI contract

Workflow: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) on
`windows-latest`, **two parallel jobs** (each pays its own `npm ci`):

1. Typecheck, lint, Knip, unit/integration tests.
2. Build, then Electron E2E: CRUD suite → install-health → host-port-probe.

`e2e:smoke` stays a local empty-fleet check. Seeded suites call
`initProfileDatabase` in [`scripts/e2e-init-profile-db.cjs`](../scripts/e2e-init-profile-db.cjs)
(same SQL as `openDatabase`) instead of a first Electron launch only to create
the schema.

Requirements:

- Built `out/` tree before any `e2e:*` script.
- Isolated app data (`NEWGEN_E2E_USER_DATA`); never the developer’s real AppData.
  The same env enables E2E shortcuts (skip splash and first-run setup wizard) so
  `waitForOverview` hits the main window without a modal overlay. Local/dev can
  set `NEWGEN_E2E_FULL_UI=true` to keep normal operator UI on an isolated profile.
  Scripts and CI must **not** set `NEWGEN_E2E_FULL_UI`.
- Settings uses a **category sidebar** (General, Profiles, SteamCMD, Log files, About).
  Click the in-page `Settings categories` nav — not the shell Servers/Logs
  buttons, which share those labels. Helper: `openSettingsCategory` in
  [`scripts/e2e-launch.cjs`](../scripts/e2e-launch.cjs).
- Cleanup only fixture paths created by that run (`C:\asa-e2e\…` or tmp).
- Launch failures must mention Electron/display/`ELECTRON_RUN_AS_NODE`/missing
  build — not only a Playwright selector timeout. Shared helpers:
  [`scripts/e2e-launch.cjs`](../scripts/e2e-launch.cjs).
- Create/edit **Base folder** (and other PathFields) are browse-only chips
  (`aria-readonly`). Do not `.fill()` them — stub `dialog.showOpenDialog` and
  click **Browse** (`pickPathField` / `stubFolderPicker`).
- Suites that create a profile and assert **server file writes** (INI visual,
  cluster tribute, backup restore, Hosted Resources BanListURL) share
  [`scripts/e2e-server-fixture.cjs`](../scripts/e2e-server-fixture.cjs) (#688):
  unique ports (stride leaves room for ini-visual’s drifted game port), ready
  fake `ArkAscendedServer.exe`, WindowsServer INI paths, create/reopen helpers.
  Prefer that module over copying path/port seeding into a new `e2e:*-write`
  script.

Out of PR CI: SteamCMD depot download, real ASA process lifecycle, safe-update
rollback demos, and long move/import suites (keep local / release audit).

## UI changes and E2E

Playwright scripts in `scripts/e2e-*.cjs` click **visible copy**, **accessible
names**, **roles**, and **`data-*` selectors**. A renderer or shell change that
moves, renames, or overlays those controls will fail local suites even when
unit tests and PR CI stay green (CI only runs CRUD, install-health, and
host-port-probe).

When changing operator-facing UI (layout, nav, Settings, first-run wizard,
modals, workspace tabs, PathFields):

1. Search `scripts/e2e` (and `scripts/e2e-launch.cjs`) for the old label, role,
   or `data-*` you touched.
2. Update those scripts in the **same PR**. Prefer shared helpers
   (`openSettingsCategory`, `pickPathField`, `waitForOverview`,
   `NEWGEN_E2E_USER_DATA`) over one-off selectors.
3. `npm run build`, then run **only the affected** `npm run e2e:*` commands on
   Windows. Skip `e2e:crash-reattach` / `e2e:clone-copy-real` unless the change
   is on that real-host path (they install ASA).
4. Keep `data-*` contracts stable unless you update every script that uses them.

| UI surface                                        | Likely scripts                                                                                                             |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Shell nav, Overview, New server / Clone / Delete  | `e2e` (`e2e:smoke` for empty Overview locally)                                                                             |
| Keyboard: Ctrl+K, Shift+F10, Escape, search, tabs | `e2e:keyboard` (local)                                                                                                     |
| Page titles without restating subtitles           | `e2e`, `e2e:clusters-membership` (`e2e:smoke` locally)                                                                     |
| Settings category sidebar or labels               | `e2e:launch-args`, `e2e:quit-policy`, `e2e:log-retention`                                                                  |
| First-run setup wizard / splash                   | Any launch that must set `NEWGEN_E2E_USER_DATA`                                                                            |
| Workspace Mods                                    | `e2e:mods`                                                                                                                 |
| Clone dialog / INI or folder copy                 | `e2e`, `e2e:clone-copy`                                                                                                    |
| Import / move install                             | `e2e:import-install`, `e2e:move-install`                                                                                   |
| Launch / Runtime / console-on-start               | `e2e:launch-args`                                                                                                          |
| RCON console                                      | `e2e:rcon`                                                                                                                 |
| Clusters membership / tribute panel               | `e2e:clusters-membership`                                                                                                  |
| Copy configuration                                | `e2e:copy-configuration`                                                                                                   |
| Downloads queue / critical-job recovery           | `e2e:critical-job-recovery`, `e2e:downloads-pause-resume`, `e2e:cancelled-update-log`, `node scripts/visual-downloads.cjs` |
| Log retention (Settings → Logs)                   | `e2e:log-retention`                                                                                                        |
| Workspace Maintenance tab                         | `e2e:maintenance`                                                                                                          |
| Game.ini Visual Engrams / Loot / file values      | `e2e:ini-visual`                                                                                                           |
| INI Save conflict review                          | `e2e:ini-conflict`                                                                                                         |
| Cluster tribute Save and apply                    | `e2e:cluster-tribute`                                                                                                      |
| Workspace Backups create / restore                | `e2e:backup-restore`                                                                                                       |
| Hosted Resources                                  | `e2e:hosted-resources`                                                                                                     |

Cursor rule: [`.cursor/rules/e2e-ui.mdc`](../.cursor/rules/e2e-ui.mdc).

## Real-host release runbook (summary)

1. Disposable ASA profile + unique ports; SteamCMD configured.
2. Safe-update scenarios A–F via
   [updates-steamcmd.md](updates-steamcmd.md#real-host-validation-windows).
3. Separately: Start until Overview shows RCON-ready **running**, SaveWorld /
   Stop / Restart (`servers:restart`), create + restore a **test-owned** backup.
4. Record date, commit, scenario pass/fail; **redact** passwords and player PII.
5. Link evidence on GitHub **#12** (and #14 for safe-update).

### Prepared-runner automation

The remaining real-ASA checks can be run through the manually triggered
[Prepared Windows host validation workflow](../.github/workflows/real-host-validation.yml).
It requires a self-hosted runner labeled `self-hosted`, `windows`, and `yark-asa`.
The runner must have SteamCMD, a built/test-owned ASA profile, unique ports, and
enough disk for a world backup.

The workflow accepts the NewGen `userData` directory containing the test-owned
profile, its profile id, disposable install root, and a comma-separated scenario
list. It runs the lifecycle validator and the existing safe-update validator:

```powershell
npm run validate:real-host -- --confirm
node scripts/validation/validate-safe-update.cjs --confirm
```

The lifecycle runner validates RCON readiness, `SaveWorld`, stop/restart, and
world backup create/restore. Both runners write sanitized evidence artifacts.
They do not run on pull requests, download ASA on GitHub-hosted runners, or
delete paths outside the supplied disposable root. Review evidence for secrets
or player identifiers before linking it from #12.

## EBUSY cleanup (integration)

Historical full-suite flakes on Windows when deleting a just-killed fake ASA
binary (`EBUSY` / `EPERM`) are mitigated by short retries in
`tests/integration/process-manager-real-start.test.ts` and
`scripts/e2e-launch.cjs` `removeFixtureDir`. If a flake returns, preserve the
fixture path printed by the failing script and check AV locks on
`C:\asa-e2e`.

## Related docs

- [renderer-bundle.md](renderer-bundle.md) — report command and Windows working-set baseline
- [visual-testing.md](visual-testing.md) — visual helpers vs E2E commands
- [updates-steamcmd.md](updates-steamcmd.md) — safe-update real-host checklist
- [server-lifecycle.md](server-lifecycle.md) — start / stop / restart
- [backups.md](backups.md) — restore requires `!isActive`
- [github-actions.md](github-actions.md) — CI workflow inventory
