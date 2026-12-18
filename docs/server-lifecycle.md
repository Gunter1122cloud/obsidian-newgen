# Server lifecycle (launch, process, profile → INI)

How YARK builds dedicated-server command lines, syncs profile networking into
`GameUserSettings.ini`, spawns `ArkAscendedServer.exe`, and decides ready /
stop / kill. Adjacent INI sanitize and configuration-assistant rules that
affect start and config writes are summarized at the end.

## Intent

- Keep CLI args minimal and ASA-compatible (`"Map"?SessionName="…"` + `-port`).
- Put RCON, passwords, and query port in INI — not on the command line.
- Track the **game** process (never a `cmd` / `.cmd` wrapper).
- Gate `running` on RCON readiness so Overview/workspace status matches
  “accepting players”, not merely “OS process started”.

## Module map

| Role                                | Path                                                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Launch args                         | `src/backend/domains/instances/launch-args.ts`                                                                      |
| ASA launch-options catalog (#92)    | `src/shared/asa/asa-launch-options-catalog.ts` (+ JSON); see [launch-options-catalog.md](launch-options-catalog.md) |
| Profile → INI sync                  | `src/backend/domains/instances/sync-profile-ini.ts`                                                                 |
| Orchestration                       | `src/backend/domains/instances/instance-service.ts`                                                                 |
| Profile validation                  | `src/backend/domains/instances/validation.ts`                                                                       |
| Import existing install (#254)      | `src/backend/domains/instances/import-existing-install.ts`                                                          |
| Port conflicts                      | `src/shared/port-conflicts.ts`                                                                                      |
| Process lifecycle                   | `src/backend/infra/process/process-manager.ts`                                                                      |
| Process RAM/CPU sample (#302)       | `src/backend/domains/instances/process-metrics-sampler.ts`, `src/backend/infra/process/windows-process-sample.ts`   |
| INI read/save                       | `src/backend/domains/config/ini-service.ts`                                                                         |
| INI text / sanitize                 | `src/shared/ini/ini-text.ts`                                                                                        |
| Defaults                            | `src/shared/defaults/*.ini`, `src/shared/ini/ini-defaults.ts`                                                       |
| Config assistant model              | `src/renderer/src/features/server-workspace/configurationWizardModel.ts`                                            |
| Config assistant UI                 | `…/components/ConfigurationWizard.tsx`                                                                              |
| Restart composition                 | `src/renderer/src/App.tsx` (`stop` then `start`)                                                                    |
| Share connection / public IP (#505) | `src/main/public-ip-service.ts`, `…/JoinInfoModal/`, `…/useWorkspaceJoinInfo.ts`                                    |
| IPC                                 | `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/ipc-handlers.ts`                                             |

Binary path: `{installDir}/ShooterGame/Binaries/Win64/ArkAscendedServer.exe`

When the profile has **Load on Start** enabled (**Ark Server API** tab, #243), Start
defaults to **Version.dll** inject and still spawns `ArkAscendedServer.exe`.
Optional **Use older loader instead** parks Version.dll, spawns the loader, then
adopts the game child PID for status / Leave / kill. Details:
[asa-api.md](asa-api.md).
(`serverBinaryPath`).

## CLI vs INI split

| Concern                 | Where                                                                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Map + session name      | CLI map URL (`buildMapUrlArg`)                                                                                                                |
| Game port               | CLI `-port=N` **and** INI `[SessionSettings] Port`                                                                                            |
| Max players             | CLI `-WinLiveMaxPlayers=N` when profile `maxPlayers` is 1–255. ASA ignores INI `MaxPlayers`. `0` omits the flag (ASA then defaults to **70**) |
| `-ServerPlatform`       | CLI (default `ALL` unless structured/raw trailing args already set it)                                                                        |
| Mods / cluster trio     | CLI when present on the profile                                                                                                               |
| RCON enable/port        | INI `[ServerSettings]` only                                                                                                                   |
| Admin / server password | INI `[ServerSettings]` only                                                                                                                   |
| Query port              | INI `[SessionSettings] QueryPort` only                                                                                                        |

**Never** put `?listen`, `?Port=`, RCON keys, passwords, or `-QueryPort` on the
CLI. Unit tests in `tests/unit/launch-args.test.ts` lock this.

## Launch args

`buildLaunchArgs(profile)` order:

1. `"${map}"?SessionName="${escapedSessionName}"` — **separate** quotes around
   map and SessionName (never `"Map?SessionName=…"`).
2. `-port=${gamePort}`
3. `-WinLiveMaxPlayers=${maxPlayers}` when `maxPlayers` is 1–255 (`0` omits it)
4. `-ServerPlatform=ALL` unless structured or raw trailing args match `/ServerPlatform/i`
5. `-mods=id1,id2,…` when `mods.length > 0`
6. If **both** `clusterId` and `clusterDir` are set:
   `-clusterid=…`, `-ClusterDirOverride=…`, `-NoTransferFromFiltering`
7. Structured Launch-tab selections (`structuredLaunchArgs`, catalog id → token)
8. `…profile.extraArgs` (raw Extra arguments; `-WinLiveMaxPlayers` is stripped)

UI: workspace tab **Launch** (after Mods) edits structured + raw; create/edit
Server form no longer hosts Mods IDs or Extra arguments. A **search field** on
Launch filters curated flags by token, description, or group without changing
group on-counts or the command preview. See
[docs/launch-options-catalog.md](launch-options-catalog.md) for curation.

UI / runtime logs use `formatLaunchCommandLine` (logical `"` quotes). On
Windows, live spawn uses `buildWindowsVerbatimSpawnArgs` so Node does not add
an outer quote pair around the complete, spaced map URL.

Example logical argv:

```text
"TheIsland_WP"?SessionName="MyServer" -port=7777 -WinLiveMaxPlayers=70 -ServerPlatform=ALL -mods=123,456
```

### Custom / modded maps (#65 Phase 1)

ASA map packs use the same launch shape as content mods:

| Concern             | Behavior                                                                                                                                             |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Launch token        | `profile.map` in argv[0] map URL (official `KNOWN_MAPS` or free-form e.g. `Svartalfheim_WP`)                                                         |
| Map pack Project ID | Must be **enabled** on `profile.mods` → `-mods=`                                                                                                     |
| Linked identity     | `profile.mapModId` for custom maps and official-token remasters; cleared for bare official maps                                                      |
| ASE `ActiveMapMod`  | **Not used** — stripped as `aseLegacy`                                                                                                               |
| `-MapModID=`        | Only when `map` is official (`KNOWN_MAPS`) **and** a linked `mapModId` is enabled (Rootservers reforged remasters). Otherwise token + `-mods=` only. |

**Create (`servers:create`)** accepts official `KNOWN_MAPS` tokens or a custom map linked through
**Search Maps…** (launch token + `mapModId` on `mods`, enabled, not in `disabledMods`). There is
no Custom… free-text path on create. Edit, import, and clone keep Custom… as an escape hatch.

Operator flow: Server Information **Map** opens an input-like field with a visual popover
(Official thumbs + Map mods on edit). **Search Maps…** opens a CurseForge Maps card grid →
confirm Map Name → YARK sets `map`, `mapModId`, and enables the Project ID on `mods`.
Choosing an enabled Map mod from the popover still works on edit.

**Start blockers** (`mapIdentityStartBlockers` / `assertMapIdentityReadyForStart`): for a custom
map, Start fails when `mapModId` is unset, missing from `mods`, or listed in `disabledMods`.
The Launch tab shows a yellow alert for the same cases (soft). Save remains soft-warn only.

Research archive + live evidence: [spikes/65-modded-asa-maps.md](spikes/65-modded-asa-maps.md).
Engineering Mods inventory / `-mods=`: [mods.md](mods.md). Operator guide: website
`docs/mods.mdx` (Maps / custom worlds) and `docs/lifecycle.mdx`.

## Profile → INI sync

Production path: `applyProfileOwnedIni` → `IniService.syncProfileOwnedKeys`
(queued while the process is live; disk write only when idle) (#530).

Low-level `syncProfileSettingsToIni(profile)` still writes
`{installDir}/ShooterGame/Saved/Config/WindowsServer/GameUserSettings.ini`
directly (clone seed / tests when IniService is not wired):

| Section           | Keys                                                                                     |
| ----------------- | ---------------------------------------------------------------------------------------- |
| `ServerSettings`  | `RCONEnabled=True`, `RCONPort`, `ServerAdminPassword`, `ServerPassword` (`""` when null) |
| `SessionSettings` | `SessionName`, `Port` (game), `QueryPort`                                                |

**When:**

- `InstanceService.start` — **awaited** before `ProcessManager.start` (idle write or no-op queue)
- `InstanceService.update` — fire-and-forget via the same gate (queues while running)

## Process spawn

`spawnAsaProcess` in `process-manager.ts` always spawns the **exe + logical
args** directly with `cwd = installDir`:

| Mode                                 | `shell` | `windowsVerbatimArguments` | `windowsHide` | `detached` | stdio                |
| ------------------------------------ | ------- | -------------------------- | ------------- | ---------- | -------------------- |
| Piped (default)                      | `false` | `true` on Windows          | `true`        | `true`     | ignore / pipe / pipe |
| Native console (`openNativeConsole`) | `false` | `true` on Windows          | `false`       | `true`     | ignore               |

`InstanceService.start` / `restart` / `startForMaintenance` apply Settings
`openNativeConsoleOnStart` when the caller omits `openNativeConsole` (maintenance
and post-update resume). Explicit IPC values still win. Scheduled / Run-now
maintenance restart uses `InstanceService.restart` (same `pre_restart` path) and
omits the console flag so Settings fill it — see [maintenance.md](maintenance.md).

Constraints:

- Do **not** wrap with `.cmd` / `cmd /c` / `start` — wrong tracked PID and a
  flashing console. Integration test
  `tests/integration/process-manager-real-start.test.ts` (win32-only) asserts
  the PID is `ArkAscendedServer.exe`.
- Keep the map URL literal in verbatim mode. Node's default escaping wraps a
  spaced map URL in an extra pair, producing
  `""Map"?SessionName="My Server""` in ASA's Commandline log.
- Quote each other spaced argument independently. CreateProcess receives the
  executable path separately, and `argv0` is quoted explicitly, so a spaced
  install path does not require a shell wrapper.
- Spawn is always **detached** so ASA can survive an unexpected Electron exit
  (crash / Task Manager). While a server is managed, YARK **checkpoints**
  process identity (PID + OS creation time required) and clears it on clean
  stop/exit. On the next launch, startup re-validates identity before reattach.
  There is no user-facing Leave-running quit option — prefer **Close window to
  tray** to keep YARK (and backups) alive. Stop waits for starting with a
  readiness timeout so quit cannot hang forever.
- Native console and piped stdout remain separate **windows**. Runtime always
  tails `ShooterGame/Saved/Logs/ShooterGame.log` (and still captures piped
  stdout/stderr when the native console is off). Start appends `-log` even with
  `-console` so Unreal writes that file. The in-memory Runtime buffer
  (`MAX_RUNTIME_LOG_LINES = 1200`) is cleared on the **next Start**, not when
  the process crashes — so CFCore/Fatal lines stay visible until you launch again.
  An unexpected exit during `starting` (including exit code 0) is an error;
  YARK records `server_crashed` only after that process exit (not spawn/RCON/kill
  failures while the child is still live), with a bounded ShooterGame.log excerpt
  from **this** run when CFCore/Fatal lines are present. Closing the native
  console (or Task Manager End task / Ctrl+C) while `starting` or `running`
  uses known Windows operator-closed exit codes (`0xC000013A`, `0x40010004`,
  `0x40010005`) and is treated as a clean stop: status becomes `stopped` with a
  **Closed by user** warning on the card, Runtime and Events (`server_stopped`
  warning) keep the same notice, and no crash toast / `server_crashed` event
  fires (#524).
- `servers:open-native-terminal` opens a separate `cmd` in the install dir; that
  is **not** the game process.

Kill on win32 uses `taskkill /pid … /T /F`.

## Start / stop / kill / restart

IPC:

| Channel               | Backend                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `servers:start`       | sync INI → `ProcessManager.start`                                                                                                                                                                                                                                                                                                                                                                           |
| `servers:set-enabled` | Locked explicit enable/disable transition; never starts or stops ASA implicitly.                                                                                                                                                                                                                                                                                                                            |
| `servers:stop`        | `InstanceService.stop`: RCON `SaveWorld` → `DoExit` → wait until the process exits or `ShooterGame.log` prints `Log file closed` (cap 10 min) before any force-kill → best-effort stable `pre_stop` backup (world only; #518). `Closing by request` only means shutdown started. Progress via `push:server-stop-progress`. Pass `{ backup: false }` to skip the snapshot (SteamCMD update/verify, restart). |
| `servers:restart`     | `InstanceService.restart`: lock `"restart"` → stop with `{ backup: false }` → fail-hard `pre_restart` backup → start. Options match `servers:start` (`StartServerOptions`).                                                                                                                                                                                                                                 |
| `servers:kill`        | immediate terminate (warning event; UI confirms)                                                                                                                                                                                                                                                                                                                                                            |

Status push: `push:server-status`. Stop phase progress: `push:server-stop-progress`.
While a dedicated PID is live **and** the UI needs samples (Overview, or
workspace Status panel — always on wide layouts, drawer open on compact),
`ProcessMetricsSampler` (~4s) pushes `push:process-metrics-updated`
(working set + CPU % of one logical processor) — kept off `ServerRuntimeInfo`
so status traffic stays lean. Sampling is off on other routes.

### Enabled and disabled profiles

`ServerProfile.enabled` is persisted profile visibility/lifecycle state, not
runtime process state. Existing and new rows default to enabled. Generic profile
updates cannot change it; only `InstanceService.setServerEnabled` may do so.

- Disable requires the per-server operation lock and a stopped, idle profile.
  Configuration, INIs, mods, health, logs, backups, offline SteamCMD work,
  cloning, export, and deletion remain available.
- Enable revalidates the profile, all saved-profile ports, and cluster
  compliance. It refreshes install health for the UI but **does not require**
  install `ready` (#132). It does not start ASA.
- Manual Start also owns the per-server lock. The common `startInternal` path
  rejects disabled profiles and non-`ready` installs, covering restart and
  maintenance recovery paths. **enabled** = fleet/profile eligibility;
  **installation ready** = spawn eligibility.
- Clones inherit the source enabled state and receive a unique sibling install
  directory. Disabled profiles remain cluster members and participate in port
  conflict checks.
- **Clone server** is profile-only by default (new name, ports, empty/missing
  install path) but **always copies** source `Game.ini` and `GameUserSettings.ini`
  when those files exist, then writes the clone’s ports, session name, and
  passwords. Missing INIs fall back to YARK defaults. An optional **Copy entire server folder**
  checkbox copies the source install tree with robocopy (`push:clone-install-progress`,
  cancel via `servers:clone-copy-cancel`). Robocopy uses `/XJ` and destination
  preflight so Windows junctions are not followed (#322). The source must be stopped. Copy is
  disabled when source health is missing, empty, inaccessible, or unknown;
  incomplete/suspicious installs can still copy with a warning. Failures roll back the new profile and wipe the incomplete
  destination when possible; the clone then applies profile-owned INI keys so the
  new ports and session name match. Distinct from Copy configuration (#95).
- **Create / clone install path** must be missing or an empty folder, not inside
  another YARK profile or ASA tree (path segment _or_ unmanaged parent that
  contains `ShooterGame`), and must not contain another managed install.
  Non-empty ASA trees use **Import install**. Disk probes are async under the
  fleet-create lock. The create form previews fleet nesting immediately and
  probes disk on the resolved `base\<name>` path. Move destination uses the
  same nesting gate, plus dest-inside-source / dest-wrapping-source (fleet
  exclude would miss that), a live dest preview, optional **Create folder**
  (`base\<current-folder-name>`, default on), and Start stays blocked until
  dest is empty (#294).
- **Install directory** is read-only in normal profile editing. Relocate with
  **Move installation** (`servers:move-install`): requires stopped idle server,
  lock `"move-install"`, source health `ready`, empty/missing destination.
  Same-volume moves use folder rename (with verify + rollback); cross-volume
  copies via a YARK-owned temp folder (includes `ShooterGame\Saved`) with live
  copy progress (free-space estimate), then promote. Size estimates and Robocopy
  skip Windows junctions; destination links fail closed before copy (#322). After verify, commit
  `install_dir` and delete the previous folder when it still exists. Progress:
  `push:move-install-progress`. Interrupted temp dirs are recorded and swept on
  app start (including destination parents that are not profile parents).
  Failures before commit never leave the profile on an unverified destination.
  If deleting the previous folder fails, main records that prior path
  (`move-install-pending-cleanup.json`); `servers:move-install-cleanup` may only
  wipe that recorded path for that server (#215) — renderer-supplied mismatches
  are rejected with no filesystem side effects. A later successful move clears
  pending only when it removed that same recorded path, so an older leftover is
  not dropped from the registry.

### Remove or delete a server (#267)

Overview card kebab / context menu **or** workspace **Quick actions → Delete
server** (#623) opens the same confirm (`servers:delete` with required
`{ deleteInstallFiles: boolean }`). Both modes reject while the process is
active. Missing profiles are a no-op.

| Mode                                                       | UI                                          | Disk                                                                  | Notes                                                                                                                                      |
| ---------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Remove from YARK only** (default when a choice is shown) | Keeps install path copy; blue “kept” alert  | Never calls `rm` on `installDir`                                      | Allowed even when another profile shares the path. Import (#254/#283) can re-adopt a **ready** tree, or an **incomplete** tree with opt-in |
| **Delete everything**                                      | Danger alert; confirm **Delete everything** | Recursive wipe of `installDir` after wipe-safety + shared-path checks | Same full wipe as before #267                                                                                                              |

**Empty install folder:** when install health is `empty` (folder exists but has
no ASA files — typical never-installed profile), the mode picker is hidden and
delete always wipes the empty path. Keeping an empty folder is not useful:
Import rejects empty trees (use New server + Install). Incomplete trees need an
explicit Import opt-in (#283). Health `missing` and `incomplete` still
show both modes (partial work or path issues may still matter to the operator).
The empty shortcut sends `requireEmptyInstall: true`; the backend re-inspects
with cache bypass and refuses the wipe if the folder is no longer empty, so the
UI falls back to an explicit mode choice.

**What is purged:** the `servers` row and one fleet audit event (`server_deleted`).
Related `events` / `backups` / `backup_policies` rows are **not** FK-cascaded
(same as historical delete). Profile-only events state that files were kept and
record the path.

**Contrast with related flows:**

- **Disable** (#129) — profile stays in YARK; no spawn. Not a removal.
- **Remove from YARK only** (#267) — catalog row gone; ASA folder untouched.
- **Delete everything** (#267) — profile + install folder wipe.
- **Import install** (#254) — reverse of profile-only remove: adopt an existing
  on-disk folder as a new profile (ready installs only).

**Start** (`InstanceService.start`):

1. Acquire the per-server operation lock and reject disabled profiles.
2. Bypass-cache install-health inspect — reject unless `health === "ready"`.
3. Apply optional `sessionPorts` onto an **effective** profile (not persisted).
4. Port-conflict check vs **other active** servers (`findPortConflicts` on effective ports).
5. Host TCP/UDP probe on effective ports (`assertHostPortsAvailable`): UDP game +
   query, TCP RCON. **Busy** always blocks start. **Inconclusive** blocks unless
   `skipPortValidation: true` (“Start anyway”). Errors may include a
   bind-confirmed free `suggested=` set for a session-only retry.
6. `await syncProfileSettingsToIni` (effective ports).
7. `processes.start` (args from `launchArgsOverride` or `buildLaunchArgs` on the
   effective profile). Runtime ports are kept on the managed process for the
   whole session (stop / RCON / player watcher / hot SaveWorld) and written into
   the durable process checkpoint / Leave identity so crash reattach restores them.
8. Event `server_started` (“waiting for readiness”; notes session ports when used).

**UI feedback (#390):** the renderer sets a per-server `startBusy` flag as soon as
the operator clicks **Start** or **Restart** (Overview card or workspace header).
That paints Starting… / Restarting… and disables a second click **before** the
IPC round-trip finishes. Pre-spawn work above (especially the host-port probe)
can take up to a couple of seconds; without optimistic busy, the control stayed
labeled Start/stopped and looked frozen. Once runtime status becomes `starting`,
the card keeps **Stop** as the escape hatch (same as a live bootstrap). Busy
clears when the start/restart IPC returns (success, toast, or host-port modal).

**Busy** recovery: `sessionPorts` (this run only) or permanently editing saved
ports. **Inconclusive** also offers **Start anyway** (`skipPortValidation`),
which does not bypass busy. After a **restart** that already stopped the process,
probe recovery actions call **start** (not restart again).

Actionable install degradation (e.g. `ready` → `missing`) emits
`installation_health_degraded` once per transition (no startup spam).

### Share connection details (#505)

Workspace header shows a copyable `Join: open IP:port` command once a public
IPv4 is known, plus **Share connection details** (`JoinInfoModal`) for session
name, game/query ports, and join password (masked on screen; copied only on the
explicit password action).

| Piece        | Detail                                                                                                                                                                              |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lookup       | Main-process `app:get-public-ip` → `lookupPublicIp()` (`api.ipify.org?format=json`, 4s timeout, single-flight). Renderer CSP blocks outbound fetch, so this cannot run in the page. |
| When         | Refresh when the selected server transitions to running; dialog auto-detects if opened idle without a usable IP; operator **Refresh** forces another lookup.                        |
| Payload      | `open {IPv4}:{gamePort}` only — hostnames are rejected (`isIpv4Address`). **No** `steam://` deep link (ASA dedicated has no reliable one).                                          |
| Trust        | Revealing the public IP to ipify is inherent to the lookup; documented in `SECURITY.md` and operator `security-privacy.mdx`. Address is read-only in the dialog.                    |
| Reachability | Copying details does **not** mean the server is joinable — game (and query for browser) port forwarding remains the operator's job.                                                 |

Pure builders live in `joinInfoModel.ts` (unit-tested). Hook
`useWorkspaceJoinInfo` shares one IP state between the header and the modal.
Operator copy: website `profiles-and-ports.mdx`.

### File-job notice placement (#630)

While an Install / Update / Verify job owns the server, one attention
`AppAlert` sits **above the workspace tab bar** on every tab (status only;
Retry / Dismiss / Cancel stay on Downloads). Details and restart recovery:
[critical-job-recovery.md](critical-job-recovery.md).

### Auto-start on application launch (#53)

After leave-running reattach completes (`reattachLeftRunningProcesses` in
`src/main/index.ts`), wait until the **main window is shown** (splash dismissed,
or first `show` when splash is skipped). Then `runAutoStartOnLaunch` evaluates
profiles with `autoStart === true`. This keeps native ASA consoles from opening
over the splash (#350).

1. Skip Inactive (`enabled === false`) — preference kept; event `auto_start_skipped`.
2. Skip already managed / reattached (`ProcessManager.isActive`).
3. Skip uncertain reattach (`inaccessible` left-running identity).
4. Otherwise call `InstanceService.start` with `openNativeConsole` from SQLite
   `openNativeConsoleOnStart` (Settings / first-run **Show server console on start**;
   default off). Same guards as manual start: ready install, ports, locks.
   Concurrency **1** (sequential). Failures emit
   `auto_start_failed` and do not stop the queue; success emits
   `auto_start_succeeded` (plus the usual `server_started` from start).

Opt-in default is `false`. UI: Server tab Startup switch + Settings summary.

**Readiness:** status stays `"starting"` until RCON `ListPlayers` on
`127.0.0.1` succeeds. Probes wait for a startup log signal **or** a minimum boot
grace (~45s), then require a successful probe, a settle window (~15s), and a
confirming probe before `"running"` (poll `DEFAULT_READY_POLL_MS = 3000`, timeout
`DEFAULT_READY_TIMEOUT_MS = 10 * 60 * 1000`). Log patterns can unlock probes
early; `skipReadinessCheck` skips this for tests / binaries without RCON.
Timeout → `"error"` + terminate. After promotion to `"running"`, YARK waits ~8s
then force-writes profile-owned GUS keys (and `Version=5` if missing) to disk
again (`writeLiveDisk`) so an ASA rewrite near boot does not leave blank ports /
missing admin password. The persistent UI RCON session connects a few seconds
after promotion to `"running"` — workspace console, players, and ban list:
[rcon.md](rcon.md).

**Create seed:** new profiles write default `GameUserSettings.ini` /
`Game.ini` under `WindowsServer`, then apply that profile’s session name,
ports, RCON, and passwords onto GUS (not the template’s 7777 / 27015 / 27020 /
`RCONEnabled=False`).

**ASA v97 / UE 5.8 GUS shells:**

- Client-key strip stays on, but `ScalabilityGroups`,
  `/Script/ShooterGame.ShooterGameUserSettings`, `/Script/Engine.GameUserSettings`,
  and `Startup` are **required shells** (`isAsaRequiredGusShellSection`) —
  sanitize keeps their bodies; the dedicated editor still hides them.
- Start/sync and INI restore seed empty shells from the minimal
  `asa-dedicated-gus-shells.ini` and ensure `Version=5` under
  `ShooterGameUserSettings` when missing (that marker alone prevents a full GUS
  regenerate).

**Stop** (`InstanceService.stop`):

1. Emit stop-progress (`saving`).
2. `ProcessManager.beginGracefulStop` — status `stopping`, RCON `SaveWorld`,
   then wait until the map `{map}.ark` appears or its mtime moves (up to 3
   minutes) before returning an ownership handle. This build of ASA does not
   write `World Save Complete` to `ShooterGame.log`, so Stop confirms the disk
   write via the file instead of that line. Sending `DoExit` in the same turn
   as `SaveWorld` can start `Closing by request` before the world rewrite
   finishes and roll back recent builds/position — under memory pressure an
   existing `.ark` rewrite has needed ~30s.
   RCON `SaveWorld` failure → `DoExit`, then the same close wait (no backup).
3. `finishGracefulStop` validates the ownership handle, then `DoExit`. The log
   prints `Closing by request` when shutdown starts. A finished close also
   prints `Log file closed`. That line does not release the process; Stop waits
   until the child has exited. Force-kill (`taskkill /F`) runs only if the
   process is still alive after 10 minutes. `Closing by request` alone does
   not start a 30s kill. After the process leaves, Runtime
   compares the map `.ark` mtime with the stamp taken before `SaveWorld` and
   says whether that file was rewritten again during shutdown. Runtime logs the
   force-kill. A replacement process is left untouched.
4. Unless `{ backup: false }`, `BackupService.createPreStopBackup` packages
   stable stopped files (skip flush; kind world only — #518).
5. Clear stop-progress. Event distinguishes saved, RCON-killed, externally
   exited, and backup-failed outcomes.

Stop is single-flight and holds the per-instance operation lock. Force close,
start, update, and verify are rejected while its backup is active. If the
server is still `"starting"`, stop cancels the readiness wait immediately
(stop-progress phase `waiting`) and treats the process as running so
SaveWorld/DoExit can proceed — it does not wait up to the 10-minute readiness
timeout when RCON never answers (e.g. ASA rewrote GUS ports). Profile updates
while starting (`Use file values`) call `syncRuntimeAuth` so the live readiness
probe uses the new RCON port/password. Normal app close waits for active stop
jobs before quitting. App-quit **Stop** uses the same graceful path
(`InstanceService.stopAllForAppQuit`, including pre-stop backup).

**Restart** (`InstanceService.restart` via `servers:restart`):

1. Reject if the process is not active.
2. Hold per-instance lock purpose `"restart"` for the whole sequence.
3. Register a **critical job** through stop + `pre_restart` (not start) so
   `isStopInProgress` / backups IPC / Force close cover the recovery ZIP after
   the inner stop job clears. Concurrent user `stop` rejects while that critical
   job is active (does not coalesce onto the no-backup stop).
4. App quit uses `shouldBlockAppQuit` / `settleForAppQuit`: wait for critical
   stop/backup work **and** the `"restart"` lock (covers post-backup sync →
   spawn), then graceful `stopAllForAppQuit` if any process is still active.
5. `enqueueStop(id, false)` — SaveWorld / DoExit **without** a nested
   `pre_stop` snapshot (avoids double backup and nested `stop-and-backup` lock).
6. `createPreRestartBackup` (`pre_restart`, world only, `skipFlush: true`; #518)
   — on failure, attempt one recovery start under the same restart lock and still reject the restart with the backup error.
7. `startForMaintenance` under the same `"restart"` lock (same start path as
   `servers:start`, including `openNativeConsole` from the renderer).

`App.restartServer` calls a single `window.api.restartServer` IPC. Failure
table: lock conflict / not running → reject before work; stop failure → no
backup/start; backup failure → one recovery start, report failure; start failure → left stopped
with a completed `pre_restart` snapshot if the backup succeeded.

**App quit (#59):** Tray **Quit YARK**, sidebar footer **Quit YARK** (#532), and
closing the window with **Close window to tray** disabled all enter
`before-quit`. When managed servers are active, YARK always shows a confirmation
dialog (Stop / Cancel):

- **Stop**: wait for any still-starting servers, then graceful stop (SaveWorld →
  DoExit → pre-stop backup) with stop-progress in the UI, then quit.
- **Cancel**: abort quit and restore the window.

There is no Settings Ask/Stop preference and no Leave-running quit option.
Prefer **Close window to tray** so YARK (and scheduled/player backups) keep
running with the servers. Process attach/detach exists for **crash recovery and
forced closes** (Task Manager / unexpected Electron exit): durable checkpoints
written while servers are active; startup validates candidates, reattaches
matches as `starting` until RCON confirms (`running`), and records
rejected/stale outcomes. Reattach never force-kills on RCON timeout.

Windows e2e for this path (manual Windows check before merge — not in CI):

```bash
npm run build
npm run e2e:quit-policy
npm run e2e:crash-reattach
```

`e2e:crash-reattach` needs SteamCMD plus a warm ASA content cache (or time for
a full install). Mark as a required manual step on PRs that touch quit/reattach.

Hide-to-tray is **not** a quit and never stops servers. Critical in-flight
stop/restart work still uses `shouldBlockAppQuit` / `settleForAppQuit` first.
With **Close window to tray** off, closing while servers are active keeps the
window open until the quit confirmation resolves (Cancel restores the UI; Stop keeps
the window visible through wait/save/backup progress).

### System tray and Windows startup (#54)

- **Close window to tray** (default on): the window close button hides YARK to
  the system tray instead of quitting. Minimize still uses the normal taskbar.
  Optional Windows banner (Settings → General → **Desktop alerts** →
  **Hide to tray**, default on; also requires the master switch);
  click the banner or tray icon to reopen. Quit from the tray menu or the
  sidebar footer **Quit YARK** control (#532; What's-new-style confirm, then the
  same quit path) to exit. There is no native application menu bar (Electron
  default File/Edit/View/Help is disabled).
- **Start with Windows** (default off): uses Electron `setLoginItemSettings` so
  toggling does not leave duplicate login registrations. Dev (`electron .`)
  registers the Electron binary with the app path as an argument; packaged
  builds register `YARK.exe`. This does **not** auto-start ASA servers (#53).
- Packaged second-instance launches focus the existing window
  (`requestSingleInstanceLock`). Unpackaged/`npm run dev` skips that lock so a
  local build can run beside an installed YARK. Set `YARK_E2E_USER_DATA` in
  `.env.local` (see `.env.example`) whenever both may be open — without it they
  share the same `%APPDATA%` SQLite profile, and concurrent writes can corrupt
  the database.

`StartServerOptions.sessionPorts` optionally overrides game/query/RCON for a
single start (INI sync + launch). It does **not** update the saved profile;
runtime ports stay on the managed process until exit so stop/RCON use them, and
are stored on leave/crash checkpoints for reattach.
`StartServerOptions.skipPortValidation` allows start only when the host probe
is **inconclusive** (never when busy).

## Profile / port validation

Constants: `PORT_MIN = 1024`, `PORT_MAX = 65535`.

`validateProfileInput`:

- Ports in range; game / query / rcon **distinct** within the profile.
- Name 1–64 (Windows folder rules); map + session required.
- `installDir` absolute Windows (`C:\…` or UNC).
- Admin password length ≥ 4; mods unique; `clusterId` ⇒ `clusterDir` required.

Inter-profile: `findPortConflicts` flags the same numeric port used by
different profile ids (any kind). Create/update check all other profiles;
start checks **active** others only. **Create** and **Clone** (and auto-clone)
suggest the next free game/query/RCON triplet via `suggestNextPortTriplet`
(factory defaults `7777` / `27015` / `27020`, then +10 steps that skip ports
already used by other YARK profiles).

Host probe (start only): bind-probes UDP game/query and TCP RCON. Busy includes
best-effort Windows owner PID/name (async PowerShell). Inconclusive never claims
occupied; it blocks unless `skipPortValidation`. Suggestions use the same bind
probe and skip ports reserved by other YARK profiles. Start checks active peers
using each peer’s **runtime** ports (session overrides included).

Hot profile updates while running are allowed; ports/map take effect after the
next restart.

## Main-process I/O (#145)

Interactive fleet/start/stop/update paths must not use unbounded `*Sync`
filesystem or child-process APIs. Shared helper:
`src/backend/infra/process/exec-file-bounded.ts` (timeout + `maxBuffer`).

| Path                                        | Behavior                                                                                                       |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Install inspect (fleet / start)             | `inspectServerInstallationAsync` — promise FS; opt-in PowerShell VersionInfo / log tails via `execFileBounded` |
| Crash reattach / checkpoints                | `queryWindowsProcessIdentity` async PowerShell                                                                 |
| Stop / kill / SteamCMD cancel / move cancel | `killWinProcessTreeAsync` (`taskkill` bounded)                                                                 |
| SteamCMD discovery                          | Candidate `access` + bounded `where.exe` (status polls skip `where`)                                           |

Local Windows sample (2026-08-10, `node scripts/bench-main-hot-paths.cjs`):

| Probe                                       | p50     | p95     |
| ------------------------------------------- | ------- | ------- |
| Async FS install probe (version + manifest) | ~1.0 ms | ~1.4 ms |
| Bounded `where.exe steamcmd`                | ~39 ms  | ~45 ms  |
| Bounded PowerShell PID identity             | ~221 ms | ~586 ms |

These remain wall-clock work but run off the main thread’s sync call stack so
IPC/UI can continue. Re-run the script after storage changes; CI does not gate
on the numbers.

## INI read / save / sanitize (adjacent)

Paths under `{installDir}/ShooterGame/Saved/Config/WindowsServer/`:
`GameUserSettings.ini`, `Game.ini`.

Ownership, absence policy, enforcement, and visual-vs-raw boundaries for the
setting catalog: [ini-metadata.md](ini-metadata.md) (PINI-016 / #659).

- Read seeds missing files from `src/shared/defaults` and always returns
  `sanitizeServerIniPayload` (disk is not rewritten on read). When a durable
  **pending** draft exists (`pending_server_ini`), read returns that payload with
  `pending: true` so leave/return keeps the operator’s edits (#530). Each read
  also returns per-file **fingerprints** (SHA-256 truncated) of the sanitized
  payload the editor sees (#665 / PINI-003).
- Save (lock purpose `"ini-save"`):
  - **Visual editor (`ini:save-semantic`, #667 / PINI-004):** applies Set/Unset
    ops (occurrence + expected previous value) to the latest read payload under
    the lock. Non-overlapping external edits survive; expected-previous
    mismatches throw `INI_SEMANTIC_CONFLICT` without writing. Ownership /
    absence policy rejects use `INI_SEMANTIC_OWNERSHIP` /
    `INI_SEMANTIC_UNSET_FORBIDDEN`. Returns the merged `payload` so the editor
    can adopt external non-overlapping changes. Does **not** require whole-file
    fingerprints (per-op expected values are the concurrency check).
  - **Raw/text and full-buffer Save (`ini:save`, #665 / PINI-003):** requires the
    fingerprints from the editor’s last load / successful save. Under the lock,
    re-read and compare; mismatch throws `INI_STALE_DOCUMENT` (no disk write, no
    pending upsert). There is no force-overwrite. The Configuration editor also
    re-checks fingerprints when the window regains focus: auto-reload when the
    editor is clean, or an attention banner when dirty; **Reload from disk** is
    always available in the toolbar.
  - **Process idle:** sanitize → semantic validate → write both files → clear
    pending → event; IPC best-effort `createIniSaveBackup`.
  - **Process live** (`ProcessManager.isActive`: starting / running / stopping /
    live error): same validate, then **queue** both files in SQLite (last save
    wins) — do **not** write the live install files (ASA can clobber them).
    Emits `push:server-ini-changed` so an open Configuration editor reloads.
  - Trusted YARK writers (`syncProfileOwnedKeys`, flush, config transfer, cluster
    template apply) do not use the editor baseline API.
  - Fingerprints hash the sanitized editor payload with profile password keys
    redacted (those keys are always reapplied from the Server profile). While a
    **pending** draft is active, the baseline is the draft the operator sees —
    live-disk edits made outside YARK are still overwritten when that draft
    flushes after stop (#530).
- **Flush** after the process has exited (plain Stop, force-kill paths) and
  again as a start-guard before `syncProfileSettingsToIni` (covers crash /
  quit without Start). Restart order: Stop → flush → pre_restart backup →
  Start (flush no-op) → profile sync → spawn. Flush is idempotent and skips
  taking `ini-save` when stop/restart/start already holds the instance lock.
  Queue / read / flush / profile sync always re-apply **profile-owned** GUS
  keys from the Server profile (SessionName, ports, passwords, …). Server-tab
  saves call `IniService.syncProfileOwnedKeys` (via `applyProfileOwnedIni`):
  while the process is live the draft is updated and **live install files are
  not written**; while idle the disk write runs as before. Save / sync / flush
  share a per-server mutation FIFO so a lock-reentrant profile sync cannot
  clobber an in-flight queued save. Low-level `syncProfileSettingsToIni`
  remains for clone seed / idle-only paths. Config transfer and cluster
  template apply materialize any pending draft (both files) before
  `clearPending` when only one INI file was selected. INI backup restore also
  calls `clearPending` after writing disk so a draft left after crash cannot
  overwrite the restored files on the next Start flush.
- Sanitize strips client noise except ASA required GUS shells. Profile sync
  seeds empty shells and ensures `Version=5` on `ShooterGameUserSettings`. Rates
  and RCON stay profile/file-owned.
- Do **not** use npm `ini` for ASA — dots in section headers are literal
  (`ini-text.ts`).
- Complex tuple and list lines (loot, spawns, crafting, engrams, stat arrays)
  are read by `ini-complex-value.ts` (PINI-010 / #680). A read with no adopted
  edit does not rewrite the file. An edit reprints only that entry. A line
  YARK does not understand stays as loaded. Scalar visual Save still leaves
  those lines untouched. Contract:
  [ini-metadata.md](ini-metadata.md#complex-values).
- Semantic save checks (only when `[ServerSettings]` present): `RCONPort`
  1024–65535, `DifficultyOffset` 0–1. Profile `MaxPlayers` 1–255 is applied at
  start as `-WinLiveMaxPlayers` only. ASA ignores INI `MaxPlayers`; `0` omits
  the flag (ASA then defaults to 70). The visual INI editor hides those INI
  keys so they are not mistaken for the live cap. INI edits do not change the
  Server form field.
- Reset-to-defaults is UI-only (no `ini:reset` IPC).
- **Open in editor** opens the on-disk path (may lag a queued draft); the INI
  editor alert says so while pending.

### Visual categories and Other subgroups (#516)

Shared taxonomy: `src/shared/asa/asa-setting-ui-categories.ts` (+ generated
`asa-setting-ui-categories-data.json`). Lookup is by `file\0section\0key`;
missing keys use a light heuristic. Non-vanilla INI sections (anything outside
the stock dedicated headers such as `ServerSettings`, `SessionSettings`,
`/Script/ShooterGame.ShooterGameMode`, …) fall through to **Other**.

Renderer grouping: `iniUiCategoryGrouping.ts`. **Only Other** nests rows by
`[Section]` (`sectionGroups`); Collapse/Expand on the Other header toggles those
subgroups. The settings table defaults to **Unsorted**: sections in the order
they first appear, keys in file order. **By category** uses the same category
groups, and inside each group settings stay in the order they appear in the
INI. **Alphabetical** keeps those category groups, with setting names from A
to Z inside each group. The choice is a menu on the settings toolbar. A filter
or sort icon sits inside each menu, and hovering a sort explains that mode.
On a narrow pane, Reload, Restore, Discard, and Save are icon buttons the same size as the server card actions, and the name shows on hover.
The choice is stored on this PC and is display-only; Save
still updates each value on its existing line. **Add setting**, above the
table, opens a form with its own fields: section, setting name, and value.
The section list offers stock sections for that file (ServerSettings,
SessionSettings, MessageOfTheDay, and the script sections) plus any section
already in the INI. A name that is not in that list becomes a mod
section when you choose **Add section**. Known settings show up as you
type, and any other name is added as plain text. The name field is not
focused, so the suggestion list stays closed until you click it. After you
add it, the form closes and the table scrolls to the new row. The line stays
a draft until Save. The row is placed by the setting's category in the UI
catalog. A typed name that is not in the catalog lands in **Other** unless
the name matches a small set of words such as password, breed, or multiplier.
Copy configuration and cluster
template visual pickers stay on the category tree (`ini-ui-category-tree.ts`).
Visual chrome exception:
[design-system.md](design-system.md) § surfaces (#516).

## Configuration assistant

On-demand from the Server tab — **not** a permanent nav tab. Six steps:
Profile → Pace → Breeding → World → QoL → Review (`STEP_COUNT = 6`).

- Blocked while the manual INI editor is dirty (`configurationAssistantDisabled`).
- Draft-only until **Apply changes**; apply re-reads latest INI, overlays only
  curated keys (`applyWizardDraftToIni`), then preview + save.
- Preserve unknown keys / section casing; skip no-op writes.
- Difficulty: only an explicit level choice rewrites `DifficultyOffset` /
  `OverrideOfficialDifficulty`; otherwise raw values stay.
- **Max players** on Server settings launches `-WinLiveMaxPlayers` when 1–255.
  Empty/`0` omits the flag (ASA then defaults to 70). ASA ignores INI
  `MaxPlayers`. The wizard does not write it.

## Import existing ASA install (#254 / #283)

When ASA files already exist on disk (orphaned after **Start empty**, or adopted
from another manager) but YARK has no profile:

1. Overview / workspace **New server ▾** → **Import install** (empty fleet also
   offers **Import existing install**).
2. Point at the **ASA dedicated root** (folder that contains `ShooterGame`).
3. YARK probes install health on folder selection:
   - **Ready** — Continue unlocked (default Import path).
   - **Incomplete** — Continue stays blocked until the operator checks
     **Import anyway — Install/Verify before Start** (#283). Profile is created;
     Start remains gated until Install/Verify makes the tree ready (same as
     New server pointed at an incomplete path).
   - **Empty** — blocked with no opt-in; use **New server** on that path (create
     requires empty/missing), then Install.
   - Paths under `ShooterGame\...` (e.g. `Binaries\Win64`) are rejected as
     nested folders with a suggested dedicated root. Other non-ready healths
     stay blocked.
     Best-effort GUS / SavedArks / Mods detection (for ready and incomplete)
     then creates a profile with the **absolute** `installDir` (does **not** nest
     via `resolveServerInstallDir` / base-folder create). Map prefill prefers the
     newest world `.ark` under `SavedArks` (mtime), then GUS leftovers, else
     `TheIsland_WP`.
4. No SteamCMD sync and **no INI writes** on import — profile-owned GUS keys
   sync on **Start** (same as other profiles). Discovered mod Project IDs import
   **disabled**. Incomplete import does **not** auto-start SteamCMD.
   Before Start, the Server tab shows identity fields that differ between
   `GameUserSettings.ini` and YARK. The operator can use the file values, after
   a check that the ports do not clash with another server, or keep the YARK
   values. A missing admin password or blank port keeps the YARK value and still
   adopts the rest. A missing join password clears that password. RCON stays on.
   Rates, stacks, spawners, and every other line stay.
   The choice does not block Start. Password rows name the field and omit the
   secret (#682).
5. Workspace opens on the new profile **without** first-steps onboarding.
   Create/import/clone uniqueness checks are serialized so concurrent imports
   cannot share an `installDir` or ports. Backend rejects incomplete import
   unless `allowIncompleteInstall` is set (`servers:import-existing`), and
   always rejects nested `ShooterGame\...` paths (same as the probe).

Helpers: `src/backend/domains/instances/import-existing-install.ts`
(`resolveNestedAsaInstallRoot`, `probeImportInstall`, `assertImportHealthAllowed`).
IPC: `servers:probe-import`, `servers:import-existing`.
UI badges: `importHealthBadgeLabel` in
`src/renderer/src/features/servers/importInstallModel.ts`.

### Import probe badges

**Ready** unlocks Continue. **Incomplete** unlocks Continue only after the
explicit opt-in checkbox. Other badges block import and show guidance next to
the path field (including folders already owned by another YARK profile):

| Badge                  | When it appears                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ready**              | Chosen folder is a usable ASA dedicated root (`ArkAscendedServer.exe` present under the expected Win64 path).                                                                               |
| **Already managed**    | Folder matches an existing YARK profile `installDir` (case-insensitive). Continue is blocked; open that server instead.                                                                     |
| **Nested folder**      | Path contains a `ShooterGame` segment but is not the dedicated root (e.g. `...\ShooterGame\Binaries\Win64`). YARK suggests the parent of `ShooterGame` and offers **Use suggested folder**. |
| **Empty folder**       | Path exists and is empty — fine for SteamCMD install via New server, not for Import (no opt-in).                                                                                            |
| **Incomplete**         | ASA markers exist (`ShooterGame` / `Engine` / `steamapps`) but the dedicated executable is missing or the tree is only partial. Opt-in checkbox required to Continue (#283).                |
| **Missing path**       | Path does not exist on disk.                                                                                                                                                                |
| **Inaccessible**       | Path exists but YARK cannot read it (permissions).                                                                                                                                          |
| **Not an ASA install** | Non-empty folder without ASA layout (wrong folder / foreign contents). Operator-facing label for classifier health `suspicious` — not a malware warning.                                    |
| **Check failed**       | Unexpected I/O while probing the path.                                                                                                                                                      |

## Common pitfalls

1. Wrong map URL quoting → ASA Commandline log drops quotes / misparses session.
2. Putting RCON / passwords / QueryPort on CLI → use `syncProfileSettingsToIni`.
3. Default Node escaping around the spaced map URL → unwanted outer quotes.
4. cmd / start / `.cmd` wrapper → lifecycle tracks the shell, not ASA.
5. Treating OS spawn as `running` → wait for RCON (or `skipReadinessCheck` in tests).
6. Expecting Runtime logs with native console → pipes and Saved/Logs tail are
   off in that mode (use the console window, or turn native console off).
7. Thin Runtime with console off → check `ShooterGame/Saved/Logs/ShooterGame.log`
   exists and that `-log` is on the command line in Runtime system lines.
8. Treating client INI regeneration as user dirty → sanitize first.
9. Assuming restart skips backup → it takes a fail-hard `pre_restart` snapshot
   after stop and before start (`servers:restart`).
10. Using `skipPortValidation` on busy ports → still blocked; only inconclusive may proceed.
11. Expecting session ports to persist in SQLite → they only affect that run’s INI/CLI;
    stop/RCON still use the live runtime ports until the process exits.

## Tests that lock behavior

| File                                                   | Focus                                                                                     |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `tests/unit/launch-args.test.ts`                       | CLI shape; no listen/RCON/passwords/QueryPort                                             |
| `npm run e2e:import-install`                           | Windows UI: Import install wizard (#254) — nested/ready/Already managed, profile-only INI |
| `tests/unit/sync-profile-ini.test.ts`                  | Exact INI keys / null password → `""`                                                     |
| `tests/unit/validation.test.ts`                        | Ports, paths, cluster, mods, conflicts                                                    |
| `tests/unit/host-port-probe.test.ts`                   | Host bind classify, suggestions, UDP release, error prefixes                              |
| `tests/unit/instance-host-port-start.test.ts`          | Start gate busy/inconclusive/sessionPorts                                                 |
| `tests/unit/left-running.test.ts`                      | Leave identity parse including optional runtimePorts                                      |
| `npm run e2e:host-port-probe`                          | Windows UI: busy modal, Edit ports, session start                                         |
| `tests/unit/ini-service.test.ts`                       | Sanitize + semantic validation                                                            |
| `tests/unit/import-existing-install.test.ts`           | Mod tree discovery + GUS prefill + health gates                                           |
| `tests/unit/configuration-wizard-model.test.ts`        | Presets, difficulty, preserve unknowns                                                    |
| `tests/unit/asa-log-tail.test.ts`                      | Saved/Logs decode + follow for Runtime                                                    |
| `tests/unit/instance-stop.test.ts`                     | Pre-stop backup order / best-effort failure                                               |
| `tests/unit/instance-restart.test.ts`                  | Restart order, backup failure recovery, lock conflict                                     |
| `tests/integration/process-manager-real-start.test.ts` | win32 direct spawn / spaced paths                                                         |
| `tests/unit/public-ip-service.test.ts`                 | ipify JSON parse, non-IPv4 rejection, timeout envelope                                    |
| `…/JoinInfoModal/joinInfoModel.test.ts`                | `open IP:port` builder, host validation, password mask                                    |
| `…/useWorkspaceJoinInfo.test.ts`                       | Shared header/modal IP refresh                                                            |
| `npm run e2e:launch-args`                              | Also covers join-info chrome smoke on Windows                                             |

See also [backups.md](backups.md) (restore requires `!isActive`),
[e2e-validation.md](e2e-validation.md) (prepared-host lifecycle validation),
[updates-steamcmd.md](updates-steamcmd.md) (stopped-server safe update,
Overview **Update All** fleet queue, `pre_update`, rollback, real-host validation),
[logs.md](logs.md) (runtime buffer from piped stdout/stderr and Saved/Logs tail;
`npm run e2e:launch-args` asserts structured/raw tokens on Runtime `Commandline`),
[rcon.md](rcon.md) (workspace console / players / ban list),
[settings.md](settings.md) (tray, Start with Windows, auto-start summary), and
[clusters.md](clusters.md) (transfer-compliance reports and cluster launch trio).
