# Ark Server API / Version.dll (#243)

Optional **community** server API support (not Wildcard, not CurseForge `-mods=`).
YARK installs and toggles the [ArkServerApi](https://github.com/ArkServerApi/AsaApi)
stack so operators can load native plugins beside an ASA dedicated; it does **not**
endorse third-party DLLs.

Operator-facing guide: website
[`/docs/ark-server-api/`](../website/src/content/docs/docs/ark-server-api.mdx).
Spawn / adopt / quit interactions: [server-lifecycle.md](server-lifecycle.md).
SteamCMD sync excludes only `ShooterGame\Saved` — see
[updates-steamcmd.md](updates-steamcmd.md) and **Pitfalls** below.

## Intent

- Give operators a stop-gated Install / Remove flow for community AsaApi under
  each server’s `ShooterGame\Binaries\Win64`, plus plugin zip add that may run
  while the dedicated is live (then `plugins.load`).
- Default **Load on Start** injects via `Version.dll` so Start still spawns
  `ArkAscendedServer.exe` (single game PID). Optional loader mode parks
  Version.dll and adopts the game child of `AsaApiLoader.exe`.
- Keep download zips in YARK app data so reinstall / multi-server is cheap.

## Module map

| Role                                                | Path                                                           |
| --------------------------------------------------- | -------------------------------------------------------------- |
| Facade                                              | `src/backend/domains/asa-api/asa-api-service.ts`               |
| Paths / GitHub constants                            | `asa-api-paths.ts`                                             |
| Profile → inject mode + Version.dll park            | `asa-api-inject.ts`                                            |
| GitHub download + extract                           | `asa-api-install.ts`                                           |
| Zip cache + prune                                   | `asa-api-cache.ts`                                             |
| Disk status + plugin enable/delete + legacy migrate | `asa-api-status.ts`                                            |
| Plugin zip install                                  | `asa-api-plugin-install.ts`                                    |
| Live Load/Unload RCON command builder               | `src/shared/asa-api/asa-api-plugin-rcon.ts`                    |
| Uninstall Win64 API files                           | `asa-api-uninstall.ts`                                         |
| Spawn binary / loader adopt                         | `launch-args.ts`, `process-start.ts`, `process-manager.ts`     |
| “Loading Ark Server API…” window poll               | `process-asa-api-loading.ts`                                   |
| IPC wiring                                          | `src/main/ipc-handlers.ts`, `src/shared/ipc.ts`                |
| UI                                                  | `…/ServerAsaApiPanel/*` (workspace tab last)                   |
| Schema                                              | `schema-migrations.json` (`use_asa_api`, `use_asa_api_loader`) |

Cache root: `<userData>/cache/asa-api` (`appDataFolders.asaApiCache` in
`src/main/index.ts`). Settings → App data folders lists **Ark Server API downloads**.

## Profile flags → inject modes

SQLite columns `use_asa_api` / `use_asa_api_loader` map to profile
`useAsaApi` / `useAsaApiLoader` (defaults **false**). Patch group `"asaApi"`.

| Flags                          | `resolveAsaApiInjectMode` | Start binary            | Version.dll on disk                             |
| ------------------------------ | ------------------------- | ----------------------- | ----------------------------------------------- |
| `useAsaApi` false              | `off`                     | `ArkAscendedServer.exe` | Parked as `Version.dll.yark-off` if present     |
| `useAsaApi` true, loader false | `versionDll`              | `ArkAscendedServer.exe` | Must be active `Version.dll`                    |
| both true                      | `loader`                  | `AsaApiLoader.exe`      | Parked (loader must not see active Version.dll) |

`syncAsaApiVersionDll` / `syncAsaApiVersionDllForProfile` rename between
`Version.dll` and `Version.dll.yark-off`. If both exist, the active file wins:
a stale park is deleted, then off/loader mode parks that active copy. Never
delete a freshly extracted `Version.dll` in favor of `Version.dll.yark-off`.
Install also drops a leftover park after extracting VersionLoader so the next
sync cannot restore a stale DLL. Version.dll mode throws if neither file exists
(operator must Install first). Called from Start / profile-flag updates
(`InstanceService`).

Clone copies both flags; Import install seeds them **false**. Config transfer
does **not** copy AsaApi flags or Win64 API files (identity / install stay on
the target).

## Operator surface

Workspace tab **Ark Server API** (last in the workspace row):

1. **Install** — latest GitHub release of `ArkServerApi/AsaApi` (~25–30 MB zip)
   plus `ArkServerApi/AsaApiLoader` VersionLoader zip into this server’s Win64,
   with on-screen progress (`push:asa-api-install-progress`). Zips land under
   `{cache}/AsaApi/<tag>/` and `{cache}/AsaApiLoader/<tag>/`; keep **2** newest
   tag folders per repo; downloads use `.partial` then rename. **Clear download
   cache** is on the tab; Settings can open the folder.
2. **Remove** — deletes API / loader / plugins / parked DLL (and AsaApi-shaped
   `config.json` when recognized); game binaries stay. Clears profile Load-on-Start
   flags. Stop first.
3. **Load on Start** — off by default; Version.dll inject.
4. **Use older loader instead** — optional fallback if Version.dll fails.
5. **Plugins** — **Add plugin zip** → `ArkApi\Plugins\<Name>` (folder name matches
   `Name.dll`). Off moves the folder to sibling `ArkApi\Disabled_Plugins\`. Trash
   permanently deletes (confirm; server stopped). Legacy `Plugins\Name.disabled`
   and older `Win64\Disabled_Plugins` migrate on read/toggle.
   Re-adding a zip for an installed (or parked) plugin keeps the operator's files:
   config files (`.json`, `.ini`, `.cfg`, `.conf`, `.yaml`/`.yml`, `.toml`) stay as
   they were and the zip's differing copy lands beside them as `<file>.new`;
   files the zip does not ship (logs, databases) are kept; `.dll`/`.pdb`/`.exe`
   always come from the zip. The new copy is staged in
   `ArkApi\.yark-plugin-swap-*` and swapped in by rename; if the swap fails
   (e.g. a file is locked) the previous folder is restored unchanged. The
   reinstalled plugin ends up enabled in `Plugins`.
6. **Live Load / Unload / Reload** (#544) — separate per-row controls (not the
   enable Switch). Available only when the server is `running` and RCON is
   connected. Sends `plugins.load <Name>` / `plugins.unload <Name>` via the
   existing RCON path (`onSendRcon` / `IPC.rconCommand`). `plugins.load` /
   `plugins.unload` use a **60s** RCON response wait (DLL work exceeds the
   default 5s). Success is confirmed from AsaApi’s reply body
   (`Successfully loaded/unloaded plugin`; load “already loaded” counts as
   loaded). Failed / empty replies do not flip the in-memory UI state. When the
   plugin is assumed loaded, Load becomes **Reload** (unload, short gap, then
   load). Unload is disabled while unloaded. After Start, enabled plugins are
   treated as loaded until a confirmed Unload; a zip added while running is
   treated as unloaded until Load succeeds. Does **not** move folders.
   Disk Switch / delete stay stop-gated. No per-plugin “safe to hot-reload”
   badge (AsaApi has no capability flag).

Confirms (Remove, Clear cache, Delete plugin) use `AppPanelConfirmModal`
(same chrome as What's new / Quit YARK).

## Install pipeline (verified)

1. Fetch latest releases (`User-Agent: YARK-server-manager`).
2. Prefer `AsaApi_*.zip` from AsaApi; VersionLoader / `Version*.zip` from AsaApiLoader.
3. Obtain each zip (cache hit by path + size, else download to `.partial`).
4. Extract both into Win64, then delete a leftover `Version.dll.yark-off` so it
   cannot shadow the new extract. Require `AsaApiLoader.exe`, `Version.dll` (or
   a parked `.yark-off` if that is all that remains), and `ArkApi\AsaApi.dll`.
5. Return status with `installedVersionLabel` = AsaApi release tag (UI keeps a
   session hint; `getStatus` does **not** persist the tag — disk scans return
   `installedVersionLabel: null`).

Progress phases: `resolving` → `downloading` → `extracting` → `finishing`.

## IPC

| Channel                                       | Gate         | Behavior                                                        |
| --------------------------------------------- | ------------ | --------------------------------------------------------------- |
| `servers:asa-api-status`                      | —            | Disk scan + legacy plugin migrate                               |
| `servers:asa-api-install`                     | Stop if live | Install + progress push                                         |
| `servers:asa-api-uninstall`                   | Stop if live | Uninstall files; clear `useAsaApi*`                             |
| `servers:asa-api-set-plugin-enabled`          | Stop if live | Move Plugins ↔ Disabled_Plugins                                 |
| `servers:asa-api-delete-plugin`               | Stop if live | Permanent delete                                                |
| `servers:asa-api-add-plugin-zip`              | —            | Native open dialog → extract (live OK; replace may need Unload) |
| `servers:asa-api-open-win64` / `open-plugins` | —            | `shell.openPath`                                                |
| `servers:asa-api-clear-cache`                 | —            | Wipe `<userData>/cache/asa-api`                                 |
| `push:asa-api-install-progress`               | —            | Normalized progress to all windows                              |

Live = any status with `processLive` for that server id.

## Process lifecycle

- **Version.dll (default):** Start = `ArkAscendedServer.exe`. No child adopt.
- **AsaApiLoader:** Start = `AsaApiLoader.exe`; YARK polls for child
  `ArkAscendedServer.exe` and **adopts** that PID for status / Leave /
  readiness. Kill prefers the loader PID with `taskkill /T` so the tree exits.
- While inject mode ≠ `off`, managed process sets `asaApiLoading` until the
  console **main window** appears (2s poll via `AsaApiWindowPoller`) **or**
  ShooterGame.log / runtime chunks start writing. Overview / workspace show
  **Loading Ark Server API…**; Runtime gets a system line that clears when the
  boot phase ends.

## Pitfalls

- **Windows only** (Win64 layout + `taskkill` / window probe).
- ASA game patches often break AsaApi until authors publish a new build —
  operators re-run **Install** / **Check updates** on a non-prod profile first.
- **SteamCMD robocopy does not preserve AsaApi.** Sync excludes only
  `ShooterGame\Saved` (`ASA_CONTENT_SYNC_EXCLUDE_DIRS`). Update / Verify can
  overwrite Win64 `Version.dll`, `AsaApiLoader.exe`, and `ArkApi\`. After an
  update job, re-check the tab (or re-Install) if Load on Start fails.
  Move-install copies the whole tree and keeps API files when the source had them.
- Direct SteamCMD `app_update` on the install dir (robocopy fallback) has the
  same risk for Win64 community files.
- YARK does not endorse community DLLs; treat them as operator-owned risk.

## Tests

| File                                           | Focus                                        |
| ---------------------------------------------- | -------------------------------------------- |
| `tests/unit/asa-api-cache.test.ts`             | Cache paths, size match, prune keep-2, clear |
| `tests/unit/asa-api-status.test.ts`            | Inject park, plugin list / migrate / enable  |
| `tests/unit/asa-api-plugin-install.test.ts`    | Zip → Plugins folder layout                  |
| `tests/unit/asa-api-plugin-rcon.test.ts`       | `plugins.load` / `plugins.unload` builder    |
| `…/ServerAsaApiPanel/asaApiPanelModel.test.ts` | Live Load/Unload gate reasons                |

E2E cannot hit a real AsaApi host in CI (no Version.dll / plugin DLL + dedicated
session). Happy-path coverage is the command builder + panel gate unit tests;
operators can confirm Load/Unload against a local running server with RCON.

Process-manager / launch coverage for loader adopt and loading chrome lives with
the broader lifecycle unit tests.

## Plugin fleet and plugin library (NewGen)

AsaApi tab → **Plugin fleet** opens a fleet-wide view of one plugin:

- **Servers**: running/stopped, Plugins or Disabled_Plugins, installed build
  (first 12 hex of the `<Name>.dll` SHA-256, plus `PluginInfo.json` `Version`)
  and the main config hash (`config.json`, …). Values that differ from the
  majority are coloured; the plugin picker marks build and config drift.
- **Plugin library** (`<userData>\plugin-library\<Name>\<buildId>\`): builds
  added from a zip, or saved from a server (**Save to library**; logs,
  databases, `.new`/`.bak` files and files over 50 MB are skipped).
- **Deploy**: one library build to the selected servers, one server at a time,
  under the server's file lock. The server's current build is saved to the
  library first (rollback target). Running + enabled: `plugins.unload` (an
  unload failure leaves the files untouched), swap, `plugins.load`; if the
  load is not confirmed, the previous build is swapped back and loaded.
  Stopped: swap only. Disabled plugins stay in `Disabled_Plugins`. Operator
  configs are kept (same carry-over as Add zip). Each server gets a
  `plugin_deployed` event.

