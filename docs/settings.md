# Settings (app-wide preferences)

Operator preferences for the **NewGen desktop shell and tooling**. Settings does
**not** edit per-server ASA gameplay INI or profile networking — those live on
the Server tab / workspace.

## Intent

- Centralize SteamCMD path, desktop-shell behavior, and shared UX prefs.
- Keep per-server operational toggles (for example **Auto-start with NewGen**) on
  the profile that owns them; Settings only summarizes where helpful.
- Persist durable prefs in SQLite `app_settings`; keep a few create-flow
  conveniences in renderer `localStorage`.
- Category rail (General, Appearance, Profiles, SteamCMD, Discord, Log files, About) — one pane at a
  time, like a native desktop settings window. The last category is remembered
  on this PC. The selected category uses the same rounded pill + left accent
  notch as the app sidebar (`navSelectedClassName`). Sidebar NewGen-update icon opens **About**; Downloads missing-SteamCMD
  opens **SteamCMD**. Closing the setup assistant returns to **General**.

## Module map

| Role                                                                           | Path                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page shell                                                                     | `src/renderer/src/features/settings/SettingsPage.tsx`                                                                                                                                                                                       |
| Category rail                                                                  | `…/components/SettingsNav.tsx` (`SETTINGS_CATEGORIES`)                                                                                                                                                                                      |
| General                                                                        | `…/components/SettingsGeneralSection.tsx`                                                                                                                                                                                                   |
| Appearance (display size, theme, server panels)                                | `…/components/SettingsAppearanceSection.tsx` + `src/renderer/src/shared/theme/themes.ts`, `src/shared/workspace/workspacePanels.ts`                                                                                                         |
| Profiles (console, base folder)                                                | `…/components/SettingsServersSection.tsx`                                                                                                                                                                                                   |
| Auto-start summary                                                             | `…/components/SettingsAutoStartSection.tsx`                                                                                                                                                                                                 |
| SteamCMD                                                                       | `…/components/SettingsSteamCmdSection.tsx`                                                                                                                                                                                                  |
| Discord webhooks                                                               | `…/components/SettingsDiscordSection.tsx`                                                                                                                                                                                                   |
| Log retention                                                                  | `…/components/SettingsLogRetentionSection.tsx`                                                                                                                                                                                              |
| About (NewGen updates, app data folders, community links, third-party notices) | `…/components/SettingsNewGenUpdateSection.tsx`, `…/components/SettingsAppDataSection.tsx`, `…/components/SettingsAboutCommunitySection.tsx`, `…/components/SettingsAboutLegalSection.tsx`                                                   |
| Density / appearance / console-on-start load/migrate                           | `…/settingsModel.ts`                                                                                                                                                                                                                        |
| First-run setup wizard                                                         | `src/renderer/src/features/setup-wizard/` (`onboarding.v1`)                                                                                                                                                                                 |
| Tray / Windows startup hook                                                    | `…/hooks/useDesktopShellPreferences.ts`                                                                                                                                                                                                     |
| Desktop-shell persist                                                          | `src/main/desktop-shell-settings.ts`                                                                                                                                                                                                        |
| Window bounds / maximized                                                      | `src/main/window-state.ts` (`app_settings.windowState`)                                                                                                                                                                                     |
| Windows login item                                                             | `src/main/windows-login-item.ts`                                                                                                                                                                                                            |
| Tray icon / menu                                                               | `src/main/app-tray.ts`                                                                                                                                                                                                                      |
| Sidebar Quit NewGen                                                            | `Sidebar.tsx` footer → `app:quit` (#532)                                                                                                                                                                                                    |
| Shared keys / defaults                                                         | `src/shared/settings/desktop-shell.ts`, `src/shared/settings/ui-density.ts`, `src/shared/settings/appearance.ts`, `src/shared/settings/open-native-console.ts`, `src/shared/settings/log-retention.ts`, `src/shared/settings/app-update.ts` |
| Theme + density apply                                                          | `src/renderer/src/app/AppProviders.tsx`, `src/renderer/src/main.tsx`                                                                                                                                                                        |
| SteamCMD service                                                               | `src/backend/domains/updates/*` (path/install/caches)                                                                                                                                                                                       |
| NewGen self-update                                                             | `src/main/app-update-service.ts`                                                                                                                                                                                                            |
| IPC                                                                            | `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/ipc-handlers.ts`                                                                                                                                                                     |

## What lives where

| On Settings                                                                              | Elsewhere                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Close-to-tray, tray toast, Start with Windows                                            | Per-server `autoStart` toggle (Server tab → Startup)                                                                                                                                                 |
| UI density (compact / comfortable) + Appearance (`themeFamily` + `scheme`)               | Three families ship in `shared/theme/themes.ts`: **fluent** (default), **plasma-breeze**, and **glassy**, each with **dark** / **light** — six registry payloads; density scales whichever is active |
| SteamCMD path + shared caches                                                            | Live progress: **Downloads** page + footer teaser + Logs → Updates                                                                                                                                   |
| Discord webhook + event filters                                                          | One-way notifications only; Discord cannot control NewGen                                                                                                                                            |
| Default create base folder (`localStorage`)                                              | Profile `installDir` (absolute, per server)                                                                                                                                                          |
| App data folder shortcuts                                                                | Backup disk-alert thresholds (Backups page modal)                                                                                                                                                    |
| Opted-in auto-start **summary**                                                          | Quit-with-servers Stop/Cancel dialog (hardcoded in main; not a Setting)                                                                                                                              |
| **Log retention** limits + Clean up now                                                  | Per-section clear on Logs workspace; ASA Saved/Logs never touched — [logs.md](logs.md)                                                                                                               |
| **NewGen updates** check / download / restart                                            | Overview **Check server updates** is ASA/SteamCMD only; sidebar `vX.Y.Z` accents when a NewGen update is available — [versioning.md](versioning.md)                                                  |
| **What's new** (curated notes, one-shot after upgrade)                                   | Sidebar version label; Settings → About → What's new. This version vs Earlier releases accordion (#290)                                                                                              |
| **Open setup assistant** (SteamCMD + Windows shell; full wizard when the fleet is empty) | First-run auto-show after a **successful** read when `onboarding.v1` is unset and there are no profiles; a read error keeps Overview usable and can be retried (#298)                                |

## Controls and defaults

### General

| Control                | Storage                                            | Default                   | Notes                                                                                               |
| ---------------------- | -------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------- |
| Close window to tray   | SQLite `closeWindowToTray`                         | **on**                    | Hide on close; minimize still uses the taskbar                                                      |
| Desktop alerts         | SQLite `osNotifyEnabled`                           | **on**                    | Master switch for Windows notifications (#331)                                                      |
| Server crash           | SQLite `osNotifyCrash`                             | **on**                    | Nested under Desktop alerts; click opens that server's log                                          |
| Installs and updates   | SQLite `osNotifySteamCmd`                          | **on**                    | Nested; one banner when install/update/verify finishes or fails. Click opens Downloads              |
| NewGen updates         | SQLite `osNotifyNewGenUpdate`                      | **on**                    | Nested; when a new NewGen version is available or ready to install. Click opens Settings → About    |
| Hide to tray           | SQLite `trayCloseHintDismissed` (UI inverted)      | toast **on**              | Nested; visible only when close-to-tray is on. Also gated by Desktop alerts                         |
| Start with Windows     | SQLite `startWithWindows` + `setLoginItemSettings` | **off**                   | App only — does **not** start ASA (#54 vs #53)                                                      |
| Quick jump             | localStorage `yark.spotlightRecent.v1` (MRU)       | Ctrl+K                    | Jump to pages/servers; Recent group; Settings → General + logo tooltip (#104)                       |
| Window size / position | SQLite `windowState`                               | **maximized**             | Remembers last bounds + maximized; off-screen → maximize again                                      |
| Open setup assistant   | SQLite `onboarding.v1`                             | unset until skip/complete | Empty fleet reopens the full wizard; otherwise Paths + Windows only. Does not reset SteamCMD (#298) |

### Appearance (#PUX-004 Track B)

| Control          | Storage                | Default     | Notes                                                                                                                                                                                |
| ---------------- | ---------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Display size     | SQLite `uiDensity`     | **compact** | `compact` \| `comfortable`; scales the active theme's spacing / radius / font tokens — see [design-system.md](design-system.md)                                                      |
| Theme family     | SQLite `appearance.v1` | **fluent**  | Picker offers `fluent`, `plasma-breeze`, and `glassy`. An unknown or missing family falls back to Fluent. Also on the setup assistant Windows step                                   |
| Color scheme     | SQLite `appearance.v1` | **dark**    | `dark` \| `light` within the selected family (Fluent, Breeze, or Glassy). An unknown or missing scheme falls back to dark. Also on the setup assistant Windows step                  |
| Background image | SQLite `appearance.v1` | **on**      | Glassy only. Off clears the day or night scene, hex grid, and veil. Glass panels stay. A missing value stays on                                                                      |
| Server panels    | SQLite `appearance.v1` | **auto**    | `auto` \| `drawers`; where the server workspace puts its server list and status panel (`src/shared/workspace/workspacePanels.ts`). Auto uses columns from 1600px, Drawers never does |

Family, scheme, the Glassy background image, panels and density are independent: density scales the tokens of whichever theme is active, and the panels option only decides where the workspace puts its server list and status panel.

### Profiles

| Control                      | Storage                                           | Default | Notes                                                                                                                                                                                                                                     |
| ---------------------------- | ------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Show server console on start | SQLite `openNativeConsoleOnStart` (`"1"`/`"0"`)   | off     | Applied on Start / Restart / Auto-start IPC and on backend starts that omit the flag (maintenance restart, post-update resume). Also on first-run Windows step. Legacy `localStorage` `overview.openNativeTerminalOnStart` migrates once. |
| Default base folder          | `localStorage` `settings.defaultServerBaseFolder` | unset   | Prefills create-server base path only                                                                                                                                                                                                     |
| Server auto-start summary    | Profile `autoStart`                               | off     | Lists opted-in servers; edit on the Server tab                                                                                                                                                                                            |

### Discord (#241)

Discord integration is optional and webhook-only. The master switch defaults off;
seven event filters are available, with six defaulting on and **Closed by user**
defaulting off. The webhook URL is stored in local SQLite under
`discord.webhook.v1`, displayed as a password field, never included in NewGen logs or
delivery errors, and sent only to `https://discord.com/api/webhooks/...`.

Notifications cover server ready, clean stop, closed by user, unexpected crash, and SteamCMD job
start, success, or failure/rollback. Identical event categories for the same server
have a two-minute cooldown. Messages disable Discord mentions. Optionally provide a
custom message template per event (with `{server}` and, for SteamCMD events,
`{detail}` placeholders); empty templates keep the built-in copy. Templates
support Discord text formatting (bold, italics, underline, strikethrough, code),
but mentions remain disabled. Events are grouped into **Server events** and
**SteamCMD jobs**; each template field shows a live preview of its rendered
message. **Send test** posts a notification using the focused field's template
(or the built-in copy when the field is empty). `{detail}` is only substituted
on SteamCMD events; on other events the token is dropped from the rendered
message and the matching field flags it as invalid when entered. Delivery runs only
while NewGen is running; the integration provides no bot and no remote commands.

IPC: `app:get-discord-webhook`, `app:set-discord-webhook`, and
`app:test-discord-webhook`.

IPC for shell / density / console:

| Channel                                                                                                                    | API                                                                                |
| -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `app:get-ui-density` / `app:set-ui-density`                                                                                | `getUiDensity` / `setUiDensity`                                                    |
| `app:get-open-native-console` / `app:set-open-native-console`                                                              | `getOpenNativeConsole` / `setOpenNativeConsole`                                    |
| `app:get-desktop-shell-preferences`                                                                                        | `getDesktopShellPreferences`                                                       |
| `app:get-last-seen-changelog-version` / `app:set-last-seen-changelog-version`                                              | What's new dismiss                                                                 |
| `app:get-onboarding` / `app:set-onboarding`                                                                                | First-run wizard `onboarding.v1` (`completed` \| `skipped`, or `null` to clear)    |
| `app:set-close-window-to-tray`                                                                                             | `setCloseWindowToTray`                                                             |
| `app:set-start-with-windows`                                                                                               | `setStartWithWindows`                                                              |
| `app:set-tray-close-hint-dismissed`                                                                                        | `setTrayCloseHintDismissed`                                                        |
| `app:quit`                                                                                                                 | `quitApp` — same real-quit path as tray **Quit NewGen** (#532); not hide-to-tray   |
| `app:set-os-notify-enabled` / `app:set-os-notify-crash` / `app:set-os-notify-steamcmd` / `app:set-os-notify-newgen-update` | Desktop alerts master + crash + installs/updates + NewGen update categories (#331) |
| `app:list-data-folders` / `app:open-data-folder`                                                                           | App / backups / update-logs / steamcmd roots under `userData`                      |

Density load: `main.tsx` calls `loadUiDensityPref()` before the first theme mount.
`getUiDensity` returns `null` when unset (caller applies default; read does not
write). Legacy `localStorage` key `settings.uiDensity` migrates once and clears
only after a successful SQLite write.

Console-on-start load: `main.tsx` also calls `loadOpenNativeConsolePref()` before
first paint. `getOpenNativeConsole` returns `null` when unset. Main-process
auto-start reads the same SQLite key when the main window is shown (after splash),
not while the splash is up. Legacy `overview.openNativeTerminalOnStart` migrates
once (same rules as density).

### Server auto-start summary (#53)

Lists profiles with `autoStart === true` (column `auto_start`, default **false**).
Badges: Will start / Ignored (inactive) / Blocked (install not ready). Edit the
preference on the Server tab. Launch order and skip rules:
[server-lifecycle.md](server-lifecycle.md#auto-start-on-application-launch-53).

### SteamCMD

| Control          | IPC / storage                                                         | Notes                                                                                                                                                                                                                            |
| ---------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Path + Choose…   | SQLite `steamcmdPath` via `steamcmd:set-path`                         | Validates file exists + `steamcmd +quit`; resets content-cache freshness. Chip is shared `ReadonlyPath` with Choose… and **Install SteamCMD** on the same row (not `PathField`) so the install CTA stays beside the path (#234). |
| Install SteamCMD | `steamcmd:install`                                                    | Shown when `detected === false`                                                                                                                                                                                                  |
| Shared caches    | `steamcmd:open-cache` / `steamcmd:clear-cache` (`depot` \| `content`) | Clear blocked while jobs run                                                                                                                                                                                                     |

Create/import a profile does **not** wait for SteamCMD. **Install files** /
Update / Verify fail until a `steamcmd.exe` is found — see
[updates-steamcmd.md](updates-steamcmd.md#steamcmd-not-configured). Operator
copy for this row matches first-run setup
([design-system.md](design-system.md#operator-facing-copy)).

Full SteamCMD workflows: [updates-steamcmd.md](updates-steamcmd.md).

### App data folders

Lives under **About**. Collapsed list with Open actions for App data, Backups, Update logs, and Bundled
SteamCMD under Electron `userData`. Bundled SteamCMD is NewGen’s own install folder
(used by **Install SteamCMD**). When Settings → SteamCMD points at another
`steamcmd.exe`, About shows **Not in use** on that row. When SteamCMD is not
configured yet, the row says it stays empty until Install SteamCMD.

The profile SQLite file is `yark-server-manager.db` under App data. On open,
NewGen sets `busy_timeout` (5s) so a brief lock does not fail boot immediately.
When that file already exists, boot also keeps rotating snapshots under
`profile-db-snapshots/` (before schema migrations and after each healthy reopen)
for manual rollback — see [profile-database.md](profile-database.md) (#252).
If the database cannot open or migrate, boot shows a recovery dialog instead of
a blank window: **Restore snapshot** (when available), **Open folder**, **Quit**,
or **Start empty…** (NewGen does not repair the live file; Start empty / Restore
rename the broken DB + WAL/SHM as `*.corrupt.<timestamp>` first). ASA installs on
disk are not deleted. See [profile-database.md](profile-database.md) (#218, #252).

### Log retention (#84)

| Control                        | Storage           | Default | Notes                                      |
| ------------------------------ | ----------------- | ------- | ------------------------------------------ |
| Keep routine events (days)     | `logRetention.v1` | 90      | Non-failure SQLite events; min 1 day       |
| Keep failure events (days)     | same              | 180     | Must be ≥ routine days; min 1 day          |
| Keep successful update logs    | same              | 20      | Per-server count                           |
| Keep failed update logs (days) | same              | 180     | Failed/unknown SteamCMD files; min 1 day   |
| Automatic cleanup              | same              | on      | Startup + ~daily; changes save immediately |
| Clean up now…                  | IPC preview/run   | —       | Scan → Remove; reports skipped/failed      |

Full ownership table and recovery limits: [logs.md](logs.md#ownership-and-retention-84).

### NewGen updates (#165)

Lives under **About**. In-app update for the **desktop app** (not ASA files). Uses `electron-updater`
against GitHub Releases (`latest.yml` from the release workflow). While the app is
`0.x`, GitHub prereleases are accepted (the release workflow marks every `0.x` tag
as prerelease). From `1.0.0+`, only non-prerelease releases count. No silent
download — operator must Check → Download → Restart and install. A later
Check now (or the quiet ~60s startup check) must not downgrade `ready` /
`downloading` back to Download for the same version. If `latest.yml` is missing
mid-publish (tag before assets finish uploading), the quiet check stays silent
and **Check now** falls back to the GitHub Releases API or shows a short “try
again in a few minutes” line instead of the raw `HttpError` (#521).

| Control             | IPC                                         | Notes                                                                                                                  |
| ------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Status              | `app:get-update-status` + `push:app-update` | Quiet check ~60s after launch                                                                                          |
| Check now           | `app:check-for-update`                      | Packaged: updater feed; unpackaged: GitHub API compare                                                                 |
| Download            | `app:download-update`                       | Packaged only                                                                                                          |
| Restart and install | `app:install-update`                        | Only rendered once a download is ready; blocked if servers running, SteamCMD/critical jobs busy, or settle in progress |
| Release notes       | `app:open-newgen-release-notes`             | Opens GitHub in the browser                                                                                            |

The section is a single compact row: heading, then `v{APP_VERSION} · <status>`,
with the actions right-aligned. Progress, install-block, and error lines only
render when they apply.

Sidebar `vX.Y.Z` uses fossil accent + tooltip when an update is available; click
opens Settings → About (does not install directly). When a quiet check (or
**Check now**) finds an update — or a download finishes — the shell also shows an
operator toast that deep-links here. Up-to-date and quiet-check failures stay
silent outside Settings status text.

## Related subsystems (not on this page)

- **Backup disk alerts** — key `backupDiskAlerts.v1`; IPC
  `backups:get-disk-alert-settings` / `backups:set-disk-alert-settings`; UI on
  Backups page. Defaults and normalize rules: [backups.md](backups.md).
- **Quit policy (#59)** — always Stop / Cancel when quitting with active
  servers; no Settings Ask/Stop preference.
- **INI setting meta** (`src/shared/ini/ini-setting-meta.json`) — descriptions / value types / inferred editor inputs / ownership from `defaults/*.ini` plus ownership seed (`npm run catalog:ini-meta`); see [ini-metadata.md](ini-metadata.md). Unrelated to this Settings page.

## Common pitfalls

1. **Two storage backends** — density / appearance / shell / SteamCMD path / console-on-start
   → SQLite; default base folder → `localStorage` only.
2. **Start with Windows ≠ Auto-start with NewGen** — #54 opens the app; #53 starts
   opted-in ASA profiles after reattach.
3. **Tray alert polarity** — stored key is `trayCloseHintDismissed`; the nested
   **Hide to tray** switch is “show alert” = `!dismissed`. The master
   **Desktop alerts** switch also gates this banner.
4. **Appearance is a registry, not a flag** — density and theme live in
   **Settings → Appearance**; selection is `themeFamily` + `scheme` resolved through
   `shared/theme/themes.ts`, and the `--app-*` role map stays shared. Unknown family
   or scheme values fall back to Fluent Dark; legacy `{ "theme": "dark"|"light" }`
   rows read as Fluent plus that scheme (`normalizeAppearanceSettings`).
5. **Do not persist density, theme or console-on-start defaults on read** — only user
   changes (or legacy migration) write `uiDensity` / `appearance.v1` / `openNativeConsoleOnStart`.
6. **Shell switches disabled until IPC ready** — failed preference load leaves
   controls disabled at defaults.
7. **SteamCMD set-path** rejects empty paths and requires a successful `+quit`.
8. **`setStartWithWindows`** can fail after the DB write if login-item
   registration throws (win32).
9. Desktop-shell errors may surface next to App data folders (`shellError`).

## Tests

| File                                                       | Focus                                                                                                                               |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `src/renderer/src/features/settings/SettingsPage.test.tsx` | Page controls, density, caches, base folder, SteamCMD setup, log retention, NewGen updates                                          |
| `tests/unit/log-retention.test.ts`                         | Defaults / normalize / failure classification                                                                                       |
| `tests/unit/logs-service.test.ts`                          | Retention preview/run path guards                                                                                                   |
| `tests/unit/ui-density-pref.test.ts`                       | Load / write / legacy migration                                                                                                     |
| `tests/unit/appearance-pref.test.ts`                       | Theme id parse / fallback, load / write through IPC                                                                                 |
| `src/renderer/src/shared/theme/themes.test.ts`             | Registry entry, unknown-id fallback, palette wiring, density composition                                                            |
| `tests/unit/open-native-console-pref.test.ts`              | Console-on-start load / write / legacy migration                                                                                    |
| `tests/unit/app-settings-ui-density.test.ts`               | SQLite round-trip                                                                                                                   |
| `tests/unit/app-settings-open-native-console.test.ts`      | SQLite console-on-start round-trip                                                                                                  |
| `tests/unit/desktop-shell-settings.test.ts`                | Tray / Windows prefs persist                                                                                                        |
| `tests/unit/database-boot-recovery.test.ts`                | Corrupt DB open/migrate errors, quarantine, recovery loop                                                                           |
| `tests/unit/auto-start.test.ts`                            | Launch skip/start behavior                                                                                                          |
| `scripts/visual-settings.cjs`                              | Packaged Settings visual review                                                                                                     |
| `scripts/visual-light-theme.cjs`                           | Light theme pass: seeds `appearance.v1`, checks the mounted scheme, captures Overview / Settings / Appearance at HD / Full HD / QHD |

See also [server-lifecycle.md](server-lifecycle.md) (tray, auto-start, quit),
[design-system.md](design-system.md) (density tokens), and
[updates-steamcmd.md](updates-steamcmd.md).
