# Changelog

All notable changes to **Obsidian Command NewGen** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

How to bump versions and cut releases: see [docs/versioning.md](docs/versioning.md).

## [Unreleased]

## [0.38.0] - 2026-12-28

### Added

- **Full Discord control**: the Discord control link can now also force close, run the warned maintenance restart (with the wild wipe set for that map), cancel a countdown, update, back up, send a chat message, list and kick players, reconnect RCON, reset crash restarts and resume paused schedules. Backup restore, ban, unban and free RCON commands need a role listed in `ownerRoleIds` of `discord-control.json` and stay refused without it. Every action runs once, is logged with the Discord user id, and the bot can ask how it really ended.

### Fixed

- The Discord control link now keeps trying every 15 seconds when its address or port is not available at startup. Before, one failed attempt cut the bot off until NewGen was restarted.

## [0.37.0] - 2026-12-20

### Fixed

- **Minimized server consoles no longer drop to ~21 FPS.** Windows 11 (22H2 and later) ignores the 1 ms timer request of a process whose window is minimized, so ASA's frame limiter sleeps in 15.6 ms steps and a 30 FPS server runs at about 21.3 FPS with almost no game-thread work (ServerPerf: flat `fps≈21.5`, low `gtMs`). NewGen now sets `PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION` on every `ArkAscendedServer.exe`: right after each server spawn, once at startup (covers reattached servers and servers started outside NewGen) and every 5 minutes. It applies live, changes nothing else on the process, and logs only changes and failures. Settings → Servers → **Keep full server FPS when the console is minimized** (on by default). Measured on a live host: a minimized map went from 21.5 to 29.9 FPS.

## [0.36.0] - 2026-12-18

### Added

- **Canary update gate**: one map (e.g. Aberration) takes a new ARK build first; every other map, on this manager and on other machines, auto-updates only after that map ran the build green (running for 5 minutes on the new build and answering RCON). The state is shared through a small MariaDB table, checked every 10 minutes. The canary has no fixed retry limit: a failed update is retried and a crashed canary is started again on every check, while the other maps wait. Overview shows the gate state and has a _Release update by hand_ button. Off unless `update-gate.json` is set up (see docs/maintenance.md).
- **Operator action log**: Start, Stop, Restart and Force close from the app, lifecycle commands from the Discord control panel (with the Discord user id) and scheduled restarts (with the restart and wipe result) are logged as `operator_action` events. Logs → **Operator actions** filter shows who did what (also plugin deploys, RCON commands, backup restores, server edits and updates), and **Export CSV** saves the events (or only the actions, when that filter is on) to an Excel-safe CSV. The Logs page now loads the last 1000 events instead of 300.
- **Crash Doctor**: when a server crashes, NewGen reads this session's Unreal crash report (`ShooterGame\Saved\Crashes\UECC-*\CrashContext.runtime-xml`) and records where it happened — the exception, the top of the call stack, the AsaApi hook it passed through (e.g. "while an RCON command was being handled") and the plugins in the stack, with a confidence level. A plugin is named as the cause only when its DLL is the top frame; plugins further down the hook chain are listed as "not proof". The diagnosis lands in the crash event, Runtime log and crash notifications.
- **SteamCMD retries**: a transient `app_update` failure (download interrupted `state is 0x6xx`, Missing configuration, No subscription, login/network timeout, steamcmd.exe crash 0xC0000005, generic exit 6/7/8) is retried up to 2 times after 30 s and 90 s. Not enough disk space (0x202) and disk write failures fail at once with the reason. Cancel and Pause still win during the wait.
- **Discord bot event feed**: the Discord control link answers a read-only `events` request from the bot's status service user with new NewGen events after a cursor (first poll returns only the baseline, so history is never replayed). Scheduled restart results, plugin deploys and updates go to the bot's updates channel, failures, crashes and exhausted auto-restarts to its alerts channel, and app-started Start/Stop/Restart/Force close to its admin log. Discord-started actions are not repeated (the bot logs those itself).
- Discord notifications (Settings → Discord): **Scheduled restart done** / **Scheduled restart failed** send one message per map after the scheduled restart and its wild wipe (with the wipe result and the error text), and **Plugin deployed** reports Plugin fleet deploys and rollbacks.
- **Plugin fleet** (AsaApi tab → Plugin fleet): one AsaApi plugin compared across every server — installed build (DLL SHA-256 + PluginInfo version) and config hash, with build and config drift marked. A **plugin library** in the app data folder keeps every build added from a zip or saved from a server. **Deploy** puts one library build on the chosen servers one at a time: running servers get `plugins.unload` → file swap → `plugins.load`, and if the new build does not load the previous build is put back and loaded; stopped servers get the files for their next start. Each server's previous build is saved to the library first, plugin configs stay as they are, and every deploy is logged as a `plugin_deployed` event.
- Official **Dragontopia** map (`Dragontopia_WP`) in the map picker, with map art. Taken from upstream YARK (#735).
- AsaApi plugins can be **loaded, unloaded and reloaded on a running server** over RCON (`plugins.load` / `plugins.unload`) from the AsaApi tab, with a 60 s reply wait. Taken from upstream YARK (#731); the NewGen staged plugin swap is kept.

### Fixed

- **Stop and restart** wait for the map `.ark` file to appear or update after `SaveWorld` (up to 3 minutes) before sending `DoExit`, so a slow world save no longer races the shutdown. Taken from upstream YARK (#737).

## [0.35.0] - 2026-12-17

### Added

- Frozen server watchdog (Settings → Profiles): a server counts as frozen when RCON does not answer and ShooterGame.log stops being written (ASA logs a ServerPerf line every minute) for 3 minutes. NewGen reports it in Events and on Discord (crash toggle), and in Restart mode (default) restarts it once after 10 minutes through the normal restart path. If only RCON is stuck while the log is still written, it is reported once and never restarted. Stops, restarts and maintenance are ignored.

### Changed

- Transfer-safe saves are skipped when ASA's own autosave finished at least 30 s after the arrival, so a transfer no longer causes a second save right after an autosave.

## [0.34.0] - 2026-12-17

### Changed

- Joining or leaving a server no longer saves the whole world. Every map stalled for 0.3-1.3 s on each login and logout (ping spike), because the player-session watcher sent a full `SaveWorld` even with `-usestore`, where there is no `.arkprofile` to back up.
- New setting **Settings → Profiles → World save when players join or leave**: Transfer-safe (default), Off, or Legacy (the old save on every join and leave).

### Added

- Transfer-safe saves: when a player arrives by cluster transfer (their transfer file in `<ClusterDir>/clusters/<id>` was just rewritten by the download), NewGen sends one `SaveWorld` on that map 60 s later. Arrivals before the save are combined into it, a map saves at most once every 3 minutes, only one map saves at a time, the save gets 120 s and one retry, and the result is written to Events. A transfer that lands while NewGen restarts or self-updates is caught on the first poll after start. If the cluster folder cannot be found, every arrival gets a save.
- Transfer snapshots: changed, non-empty cluster transfer files are copied to `transfer-snapshots` in the app data folder after they stop changing (newest 10 per player, 14 days). The cluster folder itself is only read.

### Fixed

- Stopping or restarting a server no longer sends one extra `SaveWorld` per online player next to the graceful stop.

## [0.33.1] - 2026-12-16

### Fixed

- Server updates are no longer missed when steamcmd.net lags behind Steam. The public build is now also read straight from Steam with SteamCMD (`app_info_print`), and the newer build wins. On 2026-12-16 the v102.5 release showed every server as up to date for hours.

## [0.33.0] - 2026-12-07

### Changed

- Backups, Logs, Downloads, Clusters, Settings and Hosted resources use a centred, framed layout with a metal header plate, matching Overview and the server workspace.
- Backup health cards show the map art, the latest backup and the counts as chips. Logs and backup cards get a colour rail by severity or health.
- The active and the interrupted download are shown as a larger row with a bigger progress bar.
- Cluster transfer limits read as "1 day" (the exact seconds are in the tooltip). Remove server is no longer a red button.
- Stopped servers on Overview show slots, mods, cluster and version. The fleet counts are larger.
- Force close and Delete server sit in a separate Danger zone at the bottom of the workspace quick actions.

### Fixed

- A crash during a maintenance window or while another task holds the server is retried after 60 seconds instead of leaving the server down.
- A server killed at the 10-minute readiness timeout counts as a crash and is restarted. A restart that had to force-stop the server still starts it again, with a warning event.
- A failed SaveWorld no longer aborts a restart when the server then exits cleanly.
- INI changes queued while the server runs no longer overwrite edits made to the files by hand. On stop, only the keys the queued draft changed are written. If both sides changed the same key, the queued value wins and a warning event is added.
- Move installation keeps backup locations and backup protection.
- Manual restore, server delete and AsaApi install, uninstall and plugin changes wait for other work on that server instead of running beside it.
- Reinstalling AsaApi keeps your `config.json` and `Permissions/config.json`. The new default copy is saved next to them as `<file>.new`.
- Restarts after an update, verify, pause or cancel get the full readiness window.
- A clone is created with auto-start off. A clone that copies the server folder has no cluster, so the same world cannot run twice in one cluster.
- A countdown cancel that arrives after the update has started is refused, so the server is not left stopped.
- Backups and copies really skip `ShooterGame\Saved` when it is excluded.
- AdminListURL changes on a running server are queued like other INI changes.
- With AsaApi off, a `Version.dll` that AsaApi did not install is left alone. Parking or restoring AsaApi's DLL is logged.
- Protected backups are deleted only from the Backups tab. "Delete all listed backups" in Logs skips them.
- A plugin that was disabled stays disabled after a zip update.
- Cluster and INI import changes update only their own profile fields, so they no longer overwrite other profile edits.
- Saving the Server form keeps mods, cluster and auto-start changes made elsewhere while the form was open. Only the fields you changed on the form are written.
- Saving a Hosted Resource from its editor no longer undoes an admin added or removed with the Survivors star while the editor was open. The save is refused and you are asked to reopen the editor.
- Download Cancel and Pause stop only the affected server's backup jobs.
- Quitting the app waits for move installation, restore, delete and AsaApi work. SteamCMD downloads still let you quit and resume on the next launch.
- The Maintenance tab and the crash recovery settings no longer revert a setting you just changed when a refresh returns late.
- Hovering a tab in the top navigation no longer covers its name with a tooltip.
- A recovered world-backup failure shows as a warning, not critical, in the backup overview.
- A failed SteamCMD reinstall puts the previous `steamcmd.exe` back.
- Lighter background work: the player-session profile scan runs once a minute, and the Backups panel refresh fallback runs every 60 seconds.

## [0.32.1] - 2026-12-05

### Fixed

- Crash recovery no longer gives up after the quick restart attempts: it keeps retrying every 15 minutes until the server stays up, and a failed start is retried instead of waiting for the next crash. A server whose boot failed because CurseForge or Steam was briefly unreachable now comes back on its own.
- A short CurseForge rate limit or gateway error (429/502/503/504) on the personal API key is retried once before Mod Center shows an error.
- A failed read of the saved CurseForge key is no longer cached until restart; the next request tries again.
- Re-adding an AsaApi plugin zip keeps the operator's `config.json` and other settings and data files (the zip's differing copy is saved as `<file>.new`), and a failed swap restores the previous plugin folder.
- Backup retention, cleanup and manual delete never remove live server data or another server's archives; disk reconcile no longer adopts them.
- Crash-recovery process rows survive a failed Windows process query, non-ASCII install paths match, and a reused PID is never force-stopped.
- RCON rejects out-of-range packet sizes and reports a wrong password as rejected instead of stalling.
- SteamCMD installs and copies work in folders whose names contain typographic quotes or square brackets.
- Restoring a profile database snapshot that also fails no longer offers the same snapshot again; the next one is offered.
- Downloading an app update found through the GitHub fallback loads the update feed first instead of failing with "check first".
- Deleting a server's install files is blocked when another profile uses the same folder in different letter case, or a folder nested inside it.
- Discord control request receipts older than one hour are pruned instead of accumulating forever.
- Numbers and dates use a fixed `en-US` format regardless of the Windows locale.

### Changed

- The test suite runs on Node 25+ (jsdom Web Storage restored in setup), and the Python CI-script tests are skipped when no Python 3 is installed.

## [0.32.0] - 2026-12-04

### Added

- Configure a personal CurseForge API key once in Settings or directly from Mod Center, with Windows-user DPAPI persistence and immediate direct API access.

### Fixed

- Prefer the saved personal key over an existing metadata proxy; preserve previous catalog results on request failure.
- Refresh the current server's mod names and images immediately after saving a personal key, without changing its configured IDs or load order.

## [0.31.0] - 2026-12-03

### Changed

- Rework NewGen's tactical renderer surfaces, fleet command cards and loading chrome around the supplied iron artwork; leave server operations unchanged.

### Fixed

- Distinguish an unconfirmed ASA startup timeout from a confirmed process failure after SteamCMD updates; keep the process under normal monitoring and avoid stopping or restoring pre-update backups on timeout.
- Recheck RCON after the post-restart settle period and use command-specific response timeouts for SaveWorld and DestroyWildDinos. Report unconfirmed commands without automatically resending them.

## [0.30.1] - 2026-11-30

### Fixed

- Recognize the configured ASA map token in its save folder for world backups, including custom map names without `_WP`.
- Recover a stopped server once if its pre-restart backup fails, report the failure, and skip post-restart wild wipe.

- Verify the GitHub-only 0.30.1 Windows release.

## [0.30.0] - 2026-11-27

### Added

- Add the optional WGS RAM optimization switch in Settings → Profiles to trim accessible processes' working sets immediately before server launch. Disabled by default; may cause a brief pause.

## [0.29.1] - 2026-11-27

### Fixed

- Remove inherited Cloudflare deployment; build website artifacts on GitHub only and keep desktop updates on NewGen GitHub Releases.

- Integrated release verification for NewGen 0.29.0.

## [0.29.0] - 2026-11-27

### Added

- Use both supplied rusted-iron textures as the visual foundation for the desktop shell, navigation, server cards, dialogs and notifications; add motion-aware scene drift and radar/light-sweep effects.
- Extend the tactical command-deck material system across Server, Mods, Launch, INI, Backups, Logs and Settings with stronger texture visibility, brass structure and clearer telemetry surfaces.
- Use the bundled real ASA map landscapes as server-card hero covers, with a dark title veil and restrained hover motion.
- Remove YARK branding from ordinary UI labels and gallery demo content while preserving required GPL third-party attribution.
- Rename the INI/profile reconciliation choices to plain file/profile language; keep the profile values behavior unchanged.
- Compose ASA passive mods first in `-mods` and once in `-passivemods`; share the same effective mod lists with Launch preview and prevent stale raw flags from relaunching removed mods.
- Add independent per-map daily restart timers with individual enable and wild wipe options; reuse the existing restart runtime and preserve existing weekly schedules.
- Wait ten minutes after server and RCON readiness before maintenance wild wipe, skip wipe if the server process changed, and scope completed restart occurrences to each map.
- Preserve verified ASA Loader and game process identities across manager restart; recover a live Loader checkpoint through its verified ASA child and fix Windows child discovery.
- Keep managed ASA servers running on desktop quit or manager self-update using the existing process checkpoint and reattach path, with one quit dialog offering Leave, Stop, and Cancel.

- Obsidian Command NewGen's independent black-and-gold desktop identity, crystal logo and splash, while preserving the existing server list, live metrics, and original UI actions.

- Opt-in private Discord control API for host-local map status and lifecycle actions, with strict role/channel authorization, read-only service identity, TLS credentials, replay protection, and live RCON player counts. Disabled by default until explicitly configured.

- Independent GitHub release packaging and optional direct CurseForge metadata access with a Windows user-encrypted local API key that survives app updates.

- Extend Hungarian UI localization to shared page headings, workspace tabs, settings navigation, server status, metadata and common dialog controls.

- Bundle original tactical map illustrations, optimized user-provided texture and CC0 particles, optional interface sounds, animated atmosphere and workspace hero treatment.

- Tactical NewGen dashboard with responsive map cards, shared backdrop and optional background artwork, animated startup and busy overlays, and consistent modal and notification styling. Server engine and runtime actions are unchanged.

- Obsidian Command NewGen Windows release integrity checks for the Setup, Portable, update manifest and SHA-256 checksums.

### Changed

- Ark Server API **Add plugin zip** works while the server is running (AsaApi’s place-then-`plugins.load` path); replacing a loaded DLL still needs Unload or a stop, and Off/delete stay stop-gated (#544).
- Dependencies: Mantine and mantine-datatable **9.8**, Electron **43.8.13**, React **19.3**, plus electron-builder/updater and tooling patches (knip, Playwright, Prettier, TypeScript-ESLint). Theme sets **cursorType pointer** so Button/ActionIcon keep the hand cursor after Mantine 9.8 stopped hardcoding it on UnstyledButton.

## [0.28.0] - 2026-11-25

### Changed

- README and getyark.com show **installer (.exe) downloads** only (Worker-backed), instead of Shields' all-asset GitHub total that also counted blockmaps and update manifests (#632).

### Added

- Discover mods can **Hide already added** (checkbox) and keeps search / category / sort / page when switching back from Server mods (#639).
- Server Mods can reorder load order without drag: row **More actions** kebab and right-click share the same action list (**Move to top / up / down / bottom**, Copy, CurseForge, local folder, Clear files, …), **Alt+↑/↓** on a focused row, and **Apply sort as load order** when a column sort is active (disabled while filters hide rows). View and Remove stay as icon shortcuts (#638).
- Server Mods inventory supports **row selection**: checking rows replaces header Enable all / Disable all / Remove all disabled in place with Enable / Disable / Remove (same icons; Remove stays red) and icon Clear. Counts (**N selected** · active · disabled) sit on one line under the actions on the right; **IDs** stays and can **Copy selected** Project IDs in load order. Selection clears on view or server switch (#635).
- Server Mods can **Open local folder** and **Clear downloaded files** per row (More actions kebab, context menu, and detail drawer). Clear only deletes that mod’s ASA folders after confirm so the next Start fetches them again; it stays off while the server is running (#702).
- Server Mods can **Add Project ID** when CurseForge has no usable page for a numeric ID: the row stays on the list without metadata until **Check CurseForge again**, and Start still loads it once you enable it (#698).

## [0.27.0] - 2026-11-15

### Changed

- Backup history drops separate Map, Status, and Type columns: the File title shows status color (and map · type), and Status/Type filters sit on the File header so medium panels need less horizontal scroll. File absorbs leftover width (Date/Size/Actions stay fixed) so an empty filter result does not jump columns, and long archive names use a soft clamp only on narrower panes. Deleting a protected backup shows the operator note in a raised callout on the confirm dialog.

### Added

- Server Mods **IDs** menu copies All / Enabled / Disabled Project IDs (load order). Paste a list into Add by ID (commas, spaces, or new lines). Row context can copy a Project ID or CurseForge URL. With mods on the list, Add shares one toolbar row with Find and Status (Enabled / Disabled / Passive); filters do not change load order and drag stays off while active (#634, #636).
- Mark completed backups **Protected** (optional note) so Cleanup and retention do not delete them; they do not consume a Keep last slot. Explicit delete still works with a stronger confirm. World and INI settings can auto-protect new **Backup now** archives (#701).
- Configuration → INI Files sorts settings from a menu: **Unsorted** (INI sections, file order, and the default), **By category** (category groups, settings in the order they appear in the file), or **Alphabetical** (category groups, names A to Z). A filter or sort icon sits inside each menu, and each sort explains itself on hover. The menu keeps Collapse and Expand on screen when the window is narrow. The choice is remembered on this PC. Save still updates each value on its current line.
- Configuration → INI Files adds a setting from **Add setting** above the table. The form asks for the section (ServerSettings, SessionSettings, Message of the day, or a mod section you confirm), the setting name, and the value. Known settings show up as you type, and any other name is added as plain text. The table stays a list of existing settings, and scrolls to the new row after you add it. The change stays a draft until Save (#705).
- When Save overlaps a change made outside YARK, Configuration lists each setting so you can pick your edit, the file value, or the last save, then accept. The notice stays until you accept, and then the outside-change notice closes (#696).
- A GitHub issue opened by someone other than the maintainer or a bot is posted to Discord by Yark Bot (repository variable `DISCORD_ISSUES_CHANNEL_ID`).

### Fixed

- Server Mods pauses profile→inventory sync for the length of an optimistic enable/disable/remove write so a mid-write poll cannot clobber the mirror or skip rollback (#635).
- Profiles whose schema version was already 30 without the Protected-backup columns can mark backups protected again after a restart (migration 31).
- Backup history no longer silently drops rows when the ZIP was deleted outside YARK: the row stays as missing on disk (highlighted in the list), restore/export are blocked, and the server Backups panel shows a dismissable warning while any archive is missing. The File Status filter can isolate **Missing on disk**.
- A malformed INI conflict row no longer hides the other rows in the Save conflict review (#696).
- Configuration → INI Files uses the same gap between search, the category filter, and the sort menu. On a narrower pane, search sits on its own row, and Reload, Restore, Discard, and Save become icon buttons the same size as the server card actions. Each name shows on hover.
- The settings sort tooltip closes when you pick a sort, so it does not flash in the corner of the window.
- Changing the INI settings sort updates the menu immediately. The table redraws just after, because each setting is its own input.
- Accepting an INI conflict writes the value you picked, including a password, and the next Save uses that file. Choosing the value already on disk still checks the file has not changed again. Other edits already in the file stay, so the next Save does not write over them (#696).
- Create cluster and the setup assistant suggest a Cluster ID like `yark-cluster-7f3a9c2e` instead of `yark-cluster-1`, so the in-game transfer list does not include other people's servers that reused the same default ID.
- Transfer **Save** re-reads member INI files when seeding an empty or tribute-only cluster template, so a later **Apply INI template** cannot restore settings from a stale Transfer panel snapshot left under the server workspace overlay.
- Overrides and Loot **Save** no longer replay stale named-engram or supply-crate text edits onto the draft, which could make Save look failed after a successful write or leave the draft missing live lines still on disk.
- **Add setting** no longer writes into the previous section when a mod section was typed but not confirmed; it asks for **Add section** first. The INI sort preference survives a blocked `localStorage`, and `SelectField` keeps caller `classNames` (#705).

### Docs

- Documented shared workspace tab headers (`WorkspaceSectionHeader`), BanList line format vs AdminList CSV, and the Electron `e2e-server-fixture` helper for server file-write suites (#678, #688).

## [0.26.3] - 2026-11-07

### Fixed

- ASA v97 / UE 5.8: the default `GameUserSettings.ini` ships `[/Script/ShooterGame.ShooterGameUserSettings]` `Version=5`; Start and INI restore also seed minimal client shell stubs and ensure that marker (missing it regenerates the whole GUS and wipes rates/RCON). Sanitize keeps those shells on disk.
- New servers seed `GameUserSettings.ini` with that profile’s session name, ports, and passwords (not the template’s 7777/27015/27020), and after the server becomes ready YARK re-writes those identity keys if ASA rewrote the file — so the Server-tab conflict banner should clear without a manual choice.
- **Stop** no longer sits on **Waiting for server to finish starting…** for up to 10 minutes when RCON never becomes ready; it skips the rest of readiness and runs the graceful stop. Adopting INI ports or passwords while still starting also refreshes the live RCON probe.
- **Use file values** on the Server tab keeps the admin password (and any blank ports) already in YARK when `GameUserSettings.ini` omitted them, so the rest of the file identity can still be adopted after an ASA rewrite.

## [0.26.2] - 2026-11-04

### Fixed

- **Stop** no longer force-closes the server 30 seconds after DoExit. It waits until the process finishes, then says whether the map `.ark` file was rewritten.

## [0.26.1] - 2026-11-03

### Fixed

- Server Mods accepts an ASA CurseForge project whose slug contains an underscore, such as Speed_Costumes (932759), including a link opened on Files or another tab of that project (#692).

## [0.26.0] - 2026-10-28

### Added

- Settings → Appearance and the setup assistant list **Glassy** beside Fluent and Plasma Breeze. The theme was already on main for 0.25 and stayed out of those lists; a saved Glassy choice still applied. Glassy can turn the day or night scene off. The glass panels stay.
- Game.ini Visual adds **Loot** beside Settings and Engrams, so a supply crate override can be edited by crate and item name, checked against the server map, and rolled from the Simulator tab (#686).
- A loot crate shows a note only when that override is not used on the server map (#686).
- Loot lists the ring drops and cave crate tier 4, and explains that a weight is a share of its list and that a full set includes every entry (#686).
- Loot names the supply crates from the beacon list, including map-specific drops, and says which maps use each one (#686).
- A loot set says how many of its entries drop. Several items on one entry share that quantity, each with its own weight, and a class with no catalog name is marked as missing from the item list (#686).
- The loot Simulator names the crate being rolled and puts one open beside many opens. It no longer repeats that an appended crate leaves out the game's items (#686).
- The loot editor scrolls when a crate has more sets than fit on screen (#686).
- The loot crate list scrolls when more crates are loaded than fit beside the editor (#686).
- Loot item weight, blueprint chance, and quantity stay aligned when a hint or a missing quantity is showing (#686).
- A loot set and entry show weight, count, quality, and blueprint errors on the field while you edit them (#686).
- Clearing a quantity that was already saved empties the field and marks it until you enter another number (#686).
- A loot error uses a red border only on the card that has it, and a set can be removed from the crate. The crate no longer has its own Roll button. The Simulator tab rolls that crate (#686).
- Loot remove actions use a trash icon and the danger color so they stay visible on the card (#686).
- An empty loot entry says to add an item, and save stays off until that entry has one or is removed (#686).
- Saving a loot crate leaves that crate open (#686).
- The loot crate list shows a color mark and the class under the name (#686).
- The Simulator tab rolls the selected crate and does not open the editor (#686).
- Saving a supply crate no longer stops at 20 sets, 40 items, or 16 classes. The file can hold as many as the game line already has (#686).
- Removing one item from a loot entry keeps the weights of the items that stay, and an empty set stays until that set is removed. A crate the beacon list does not tie to a map is marked unknown. The Simulator stays inside the seed and roll limits and says when a quality power is not part of the roll (#686).
- Clearing the loot Simulator seed stays an error instead of rolling as seed 0. A saved entry that lists the same class twice keeps a separate row for each one (#686).
- Game.ini Visual adds **Engrams** on its own row under the file toolbar. Named overrides can be searched and edited. A blank row adds an official or custom engram after a cost, level, Hidden, or prerequisite is set. A new line does not add Hidden on its own. Points per level are edited there instead of Settings, and any level can be removed. Save rewrites only those lines (#684).
- The engram hint that a class alone does not change the game uses the lighter danger red, so it stays readable on Breeze dark. Clearing a saved line back to an empty cost and Hidden off is refused the same way. Save stays off while that error is showing on Overrides. Settings, Points per level, and GameUserSettings.ini still save their own lines. A dot on another view shows that it still has unsaved lines. The class box on a saved engram searches the official list. Named engram lines stay out of Settings, and a points-per-level key in GameUserSettings.ini stays on that file. A class name with a space is refused, and the field says so (#684).
- When GameUserSettings.ini differs from the server form, the Server tab labels each changed field and shows its file and YARK values, with passwords hidden. Operators can copy the file values into YARK or keep the YARK values; copying checks for port clashes (#682).

### Fixed

- Dark themes draw field errors in the brighter danger red, so they stay readable on Breeze (#686).

### Docs

- Documented AdminList CSV/CR-only parse vs LF publish, shared AppSurface material class roles, `ini:save-semantic` IPC bounds, and the prepared real-host workflow inventory (#652, #671, #12).

## [0.25.0] - 2026-10-23

### Added

- Settings → Appearance adds **Glassy** (dark and light): frosted panels on the ARK cyan palette. Cards and the sidebar stay readable in both schemes, path fields sit in the glass, and a panel under a tab line keeps a square top so the corner does not leave a gap. Delete, the other danger buttons, and the kebab Delete item use the same crimson as Plasma Breeze. On Glassy dark the kebab menu sits a step darker than the card, path fields use a dark well, cluster warning cells use a light gold veil on the cyan glass so the numbers stay readable, icon-only actions sit on a frosted plate, and primary actions such as New server and Start use that same frost on the accent. Glassy light uses that teal on a light sheet instead of sky blue, its buttons keep a frosted mint plate, and header links such as Check servers health stay clear. Disabled buttons stay a flat translucent fill instead of frosted glass, so actions such as Restart and an up-to-date Install recede next to Start. The Collapse navigation label opens into the sidebar, and hovering that control no longer draws a glow line from the fleet metrics through the server cards. RCON cards clear the tab line, server log panels and backup kind tabs meet their tabs, discrete panels such as Maintenance follow the panel radius, and the Downloads queue clears the splitter. Fluent and Plasma Breeze stay opaque and square.
- Visual Configuration Save applies only the changed simple settings onto the latest INI on disk, so non-overlapping edits from Notepad (or other tools) can coexist; overlapping changes still refuse a silent overwrite (#667).
- When INI files change outside YARK while the visual editor is dirty, an info banner summarizes how many settings changed outside YARK, offers a View outside changes link with a compact detail popover, and tells operators to click Save to merge when edits do not overlap (no Reload CTA in that banner); warning/error stay reserved for text-mode Save and real conflicts (#667).
- Configuration Save refuses to overwrite `Game.ini` / `GameUserSettings.ini` when those files changed outside YARK since the editor loaded; the editor also re-checks on window focus, auto-reloads when clean, and always offers Reload from disk (#665).
- Configuration and cluster INI visual editors highlight unsaved rows, show the last saved value (or that a key is absent), and support per-row revert or discard without clearing other drafts (#661).

### Changed

- Workspace tabs share one header: a title, one line of help, and that tab's actions on the right. **Backups**, **Logs**, **RCON**, and **Maintenance** use the same parent panel as Server, INI files, and Mods.
- **Glassy** dark shows the night scene between cards: a more open sidebar, denser working cards, and a denser row inside them. Attention banners use that same glass, and Start stays closer to solid. Light keeps the page sheet more open than the card and draws the hex in a faint cyan.
- **Glassy** dark darkens the night scene across the whole window so the moon does not wash out the cards. Light dimmed copy, including the server-list summary, the server header, and section tabs, is darker so it stays readable on the day scene, and the day photo stays a step darker, with only a light blur.
- Backup server cards no longer sit on a square page plate, and **Create cluster** sits above the cluster tab rule so that line does not show through the button.
- Server backup kind tabs keep a single rule under the tab. Server information panels open a gap on Glassy. Launch section labels and flag names use the same text color as the other workspace sections. The cluster INI template footer matches the dialog surface and its bottom corners.
- **Glassy** primary actions such as **Start** and **New server** use a solid accent. Idle buttons keep the glass plate. Stop stays solid.
- **Glassy** dark **Start** and **New server** use a deeper teal with a white label, so the button sits apart from the night cyan.
- **Glassy** **Start** and **New server** keep a short veil in dark and light. Hover lightens that teal one step, so it stays clear of a disabled control, and the button keeps the same top highlight as the other buttons.
- **Glassy** inactive tabs keep a quiet plate so the label sits on a surface. The active tab is a step lighter and still carries the accent line.
- **Glassy** menus, including the hosted-resource chooser, keep an edge shadow so the list sits above the glass.
- **Glassy** stays out of the Appearance theme list and the setup assistant. A saved Glassy choice still applies.
- **Glassy** toasts use the glass plate, with the same corner and edge as the other panels.
- **Glassy** Downloads holds the queue on the server-rail plate, so the empty list is not the raw scene. The SteamCMD console stays black and sits inset in that pane.
- **Glassy** light uses one neutral milk for the sidebar, the server column, and the workspace title, so the day photo does not dye that chrome green. The status column uses that same plate, so its seam stays visible. Overview holds the server list and Recent activity on that milk too, as separate plates with the card corner and a gap of the scene between them. The sidebar version stays text, so **Quit YARK** does not share a plate with it.
- A stopped server keeps a visible status dot in the server list, expanded and collapsed.
- The setup assistant Windows step includes theme family and color scheme, the same choices as Settings → Appearance.
- **Glassy** light uses the same cyan as dark, darkened to `#0c7490` so a white label still clears. Panels, borders, and idle buttons stay neutral white instead of the jungle green.
- **Glassy** lets more of the scene through secondary plates and idle controls: Recent activity, nested workspace cards, backup volume cards, maintenance slabs, Discord notification cards, neutral chips, menus, and default or subtle buttons. Those plates carry a faint top highlight so they read as glass. Stop and the cluster members table stay as they were. Fluent and Plasma Breeze stay solid.
- **Glassy** panels and cards use that same thin plate. The scene stays sharp through them, with the top highlight and no frost blur. List tables stay solid. Fluent and Plasma Breeze stay solid.
- Settings → Appearance includes a **Background image** switch for Glassy. Off clears the day or night scene, hex grid, and veil; the glass panels stay. The choice is remembered, and a missing value stays on.
- Queued and paused job labels on server cards use an accent chip, so a waiting install or update is visible on every theme.
- Cluster **Remove servers** uses the same solid red fill as workspace **Delete server**.

### Fixed

- Workspace tabs use the panel edge as the only line under the tab bar, so that divider is no longer doubled.
- **Create cluster** stays in the cluster tab row. The panel edge is the only line under that row, so the button no longer covers it.
- Maintenance **Up next** stays whole when job sections are expanded. The list scrolls instead of clipping that card.
- A cancelled install, update, or verify is stored as **Cancelled** in Logs → Updates, including a cancel after Pause, and Downloads can open that log (#86).
- On a short window the sidebar navigation scrolls, so Quit stays on screen. Download rows outside the flush queue keep their border.
- **Glassy** light toasts keep a dark title and message. The message was using the hairline color, so it disappeared on the toast.
- Fluent and Plasma Breeze dark primary buttons keep a white label and icon.
- Cluster **Transfer** Save no longer stores an empty or tribute-only INI template; it seeds from a member first so a later Apply INI template cannot wipe unrelated `GameUserSettings.ini` values.
- Plasma Breeze **Start** uses the same accent blue as **New server**. Filled primaries stay on `#3daee9` instead of a darker button blue.
- Outside-change Configuration banner clears when disk matches the Save baseline again, conflict Save captures disk details for View outside changes, and semantic INI edits keep mixed line endings / duplicate occurrence order (#667).
- The workspace join command still updates when the public IP lookup finishes after the server has already stopped.

### Docs

- Added a prepared Windows runner workflow and sanitized evidence guidance for real-ASA lifecycle, backup-restore, and safe-update validation (#12).
- The public operator docs describe visual INI merge with outside edits, cancelled SteamCMD logs, and cluster Transfer Save seeding from a member.

## [0.24.0] - 2026-10-16

### Added

- Cluster transfer settings now have a dedicated workspace section for tribute expiration, upload slots, and download slots (#325).
- Servers can mark mods as **Passive**, sending those IDs through `-passivemods=` instead of spawning their content (#509).
- getyark.com and a Shields badge can show installer downloads only, backed by a scheduled Worker that counts `.exe` release assets.

### Changed

- Workspace **Share connection details**, public-IP lookup, Quick-actions Delete server, RCON admin-star confirmations, backup History Date labeling, and release-download documentation are now documented (#505, #517, #619, #622, #623, #630).
- Cluster transfer settings patch only the six tribute keys onto stopped members instead of restoring the full INI template, protecting unrelated `GameUserSettings.ini` values.
- Cluster tabs now match Server Workspace sizing, with clearer expiration defaults, upload risks, and apply behavior (#325).
- Server workspace file-job notices now appear once above the tabs on every workspace tab (#630).
- The Launch tab's `-passivemods=` field is now managed from Mods; existing saved selections migrate to passive mods on first launch.
- OpenCodeReview supports OpenAI Responses API providers and avoids unsupported sampling settings for reasoning models.
- Mods provides **Enable all**, **Disable all**, and **Remove all disabled** actions, and Import install enables scanned mods by default.
- Hosted Resource URL fields now combine free-form entry with a dedicated resource picker.

### Fixed

- Hosted AdminList add/remove preserves comma-separated IDs and CR-only line endings when republishing the resource body (#620).
- Hosted Resource diagnostics now retain references to deleted or unpublished resources so affected server settings remain visible for repair.
- Deleted Hosted Resource references now have a direct repair action on the Hosted Resources page, and disabled resources keep their primary diagnostic state.
- Cluster documentation now states the correct seconds unit for tribute expiration values.

### Docs

- Documented the Appearance theme-family contract, workspace file-job notice placement, OpenCodeReview `/ocr` and Responses protocol variables, connection sharing, Hosted Resources, and release-download Worker behavior.

## [0.23.0] - 2026-09-23

### Added

- CurseForge proxy requests now identify the YARK desktop client and app version in logs, alongside Cloudflare's country code, for aggregate usage analysis; client IPs remain unlogged.
- Hosted Resources can be **typed** (admin list, ban list, bad words list, good words list, dynamic config, live tuning, notification URL), and every URL setting YARK knows — `AdminListURL`, `BanListURL`, `BadWordListURL`, `BadWordWhiteListURL`, `CustomLiveTuningUrl`, `CustomDynamicConfigUrl`, and `CustomNotificationURL` — now offers a searchable picker of the matching resources and can create one from the field, with a warning when a value points at a disabled, deleted, or differently typed resource (#577).
- When `AdminListURL` is a YARK Hosted Resource, EOS admin ids can be added or removed locally from RCON → Admins and via a star toggle on Survivors; YARK republishes the resource body so ASA re-fetches it on the check interval without a restart, and third-party remote lists stay read-only (#565).
- RCON → Survivors now shows read-only admin stars for third-party remote `AdminListURL` lists, using the existing EOS id/name mapping without enabling edits (#619).
- Removing an admin from RCON → Survivors or Admins now requires explicit confirmation.
- Workspace Quick actions now offers the same guarded Delete server flow as the server card menu (#597).
- Operator action icons now follow a consistent semantic palette: neutral utilities, blue primary actions, amber attention states, and red destructive actions.
- A new **Plasma Breeze** theme family (Breeze Dark and Breeze Light) joins Fluent, and Settings → Appearance now picks the theme family separately from the light/dark scheme.
- Each time a server starts, YARK refreshes its public IP and shows a copyable `Join: open IP:port` command in the workspace header. **Share connection details** shows copyable connection information and a masked join password; router/firewall forwarding is still required (#505).

### Changed

- CurseForge map metadata batches now keep up to six description requests active without waiting between waves.
- Plasma Breeze keeps KDE cyan for selection and focus while using a darker, AA-readable blue for filled primary actions; Settings now labels the scheme control **Color scheme**.

- Appearance settings now separate the visual theme family from its light/dark scheme, preserving the current Fluent/base theme as the fallback while preparing the registry for future families.
- OpenCodeReview PR comments now include an operator-facing change summary and can be triggered with the shorter `/ocr` slash command alias.
- The URL settings edited in INI Files (`BanListURL`, `BadWordListURL`, `BadWordWhiteListURL`, `CustomLiveTuningUrl`) now ship uncommented in the default `GameUserSettings.ini`, so a fresh server shows the row and its Hosted Resource picker; writing one of them for the first time now uncomments that default in place instead of leaving both a `#Key=N/A` line and a second assignment.
- Hosted Resources diagnostics now also find YARK URLs on a server's launch arguments, not only in `GameUserSettings.ini`, so a flag- or mod-supplied reference is rechecked and warned about like any other.
- Hosted Resources now shows health at a glance: a **Listening / Not listening** badge on the status card and a **Serving / Not serving / Published · not checked** badge on every resource, with an automatic diagnostics probe after a resource is created or edited while the host is on - so the card reports what was actually served, never an assumed green. Per-resource Diagnostics now separates unreachable content from hash mismatches, marks stale references on the affected cards, offers one-click URL copying, reruns automatically after serving-port and resource enablement changes, identifies settings that still use the previous port, and surfaces warning/error states in the sidebar and affected server workspace.
- Affected Hosted Resources references now link directly to the server workspace tab where the setting can be fixed.
- Hosted Resources diagnostics now remain visible across navigation and rerun after relevant server-setting saves, so a warning clears only after the affected reference is rechecked.
- The last Hosted Resources diagnostic is shared between the sidebar and page after startup, so disabled hosts with dependent servers show the same error everywhere.
- Warning tones now use a more distinct amber so sidebar and resource-card warnings are easier to distinguish from errors.
- Hosted Resources warning icons now use the same bright semantic warning tone as resource cards instead of a darker palette step.
- Hosted Resources error icons now resolve to the valid danger token instead of falling back to black.
- Discord `#releases` now announces the curated in-app What's new for the released version instead of GitHub's auto-generated PR list, so the post reads like the app rather than a developer changelog.
- The product website now leads with the running app, a clearer download path, operator-focused capabilities, and a tighter public-release story across desktop and mobile.

### Fixed

- A Hosted Resource URL wrapped in single quotes is recognised the same way as one wrapped in double quotes (#577).

## [0.22.0] - 2026-09-21

### Added

- **Settings → Appearance** groups the shell's look in one place: display size (Compact / Comfortable), theme and where the server workspace puts its panels (Auto / Drawers), with a registry behind each. An unknown or missing stored id falls back to the default, and the choice persists across restarts.
- **Light theme**: a second theme ships alongside dark, with its own ramp, semantic colours, elevation ladder and Mantine scales. Surfaces stay near-white and separate with a light hairline plus the elevation ladder (a visible grey step with hard borders is what makes a light theme read like an old dialog), the logo gets a brand plate so the dark-navy lockup stays readable, the dark theme is unchanged (pinned by a snapshot test), the light accent closes the white-label contrast gap that dark still documents, and `color-scheme` follows the theme so native widgets match.
  - **Two bits of duplicate noise removed**: a launch option that needs a value is now reported once - the conflict list and the error line were saying the same sentence twice - and RCON drops the Recent commands box, since Console history already lists the same commands with their responses and a rerun action.
  - **Appearance is a first-class setting**: Settings - Appearance holds the theme (dark or light), the display size and where the server workspace puts its panels, each applied instantly and remembered across restarts. The window canvas follows the saved theme, and the app follows Windows High Contrast and the Windows animation preference: with forced colours on it takes the system palette, and with animations off it stops moving.
  - **The SteamCMD progress bar no longer sits on top of the view**: the shell reserves a row for it, and the full-height views (server workspace, its Launch tab, the server form, every page scaffold) now fill the content box instead of claiming the whole viewport. Before, those views drew 44px past the row the bar occupies, so the bar landed on the last launch options and on Save changes.
  - **Consoles, the Launch panel and switches**: the SteamCMD and update-detail consoles now read as a native console - black plate, light ink, monospace - in both themes instead of turning near-white under the light one, since a console is a literal surface rather than a themed one. In the Launch panel, Extra arguments and the effective command stay pinned on screen while only the option grid scrolls. Every switch in the app now eases with the same 100 ms transition, set once in the theme.
  - **The window canvas follows the theme**: the colour behind the window before the first frame - and behind the crash screen - used to be the dark hull for everyone, so a light-shell operator saw black on startup and on every resize. It now comes from the saved theme, the main process repaints it when the theme changes, and the dark palette keeps the value it always had. The launch splash deliberately stays on the brand navy plate in both themes: it is the light-on-dark lockup, the same reason the sidebar keeps a plate.
- **Windows High Contrast**: YARK now follows forced-colours mode - system colours for surfaces, text and controls, the focus ring on `Highlight`, separation by borders instead of fills, and no brand texture - so it stays readable with a Windows high-contrast theme on.

- On-demand OpenCodeReview GitHub Action supports `/open-code-review` commands and manual primary/fallback provider selection without reviewing every PR push.
- Local `npm run e2e:perf` prints a repeatable cold-start-to-Overview timing snapshot for performance investigations (#219).
- OpenCodeReview now preflights the selected LLM provider and reports configuration errors before starting a review.
- OpenCodeReview requests now include OpenCode Go session routing metadata for reliable provider handling.
- OpenCodeReview no longer passes its reserved `User-Agent` header through custom provider headers.
- OpenCodeReview summaries now include the result, finding counts, review range, and provider metadata.
- OpenCodeReview now acknowledges slash-command requests and selects low/medium effort from PR size, with explicit high-effort reviews available on demand.
- OpenCodeReview installs its CLI into a runner-local npm prefix, waits for it to answer, and exposes it through a stable wrapper, so the review job no longer fails on a raced global bin link.
- Manual restart warnings can use compact Quiet, Standard, or Frequent player-notification presets before the graceful restart (#573).
- Optional per-server **crash recovery**: after a real unexpected exit, YARK can restart the dedicated automatically within a bounded attempt budget — configurable max attempts, linear backoff, and a stability window that resets the budget. Default off; intentional stops, disabled profiles, active Maintenance windows, held locks, and exhausted budgets never restart. Attempt/pause state persists across relaunch, the Maintenance tab shows attempt N of M, paused, exhausted, and the last failure reason, and the server card shows a live auto-restart countdown when a retry is scheduled (#563).
- Experimental, default-off **Hosted Resources** now supports operator notes and normalized tags for quickly identifying resources, with clearer ASA dynamic-config examples and a guided “next step” for connecting a copied URL to a server setting (#564).
- Hosted Resource edits now publish content and operator metadata atomically; listener settings and diagnostics are serialized to keep reported state consistent with the requested operation (#564).

### Changed

- Wide desktop layouts now keep Settings and server forms at readable line lengths, empty Clusters and Backups states use compact centered surfaces, and Overview shows a single New server action when the fleet is empty.
- The ASA launch-options catalog stopped using the accent as a fill: the selected entry and the active category filter were painted with `--app-color-accent-subtle`, which reads as a saturated blue block next to the muted palette. Both now use the app's selection recipe - a neutral fill plus the accent marker (soft hairline and the 3px rail) - so the catalog matches the sidebar, the Settings nav and the Logs / server-list rows.
- Alerts read again: their fill was `--app-color-panel`, the same surface as the cards and rows they sit on, so after the palette pass an alert was little more than a 1px tone border. They now sit on a dedicated neutral surface built from the hull steps - so a tinted or warmed plate ramp cannot turn a bar into a slab - with 12% of the severity tone mixed into it, that tone also on the border and the icon, and the title left in the text tone. Hosted Resources' **Next step** guidance also moved to the top of the page: it is why the operator opens that page, and below the status card it was easy to never reach.
- Two operator-facing fixes: the sidebar's **Experimental** chip no longer squashes the icon when the sidebar is collapsed to icons (the chip is hidden there and the tooltip already carries the label), and the Backups fleet alerts now render as full-width InfoBars on the page - solid fill, hairline, left severity accent - instead of a scroll box clipped at 280px inside a card, so a single alert is finally readable at a glance.
- Surfaces move from neutral grey to a tinted navy ramp generated from one hue (hull `#05080e` through text `#e6effd`, canvas `#010306`), with the hairline step lifted 8% so cards still separate from the page, and the shell's brand texture becomes film grain instead of the hexagonal honeycomb - the motif read as a generic dashboard pattern, the grain reads as material. Both were chosen in the appearance preview and are now the shipped defaults; the accent is untouched, so the documented white-on-accent gap stays exactly where it was. The launch splash and the error screen follow the same hull, so neither flashes the old colour on startup.
- The lifecycle **Start/Resume** uses the accent like every other primary instead of a green fill: a green CTA was the only primary outside the accent and could not follow an accent swap, and green stays a state colour (words, badges, dots). It inherits the documented white-label-on-accent gap the other filled primaries already share, so closing that is one global accent decision. The server card's remaining icon actions became bordered `default` so they read as controls, with meaning kept in the glyph (amber Update, red Cancel) because the bordered variant ignores the ActionIcon colour.
- Dense icon rows follow the same hierarchy: the server card's Start is the only filled icon (Stop/Enable likewise), Update/Install and the ghost placeholders went from tinted to subtle keeping their amber/red/ok icon colour, cancel-restart is a subtle red, and the per-player Ban in RCON is a subtle red instead of a wall of filled red. Non-destructive menu items (Restore, Restart) lost their tint - only danger is red - and the two confirm modals stopped passing variant="light" so their primary stays filled. App-wide audit: 0 tinted buttons or icons left, 13 filled buttons total (primaries and destructive), the rest secondary/tertiary.
- Buttons follow the Fluent appearance hierarchy: 37 tinted (`variant="light"`) buttons moved to the secondary `default`, a dialog's second filled-red action became a subtle red, and the wizard's "View changes" dropped its state-driven colour. The lifecycle row now has exactly one filled button (Start/Resume, accent) with Restart demoted to a neutral secondary control - flow control is not a warning. Opener buttons (Browse ASA catalog, Cleanup, Edit INI template, Resume schedules) are secondary.
- Buttons, alerts, menus, toasts and notifications now speak one colour language: 98 call sites that used Mantine's green/teal/yellow/orange were swept to the semantic palette (ok / attention), and the Alert resolver gained a success tone, so a green alert finally shows a green hairline instead of falling back to the default blue. The wizard's progression and difficulty ramps keep their distinct hues - those encode tiers, not status.
- Badges and chips read as one system: the theme gives every Badge Fluent 2 type (12px semibold on a 20px pill, 4px corners, sentence case - Mantine shipped 9-11px micro-text) and a neutral default (`light` + `gray`), so a fact or a tag stops wearing a colour. The 67 existing badges were swept by role: neutral facts and tags lost their blue, `teal`/`green` became `ok`, `yellow`/`orange`/`fossil` became `attention`, per-call-site `size`/`tt` props are gone, and the inline colour-mix badge was replaced by the `attention` token.
- One **AppPathRow** now owns the "path chip with its actions" row, replacing three hand-rolled copies of the same flex CSS in Settings and the setup wizard, plus the SteamCMD shared-cache rows whose Open/Clear buttons used to sit beside the heading (top-aligned against the label, not the path). The row stretches, so a `compact` path box no longer renders shorter than the Open/Choose button beside it (Settings → About app data folders), and those Open buttons use the same default variant as the other path rows.
- Buttons use two sizes again: the `compact-xs` / `compact-sm` middle scale is gone from all 54 action call sites, so dialog footers and toolbars match the inputs beside them instead of inventing a third height.
- Toolbars are flush rows: the mods sort bar drops its rounded translucent box, the INI/Overview header action groups use Mantine `Group` + `ml="auto"` instead of local CSS, and dead toolbar CSS is removed.
- Menus and popovers share one Fluent flyout shell: 8px corners (7px in Compact) with 4px rows on a 32px row height, a hairline separator instead of Mantine's darker divider, and the app's row hover colour - so a context menu and a settings popover finally agree.
- Segmented pickers use the Fluent TabList shape: a pill track with a raised pill indicator (elevation 2), no separators between segments, and a filled pill for the selected segment - neutral `surface-control-hover` (three steps above the track) with a contrast-coloured label, so it is unmistakable next to the unselected ones without competing with the accent. Applied once in the theme for the wizard, INI Visual/Text, mods filters, list controls, changelog tabs and setup wizard; the wizard's progression and difficulty pickers keep their preset colour.
- Switch labels read before the control (Fluent order): `Switch` defaults to `labelPosition="left"` in the theme, so a visible label sits left of the toggle instead of after it, and the two unnamed switches in the INI setting rows now expose their setting name to assistive tech.
- Control corners follow Fluent 2 at 4px: the control chrome radius drops from 6px to 4px (Compact 3px) for buttons, fields, badges, chips, search and list rows, and the Button/ActionIcon/Badge call sites that had overridden it for a surface radius now inherit it.
- Depth uses one Fluent 2 elevation ladder: five two-layer levels (`--app-elevation-2/4/8/16/28`) replace the per-surface dock, overlay, drawer and map-picker shadows, and Mantine's `shadow` scale resolves onto the same tokens.
- Every dialog renders through one dialog atom (`AppPanelModal`): shared title/meta header, size scale, pinned footer bar, and one close affordance, replacing the per-dialog Mantine `Modal` chrome.
- Settings and Clusters use a fused master-detail slab (no gutter, fills the viewport): **chrome** surface for contrast vs the page canvas, raised panel SettingsCards/rows inside. Settings is flush to the app sidebar; **Desktop alerts** nests event toggles in one group. List selection uses a Fluent short left notch (no status notch on the Clusters detail pane). Workspace server rail uses the same short notch as the sidebar.
- Settings, Clusters, Logs, Backups, and Downloads use flush chrome tool panes (`PageScaffold edgeToEdge`): title and actions live inside the chrome shell against the app sidebar; raised panel cards/rows stay on top. Settings and Clusters keep fused master-detail splits; **Desktop alerts** nests event toggles in one group. List selection uses a Fluent short left notch (no status notch on the Clusters detail pane). Workspace server rail uses the same short notch as the sidebar.
- Operator gotchas (`DismissibleHint`) render as an InfoBar (solid panel + left accent) instead of a translucent Alert wash.
- **Hosted Resources** joins the chrome tool-pane grammar (`PageScaffold edgeToEdge`, title and Refresh inside the shell) instead of a floating page header above cards.
- **Overview** moves onto the same full-height shell as the other sidebar pages (title and actions inside, square server rows, square **Recent activity** panel) with the shell surface, completing the app-wide tool-pane grammar.
- One shell surface is painted app-wide on the AppShell main: `--app-color-surface-chrome` plus the brand honeycomb, with transparent page panes instead of per-page chrome fills. The pattern is drawn inline (the `topography` / `tek-topology` SVG assets are gone) and faded from the content's top-left with a radial mask, so the texture sits behind the page instead of tiling the whole shell. The radial glow is hidden for now (`--app-shell-atmosphere: none`) because it read yellowish over chrome.
- Overview's fleet metrics read as instrument readouts: one labelled strip with tabular display values instead of five separate cards with prose headings.
- Tables use the app's row surface instead of the library default: `YarkDataTable` now sets `--mantine-datatable-background-color` / row border / hover / selection from palette tokens, so table rows match the Overview, Logs, and Settings row recipe (solid panel, square, hairline) instead of painting the page canvas inside the pane. Table headers are `--app-color-panel-raised`. The Mods table keeps its own transparent viewport surface.
- Border and chip consistency: every translucent `color-mix(…, transparent)` border in Settings, Hosted Resources, Clusters, and the Launch options surfaces is now a solid `--app-color-border-subtle` hairline or a solid semantic tone (matching the Alert grammar); filter and tone chips drop the `999px` pill for the control radius; the Launch options rows lose their fake translucent-white fill and the selected row's doubled border (border + inset ring) for an accent border plus the same 3px left accent bar used by the download rows.
- Fluent 2 component chrome: the remaining page-level and dialog-content boxes are square (Download rows, RCON rows, Logs update rows, Settings cache/auto-start/privacy boxes, mods thumbnails excluded, map-search and cluster dialogs, the Copy-configuration wizard, the SteamCmd dock uses the dialog radius), and the decorative gradients on the download rows and the Launch options dialog are gone (Fluent 2 is flat). Pills, status dots, nav rows, and icon tiles keep their radius.
- Hosted Resources, Backups, and Clusters pages finish the shell grammar: their page-level cards are square (`radius={0}`) and every translucent panel wash (`color-mix(…, transparent)`) became a solid `--app-color-panel` with `--app-color-border-subtle` hairlines, so those surfaces no longer depend on the brand art behind them. Modal interiors keep the dialog radius.
- Accent is now a role set instead of a loose blue: `accentPalette` in `shared/theme/tokens.ts` is the single source that feeds `--ark-blue-*`, Mantine's `blue` scale, and the new `--app-color-accent-hover / -accent-text / -accent-subtle / -accent-subtle-hover / -accent-contrast` roles. All 25 `:focus-visible` rings shared six different colors and now use one `--app-color-focus-ring`. Section eyebrows, the Launch preview's **YARK-owned** category, and interactive hovers moved off `--app-color-cryo` onto the accent; `--app-color-info` keeps the server-reported informational state separate. A contrast test now covers the accent (solid >= 3:1, text >= 4.5:1 on every surface).
- Palette hygiene: `--app-color-muted` derives from the neutral ramp instead of a fixed gray; `--app-color-danger-bright` is now AA-readable (5.0:1) and every text/icon that used the `bad` fill tone moved to it; the Mantine `default` variant set (outlined buttons, badges, popovers) is mapped to palette tokens instead of Mantine's hardcoded white label; the last hardcoded `#000` / `#fff` mixes and `var(--app-*, fallback)` guards are gone. Two new gates enforce this: a scan that fails on undefined or fallback-guarded `--app-*` tokens, and a contrast test for text, muted, and semantic colors.
- Server workspace body is one chrome surface: the list rail, main tab host, and side rail share `--app-color-surface-chrome`, the page-canvas gutter is gone, and every full-pane tab shell (form, Mods, Launch, INI, Backups, RCON, Maintenance, ASA API, wizard, onboarding) is square so tabs read as the pane instead of a rounded card floating on canvas.

### Fixed

- Switches now move on the compositor and paint immediately through expensive updates, removing delayed or uneven toggles in Mods, both INI editors, Launch, and Backups.
- SteamCMD settings say why an action is locked: an info banner ("SteamCMD is busy" / "Installing SteamCMD", naming the activity and any queued jobs, and what stays locked) plus a one-line tooltip on the disabled control ("SteamCMD is busy", "Set up SteamCMD first") - no more dead-looking buttons that read like a broken path.
- Disabled buttons keep the shape they have when enabled: Mantine painted every disabled variant with a solid fill, so the workspace Backups **Delete** looked like a filled button with nothing selected and turned text-only once a row selection enabled it. Subtle/transparent buttons now dim instead of gaining a fill.
- A loopback `AdminListURL` (for example a **Hosted Resources** URL) is now kept verbatim in `GameUserSettings.ini` instead of being rewritten to a `file://` pointer, so the Admins field keeps showing the URL and **Current ids** reads the served list (#564).
- Launch **Show effective command preview** legend uses the same colors as the command tokens (YARK-owned, Structured, Caution, Raw) (#510).
- Overview server cards open the workspace from a click anywhere on the card. The padding, the status row and the progress or crash-recovery rows were dead zones that only the server name, the map thumbnail and the metadata block answered to, and the decorative hit area that covered the metadata also hid Map / Cluster / Mods / Version from assistive tech.
- The colour palette has one source again: a hand-written wide-gamut override (`styles/radix-palette.css`, `display-p3`/`oklch`) still carried the pre-bake hues and the old `#0c1427` canvas, so on a P3 display it could repaint the app with the pre-release palette. Nothing read its unique variables; the ramp lives in `tokens.ts` alone.

## [0.21.0] - 2026-09-16

### Added

- Overview shows a one-time **Discord invite** card in the bottom-right corner; opening or dismissing it keeps it out of the way on later launches (#567).
- Optional Discord webhook alerts cover server ready/clean stop/closed by user/crash and SteamCMD job start/finish/failure, with per-event controls, custom per-event message templates (`{server}` / `{detail}` tokens), delivery testing, and cooldown protection (#241). Events group into **Server events** and **SteamCMD jobs**; each template field previews its rendered message live, and **Send test** uses the focused field's template. Template fields for SteamCMD events hint that `{detail}` is available; other events flag `{detail}` as unsupported, and rendered messages drop an unsupported `{detail}` instead of leaving blank text.

### Changed

- First-steps onboarding checklist uses shared **AppSurfaceCard** chrome and spacing tokens instead of a one-off panel recipe (#237).
- Overview search clears after create, clone, or import so a leftover filter cannot hide the new server; cluster members show map art without repeating the shared folder; header **Remove** actions are quiet red; consoles and path chips share Cascadia Mono / Consolas. Settings remembers the last category (SteamCMD / About deep links still win; the setup assistant lands on **General**).
- Downloads keeps a one-line job status and hides the SteamCMD log until **Advanced log** (opens on failed/interrupted jobs); Logs keeps severity badges, with INFO in quiet gray; backup status is a word plus a dot; Mods/Backups gotchas can be dismissed.
- Workspace tabs stay in one row as a desktop tab strip (**Backups** after Launch, **Ark Server API** last); Launch flags keep the CLI token first with a human summary underneath; maps and backup rows use human names (zip secondary); Overview Open is the identity block with a visible chevron.
- Create server stays disabled until name and base folder resolve; Server-tab **Save** waits for unsaved edits. Quick jump shows friendly maps and Ctrl+K; Settings inner categories are **Profiles** and **Log files**. Collapse controls say Collapse navigation / Collapse server list. Fleet Backups, Logs, RCON, Mods Discover, Downloads empty, and INI rows use clearer operator chrome.
- Sidebar and Settings category rails share a rounded selected pill with a short left accent notch (Fluent-style desktop nav).
- Empty Servers is centered with a SteamCMD setup prompt; selected chrome uses a brighter family accent (`#3b8cff`); new clusters default to `yark-cluster-1` / `yark-cluster-2`.
- Public product site (`getyark.com`) deploys to **Cloudflare Pages** (`getyark`) instead of GitHub Pages; Web Analytics uses Cloudflare’s automatic proxied injection (no in-repo beacon).
- Public Discord invite is now [discord.gg/DQ8nes63w7](https://discord.gg/DQ8nes63w7) (README, website, and Settings → About).
- Discord `#releases` announce prefers the **Yark Bot** Discord application (`DISCORD_BOT_TOKEN` + repo variable `DISCORD_RELEASES_CHANNEL_ID`); notify is skipped when the channel variable is unset (no hardcoded channel id).
- Secondary workspace panels load when their tabs open, reducing the initial renderer entry chunk (#527).
- Mods restores the compact Server mods / Discover segmented switcher used by the INI editor navigation.
- Mods status alerts now vertically center their message and dismiss control.

### Fixed

- Closing the server console window (or End task / Ctrl+C) while the server is starting or running no longer shows a crash state or Windows crash toast; the card and Logs record a **Closed by user** warning instead (#524).
- Restoring an **INI** backup clears any leftover Configuration draft so Start cannot flush queued edits over the restored files (#530).
- Create server no longer stays blocked after you change the install path: a disk warning from the previous folder is dropped as soon as the new path is checked.
- Downloads **Advanced log** auto-opens only for a new failed or interrupted job, and stays collapsed if you hid it for the same leftovers.
- Renderer errors show a Reload screen instead of a blank navy window.

- Fleet Logs event rows keep When / severity / server in place so the message uses the leftover width instead of clipping in a 140px column.
- Ark Server API no longer deletes a freshly installed `Version.dll` when a parked `Version.dll.yark-off` is also present (reinstall / Start with Load off).
- Pending INI queue no longer drops gameplay edits when a Server-tab profile sync races an in-flight save, and partial cluster/config INI writes materialize the full draft before clearing the queue (#530).
- INI **Text** editor fills the workspace pane; the GameUserSettings Server-tab override hint can be dismissed.
- Page canvas uses hull navy instead of pure black, so empty Servers no longer reads as a black hole.
- Discord `#releases` posts omit the SemVer cut PR bullet (`release: vX.Y.Z`) from GitHub auto-generated notes.

### Docs

- Added renderer bundle reports and a Windows memory-measurement guide to investigate idle RAM growth (#147, #527).
- Documented `pending_server_ini` in the profile-database runbook and corrected Copy configuration / cluster template apply notes for queued INI drafts (#530).
- Expanded **Ark Server API** engineering runbook (IPC, inject modes, cache, SteamCMD overwrite pitfall) and INI **Other** subgroup categorization notes (#243, #516).

## [0.20.0] - 2026-09-07

### Added

- GitHub Action posts each published release (tag + changelog body) to Discord `#releases` after the Windows release job finishes uploading installer assets (`DISCORD_RELEASES_WEBHOOK_URL`).
- Settings → About **Community** links for GitHub and Discord as neutral buttons with brand icons; Discord invite opens via the external-host allowlist.
- Workspace **Ark Server API** tab: install/uninstall community API + Version.dll (cached downloads), **Load on Start**, add plugin from zip, enable/disable via `Disabled_Plugins`, delete plugin with confirm, and a **Loading Ark Server API…** status while Version.dll/plugins delay the server window (#243).

### Changed

- RCON quick commands no longer include **DoExit** — use Stop for a safe shutdown.
- Ark Server API confirmations (Remove, Clear cache, Delete plugin) use the same panel chrome as What's new / Quit YARK.

## [0.19.0] - 2026-09-06

### Added

- Visual INI editor (and Copy configuration) keep custom mod `[Section]` keys under **Other** (last category), nested by INI section, with expand/collapse controls on the Other header (#516).
- Sidebar footer **Quit YARK** (hover tooltip + What's-new-style confirm; safe stop vs tray) uses the same quit path as the tray menu (#532).

### Changed

- INI visual editor: subtle deep-blue category headers, gray Other subgroups with a soft shade lift, soft table tint, hairline separators, opaque setting rows; Collapse/Expand use vertical in/out arrows (documented design-system exception) (#516).
- Unpackaged / `npm run dev` no longer takes the single-instance lock, so a local build can run beside an installed YARK (packaged installs stay single-instance).

### Fixed

- While a dedicated server is running, saving **GameUserSettings.ini** / **Game.ini** queues a durable draft (instead of writing live files ASA can overwrite), flushes it after Stop or before the next Start, reloads an open INI editor in place, and routes Server-tab profile INI sync through the same queue so live disk is never written while ASA is active (#530).
- YARK self-update no longer shows a raw `latest.yml` / HttpError blob during a mid-publish race: quiet startup checks stay silent, and **Check now** falls back to GitHub Releases or a short retry message (#521).

## [0.18.2] - 2026-09-03

### Fixed

- Server **Version** / **Update** chrome no longer desyncs after Update, Verify, or a second Steam build: compare uses the install-dir appmanifest only, treats local-ahead builds as current, and keeps the refresh-after-start hint when files are newer than the displayed ARK label (#490).

## [0.18.1] - 2026-09-02

### Changed

- Critical-path backups (pre-stop, pre-restart, pre-update) archive **world only** — INI stays on save / Backup now so stop and update are faster and avoid duplicate INI ZIPs (#518).
- Backup history **Date** shows English relative time for the last 24 hours and a local timestamp for older rows (tooltip shows the other form) (#515).

## [0.18.0] - 2026-08-31

### Added

- Per-server **Maintenance** tab (off by default): see what’s next, schedule jobs, and set player warning presets while YARK is open (#486).
- Scheduled **restart** with in-game chat countdown, pick one or more weekdays and a local time, Run now / Cancel, and a graceful restart with backup (#487).
- Optional **wild dino wipe** right after a successful maintenance restart (#488).
- Opt-in **auto-update** when a newer dedicated build is available: warn players, stop the map when the countdown ends, update, then start again — skipped while Downloads is paused (#489).

### Fixed

- Scheduled **restart** still runs when player warnings are Off (arms in the last minute before T0 instead of never firing).
- Maintenance fail-streak pause now stops **both** restart and auto-update for that server (banner matched behavior).
- Fleet **Cleanup** keep-limit and Keep last N keep world archives **per map**, so rotating maps no longer deletes the other map’s backups.

### Changed

- Docs: Maintenance runbook and fleet Cleanup retain rules (#315).
- Muted helper text is slightly brighter on dark surfaces.
- Keyboard: Ctrl+K Spotlight, Tab to server cards, Shift+F10 for the row menu, and Escape to dismiss menus and confirm dialogs (setup wizard still needs Skip / Close / Back) (#476).
- Keyboard: Overview search Escape clears; fleet strip tiles toggle with Enter/Space; workspace tabs and Settings categories are Tab-reachable. Card version/meta cells stay mouse-only (#477).
- Destructive confirms (logs purge, backup delete, mod remove, ban/unban, force-close, SteamCMD cache clear, and related) share one **`openDangerConfirmModal`** helper so red confirm styling and Cancel labels stay consistent (#235).
- Logs and Settings sit on the page canvas instead of a full-pane card; create/edit form sections are flush square panels (no gap, no radius) with a **rounded** map thumb; fleet and server Logs lists/consoles are the same flush slab; expanded log rows use the Open in server highlight; **Logs severity defaults to All** (not Problems); empty states drop the dashed tile; Downloads hides the console until a job exists; ServerCard uses a flat fill, a 3px status rail, and a cryo hover border (#469).
- Runtime status, cluster counts, and backup health use words (and a status dot) instead of light-pill badges; needs-attention is fossil amber (#470).
- Panels, cards, and alerts use solid fills and a tighter 6–10px radius so chrome, page, and controls read as distinct layers (#468).
- **What's new** is a wider release brief: solid panel fill, section rails instead of badges, and Earlier releases as an accordion.

### Security

- Logs, crash excerpts, events, and IPC errors omit GameUserSettings password settings and redact leftover credential assignments. SQLite and ASA INI stay plaintext for the same Windows user (#144).

## [0.17.0] - 2026-08-29

### Added

- RCON **Admins** panel: configure ASA admin whitelist via **remote http(s) AdminListURL** only (Validate, interval, Current ids); Local file / loopback hosting deferred to Hosted Resources (PHOST-001). Display names still learned into a YARK sidecar when an EOS id is seen Online (#153).
- **Create server** suggests the next game/query/RCON ports that avoid other YARK profiles (factory defaults `7777` / `27015` / `27020`, then +10 steps) with honest copy — no Settings range to configure (#55).
- **Search Maps…** on Create/Edit Server Information: CurseForge Maps card grid, in-modal **View details** step (metadata header, screenshots carousel, description), Map Name confirm, and one-step link of `map`, `mapModId`, and enabled Project ID (#295).
- Mods detail drawer: CurseForge **screenshot slider** (Mantine Carousel) with enlarge, plus clamped plain-text **description** on inspect; Worker forwards capped screenshot URLs and fetches description on get-by-id for all mods (#342).

### Fixed

- Remaster **World save folder** is persisted when `mapModId` is set (official-token remasters no longer lose a custom SavedArks folder on save).
- Clearing remote AdminListURL no longer rewrites `AllowedCheaterAccountIDs.txt` from the names sidecar on read (false Current ids after clear).
- Clone dialog suggests the next free game/query/RCON triplet across the fleet (same hunt as create/auto-clone), not only source+10; fallback +10 wraps via `offsetPort` near the port ceiling.
- RCON tab scrolls when Players/Admins stacks below the console on narrow widths (content was clipped with no scrollbar).
- **Install SteamCMD** in Settings keeps the loading state through validation and the path field updates as soon as install finishes (no second click).
- **Search Maps…** refuses unfiltered CurseForge search when the Maps class/category id is missing, instead of showing all ASA mods (#295).
- **Search Maps…** no longer flashes a transient category-unavailable error while CurseForge categories are still loading (#295).
- Mods detail drawer: decode CurseForge HTML entities in descriptions (`&lt;&lt;` → `<<`) and show **Show more/less** only when the clamped text actually overflows (#342).
- Map-mod launch token detection when CurseForge stripped descriptions glue `Map Name: Token_WP` to `Mod ID` without whitespace (e.g. Bjarnheim) (#342).

### Security

- Document AdminListURL Validate/get as operator-initiated main-process http(s) fetch (desktop trust boundary; SSRF note if IPC ever leaves local session) (#153).

### Changed

- Local/dev can set **`YARK_E2E_FULL_UI=true`** with an isolated `YARK_E2E_USER_DATA` profile to keep normal operator UI (splash, first-run setup assistant, What's new) while still avoiding real AppData.
- Server Information **Map** field keeps an input-like closed control and opens a visual popover (Official thumbs, Map mods rows, Search Maps… / Custom…) instead of a plain text Select; the popover matches the field width, stays below it, and highlights the current pick with list-selected chrome and a check (#460).
- Operator-facing **Map Name** hints no longer assume CurseForge always lists the name; copy points to the map community, wiki, or author notes when it does not (#295).
- **Official-token remasters** (Rootservers-style maps that reuse `KNOWN_MAPS` tokens): labeled `Map Name:` is inferred, `mapModId` persists, and launch adds `-MapModID=` before `-mods=` when the pack is enabled.
- Workspace **Backups** tab: clearer embedded header, shared Destination above kind tabs (default root for world/players/INI), **Backup now** in the history toolbar with Import/Delete/Clear failed, and per-kind policy open by default (collapsible, not kept across kind changes) (#231).
- First-run **primary CTAs**: empty Overview keeps one filled **New server** in the empty state (header create demoted); onboarding checklist makes **Install files** the filled primary when files are missing and demotes **Configure with wizard** (#236).
- First-run **ASA jargon help**: Mods explain Project ID / CurseForge URL; ServerForm clarifies Create vs Install files and cluster join (no INI copy); edit Cluster ID / shared directory get short descriptions (#239).
- Workspace **Logs → Backup history**: sub-tab renamed (distinct from create/restore **Backups** tab); shorter embedded intros; transient outcomes use operator toasts; Updates empty uses `EmptyState`; archive paths use `ReadonlyPath`; empty history can jump to the Backups tab (#225).

## [0.16.0] - 2026-08-26

### Added

- Root **THIRD_PARTY_NOTICES.md** credits Arkobat default INI templates, ark.wiki.gg launch-options catalog sources, and Studio Wildcard promotional map thumbnails; **Settings → About** links to it on GitHub.
- Overview **process RAM/CPU** on each server card (merged **RAM / CPU** cell) and read-only header **RAM** / **CPU** sums from dedicated-process samples when any server is starting or running; workspace Status shows per-server RAM and CPU; sampling runs only while Overview or the Status panel is visible; CPU is % of one logical processor (#302).
- Overview **fleet metric strip** (Running, Stopped, Needs attention, Updates available) with compact click-to-filter tiles; attention details open from an info control on the Needs attention tile (#314).
- Overview **survivor counts** on each server card and a read-only **Survivors** header label from the ListPlayers cache (header Survivors / RAM / CPU only while a server is starting or running); workspace Status shows Survivors and Uptime (install check time stays in attention details only); RCON panel uses Survivors wording (#301).
- **Decomposition map** for oversized backend services and renderer pages — phased boundaries, test inventory, and PR checklist ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **backup cleanup planner** module (`backup-cleanup-plan.ts`) extracted from `backup-service.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Backup fleet health** helpers extracted to `backup-fleet.ts` (health badges, alerts, disk stats) with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **backup restore** helpers (`backup-restore.ts`) extracted from `backup-service.ts` — map folder selection, file filters, players layout checks — with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **backup portability** helpers (`backup-portability.ts`) plus tolerant `parseBackupManifest` in `backup-archive.ts`, extracted from `backup-service.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **backup critical-job** helpers (`backup-critical-jobs.ts`) — phase/status checks, merge, load disposition, retry plan — extracted from `backup-service.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **update critical-job** helpers (`update-critical-jobs.ts`) — queue ordering, cancel/pause eligibility, merge/load/resume phase — extracted from `update-service.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **SteamCMD path** helpers (`steamcmd-path.ts`) — candidate paths, cached resolve, install script, verify-exit — extracted from `update-service.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **SteamCMD console** helpers (`steamcmd-console.ts`) — ring buffer, CR/LF split, prefix strip, progress log throttle — extracted from `update-service.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **safe-update job** helpers (`update-server-jobs.ts`) — pre-update backup evidence, install-may-have-changed, log path/content, interrupted-job recovery — extracted from `update-service.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **update queue** helpers (`update-queue.ts`) — next-job routing, pause/cancel/failure disposition, persisted-row validation — extracted from `update-service.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **SteamCMD operator** helpers (`steamcmd-operator.ts`) — cache/sync copy, invoke console lines, status derivation, disk-progress preference — extracted from `update-service.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **instance lifecycle** helpers (`instance-lifecycle.ts`) — stop progress copy, backup labels, fleet id compare, bounded `mapPool` — extracted from `instance-service.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **instance profile** helpers (`instance-profile.ts`) — session port validation/apply, fleet inspect key — extracted from `instance-service.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **instance crash** helpers (`instance-crash.ts`) — unexpected-exit event/notify planning — extracted from `instance-service.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **process spawn** helpers (`process-spawn.ts`) — ASA launch flags and Windows verbatim spawn — extracted from `process-manager.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **process readiness** helpers (`process-readiness.ts`) — ready-log detection, RCON probe delay, runtime log ring — extracted from `process-manager.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Pure **process stop** helpers (`process-stop.ts`) — unexpected-exit classification and last-error copy — extracted from `process-manager.ts` with unit tests ([#146](https://github.com/gabomarin/yark/issues/146)).
- Renderer **logs panel** organisms (`LogsEventsTab`, `LogsUpdatesTab`, `LogsBackupsTab`, shared chrome) extracted from `ServerLogsPanel.tsx` ([#146](https://github.com/gabomarin/yark/issues/146)).
- Renderer **backups overview** organisms (`BackupVolumeStrip`, `ServerHealthCard`, cleanup/disk modals) and `backupsPageModel.ts` extracted from `BackupsPage.tsx` ([#146](https://github.com/gabomarin/yark/issues/146)).
- Renderer **per-server backup** organisms (`BackupKindSettings`, `BackupListToolbar`) and `serverBackupPanelModel.ts` extracted from `ServerBackupPanel.tsx` ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Configuration wizard** step panels, footer, and changes modal extracted from `ConfigurationWizard.tsx` ([#146](https://github.com/gabomarin/yark/issues/146)).
- **App shell** routing moved to `AppMainRouter.tsx`; SteamCMD card job grouping to `steamCmdShellModel.ts` ([#146](https://github.com/gabomarin/yark/issues/146)).
- **App shell** overlay routing split into `AppWorkspaceOverlay`, `AppFormOverlays`, and `AppRouterPages`; shared chrome via `appShellChrome.ts` ([#146](https://github.com/gabomarin/yark/issues/146)).
- **`useAppFleetRefresh`** and **`useAppRcon`** hooks extracted from `App.tsx` ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Configuration editor** filter bar, settings table, and row organisms extracted from `ConfigurationEditor.tsx` ([#146](https://github.com/gabomarin/yark/issues/146)).

### Changed

- **THIRD_PARTY_NOTICES.md** records ark.wiki.gg catalog copy as **CC BY-NC-SA 4.0** (footer-confirmed) with NC/SA redistribution notes; map-thumb bundling rationale for packagers.
- Overview **server search** stays for the session when leaving and returning via the sidebar; `AppRouterPages` holds the query so Overview stays the semantic owner without shell mega-props; filter **SearchField**s gain an in-field clear control (#438).
- Backend **create/import**, **move-install registry/cleanup/FS**, and **backup create/schedule/retention/portability/fleet** orchestration extracted; all three grandfathered coordinators cleared from the backend size baseline ([#427](https://github.com/gabomarin/yark/issues/427)).
- **SteamCMD install/path** and **cancel/pause**, **fleet install inspect**, **process leave/reattach** and **graceful stop**, plus **install health/Steam build/official probe** helpers extracted; `update-service`, `server-installation`, and `process-manager` dropped from the backend size baseline ([#427](https://github.com/gabomarin/yark/issues/427)).
- **Backup critical jobs** moved out of `BackupService`: the durable queue and focused pre-update/restore executor now have direct tests; baseline lowered ([#427](https://github.com/gabomarin/yark/issues/427)).
- **Update queue runtime** and **SteamCMD progress runtime** extracted from `UpdateService`; **instance stop** and **process start** orchestration extracted; wizard/form/settings hooks live under feature `hooks/` (wizard model package under `configuration-wizard/`) ([#427](https://github.com/gabomarin/yark/issues/427)).
- Renderer **folder conventions**: App shell hooks/models and backups/logs hooks/actions/models live under dedicated folders; documented in component-structure ([#427](https://github.com/gabomarin/yark/issues/427)).
- **App shell** onboarding, SteamCMD actions, server lifecycle, and update orchestration moved into focused hooks ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Backup packaging, disk reconciliation, and restore application** moved into focused backend modules while preserving `BackupService` behavior ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Server form** state moved to `useServerForm` with embedded layout organism — removed from the grandfathered baseline ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Configuration wizard** state moved to `useConfigurationWizard` / `configurationWizardChoosers` — removed from the grandfathered baseline ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Configuration wizard** presets, INI operations, and shared types moved into focused pure modules while preserving the existing model API ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Phase 6 (#146):** four renderer files dropped from the grandfathered baseline (`ServerModsPanel`, `iniModel`, `ServerWorkspacePage`, `ClusterIniTemplateModal`); INI editor header/text/preview split lowers `ConfigurationEditor` coordinator size ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Backups overview** fleet load/save moved to `useBackupsPageFleet`; **INI editor** state to `useConfigurationEditor` — both pages removed from the grandfathered baseline ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Server logs** state, focus routing, runtime polling, and IPC actions moved out of the panel coordinator, removing it from the grandfathered baseline ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Per-server backups** state, polling, autosave, and IPC actions moved out of the panel coordinator, emptying the grandfathered renderer baseline ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Instance RCON and clone** orchestration moved into focused modules while preserving the server-management API ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Server file jobs and SteamCMD runs** moved into focused update modules while preserving update behavior ([#146](https://github.com/gabomarin/yark/issues/146)).
- **Process readiness wait** loop moved to `process-ready-wait.ts`; `ProcessManager` keeps a thin facade ([#146](https://github.com/gabomarin/yark/issues/146)).
- Optional **backend file-size gate** (`backend-structure-baseline.json`, new `src/backend` `.ts` ≤ 800) with six grandfathered coordinators ([#146](https://github.com/gabomarin/yark/issues/146)).
- Async busy/spinner cleanup across the renderer uses shared **`runWithFinally`** so React Compiler can optimize those surfaces when enabled; verbose build skips drop from ~74 to ~55 CompileError (#404).

### Fixed

- Overview **Survivors** no longer flash a false **0** after stop→start from a leave-running empty ListPlayers cache; the count stays `–` until a list taken while running (#301).
- Overview fleet **Running** strip/filter includes **starting** and **stopping** so mid-start fleets are not an empty Running filter (#314).
- Process **RAM/CPU** samples clear when Overview/Status sampling turns off, so returning to those surfaces does not show stale metrics (#302).
- Server cards no longer show **Version refreshes after you start the server** when the dedicated ARK Version is already ahead of Wildcard officials (common staggered ASA rollouts) (#442).
- Overview header hides **Survivors** (with RAM / CPU) when no enabled server is starting or running, instead of showing **Survivors –** (#301).
- Overview server cards use container queries on card width to stack Start/Stop under the meta row and switch status to a color-only dot before Version / **RAM / CPU** collide with action icons (#302).
- Server card **Enable** icon works again when files are not installed (same as the kebab menu); it only locks while SteamCMD is busy (#132).
- **Check server updates** and **Update all outdated** no longer fail when a background overview poll overlaps the forced Steam install scan; user actions keep their IPC result while stale refreshes remain blocked from shared state ([#146](https://github.com/gabomarin/yark/issues/146)).

## [0.15.0] - 2026-08-22

### Added

- Optional Windows toasts when a server crashes, a SteamCMD install/update/verify finishes or fails, or a YARK update is available/ready — even if YARK is in the tray; Settings → General **Desktop alerts** covers crash, installs/updates, YARK updates, and hide-to-tray. Success banners stay quiet; failures and crashes use the system sound (#331).
- **Discover mods** browses CurseForge on open with category filter and pagination (in-field search icon / Enter to submit); catalog sort is table column headers (Name / Downloads / Updated) across the full result set, with Clear sort back to Popularity; table scrolls inside the panel with a fixed pagination footer; category list fails soft if the proxy Worker is not yet updated (#297).

### Changed

- Operator-facing copy drops em dashes for sentence punctuation or en dashes, uses `…` in loading placeholders, and prefers **Close** / **Finish** over bare **Done** where the label was vague (#402).
- React Doctor baseline documented (`docs/react-doctor.md`, root `doctor.config.json`); leave-guard and sequential-job rules treated as intentional noise, not mass-fixed (#403).
- Content panels (Clusters, fleet Logs/Backups, Settings content, workspace Server / INI / Launch / Logs / Backups) share **`AppSurfaceCard tone="flat" radius="md"`**; cool wash is no longer the page-shell default (#346).
- Dense icon-only row actions (backup history Restore/Delete, cluster member Promote/Restore/Remove, Logs clear/delete, Downloads Resume/Retry/Pause/Cancel, minimized SteamCMD Cancel) use **`variant="subtle"`** so columns stay quiet; labeled destructive **Button**s stay red **filled**; workspace server list drops Add/Import (use Overview instead) (#397).
- Disabled **Server mods** rows are dimmed (thumb + text) while the Enabled switch stays full strength so off-list mods read as not live; row **Remove** stays red **subtle** (not filled) so the actions column stays quiet (#226, #297).
- Destructive labeled buttons (**Stop**, Force close, Delete, Remove, Ban, cancel jobs) use red **filled** (`--app-color-bad`); workspace lifecycle **Restart** uses deep amber **filled** (`--app-color-fossil-filled`, white icon via autoContrast) (#344).

### Fixed

- ScrollArea / Select dropdowns no longer show a **double** scrollbar (native viewport bar + Mantine overlay); short lists keep `type="auto"` so chrome appears only on overflow (#395).
- SQLite boot/snapshot unit tests no longer flake on CI when `PRAGMA quick_check` or VACUUM snapshots exceed Vitest’s default 5s timeout under parallel load.
- **Start** and **Restart** show immediate Starting… / Restarting… feedback on Overview cards and the workspace header while pre-spawn work runs, so the UI no longer sits idle for ~2s (#390).

## [0.14.1] - 2026-08-19

### Fixed

- Overview **ServerCard** Compact density keeps a denser row when the window narrows; Comfortable-only stacking no longer overrides Compact (#377).
- ASA launch-options catalog uses one list scrollbar, explains browse filters on hover/focus, and tells operators where YARK already manages a command instead of showing `extraArgs` audit tokens (#381).
- Move install, copy configuration, INI save/discard/reset, Logs export/clear/delete, and log-retention cleanup use operator toasts instead of lingering success banners; leftover-folder and failure Alerts stay (#240).

### Changed

- Operator toasts render **bottom-right** so they do not cover Overview and workspace toolbars (#240).
- Workspace search and related inputs (INI, player backups, cluster INI template, ASA catalog, Mods Discover / add URL, RCON command, **Logs** fleet filter) share **SearchField** chrome so filters match Overview and Launch (#379).
- INI **GameUserSettings / Game** and **Visual / Text** switchers use the same compact segmented control as Overview **All servers / By cluster**, with icon + visible labels (#379).

## [0.14.0] - 2026-08-19

### Added

- Workspace **Launch** tab search filters curated ASA flags by token, description, or group while keeping Extra arguments and the command preview visible (#352).
- Overview **Update all outdated** previews stopped servers with ready installs, then queues safe SteamCMD updates into Downloads after confirm (#378).
- Servers Overview and workspace server rail share **Order added** vs **A–Z** sort and icon-only **All servers / By cluster** layout toggles; preferences persist across reload (#351).
- **Downloads** queue page with stacked job rows, active vs queued separation, shared server-card progress styling, `Open in Logs` focus on the related Events entry, and Pause/Resume for install and update jobs; workspace footer teaser on other pages replaces the floating progress dock. getyark.com gallery and SteamCMD docs include the queue (#201).

### Changed

- Overview fleet summary, sort/view controls, and search share one header row until ~1280px; grouped cluster headings no longer show a lone server count (#351).
- Server card and workspace **Stop** use a red **Stop** icon; **Restart** uses **fossil** to match lifecycle controls elsewhere.
- Overview, Settings, Clusters, Backups, Logs, and Downloads drop restating page subtitles; fleet backup KPIs stay hidden only when there is no history and no enabled schedule; status badges use sentence case; server cards give map art more room, a quieter stopped state that still differs from Inactive, and square list rows with a straight status rail (no notch or gap) that tighten in Compact.
- Overview server cards show read-only queue/progress status; click the progress line (e.g. **Paused · Updating server**) to open **Downloads** (pause, resume, and cancel stay on the Downloads page). The status badge keeps server runtime state only. Queued servers look distinct, lock Start, toast when added to Downloads, and refuse duplicate clicks (#201, #378).
- Downloads workspace footer on other pages is a read-only minified SteamCMD bar (inline copy, wider progress); click opens **Downloads** — pause/resume stay on that page (#201).
- Downloads workspace footer keeps the last known SteamCMD percent while a job is paused instead of clearing it (#201).
- Downloads **Queued** rows stack flush with dividers only between rows (#201).
- Downloads uses a vertical splitter with a horizontal rule: queue list above and a console-only SteamCMD card below (#201).
- Downloads console keeps SteamCMD output while a job is **Paused** and clears it on **Resume** (#201).
- Closing YARK mid-job keeps that server under **Active** with **Retry** (queue waits); only a failed Retry moves it to **Needs attention** (#201).
- Queued Downloads detail copy reflects queue order (second job waits for the first queued server, not only the active one) (#201).
- Queued Downloads rows slide when you **Move up / Move down** (#201).
- One files job per server: **Update** or **Install** replaces a queued **Verify**; a running job is never interrupted. Verify will not queue on top of Update/Install (#201).
- Overview fleet action label is **Update All** (was **Update all outdated**).
- Overview **Update All** confirm copy no longer uses first-person voice (#378).
- Overview **Update All** preview drops the green **Queue** badge on eligible servers; **Skip** stays on blocked rows (#378).
- Overview **Update All** server list uses native overflow so scrollbar arrows do not show when everything fits (#378).
- Overview **Update All** confirm button label is **Accept** (#378).
- Restart-interrupted Downloads jobs keep the last SteamCMD console output visible until Retry (#378).
- Queued Downloads rows show the operation only (e.g. **Updating server**), not internal checkpoint phases like pre-update backup (#201).
- **Pre-update backup** no longer appears as a duplicate Downloads row during safe updates; cancelled shadow jobs are purged on load (#201).
- Downloads **Cancelled** rows use the same flush stacked list styling as **Queued** (#201).

### Security

- Packaged YARK builds no longer honor a `YARK_DEVTOOLS` env override; DevTools stay off until you run an unpackaged dev/preview build.

### Fixed

- Downloads queue rows no longer nest Pause/Cancel buttons inside the row select control (invalid HTML nesting).
- Overview **Update all outdated** refresh keeps the enable state and preview consistent, enqueues into Downloads without waiting for SteamCMD to finish, and closes the confirm modal as soon as queueing completes (#378).
- Overview server cards no longer show an animated progress bar for queued or paused jobs; only live SteamCMD work shows progress (#378).
- Cancelling a queued job no longer starts the next server while another job is paused (#201).
- Overview **Update All** header enable state stays live while the confirm modal is open (#378).
- Downloads **SteamCMD is not installed** banner no longer collapses to a thin strip when the queue has rows (#378).
- SteamCMD queue status pushes immediately when the queue stops on a paused or restart-interrupted job (#201).
- Merging duplicate recovered Downloads jobs preserves **restartInterrupted** so the queue still waits for Retry (#201).
- Profile DB migration adds an index on `servers(created_at, id)` so default **Order added** list loads stay fast as fleets grow (#351).
- Cancelling the active SteamCMD job no longer cancels other queued Downloads work; the next job starts after unwind (#201).
- Cancelled Downloads jobs offer **Retry** (row, detail, and footer) as well as Dismiss; Install/Update/Verify still replace a cancelled leftover of the same job (#201).
- **Move up / Move down** in Downloads actually changes which queued job runs next (the list no longer resorted by created time) (#201).
- File jobs wait as **blocked** with Retry when SteamCMD is missing, instead of starting and failing into backup leftovers. Retry/Resume/Update also explain that SteamCMD must be installed first and keep the existing job (#201).
- Pending Downloads resume when YARK starts if SteamCMD is ready and nothing is **Paused**; they stay blocked with Retry if SteamCMD is not. Retry and Resume probe disk again after that miss so a later SteamCMD install is not stuck (#201).
- Pause during rollback or Verify refuses with a yellow toast instead of cancelling the job (#201).
- Paused install/update cards keep **Paused · Installing files** (or the matching operation) after a YARK restart instead of **Updating files…** (#201).
- Verify files uses **Cancel** instead of Pause — SteamCMD `validate` has no resume checkpoint and would restart at 0% (#201).
- **Show server console on start** now applies to Auto-start with YARK (stored in app settings so it survives quit). Auto-start waits until the main window is shown so dedicated-server consoles do not open over the splash (#350).

## [0.13.1] - 2026-08-17

### Changed

- Sidebar **YARK update** icon and version text use fossil amber so the available-update cue matches other warn accents.

### Fixed

- Home screenshot slideshow serves native 1440px WebP at higher quality so the product preview stays sharp on large and high-DPI displays.

## [0.13.0] - 2026-08-17

### Added

- Profile-owned **Max players** (default 70, 0–255) on create/edit; applied at start as `-WinLiveMaxPlayers` only. ASA ignores GameUserSettings.ini `MaxPlayers` (the visual editor hides those keys; cluster templates strip them). Empty or **0** omits the flag (ASA then defaults to 70).
- **Clone server** copies **Game.ini** and **GameUserSettings.ini** from the source (new ports and session name overwrite identity keys) and can optionally copy the full install folder (off by default; unavailable when the source has no files). The source must be stopped for a folder copy; large copies show progress and can be cancelled, and a failed copy removes the incomplete clone (#160).
- Skippable **first-run setup** (SteamCMD, Windows shell, optional cluster, then create or import); Settings can reopen the setup assistant (#298).
- Mods detail drawer can **enable/disable** and **Remove** configured IDs, **Add to this server** from Discover inspect, and shows a Maps launch-token hint without changing the current map (#227).

### Changed

- Workspace **Mods** uses the same flat panel shell as Server Settings and Launch, and Discover search uses the shared search field (#238).
- Configuration wizard: calm profile cards with Phosphor icons, Cancel with step actions and Back beside Continue, **Match cluster defaults** (full template Seed/Restore with pace skip), and **Use default configuration** on first-run create (#230).
- Configuration wizard Pace colors rate presets and world-difficulty tiers (Very easy–Very hard → levels 30–150), marks WildCard-matching presets with **WildCard official**, and exposes INI keys behind **INI details** (#230).
- Configuration wizard **World** step uses Current → Very easy…Very hard (official **Base**), drops Max players from presets (profile field only), and retunes density / survival / night values (#230).
- Configuration wizard QoL: easy-oriented profiles enable **AlwaysAllowStructurePickup** (disables the pickup timer field); draft/review rows show the real INI key and hide the changes modal button on Review (#230).
- Configuration wizard Pace adds **resource respawn**; Breeding scales cuddle/imprint with maturation for reachable 100% imprint; QoL adds cave building (PvE) and floating damage text (#230).
- Configuration wizard Profile: **Enable single-player settings** with stack/bonuses copy in that alert (no second Multipliers stack alert) (#230).
- Mods **Add** toasts **Mod Added** (new Project IDs start disabled; at most two of those toasts stay visible). Disabled inventory rows use a quieter background; row hover uses the cool control tint so the enable switch stays readable. The inventory **Downloads** column is count-only; CurseForge category sits as a compact badge under the mod name (Maps uses attention color; extra tags as +N with a hover list) (#226).
- Configuration wizard chrome uses shared selection, radius, and spacing tokens; Pace difficulty keys sit behind an **INI details** tooltip (#224).
- Settings uses a **category sidebar** (General, Servers, SteamCMD, Logs, About); setup guidance clarifies saved changes, suggests a cluster folder, and prevents conflicting SteamCMD actions while work is active (#298).
- getyark.com serves responsive WebP screenshots, preloads the home logo, and skips heavy motion work on phones so the static site loads faster.

### Fixed

- Upgrade keeps a leftover Launch/extra `-WinLiveMaxPlayers` cap on the new **Max players** field instead of silently starting at 70.
- Configuration wizard Review no longer lists structure pickup time when **Always allow structure pickup** is on (that timer is not written).
- Clone port +10 wraps within 1024–65535 so Clone stays usable near the top of the range.
- First-run cluster **Yes** shows the directory error when no default base folder is set, and the suggested folder follows a later base-folder change.
- Clone INI seed and optional folder copy fail closed when the destination (or a parent) is a Windows directory junction.
- Shell main content stays in the viewport after Mantine `styles.layer.css` — navbar modules no longer override AppShell fixed positioning (#230).
- INI preview validates leftover **Max players** on `[/Script/Engine.GameSession]` and `[ServerSettings]` if present; wizard apply toasts the preview change count (#230).
- The INI editor hides `MaxPlayers` because ASA ignores that INI key; **Max players** on the Server tab is the live cap (`-WinLiveMaxPlayers`). Raw text mode explains the split (#230).
- First-run setup does not auto-open when setup status cannot be read, so Overview stays usable if the database is unavailable (#298).

### Security

- Recursive install/backup/move/cache copies no longer follow Windows directory junctions; write paths fail closed on parent or destination links before mkdir/copy (#322).

## [0.12.0] - 2026-08-13

### Added

- Animated **startup splash** from `brand/splashscreen.svg` (1.5s min, until main is ready) on the same display as the restored window; honors reduced motion and does not block boot if splash assets fail; skipped during E2E (#317).
- In-app **What's new** changelog (Settings, sidebar version click, one-shot after upgrade) from the curated notes shared with the public site (#290).
- Create/clone **install folder** must be empty (or missing) and must not sit inside or wrap another YARK or ASA server, including unmanaged ASA parents.

### Changed

- Operator docs record a real-host **cluster transfer** checklist (two maps, items/dinos/survivor, restart, return trip) (#22).
- Runtime **ShooterGame.log** tail stays on with native console; the buffer is kept after a crash and cleared on the next Start; unexpected process exits record `server_crashed` with a bounded ShooterGame.log excerpt (#326).
- Operator docs and marketing SEO: long-tail doc titles, richer SoftwareApplication schema (screenshots/features, no review stars), clearer favicons, GitHub About at getyark.com, and a short **why YARK exists** origin on the site and README (#305).
- README hero adds cumulative GitHub Release **downloads** and a static **prerelease** status badge (#304).
- Incomplete cluster directories and create/add-cluster summary folders use the same **ReadonlyPath** chips as Settings (#234).
- Compact **UI density** shrinks workspace Add server / rail icons, INI open-file, and sidebar SteamCMD controls that were stuck at md/lg (#233).
- Create/edit **server form** paths use the same Browse chip as Settings (no typed install/cluster paths) (#222).
- **Create/edit server** form uses AppSurfaceCard identity + reachability columns in the app shell and workspace tab, a reserved port-conflict slot, and a fixed Create server / Save changes footer (#292).
- **New server** Map is official maps only; Custom… stays on edit, import, and clone (#292).
- Workspace, Settings auto-start, and Logs fleet empties use the shared **EmptyState** shell; backup and RCON action toasts go through `showOperatorToast` / `showOperatorError` (#223).
- **Log retention** day fields accept a minimum of 1 day (was 7).
- YARK updates **Download** and **Restart and install** use fossil amber instead of teal, so the CTA is easier to read on the dark shell.

### Fixed

- **Move installation** on the same drive renames the folder back if cancel or commit fails after the rename, so the profile is not left pointing at an empty source while files sit at the destination.
- Safe update resume/rollback accepts legacy pre-update jobs that still list a `players` backup id, so world+INI evidence is enough after the critical-path change.
- Workspace **Server** and **INI Files** confirm before leaving unsaved edits (fossil alert, Save and continue); Server tab shows Cancel when dirty (#299).
- Create/edit server forms confirm before app-shell navigation (sidebar, Spotlight, YARK update badge) discards unsaved profile changes (#292).
- Create/Move install-path checks walk ASA ancestors on disk (not only a `ShooterGame` dest segment) and stay async so a slow UNC folder cannot freeze YARK.
- **Move installation** dest preview matches create (empty folder, not another YARK or ASA tree), blocks dest inside or wrapping the current install, can create `base\<current-folder>` like Create, and keeps Start disabled if dest probe fails (#294).

## [0.11.0] - 2026-08-12

### Added

- **Import anyway** opt-in for incomplete ASA folders: adopt the path as a YARK profile and finish with Install/Verify; empty folders stay blocked (#283).
- **Remove from YARK only** when deleting a server: keep the ASA install folder on disk, or choose **Delete everything** for a full wipe; empty never-installed folders skip the choice and always wipe, with a live emptiness recheck before wipe (#267).

### Changed

- **Player backups** are join/leave only: flat profile files under `PlayerProfiles/`, restore into the current map folder, no manual “Backup all players” / Players Import; critical-path snapshots are world + INI (#275).

### Fixed

- Resizing the window no longer resets the server **Backups** kind tab (World save / Player profiles / INI) to World save (#271).
- Server update controls stay disabled while the server is active; queued jobs recheck before touching files and stay **Retry**-able after Stop (#277).
- **Add servers to cluster** starts with nothing selected, lists only enabled unclustered servers, accepts idle **Error**-state servers (confirmed dead child), and leaves **Seed INI** unchecked until the operator opts in (#276).

## [0.10.0] - 2026-08-12

### Added

- Profile SQLite **snapshots** before schema migrations and after each healthy reopen of an existing DB; boot recovery can **Restore snapshot** (preferred) instead of only starting empty (#252).
- **Import install** wizard adopts an existing ASA dedicated folder as a YARK profile (no SteamCMD, no INI writes until Start); discovers mods disabled; blocks already-managed folders (#254).
- Windows CI runs Electron **E2E** smoke, CRUD suite, install-health, and host-port-probe with isolated app data; validation matrix in `docs/e2e-validation.md` (#12).

### Security

- Packaged Windows builds enable Electron fuses and ASAR integrity validation (no RunAsNode / Node CLI inspect / `NODE_OPTIONS`; load only from integrity-checked `app.asar`). **`grantFileProtocolExtraPrivileges` stays on** while the shell loads the renderer via `loadFile` (#217).

### Changed

- **World backups** are per active map (`SavedArks/{MapToken}/` or mod folders without `_WP`, e.g. `Svartalfheim/`): omit dated autosaves, name ZIPs with the map token, retain last-N per map, overlay restore with optional profiles/tribes, and filter history to the current map by default (#262).
- Scheduled world backups wait a full `intervalMinutes` after the process becomes active before the first attempt; history table columns are **File**, **Map** (world only), **Date** (was When), then Size/Status/Type/Actions — players tab uses **Player** (name + id) instead of File; column sort (Date newest-first by default) and resizable widths (#262).
- World schedule gates on the last **finished** scheduled attempt (success or fail), pauses further scheduled creates for the YARK session after 3 consecutive failures (no policy change), supports custom-map **World save folder** override, and lets operators **Clear failed** history rows (#262).
- Public site and operator docs no longer highlight code signing / Authenticode as near-term roadmap; download trust stays on official sources and SHA-256 checks (#142).

### Fixed

- Packaged builds keep **`grantFileProtocolExtraPrivileges`** enabled so `loadFile` can open the renderer (blank window / `ERR_FILE_NOT_FOUND` on `app.asar/.../index.html` when the fuse was off) (#217).
- World restore after a wipe recreates the **live** map folder from the backup manifest (mod maps like `Svartalfheim/`), not a mistaken `{MapToken}` directory; empty live maps skip the pre-restore safeguard so recovery can proceed (#262).
- **Import install** map detection scans nested `SavedArks` folders even when the folder name is not a MapToken (#254).
- Harden world-backup map paths and make folder overrides, current-map selection, and all-failed history cleanup behave safely and predictably (#262).
- Hide the native Electron application menu bar (File/Edit/View/Help); quit remains on the system tray.
- Packaged Windows builds report publisher/author as **gabomarin26** (was Gabriel).
- Safe **Update** shows console/progress while creating pre-update backups, Cancel aborts that work (and pre-restore safeguards) instead of hanging on “Waiting for progress…”, and skips rollback restore when SteamCMD never changed game files.
- **YARK updates** keep a finished or in-progress download when Check now or the quiet startup check runs again, so Restart and install no longer disappears behind Download.

## [0.9.1] - 2026-08-10

### Added

- Optional **Cloudflare Web Analytics** beacon on the public site (`PUBLIC_CF_WEB_ANALYTICS_TOKEN` at Pages build time).
- Engineering runbook for workspace **Mods** (CurseForge inventory, load order, metadata proxy, and `-mods=` launch) in `docs/mods.md`.

### Fixed

- Release CI no longer flakes on `execFileBounded` maxBuffer coverage: the test drives Node stdout overflow on all platforms instead of a slow PowerShell spawn on Windows runners.

### Changed

- Sidebar shows an **update** icon next to the YARK version when an app update is available, and centers the SteamCMD status label.
- Public website roadmap highlights operator-facing work after v0.9.0 (import install, signing, SteamCMD queue, RCON whitelist, port suggestions, optional assistant).
- Public site canonical origin is **https://getyark.com** (GitHub Pages custom domain) with Astro `base: "/"` so assets and docs resolve at the domain root.
- Marketing SEO: home H1, richer SoftwareApplication JSON-LD, FAQPage schema, docs BreadcrumbList, and sitemap `lastmod`.

## [0.9.0] - 2026-08-10

### Added

- Local Electron loads gitignored `.env` / `.env.local` for `YARK_CURSEFORGE_PROXY_URL` so CurseForge metadata works in `npm run dev` / `start` without relying on Windows User env inheritance (#151).
- Corrupt or unopenable **profile database** shows a boot recovery dialog (open folder / quit / start empty). YARK does not repair the file; start empty quarantines it and continues with a blank DB. Open also uses a short lock wait and `quick_check` (#218).

### Changed

- Public docs cover profile-database boot recovery; marketing roadmap refreshed for work after v0.9.0 (#218).
- Launch and Mods profile saves use narrow `updateServerPatch` IPC with server-side merge and per-server write serialization so concurrent panel edits no longer last-write-wins (#209).
- Overview server cards skip re-render on unrelated status polls via a memoized card and a stable fleet action bag; focused cards open the row menu with Shift+F10 (#209).

### Fixed

- Settings **YARK updates** and **Log retention** clear busy state even when the underlying IPC call fails, so controls do not stick disabled.
- Website build no longer warns about a duplicate `/404` route; GitHub Pages keeps a single `404.html` from `website/src/pages/404.astro` (#149).
- Electron main hot paths (fleet install inspect, crash reattach, stop/kill, SteamCMD discovery/cancel) use bounded async I/O instead of sync filesystem and child-process calls (#145).
- Overview status heartbeat no longer re-fetches the server profile list; Logs fleet and workspace Backups quiet polls stop resetting UI from host refresh identity churn (#163).
- Workspace tab crashes show a recoverable panel error instead of blanking the whole app shell (#209).

### Security

- YARK update **Open release notes** only calls `shell.openExternal` after the shared host allowlist check (same policy as `target=_blank`) (#216).
- Official CurseForge proxy URL is no longer a source fallback; release builds bake it from a protected Actions variable (#151).
- GitHub Actions are pinned to immutable commit SHAs (Node 24 runtimes), with Dependabot updates and a lint gate against mutable Action tags (#148).
- Every renderer→main IPC invoke validates arguments with Zod before domain code runs (#143).
- CurseForge proxy adds route-class IP rate limits, POST body/time bounds, GET response caching, privacy-safe request logs, and an abuse/secret-rotation runbook (#70).
- Move-install cleanup may only delete the prior install path recorded by main for that server after a successful move (#215).

## [0.8.1] - 2026-08-09

### Added

- Quiet **YARK updates** check (and Settings **Check now**) show an operator toast when a new desktop build is available or ready to install; click opens Settings → YARK updates.

### Fixed

- Public docs body links under GitHub Pages now keep the `/yark` base (e.g. Settings → Logs & diagnostics no longer jumps to `/docs/logs/`).

## [0.8.0] - 2026-08-09

### Added

- Shared **YarkDataTable** (`mantine-datatable`) powers backup history and the Mods load-order table (density, empty/loading, dual view-sort vs drag reorder); adopt/keep decisions for other lists are in `docs/datatable.md` (#94).
- Right-click **context menus** on server cards, backup history rows, and mods table rows reuse the same Mantine **Menu** chrome as kebabs (#105).
- Main window opens **maximized** by default and remembers the last size, position, and maximized state across launches.
- App **Sidebar** uses a Docker-style **half-circle edge toggle** (`50vh`; curve faces sidenav when expanded, content when rail) for Full ↔ icon-rail; preferred mode is remembered (#107).
- Wide server workspace list uses a **header Full / icon-rail** chevron (280↔72, no free-drag), **status dots**, and **cluster grouping** (icon-rail uses Mantine **Divider**s between clusters); preferred rail mode is remembered (#107).
- Custom / map-mod servers show the CurseForge mod **logo** as map art on cards, the workspace header, and the server switcher list when linked (#193). Official maps use bundled art in those surfaces too.
- Enabling a CurseForge **Maps** mod shows a toast and lists it under Server Information → Map (**Map mods** group); choosing it sets the launch token and linked `mapModId` (#192).
- CurseForge proxy returns truncated plain-text **description** for **Maps**-category mods on get/batch so map-token heuristics can read `Map Name:` (#195).
- Launch tab yellow alert and Start block when a custom map’s linked map mod is missing, disabled, or unset (#194).
- Profiles can store an optional **map mod Project ID** (`mapModId`) for custom ASA maps; clones keep it and official maps clear it (#190).
- Spike research for **modded ASA maps** beyond `KNOWN_MAPS` (launch contract, Mods→map token heuristics, custom map fallback) documented under `docs/spikes/` (#65).
- Server Information Map control supports **Custom…** free-text ASA launch tokens (e.g. `Svartalfheim_WP`) for modded maps (#65, #191).
- Versioned **ASA launch-options catalog** (wiki ASA Check/Missing + YARK-owned classification) with a browse modal (#92).
- Server workspace **Launch** tab: curated structured ASA flags, raw Extra arguments, command preview, and caution alerts for sticky risky options (#93).
- Backup fleet alerts can be **Dismiss**ed; they stay hidden until the condition changes (e.g. a new failed backup).
- Global **Quick jump** (Ctrl+K) via Mantine Spotlight for page jumps, opening a server by name, and a small **Recent** list (#104).

### Changed

- Overview **Check Servers Health** shows progress on the button itself and a completion toast (attention count or all-clear); SteamCMD install/update/verify, `runAction` failures, and Backups page save/cleanup results use toasts instead of the top/page error banners; the redundant **Your servers** heading is removed; **Recent activity** stays side-by-side on wide layouts only (narrower Servers shows **View logs** instead); secondary pages snap closer to shared spacing/selection tokens (#96).
- Sidebar footer copy reads **ARK official version**, with that block and the YARK version label centered.
- Backups fleet health strip uses shared **AppMetricCard** tiles (with disk **RingProgress** and a stronger selected filter state) instead of a local StatCard (#103).
- Log event lists use Mantine **Accordion** expand/collapse; Overview recent activity uses **Timeline** (#102).
- SteamCMD and Logs consoles share a **ScrollArea** monospace surface with stick-to-bottom while streaming (#101).
- Operator docs and website cover CurseForge **Maps** / custom map launch (Mods → Map select → Start checks) from the #65 spike outcomes (#192, #194, #195).
- Newly added Mods start **disabled**; enable them explicitly before they appear in `-mods=` / Map mods.
- Sidebar route items use Mantine **NavLink** (active state + icons) while keeping YARK brand chrome (#106).
- Launch-options catalog copy is cleaned from wiki noise into **summary + details**, with a pasteable **example** per entry (#92).
- Extra arguments and the Mods ID field moved off create/edit Server onto the **Mods** / **Launch** workspace tabs (#93).
- Launch tab dependent flags chain in order (dynamic config URL; game → tribe → RCON logs); `-passivemods=` lives under World & gameplay (#93).
- Sidebar rail edge toggle uses a larger hit target (≥24×24) for pointer/touch accessibility (#209).
- E2E helpers leave the server workspace via the sidebar **Servers** nav (the removed header Back control no longer breaks suite/mods/copy/clusters scripts).
- Website screenshot capture always uses an isolated temp profile and seeded demo fleet (never the operator’s real userData).
- Mods enable Switch ignores Mantine track-label hit interception so toggles respond reliably to pointer clicks.

### Fixed

- Fleet `refresh` ignores stale overlapping IPC snapshots so a slower poll cannot regress server list/status (#209).
- Launch tab draft no longer resets mid-edit when a save bumps `updatedAt`; Launch/Mods persists read the latest profile/mod id refs and skip local apply after a mid-flight server switch (#209).
- `target=_blank` opens only allowlisted http(s) hosts (wiki / CurseForge / GitHub) via `shell.openExternal`; empty/leading-dot hosts cannot match the CurseForge suffix rule (#209).
- CurseForge proxy refuses upstream redirects away from HTTPS `api.curseforge.com` (#209).
- Quick jump (Ctrl+K) no longer rebuilds its action tree on every App poll when servers/recent are unchanged (#209).
- Logs/Backups loading spinners clear only for the latest in-flight load; Mods Discover search always clears its busy state (#209).
- Fleet poll runs only on the **Servers** list (not inside workspace / other routes); backup history quiet refresh stays scoped to the Backups panel while it is open (#94).
- Heartbeat `setState` reuses unchanged status / SteamCMD / events / install snapshots so a quiet poll does not re-render the whole app tree (#94).
- Quiet **player-list** pushes (~10s ListPlayers poll) and unchanged SteamCMD progress no longer re-render workspace chrome (Mods tooltips/toolbar) (#94).
- SteamCMD quiet reconcile ignores `checkedAt` clock stamps so Overview heartbeats do not thrash status identity (#94).
- Mods context-menu Remove uses the same confirm dialog as the trash button; drag handle uses a correct DnD `innerRef`; reorder busy disables row toggles (#94).
- Mods Metadata column shows category and downloads only (Updated stays in its own column) (#94).
- Mods row actions are three icon-only buttons (details, CurseForge, add/remove); the URL column and kebab are removed (#94).
- Fleet poll no longer replaces unchanged server profile object identities, so Mods/Backups mid-edit actions and open context menus are not cancelled every few seconds (#94).
- Failed backup fleet alerts use a single **Logs** action that opens Logs → Backups and highlights the failed archive (removed redundant Open).

### Removed

- Redundant **Back to servers** control from the workspace header (sidebar navigation still confirms before discarding unsaved INI changes).

## [0.7.0] - 2026-08-07

### Added

- **Create server** can pick **None** or an existing fleet cluster (fills ID +
  shared directory), shows live **port conflicts** vs the fleet, and links to
  **Create a cluster first…** when none exist; first-run onboarding no longer
  repeats cluster/ports (#178).
- **Copy configuration** between server profiles: one-shot selective copy of INI settings, mods, launch args, backup policy, and opt-in passwords to one or more stopped targets (from Overview or workspace Quick actions), with Merge/Replace preview, fingerprint checks, and a recoverable pre-copy snapshot — never copies identity, ports, cluster, or saves (#95).
- Cluster INI templates support per-member **Promote**, **Restore** (with backup), and opt-in **Seed** when adding servers; ports/passwords/session stay profile-owned (#89).
- **Create cluster** from the Clusters workspace: assign a unique Cluster ID and shared directory to one or more stopped servers (#42).
- **Add / remove servers** on an existing cluster from the Clusters detail panel (stopped servers only; shared transfer files are never deleted) (#41).
- Optional **cluster INI templates** (Game.ini / GameUserSettings.ini) editable from Clusters detail with the same visual INI table patterns as the server editor; per-server identity/ports and ASE-legacy ActiveMods keys are stripped — ASA mods stay on the Mods panel (#88).

### Changed

- Cluster template **Promote / Restore / Seed** can target Game.ini and/or GameUserSettings.ini (default both); unselected files stay unchanged (#181).
- **Enable server** no longer requires installation files to be ready; Start / Restart / auto-start still do (#132).
- Clusters compact density: summary badges use `sm`, detail actions inherit the theme button size, and the ambiguous “Transfer-ready config” header badge is removed (list Ready/Warnings/Errors + card rail remain).
- Server and cluster INI editors share a **GameUserSettings / Game.ini** segmented file switch; category group headers use a stronger accent rail (#88).
- INI file and Visual/Text switches share one aligned nav row and the same selected accent as category headers (#88).
- INI settings tables keep a **720px minimum width** with horizontal scroll so description and restore stay separated on narrow windows (#88).
- Cluster INI template modal keeps a pinned footer and a full-height Text editor (#88).
- Server INI editor metadata is built from `defaults/*.ini` only (`ini-setting-meta`); the wiki scrape and catalog merge scripts are removed.
- Clusters compliance no longer warns when multiple servers share the same map (common for multi-instance fleets).
- Clusters refreshes compliance automatically when the view opens; the Recheck button was removed.
- Public site docs cover **Copy configuration** and workspace **RCON**, and Getting started / Profiles / Clusters match create-server join-cluster and membership flows.

### Fixed

- Survivors admin stars and the Admins tab list now stay in sync after an admin id is added or removed from either place (#565).
- Server and cluster **INI editors** ignore stale async loads when switching server/cluster mid-fetch, and the workspace dirty flag updates from edit events (not a sync effect) so leave-guards stay accurate.
- Cluster and **Copy configuration** wizards remount when opened so form state resets cleanly without flash-of-stale UI.
- **Copy configuration** keeps every checked category when several are toggled in quick succession (no longer drops earlier INI picks) (#95).
- **Copy configuration** no longer loses GameUserSettings rates when mods/launch args are copied in the same run (INI is written before profile→INI sync) (#95).
- **Copy configuration** full-file Replace no longer copies blocked ASE keys such as ActiveMods; backup schedule copy keeps the target backup folder; select-all only picks stopped targets (#95).
- **YARK updates** no longer fail with a 404 when downloading a new release: installers now publish under a space-free filename (`YARK-server-manager-Setup-<version>.exe`) that matches the updater metadata and the website download button (#165).

## [0.6.0] - 2026-08-05

### Added

- In-app **YARK updates** (Settings + accented sidebar version): quiet check after launch, download and restart-to-install from GitHub Releases, safe busy-state blocking, and an assisted Windows installer for choosing the destination and shortcuts (#165).
- **Log retention** for YARK-owned events and SteamCMD update logs (safe defaults, Settings controls, automatic cleanup, and manual preview) without deleting ASA runtime logs (#84).
- **Portable backup export/import** copies a completed archive to a chosen path or catalogs a validated YARK ZIP into a server’s backup history without restoring; managed and export filenames end with a compact local date (`YYYYMMDD-HHmmss`), and each history row can delete that archive (#15).
- Engineering runbooks for **Settings**, workspace **RCON** console, and **Clusters** transfer compliance (`docs/settings.md`, `docs/rcon.md`, `docs/clusters.md`).
- **Move installation** moves same-drive folders in place (or copies across drives with live progress), verifies, commits the profile path, then removes the previous folder. Install path is read-only in normal server editing (#56).
- Opt-in **Auto-start with YARK** per server profile (default off). After leave-running reattach, eligible servers start sequentially through the normal start path; Inactive, already-running, and uncertain reattach cases are skipped with audit events. Configure on the Server tab; Settings shows a summary of opted-in profiles (#53).
- **Map artwork** thumbs for known ASA maps on the server list and workspace header (#158).

### Fixed

- Sidebar **Backups** suppresses “schedule on, no world backup yet” fleet alerts (and At risk) while the server is stopped; unknown + tooltip cover that idle state instead.
- Sidebar **Backups** no longer resets unsaved schedule/policy edits when App polls `listServers` (~5s) (#15).
- Backup **create/restore** (and schedule edits) require installation health Ready; empty installs can still list, export, import, and delete archives (#15).
- Backup **export** no longer fails with `EPERM` when saving to a Windows drive root (e.g. `H:\archive.zip`), and the suggested filename keeps a real `.zip` extension instead of turning it into `-zip.zip` (#15).
- **Move installation** recovers orphaned cross-drive staging folders on startup, surfaces cancel failures in the dialog, estimates copy progress from free disk space, clears leftover cleanup state when leaving the old folder, and shows distinct Move-button guidance for an active move vs a files job (#56).

### Changed

- Sidebar **Backups** health badges (Protected / At risk / Critical / Unknown) show plain-language tooltips.
- Sidebar **Backups** fleet alerts use a compact scrollable Alerts panel (readable wrapped messages; page banners no longer crush under fill-viewport layout) instead of stacked full-width banners.
- Filesystem paths use shared read-only chips with Browse/Clear (`ReadonlyPath` / `PathField`) across Settings, servers, clusters, and backups (#52).
- Pull requests must change the `## [Unreleased]` section of `CHANGELOG.md` (or use the `skip-changelog` label); agents follow `.cursor/rules/changelog.mdc`.

## [0.5.2] - 2026-08-02

### Changed

- Reworked the repository README into a product-oriented project overview with release/CI badges, real application screenshots, operator onboarding, architecture, security boundaries, and contribution guidance.
- Refreshed the public website roadmap after 0.5.1 so shipped host-resilience work is no longer presented as future development and the published v0.6 / 1.0 direction matches the GitHub milestones.
- Corrected the Settings operator guide to describe the current mandatory Stop/Cancel confirmation when quitting with active servers.
- Expanded website and release runbooks so unsigned/signed release trust copy must stay synchronized with the artifacts actually published.

### Security

- Added SHA-256 download-verification instructions for unsigned prerelease installers and documented how this guidance must transition to Authenticode publisher/timestamp verification.
- Documented the current local credential boundary: server/admin credentials may exist in SQLite, ASA INI files, and INI backup archives and are not yet DPAPI-protected by YARK.

## [0.5.1] - 2026-08-02

### Added

- Server profiles can be enabled, disabled, and cloned. Disabled profiles stay visible on demand but cannot start, restart, or resume maintenance jobs (#129).
- Installation health classification detects missing, partial, invalid, and ready server folders on startup and on demand (#131).
- Server start probes the host TCP/UDP ports first and offers clear retry or session-port override actions when another process owns a port (#139).

### Changed

- Quitting while servers are running always asks for confirmation (Stop / Cancel). Removed the **On quit with active servers** Ask/Stop setting.
- ARK Version is displayed separately from the Steam build used for update decisions (#140).
- The supported development runtime is Node.js 22.12 or newer.

### Fixed

- Renderer document language and the operational-log export dialog now use the project's English language of record.
- CurseForge proxy batches and search pagination are bounded to prevent oversized requests from amplifying upstream API usage.

### Security

- Upgraded Electron to 43.2 and electron-builder to 26.15, removing all known npm audit findings from the desktop dependency tree.
- Enabled Electron renderer sandboxing and denied renderer-initiated navigation and window creation; validated external links continue through allowlisted IPC.

## [0.5.0] - 2026-08-01

### Added

- Windows system tray + **Close window to tray** (default on) and **Start with Windows** (default off) settings (#54).
- Sidebar shows Wildcard **Deploying** / Offline official network status (pulsing indicator + tooltip).
- **On quit with active servers** policy (Ask / Stop) with confirmation when quitting while servers run (#59). Prefer **Close window to tray** to keep servers and backups alive. Process attach/detach is for crash recovery / forced closes only (no Leave-running quit option).
- Critical-job crash recovery with durable queues and idempotent resume for install/update/verify, pre-update backup, and restore (#19).
- Original Windows application icon for the window, tray, and installer (#11).
- Public project site rebuilt with Astro + Starlight (docs, FAQ, changelog, download CTA) (#115).

### Changed

- Official version and local install probes run less often (CDN every 5 minutes; disk inspect only when official metadata changes, after SteamCMD, or on Check for updates) to avoid main-process UI freezes.

### Fixed

- Cancelling quit with **Close window to tray** off no longer leaves a dead tray-only process (window stays open until Ask/Stop resolves; tray Show recreates the window if needed).
- Quit **Stop** waits for still-starting servers, runs save + pre-stop backup with UI progress, then exits (instead of a silent process-only kill).
- Managed servers spawn detached and checkpoint process identity (OS creation time required) while active; clean stop clears the checkpoint. After an unexpected app exit or forced close, startup reattach rejects PID reuse and validates readiness via RCON (not a user-facing Leave-running quit).
- Pre-update backup recovery requires verified recovery evidence before treating a backup as complete (#127).
- Loading/busy flags in async UI paths clear on rejection so spinners and disabled actions cannot stick.

## [0.4.0] - 2026-07-30

### Added

- **Restart** is one backend operation: stop → fail-hard `pre_restart` backup (world, players, INI) → start, under a single instance lock (#13).
- Safe-update real-host validation helper (`scripts/validation/validate-safe-update.cjs`) and unit coverage for the stop → `pre_update` → SteamCMD → conditional restart/rollback path (#14).

### Changed

- UI stack upgraded to React 19.2 and Mantine 9 (#98).
- Operator-facing lock, status, update-check, backups, mods, cluster, and logs copy simplified for clearer actions (#111).

### Fixed

- Safe-update docs and `UpdateService` contract aligned with the implemented auto-stop / single `pre_update` / conditional-restart behavior (#14).

## [0.3.2] - 2026-07-29

### Added

- Runtime logs in piped mode (native console off) follow `ShooterGame/Saved/Logs` into the in-memory buffer, and the Runtime tab refreshes live while open (#67).
- Runtime **Source** select filters All / System / Server log / Process (stdout/stderr) so disk logs and GameAnalytics stderr are not forced together (#67).
- Log panels share `formatLogDateTime` (`YYYY-MM-DD HH:MM:SS`) for Events, Updates, Backups, and Runtime display (#67).
- Runtime live refresh uses `logs:runtime` (buffer only), ignores stale polls after server switches, pins `ShooterGame.log`, buffers partial lines, and treats Unreal stamps as UTC (#67).

### Changed

- Server card actions are icon-only: Play/Pause, Restart (arrows), and Update (download, `attention` token); Start remains available when an update is pending.
- Server list drops the Files column; Version uses color + weight (`ok` / `attention` / muted) to show update state.
- After a launch error, Start stays on the primary button; the red error text opens Runtime logs.
- Escape hatches stay available while starting or during SteamCMD jobs (Stop / Cancel); Update no longer claims “up to date” when the official build is unknown.
- Server list / workspace Version prefers file/exe ARK build (including `v92.28`) over a stale log `arkVersion` after SteamCMD updates.

### Fixed

- Overview Version no longer sticks on the previous ARK Version from logs after a successful update (e.g. 92.25 → 92.28).
- Closing the native console during startup no longer replaces Start with a Review error control that blocked relaunch.
- User-facing copy drops “fleet” in favor of “all servers” / “across servers” on sidebar Backups and Logs (and matching website/docs wording).
- With the native console off, Runtime no longer shows mostly YARK system lines — ASA disk logs are tailed (#67).

## [0.3.1] - 2026-07-28

### Added

- Backup history **Copy details** action (icon-only) for a plain-text diagnostic payload including status, paths, and error text (#68).
- `npm run e2e:mods` helper and `npm run website:screenshots` gallery capture script for refreshing GitHub Pages screenshots (#75).

### Changed

- Project website copy and screenshot gallery aligned with v0.3.x: Mods/Settings live, Clusters/Logs/workspace Backups shots, CurseForge Worker privacy note, and capture helpers env-configurable (#75).

### Fixed

- Scheduled world backups no longer overlap or enqueue duplicates while a prior world/scheduled backup is still running; scheduler cycles coalesce (#68).
- World snapshots skip disappearing transient Ark save artifacts (e.g. timestamped `.arkrbf` / `.tmp`) instead of failing the whole archive; missing essential world data still fails clearly (#68).

## [0.3.0] - 2026-07-28

### Added

- Dedicated **Mods** workspace tab: configure CurseForge Project IDs, enable/disable without removing, Discover search, URL/ID import, and metadata detail drawer (#16).
- Cloudflare Worker proxy (`workers/curseforge-proxy`) so the CurseForge API key stays off the Electron client; ASA-only search and lookup for the Mods tab (#16).
- Per-server `disabledMods` and `modMetadataCache` (SQLite migration v7); disabled IDs are omitted from `-mods=` on launch (#16).
- Genesis and Lost Colony added to the known ASA maps list (#66).

### Changed

- Server Workspace mounts the INI editor only on the INI Files tab (or while dirty) and trims Logs panel work when hidden, reducing renderer memory while switching tabs (#73).
- Server form Mods field notes that individual mods can be disabled from the Mods tab without removing them.

### Fixed

- CurseForge “open in browser” IPC only accepts validated ASA mod detail URLs (no arbitrary HTTPS fallback).
- New Project IDs are always Worker-verified before create/update; batch metadata hydrate keeps successful items when some IDs are skipped.

## [0.2.0] - 2026-07-27

### Added

- Functional **Settings** page for SteamCMD path, subtle shared-cache open/clear actions, and native-console-on-start preference; SteamCMD removed as a primary sidebar route (live progress stays on the floating dock; history under Logs → Updates).
- Functional **Clusters** page surfacing existing `clusterId` / `clusterDir` compliance reports and transfer guidance (live transfer validation still deferred).
- Shared renderer atoms for reuse: `AppSurfaceCard`, `ServerRuntimeStatusBadge`, `EmptyState`, `SearchField`, `SelectableListRow`, `AccentIconTile`; `ServerCard` split into local molecules + model.
- Design-system guide for Mantine surface + spacing tokens: [docs/design-system.md](docs/design-system.md).
- App spacing scale (`xxs`…`xl`) exposed as `--app-space-*` and Mantine `theme.spacing` (including `gap="xxs"`).
- Local Husky git hooks (pre-commit typecheck + lint; pre-push typecheck + test + lint) and CI build + lint gates (`npm run lint` = feature file-size policy for now).
- Agent-oriented UI composition guide: [docs/component-structure.md](docs/component-structure.md) (pragmatic Atomic Design).

### Changed

- Page panels (Clusters, Logs, Backups, Settings) and workspace side widgets share `AppSurfaceCard` + CSS surface vars instead of copy-pasted cool-panel gradients.
- Repository user-facing strings, docs, and GitHub artifacts standardized on English ([docs](docs/) / issues / PRs).

### Fixed

- SteamCMD **Copying files** phase no longer shows stale `0 / 0 MB` or leaves the UI stuck at mid-90%; sync uses an indeterminate bar after SteamCMD reaches 100%, with lighter polling during robocopy (#48).
- SteamCMD spawns with `-language english` so bootstrapper progress stays English for a single-language parser; `[ N%]` still updates percent if the OS localizes (#48).
- Incomplete multi-character path sanitization (CodeQL alert).
- Website hero copy calls builds a **public prerelease**, not private.
- Release workflow: Node 22 for tests, allow prerelease tag labels (`v0.1.0-alpha`), disable electron-builder publish (artifacts via `softprops/action-gh-release`).

## [0.1.0] - 2026-07-24

### Added

- Initial public preview of YARK server manager (Electron + React + TypeScript).
- Multi-server profiles with start / stop / restart / force-stop.
- SteamCMD install, update, and verify flows.
- Backups, operational logs, and cluster compliance checks.
- Server Workspace with INI editor and on-demand configuration assistant.
- Overview, SteamCMD, and Logs pages in the new renderer shell.
- Shared shell atmosphere (soft gradient + topography SVG) across sidebar and main content.
- Official ARK network version from Wildcard CDN for sidebar and SteamCMD chrome.
- Functional **Backups** page (list / create / restore / schedule + retention) with IPC over existing backup services.
- Per-server backup destination (default `{installDir}\\Backups`) plus open destination / open backup folder actions.
- Kind-scoped ZIP backups (`World/` / `Player profiles/` / `INI/`), disk↔SQLite reconcile, fleet health, disk alerts, and cleanup preview/run.
- Structured operational event `details` (What / Cause / Where / Try next) with clear/export support and workspace Logs deep-links (`logsFocus`).
- Engineering runbooks: [docs/backups.md](docs/backups.md), [docs/updates-steamcmd.md](docs/updates-steamcmd.md), [docs/logs.md](docs/logs.md), [docs/server-lifecycle.md](docs/server-lifecycle.md), [docs/website.md](docs/website.md).
- Project site feature screenshot gallery under `website/screenshots/` with an engineering runbook in `docs/website.md`.
- GitHub Actions Windows release workflow (tag `v*` → NSIS installer on the GitHub Release).

### Changed

- Project license set to **GPL-3.0-only** (was undeclared MIT in `package.json` only).
- Product branding renamed to **YARK server manager**.
- Mods managed from the Server tab (comma-separated CurseForge Project IDs); dedicated Mods tab deferred pending API key.
- Server start spawns `ArkAscendedServer.exe` directly (no `.cmd` / `cmd` wrapper), so lifecycle tracks the game process and spaced install paths no longer flash a visible CMD.
- Safe **Update** / **Verify** auto-stop the server when needed (stop → pre-update backup → SteamCMD → conditional restart/rollback) instead of requiring a manual stop first.

### Removed

- Tracked in-repo TODO / historical planning docs (moved to local agent context).

[Unreleased]: #unreleased
[0.33.1]: #0331---2026-12-16
[0.33.0]: #0330---2026-12-07
[0.32.1]: #0321---2026-12-05
[0.32.0]: #0320---2026-12-04
[0.31.0]: #0310---2026-12-03
[0.26.1]: #0261---2026-11-03
[0.26.0]: #0260---2026-10-28
[0.25.0]: #0250---2026-10-23
[0.24.0]: #0240---2026-10-16
[0.23.0]: #0230---2026-09-23
[0.22.0]: #0220---2026-09-21
[0.21.0]: #0210---2026-09-16
[0.20.0]: #0200---2026-09-07
[0.19.0]: #0190---2026-09-06
[0.18.2]: #0182---2026-09-03
[0.18.1]: #0181---2026-09-02
[0.18.0]: #0180---2026-08-31
[0.17.0]: #0170---2026-08-29
[0.16.0]: #0160---2026-08-26
[0.15.0]: #0150---2026-08-22
[0.14.1]: #0141---2026-08-19
[0.14.0]: #0140---2026-08-19
[0.13.1]: #0131---2026-08-17
[0.13.0]: #0130---2026-08-17
[0.12.0]: #0120---2026-08-13
[0.11.0]: #0110---2026-08-12
[0.10.0]: #0100---2026-08-12
[0.9.1]: #091---2026-08-10
[0.9.0]: #090---2026-08-10
[0.8.1]: #081---2026-08-09
[0.8.0]: #080---2026-08-09
[0.7.0]: #070---2026-08-07
[0.6.0]: #060---2026-08-05
[0.5.2]: #052---2026-08-02
[0.5.1]: #051---2026-08-02
[0.5.0]: #050---2026-08-01
[0.4.0]: #040---2026-07-30
[0.3.2]: #032---2026-07-29
[0.3.1]: #031---2026-07-28
[0.3.0]: #030---2026-07-28
[0.2.0]: #020---2026-07-27
[0.1.0]: #010---2026-07-24
