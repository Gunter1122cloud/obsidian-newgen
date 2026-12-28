export type ChangelogSection = {
  title: string;
  items: string[];
};

export type ChangelogEntry = {
  version: string;
  date: string;
  sections: ChangelogSection[];
};

/** SQLite `app_settings.key` for the last dismissed in-app What's new version. */
export const LAST_SEEN_CHANGELOG_VERSION_SETTING_KEY = "lastSeenChangelogVersion";

/** Default number of releases shown in Settings → Recent. */
const DEFAULT_RECENT_CHANGELOG_LIMIT = 8;

/**
 * Curated changelog for the public site and in-app What's new.
 * Keep in sync with root CHANGELOG.md when cutting releases.
 * First-time features go under Highlights, not Changed or Fixed.
 * Name the screen and what the operator can do. Do not mention that a
 * feature was already on main or hidden in an earlier release.
 * website/src/data/changelog.ts re-exports this (website/ is a separate package).
 *
 * @lintignore
 */
export const changelog: ChangelogEntry[] = [
  {
    version: "0.38.0",
    date: "2026-12-28",
    sections: [
      {
        title: "Added",
        items: [
          "Full control from Discord: force close, warned restart, update, backup and restore, chat messages, player list, kick and ban, RCON commands and crash restart reset. Every action runs once, is logged, and reports how it really ended.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "The Discord control link keeps trying when its address is not ready at startup, instead of staying cut off until the next restart.",
        ],
      },
    ],
  },
  {
    version: "0.37.0",
    date: "2026-12-20",
    sections: [
      {
        title: "Changed",
        items: [
          "Minimized server consoles keep full FPS: NewGen tells Windows 11 to honour the 1 ms timer of every ArkAscendedServer.exe, so a minimized 30 FPS map no longer drops to about 21 FPS. Settings → Servers, on by default.",
        ],
      },
    ],
  },
  {
    version: "0.36.0",
    date: "2026-12-18",
    sections: [
      {
        title: "Highlights",
        items: [
          "Canary update gate: one map takes a new ARK build first, and the other maps (also on other machines) auto-update only after it runs green. Overview shows the gate; it is off unless update-gate.json is set up.",
          "Crash Doctor: after a crash NewGen reads the Unreal crash report and says where it happened, which AsaApi hook it passed and which plugins were in the stack.",
          "Plugin fleet (AsaApi tab): compare one plugin across all servers and deploy a library build with automatic roll back.",
          "Logs → Operator actions: who started, stopped or restarted what (app, Discord, schedule), with CSV export.",
        ],
      },
      {
        title: "Changed",
        items: [
          "SteamCMD retries a transient update failure twice before giving up.",
          "The Discord bot can show scheduled restarts, plugin deploys, updates and crashes in its own channels.",
          "AsaApi plugins can be loaded and unloaded on a running server; Stop waits for the world save before DoExit; Dragontopia map support (from upstream YARK).",
        ],
      },
    ],
  },
  {
    version: "0.35.0",
    date: "2026-12-17",
    sections: [
      {
        title: "Highlights",
        items: [
          "Settings → Profiles → Frozen server watchdog: when a server stops answering RCON and stops writing its log for 3 minutes, NewGen reports it in Events and on Discord, and in Restart mode brings it back after 10 minutes. If only RCON is stuck, it is reported and never restarted.",
        ],
      },
      {
        title: "Changed",
        items: [
          "A cluster transfer no longer causes a second world save when ASA's own autosave already saved the world after the player arrived.",
        ],
      },
    ],
  },
  {
    version: "0.34.0",
    date: "2026-12-17",
    sections: [
      {
        title: "Highlights",
        items: [
          "Settings → Profiles → World save when players join or leave: Transfer-safe (default), Off or Legacy. Logins and logouts no longer save the whole world, which removes the lag spike every player felt when someone joined or left.",
          "Transfer-safe saves protect characters that arrive by cluster transfer: one save on that map about a minute after the download, combined for players arriving together, at most once every 3 minutes per map and one map at a time. The result is shown in Events.",
          "Cluster transfer files are copied to transfer-snapshots in the app data folder after each upload (newest 10 per player, 14 days), so a lost upload can be put back.",
        ],
      },
      {
        title: "Fixed",
        items: ["Stopping or restarting a server no longer sends one extra world save per online player."],
      },
    ],
  },
  {
    version: "0.33.1",
    date: "2026-12-16",
    sections: [
      {
        title: "Fixed",
        items: [
          "Server updates are no longer missed when steamcmd.net lags behind Steam: the public build is also read straight from Steam with SteamCMD, and the newer build wins.",
        ],
      },
    ],
  },
  {
    version: "0.33.0",
    date: "2026-12-07",
    sections: [
      {
        title: "Changed",
        items: [
          "Backups, Logs, Downloads, Clusters, Settings and Hosted resources share the framed Monolith layout of Overview and the server workspace.",
          "Richer backup health cards, severity rails in Logs, and a larger row for the running download.",
          "Stopped servers on Overview show slots, mods, cluster and version. Force close and Delete server sit in a separate Danger zone.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "A crash during maintenance or while another task holds the server is retried, and a server killed at the readiness timeout is restarted.",
          "INI changes queued while the server runs no longer overwrite edits made to the files by hand.",
          "Move installation keeps backup locations and protection. Restore, delete and AsaApi work wait for other jobs on the same server.",
          "Reinstalling AsaApi keeps your config.json files, and disabled plugins stay disabled after an update.",
          "Panels and editors no longer undo a change you just made when an older refresh or an open editor arrives late.",
        ],
      },
    ],
  },
  {
    version: "0.32.1",
    date: "2026-12-05",
    sections: [
      {
        title: "Fixed",
        items: [
          "Crash recovery no longer gives up after its quick restarts: it keeps trying every 15 minutes, so a server that failed to boot while CurseForge or Steam was down comes back on its own.",
          "Mod Center retries a short CurseForge rate limit once, and a failed read of the saved key is retried instead of sticking until restart.",
          "Re-adding an AsaApi plugin zip keeps your config and data files and restores the old folder if the swap fails.",
          "Backups never delete live server data or another server's archives, and deleting install files is blocked when another server uses the same folder.",
          "Steadier RCON, SteamCMD paths with quotes or brackets, database snapshot restore, and app update downloads.",
        ],
      },
    ],
  },
  {
    version: "0.32.0",
    date: "2026-12-04",
    sections: [
      {
        title: "Highlights",
        items: [
          "Enter your personal CurseForge API key once in Settings or Mod Center. Windows-user encryption keeps it across app restarts and updates.",
          "Browse the official CurseForge catalog and refresh the names and images of configured mods without changing their IDs or load order.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Prefer a saved personal API key over a shared metadata proxy and keep previous catalog results on request failure.",
        ],
      },
    ],
  },
  {
    version: "0.31.0",
    date: "2026-12-03",
    sections: [
      {
        title: "Changed",
        items: [
          "Use the redesigned MONOLITH tactical command deck, fleet cards, and loading surfaces without changing server operations.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Keep monitoring ASA after an unconfirmed startup timeout following SteamCMD updates instead of stopping or restoring the server on timeout.",
          "Recheck RCON after restart and use command-specific timeouts for SaveWorld and DestroyWildDinos without automatically resending unconfirmed commands.",
        ],
      },
    ],
  },
  {
    version: "0.30.1",
    date: "2026-11-30",
    sections: [
      {
        title: "Fixed",
        items: [
          "Recognize custom ASA map saves without the _WP suffix when creating world backups, including Chillhub.",
          "If a pre-restart backup fails after the server stops, try to start the server once, report the failure, and skip the wild dino wipe.",
        ],
      },
    ],
  },
  {
    version: "0.30.0",
    date: "2026-11-27",
    sections: [
      {
        title: "Highlights",
        items: [
          "In Settings → Profiles, optionally optimize system RAM immediately before server launch. Uses the WGS working-set trim, off by default; may cause a brief pause.",
        ],
      },
    ],
  },
  {
    version: "0.29.1",
    date: "2026-11-27",
    sections: [
      {
        title: "Fixed",
        items: [
          "Remove the inherited external website deployment. NewGen releases and desktop updates use GitHub only.",
        ],
      },
    ],
  },
  {
    version: "0.29.0",
    date: "2026-11-27",
    sections: [
      {
        title: "Highlights",
        items: [
          "Use the tactical command deck with both supplied iron textures and ASA map artwork.",
          "Add independent daily restart timers for each map, with an optional wild dino wipe ten minutes after readiness.",
          "Leave ASA running when closing or updating the manager, and restore verified Loader and game process identities.",
          "Use the effective passive mod lists in both launch arguments and preview.",
          "Configure private Discord status and lifecycle control with the existing server actions.",
        ],
      },
    ],
  },
  {
    version: "0.28.0",
    date: "2026-11-25",
    sections: [
      {
        title: "Highlights",
        items: [
          "On Server Mods, select rows and Enable, Disable, or Remove them together. The header shows how many you picked.",
          "Reorder mods without drag: More actions, right-click, or Alt+↑/↓. Sorted a column? Apply sort as load order makes that the Start order.",
          "Open a mod’s local folder, or Clear downloaded files so the next Start can fetch them again — from More actions, right-click, or the detail drawer.",
          "On Discover mods, turn on Hide already added to hide packs you already have on this page. Your search and filters stay when you come back from Server mods.",
          "If CurseForge has no page for a Project ID yet, Add Project ID still puts it on the list. Check CurseForge again later for the name, and enable it when you are ready to Start.",
        ],
      },
    ],
  },
  {
    version: "0.27.0",
    date: "2026-11-15",
    sections: [
      {
        title: "Highlights",
        items: [
          "On Server Mods, IDs copies All, Enabled, or Disabled Project IDs. Paste a list into Add. Find and Status narrow the list without changing load order.",
          "Mark a completed backup Protected so Cleanup and Keep last leave it alone. You can still delete it, and World or INI can protect a new Backup now.",
          "On Configuration → INI Files, sort the list or add a setting from the form above the table. The new row stays a draft until Save.",
          "When Save overlaps a change made outside YARK, pick your edit, the file value, or the last save for each setting.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Backup history puts status, map, and type on the File title, with those filters on the File header.",
          "A backup whose ZIP was deleted outside YARK stays in history as missing on disk. Restore and export stay off until the file is back or you delete the row.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Create cluster and the setup assistant suggest an ID like yark-cluster-7f3a9c2e, so the in-game transfer list does not include other hosts that reused yark-cluster-1.",
          "Transfer Save re-reads each member's INI when the cluster template is empty or only has tribute keys, so a later Apply INI template does not restore a stale snapshot.",
          "Overrides and Loot Save no longer replay a stale draft after the file was already written.",
        ],
      },
    ],
  },
  {
    version: "0.26.3",
    date: "2026-11-07",
    sections: [
      {
        title: "Fixed",
        items: [
          "After ASA v97, a missing Version=5 in GameUserSettings.ini could wipe rates, RCON, and other settings on Start. YARK now seeds that marker and keeps the required shells so a later boot should not regenerate the file.",
          "If a Start already wiped your rates or RCON, this build cannot put those values back. Open the server Backups tab, choose INI, and restore a backup from before the wipe (or copy GameUserSettings.ini from that archive into the WindowsServer config folder), then Start again.",
          "New servers write your session name, ports, and passwords into GameUserSettings.ini instead of the template defaults, and YARK re-applies them if ASA rewrites the file near ready.",
          "Stop no longer sits on Waiting for server to finish starting for up to 10 minutes when RCON never answers.",
        ],
      },
    ],
  },
  {
    version: "0.26.2",
    date: "2026-11-04",
    sections: [
      {
        title: "Fixed",
        items: [
          "Stop could force-close the server mid-save and roll the map back. It now waits until the process finishes closing.",
        ],
      },
    ],
  },
  {
    version: "0.26.1",
    date: "2026-11-03",
    sections: [
      {
        title: "Fixed",
        items: [
          "Server Mods can add an ASA CurseForge project whose link contains an underscore, such as Speed_Costumes, including a link opened on the Files tab.",
        ],
      },
    ],
  },
  {
    version: "0.26.0",
    date: "2026-10-28",
    sections: [
      {
        title: "Highlights",
        items: [
          "Glassy joins Fluent and Plasma Breeze in Settings → Appearance and the setup assistant.",
          "Open Game.ini and choose Engrams to set an engram's cost, level, and points per level, or to add an official or custom engram.",
          "Open Game.ini and choose Loot to change a supply crate by name, see if this map uses it, and roll the drop in the Simulator.",
          "When GameUserSettings.ini differs from the Server form, copy the file values into YARK or keep YARK's values.",
        ],
      },
    ],
  },
  {
    version: "0.25.0",
    date: "2026-10-23",
    sections: [
      {
        title: "Highlights",
        items: [
          "The visual INI editor marks unsaved rows, shows the last saved value, and can revert one row without discarding the rest.",
          "Visual Save writes only the simple settings you changed onto the latest file, so a non-overlapping edit from another tool can stay. Overlapping changes are refused instead of overwritten.",
          "A cancelled install, update, or verify is stored as Cancelled in Logs → Updates, and Downloads can open that log.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Server, INI files, Mods, Backups, Logs, RCON, and Maintenance share one workspace header: a title, one line of help, and that tab's actions.",
          "The setup assistant Windows step includes the same theme family and color scheme choices as Settings → Appearance.",
          "Queued and paused jobs show an accent chip on server cards.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Cluster Transfer Save copies a member's INI first when the template is missing or tribute-only, so a later Apply INI template cannot wipe unrelated GameUserSettings.ini values.",
          "The workspace join command still updates when the public IP lookup finishes after the server has already stopped.",
          "Maintenance Up next stays whole when job sections are expanded.",
        ],
      },
    ],
  },
  {
    version: "0.24.0",
    date: "2026-10-16",
    sections: [
      {
        title: "Highlights",
        items: [
          "Clusters now have a Transfer section for tribute expiration and upload/download slot settings, with a safe preview and per-member apply.",
          "Mark mods as Passive to load their data without spawning content; YARK owns the -passivemods= launch argument and migrates existing selections.",
          "Hosted Resource URL fields offer a searchable picker, and hosted AdminList edits preserve existing list formatting.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Workspace file-job notices now appear once in a predictable location across every tab.",
          "Mods provides bulk enable, disable, and remove-disabled actions, while imported mods are enabled by default.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Cluster transfer edits patch only the tribute settings instead of restoring an entire INI template.",
          "Hosted AdminList publishing keeps comma-separated IDs and CR-only line endings intact.",
        ],
      },
    ],
  },
  {
    version: "0.23.0",
    date: "2026-09-23",
    sections: [
      {
        title: "Highlights",
        items: [
          "Plasma Breeze joins Fluent as a second theme family: pick the family and its light or dark color scheme in Settings → Appearance.",
          "Hosted Resources (experimental) can be typed for the ASA URL settings YARK knows, with a searchable picker on each setting and health badges that show Listening / Serving after a real probe.",
          "When AdminListURL points at a YARK Hosted Resource, add or remove admins from RCON → Admins or the Survivors star; ASA re-fetches on the interval without a restart. Third-party remote lists stay read-only, with stars that only show membership.",
          "Share connection details: a copyable Join: open IP:port in the workspace header, plus IP, ports, and a masked join password. Port forwarding is still yours.",
          "Delete server is available from workspace Quick actions, with the same confirmation as the server card menu.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Removing an admin asks for confirmation first.",
          "Discord #releases posts the curated What's new for the version, not the GitHub PR list.",
          "Action icons share one semantic palette: neutral utilities, blue primary, amber attention, red destructive.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "A Hosted Resource URL wrapped in single quotes is recognised the same way as one wrapped in double quotes.",
        ],
      },
    ],
  },
  {
    version: "0.22.0",
    date: "2026-09-21",
    sections: [
      {
        title: "Highlights",
        items: [
          "Appearance is a real setting: choose the theme (dark or light), the display size and where the server workspace puts its panels. It applies the moment you change it and is remembered.",
          "A light theme for bright rooms, with its own surfaces and contrast, next to the dark shell you already had.",
          "The whole interface follows Fluent 2: one chrome surface, one depth ladder, and one colour language for status.",
          "Hosted Resources (experimental, off by default) serves text, INI or JSON from this PC at a URL, so an ASA setting that takes a URL - an admin whitelist, a dynamic config - can point at it instead of at a public pastebin. Each resource carries operator notes and tags.",
          "Crash recovery (off by default): after an unexpected exit YARK can restart the server, with an attempt budget, backoff and a stability window.",
          "Accessibility: YARK follows Windows High Contrast, and it stops animating when Windows asks for reduced motion.",
        ],
      },
      {
        title: "Changed",
        items: [
          "The shell has its own colour identity now: surfaces move from neutral grey to a tinted navy ramp generated from one hue, the hairline step is lifted so cards still separate from the page, and the shell's brand texture is film grain instead of the hexagonal honeycomb.",
          "The window canvas follows the saved theme, so a light-shell operator no longer gets a dark flash on startup or on resize. The launch splash keeps its brand plate on purpose - it is the light-on-dark lockup.",
          "SteamCMD output and an update's details read like a native console in both themes.",
          "One notice per view while a file job is queued or running, instead of a banner repeating what the tab already explains.",
          "Alerts are legible again: they sit on their own surface with the severity tone in the border and icon, instead of blending into the cards behind them.",
          "Wide windows keep Settings and server forms at a readable line length, the Overview fleet metrics read as one labelled strip instead of separate cards, and Settings and Clusters use a fused list-and-detail pane.",
          "Manual restarts can use Quiet, Standard or Frequent player-notification presets.",
          "Buttons, badges, menus, dialogs, segmented pickers and switches share one grammar: one primary per surface, neutral badges, Fluent control radii and one elevation ladder. The lifecycle Start uses the accent like every other primary action, and two operator fixes rode along - the sidebar's Experimental chip no longer squashes the icon, and Backups fleet alerts render full width.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "The SteamCMD progress bar no longer covers save buttons and cards: the shell reserves a row for it, and each view fills the content box instead of the viewport.",
          "Switches move consistently, including inside long lists, and a write that fails puts the switch back where it belongs.",
          "SteamCMD settings say why an action is locked, instead of leaving a disabled control with no explanation.",
          "Disabled buttons keep the shape they have when enabled.",
          "A Hosted Resources URL used as a loopback admin list is kept as written instead of being rewritten.",
          "A launch option that needs a value is reported once instead of twice, and RCON drops the Recent commands box (Console history already lists the same commands, with their responses).",
          "Clicking anywhere on an Overview server card opens the workspace.",
        ],
      },
    ],
  },
  {
    version: "0.21.0",
    date: "2026-09-16",
    sections: [
      {
        title: "Added",
        items: [
          "Overview shows a one-time Discord invite card in the bottom-right corner.",
          "Optional Discord webhook alerts for server events and SteamCMD jobs, with per-event controls, custom message templates, delivery testing, and cooldown protection.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Operator UX sweep: clearer chrome, Fluent-style nav pills, safer create/save, and a desktop tab strip for workspace tabs.",
          "Secondary workspace panels load when their tabs open, reducing the initial renderer chunk.",
          "Mods restores the compact Server mods / Discover segmented switcher.",
          "Public product site deploys to Cloudflare Pages; Discord invite updated.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Closing the server console window (or End task / Ctrl+C) no longer shows a crash state — recorded as Closed by user.",
          "Restoring an INI backup clears leftover Configuration drafts so Start cannot flush queued edits.",
          "Pending INI queue no longer drops gameplay edits when a profile sync races an in-flight save.",
          "Renderer errors show a Reload screen instead of a blank window.",
        ],
      },
    ],
  },
  {
    version: "0.20.0",
    date: "2026-09-07",
    sections: [
      {
        title: "Added",
        items: [
          "Workspace Ark Server API tab: install community API + Version.dll, Load on Start, and plugin zip enable/disable (experimental).",
          "Settings → About Community links for GitHub and the YARK Discord.",
          "Published GitHub releases can announce to Discord #releases after installer assets upload.",
        ],
      },
      {
        title: "Changed",
        items: [
          "RCON quick commands no longer include DoExit — use Stop for a safe shutdown.",
          "Ark Server API confirmations use the same panel chrome as What's new / Quit YARK.",
        ],
      },
    ],
  },
  {
    version: "0.19.0",
    date: "2026-09-06",
    sections: [
      {
        title: "Added",
        items: [
          "Visual INI editor keeps custom mod sections under Other, nested by INI section, with expand/collapse on the Other header.",
          "Sidebar footer Quit YARK (tooltip + confirm) uses the same safe quit path as the tray menu.",
        ],
      },
      {
        title: "Changed",
        items: [
          "INI visual editor: clearer category headers, Other subgroups, and Collapse/Expand controls.",
          "Unpackaged / npm run dev no longer takes the single-instance lock, so a local build can run beside an installed YARK.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Saving GameUserSettings.ini / Game.ini while a server is running queues a durable draft and flushes after Stop or before the next Start.",
          "YARK self-update no longer shows a raw latest.yml error during a mid-publish race; Check now falls back to GitHub Releases or a short retry message.",
        ],
      },
    ],
  },
  {
    version: "0.18.2",
    date: "2026-09-03",
    sections: [
      {
        title: "Fixed",
        items: [
          "Server Version / Update chrome no longer desyncs after Update, Verify, or a second Steam build — install-dir appmanifest only, local-ahead builds count as current, and the refresh hint stays when files are newer than the displayed ARK label.",
        ],
      },
    ],
  },
  {
    version: "0.18.1",
    date: "2026-09-02",
    sections: [
      {
        title: "Changed",
        items: [
          "Critical-path backups (pre-stop, pre-restart, pre-update) archive world only — INI stays on save / Backup now.",
          "Backup history Date shows English relative time for the last 24 hours and a local timestamp for older rows.",
        ],
      },
    ],
  },
  {
    version: "0.18.0",
    date: "2026-08-31",
    sections: [
      {
        title: "Added",
        items: [
          "Per-server Maintenance tab (off by default): Up next, schedules, and player warning presets while YARK is open.",
          "Scheduled restart with in-game chat countdown, weekdays + local time, Run now / Cancel, and graceful restart with backup.",
          "Optional wild dino wipe right after a successful maintenance restart.",
          "Opt-in auto-update when a newer dedicated build is available — warn players, stop at countdown end, update, then start again (skipped while Downloads is paused).",
        ],
      },
      {
        title: "Changed",
        items: [
          "Keyboard: Ctrl+K Spotlight, Overview cards and menus, workspace tabs, and Settings categories.",
          "Status uses words and a status dot instead of light-pill badges; panels use solid fills and tighter radius.",
          "Logs and Settings sit on the page canvas; What's new is a wider release brief.",
          "Destructive confirms share one red-styled danger modal helper.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Scheduled restart still runs when player warnings are Off; fail-streak pause stops both restart and auto-update.",
          "Fleet Cleanup keep-limit and Keep last N keep world archives per map when rotating maps.",
        ],
      },
      {
        title: "Security",
        items: [
          "Logs, crash excerpts, events, and IPC errors omit GameUserSettings password settings and redact leftover credential assignments.",
        ],
      },
    ],
  },
  {
    version: "0.17.0",
    date: "2026-08-29",
    sections: [
      {
        title: "Added",
        items: [
          "RCON Admins: configure ASA admin whitelist via remote http(s) AdminListURL (Validate, interval, Current ids).",
          "Create and Clone suggest the next free game/query/RCON ports across your YARK fleet.",
          "Search Maps… on Server Information: CurseForge Maps grid, details with screenshots, and one-step map + mod link.",
          "Mods detail drawer: CurseForge screenshot carousel and clamped plain-text description on inspect.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Server Information Map field opens a visual popover (Official thumbs, Map mods, Search Maps… / Custom…).",
          "Official-token remasters keep mapModId and launch with -MapModID= when the pack is enabled.",
          "Workspace Backups: shared Destination, Backup now in the history toolbar, and clearer embedded chrome.",
          "Logs Backup history renamed (distinct from the Backups tab); shorter intros and operator toasts.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Remaster World save folder persists when mapModId is set; clearing AdminListURL no longer reseeds Current ids from the names sidecar.",
          "Clone port suggestions skip occupied fleet ports (fallback +10 wraps near the port ceiling); RCON tab scrolls on narrow widths; SteamCMD Install refreshes the path field.",
          "Search Maps… gates missing Maps category and avoids a flash while categories load; Mods description entities and overflow Show more.",
        ],
      },
    ],
  },
  {
    version: "0.16.0",
    date: "2026-08-26",
    sections: [
      {
        title: "Added",
        items: [
          "Overview fleet metric strip: Running, Stopped, Needs attention, and Updates available with click-to-filter tiles.",
          "Survivor counts on Overview cards and the header Survivors total; workspace Status shows Survivors and Uptime.",
          "Dedicated-process RAM and CPU on Overview cards and header sums; workspace Status shows per-server samples while those surfaces are visible.",
          "Settings → About links to THIRD_PARTY_NOTICES for Arkobat templates, ark.wiki.gg catalog sources, and map thumbnails.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Overview server search stays for the session when you leave and return; SearchFields gain an in-field clear control.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Survivors no longer flash a false 0 after stop→start; Running strip includes starting/stopping; RAM/CPU clears when sampling turns off.",
          "Version-refresh hint no longer appears when the dedicated ARK Version is already ahead of Wildcard officials.",
          "Enable on the server card works again when files are not installed; overlapping overview polls no longer drop Check server updates results.",
        ],
      },
    ],
  },
  {
    version: "0.15.0",
    date: "2026-08-22",
    sections: [
      {
        title: "Added",
        items: [
          "Desktop alerts: optional Windows toasts for server crashes, SteamCMD install/update/verify results, and YARK updates (even from the tray).",
          "Discover mods browses CurseForge with category filter, pagination, and table-column catalog sort.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Content panels use a flat AppSurfaceCard shell; dense icon-only actions stay quiet subtle while labeled destructive buttons stay filled.",
          "Disabled mods rows are dimmed; Stop and other labeled destructive actions use filled red, Restart uses fossil amber.",
          "Operator copy prefers en dashes and …, with clearer Close/Finish labels instead of vague Done.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "ScrollArea and Select dropdowns no longer show a double scrollbar.",
          "Start and Restart show immediate Starting… / Restarting… feedback while pre-spawn work runs.",
        ],
      },
    ],
  },
  {
    version: "0.14.1",
    date: "2026-08-19",
    sections: [
      {
        title: "Changed",
        items: [
          "Workspace search and INI segmented switches share Overview chrome.",
          "Operator toasts appear bottom-right so they do not cover Overview and workspace toolbars.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Compact Overview server cards stay denser when the window narrows.",
          "ASA launch catalog uses one list scrollbar, explains browse filters, and points operators to where YARK already manages a command.",
          "Completed actions use toasts instead of lingering success banners; leftover-folder and failure Alerts stay.",
        ],
      },
    ],
  },
  {
    version: "0.14.0",
    date: "2026-08-19",
    sections: [
      {
        title: "Added",
        items: [
          "Launch tab search filters curated ASA flags by token, description, or group.",
          "Overview Update All previews eligible stopped servers and queues safe SteamCMD updates into Downloads after confirm.",
          "Overview and workspace server list share Order added vs A–Z sort and All servers / By cluster layout toggles.",
          "Downloads queue page with stacked rows, Pause/Resume, console pane, and a minified footer teaser on other pages.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Overview, Settings, Clusters, Backups, Logs, and Downloads use quieter chrome: fewer subtitles, sentence-case badges, and tighter server cards.",
          "Overview cards show read-only queue progress; click the status line to open Downloads for pause, resume, and cancel.",
          "Downloads queue keeps console output while paused, clears on resume, and hides internal backup phases from row copy.",
          "Update All confirm uses Accept, drops the green Queue badge, and keeps the header enable state live while the modal is open.",
        ],
      },
      {
        title: "Security",
        items: [
          "Packaged builds no longer honor a YARK_DEVTOOLS env override; DevTools stay off until an unpackaged dev/preview run.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Downloads queue ordering, cancel/retry/resume, SteamCMD-missing blocked jobs, and recovered restart-interrupted jobs behave consistently across restarts.",
          "Overview Update All enqueues without waiting for SteamCMD and closes the confirm modal as soon as queueing finishes.",
          "Show server console on start applies to Auto-start with YARK and waits until the main window is shown.",
        ],
      },
    ],
  },
  {
    version: "0.13.1",
    date: "2026-08-17",
    sections: [
      {
        title: "Changed",
        items: [
          "Sidebar YARK update icon and version text use fossil amber so the available-update cue matches other warn accents.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Home screenshot slideshow serves native 1440px WebP at higher quality so the product preview stays sharp on large and high-DPI displays.",
        ],
      },
    ],
  },
  {
    version: "0.13.0",
    date: "2026-08-17",
    sections: [
      {
        title: "Added",
        items: [
          "Profile-owned Max players (default 70, 0–255) launches as -WinLiveMaxPlayers; empty or 0 omits the flag (ASA then defaults to 70).",
          "Clone server copies Game.ini and GameUserSettings.ini from the source and can optionally copy the install folder.",
          "Skippable first-run setup (SteamCMD, Windows shell, optional cluster, then create or import); Settings can reopen the setup assistant.",
          "Mods detail drawer can enable/disable and Remove configured IDs, and Add to this server from Discover inspect.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Workspace Mods uses the same panel shell as Server Settings and Launch; Discover uses the shared search field.",
          "Configuration wizard: profile cards, Pace/World/QoL/Breeding polish, Match cluster defaults, and Use default configuration on first-run create.",
          "Settings uses a category sidebar (General, Servers, SteamCMD, Logs, About).",
          "getyark.com serves responsive WebP screenshots and loads faster on phones.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Upgrade keeps a leftover Launch/extra -WinLiveMaxPlayers cap on Max players instead of silently starting at 70.",
          "Clone port +10 wraps within 1024–65535; clone INI seed and folder copy fail closed on Windows directory junctions.",
          "First-run cluster Yes shows the directory error when no default base folder is set; the suggested folder follows a later base-folder change.",
          "The INI editor hides MaxPlayers because ASA ignores that INI key; Max players on the Server tab is the live cap.",
        ],
      },
      {
        title: "Security",
        items: [
          "Recursive install/backup/move/cache copies no longer follow Windows directory junctions; write paths fail closed on parent or destination links.",
        ],
      },
    ],
  },
  {
    version: "0.12.0",
    date: "2026-08-13",
    sections: [
      {
        title: "Added",
        items: [
          "Animated startup splash (brand SVG, 1.5s min until the main window is ready); honors reduced motion; skipped in E2E.",
          "In-app What's new from the curated notes shared with the public site (Settings, sidebar version, one-shot after upgrade).",
          "Create/clone install folders must be empty (or missing) and must not sit inside or wrap another YARK or ASA server.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Create/edit server form: Browse chips for paths, identity + reachability columns, reserved port-conflict slot, fixed Save footer; New server Map is official maps only.",
          "Compact UI density and shared EmptyState on workspace, Settings auto-start, and Logs fleet empties.",
          "Runtime keeps the ShooterGame.log tail with native console on; the buffer survives a crash until the next Start; unexpected exits record server_crashed with a log excerpt.",
          "Log retention day fields accept a minimum of 1 day (was 7).",
          "YARK updates Download and Restart and install use fossil amber instead of teal.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Move installation dest preview matches create (empty folder, not another YARK or ASA tree); same-drive rename restores the source if cancel or commit fails.",
          "Workspace Server/INI and create/edit server forms confirm before navigation discards unsaved edits.",
          "Create/Move install-path checks walk ASA ancestors on disk and stay async so a slow UNC folder cannot freeze YARK.",
        ],
      },
    ],
  },
  {
    version: "0.11.0",
    date: "2026-08-12",
    sections: [
      {
        title: "Added",
        items: [
          "Remove a server from YARK only (keep the ASA folder) or wipe everything; empty never-installed folders always wipe after a live emptiness check.",
          "Import incomplete ASA folders with an explicit Import anyway opt-in, then finish with Install/Verify; empty folders stay blocked.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Player backups are join/leave only (flat PlayerProfiles/); restore into the current map; critical-path snapshots stay world + INI.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Backups kind tab no longer resets to World save when resizing the window.",
          "Force update stays disabled while the server is active; queued jobs recheck and stay Retry-able after Stop.",
          "Add servers to cluster: nothing selected by default, enabled unclustered only, Error-state idle allowed, Seed INI opt-in.",
        ],
      },
    ],
  },
  {
    version: "0.10.0",
    date: "2026-08-12",
    sections: [
      {
        title: "Added",
        items: [
          "Import an existing ASA dedicated folder as a YARK profile (mods discovered disabled; no SteamCMD until you choose).",
          "Profile database snapshots before migrations and on healthy reopen; boot recovery can restore a snapshot.",
          "Windows CI Electron E2E gates for smoke, CRUD, install-health, and host-port-probe.",
        ],
      },
      {
        title: "Changed",
        items: [
          "World backups are scoped to the active map folder (smaller ZIPs, safer restore); custom maps can set a World save folder override.",
          "World schedule waits after process start, respects the interval after failures, and pauses for the session after repeated failures; Clear failed cleans history noise.",
          "Public site trust copy focuses on official downloads and SHA-256 checks (Authenticode remains deferred).",
        ],
      },
      {
        title: "Security",
        items: [
          "Packaged builds enable Electron fuses and ASAR integrity validation; grantFileProtocolExtraPrivileges stays on while loadFile serves the UI.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Packaged builds keep grantFileProtocolExtraPrivileges enabled so the renderer loads (blank window / ERR_FILE_NOT_FOUND when the fuse was off).",
          "World restore after a wipe recreates the live map folder from the backup (mod maps like Svartalfheim/), not a mistaken MapToken directory; empty live maps skip the pre-restore safeguard.",
          "Import install map detection finds nested SavedArks folders even when the folder name is not a MapToken.",
          "Safe Update backup progress/cancel and large world snapshot packaging; YARK update Ready state survives re-checks.",
          "Native Electron menu bar hidden; Windows publisher/author shows gabomarin26.",
        ],
      },
    ],
  },
  {
    version: "0.9.1",
    date: "2026-08-10",
    sections: [
      {
        title: "Changed",
        items: [
          "Sidebar shows an update icon next to the YARK version when an app update is available, and centers the SteamCMD status label.",
          "Public site serves at https://getyark.com with SEO and operator-facing roadmap updates after v0.9.0.",
        ],
      },
      {
        title: "Fixed",
        items: ["Release CI no longer flakes on execFileBounded maxBuffer coverage on Windows runners."],
      },
      {
        title: "Added",
        items: ["Engineering runbook for workspace Mods in docs/mods.md."],
      },
    ],
  },
  {
    version: "0.9.0",
    date: "2026-08-10",
    sections: [
      {
        title: "Added",
        items: [
          "Corrupt or unopenable profile database shows a boot recovery dialog (open folder / quit / start empty).",
          "Local/dev builds can set the CurseForge proxy URL via gitignored .env / .env.local.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Public docs cover profile-database boot recovery; marketing roadmap refreshed for work after v0.9.0.",
          "Launch and Mods saves use narrow patch IPC with server-side merge so concurrent edits no longer last-write-wins.",
          "Overview server cards skip re-render on unrelated status polls; focused cards open the row menu with Shift+F10.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Main-process fleet/SteamCMD/stop hot paths use bounded async I/O instead of blocking sync calls.",
          "Overview/Logs/Backups quiet polls no longer wipe UI from host refresh identity churn.",
          "Website build keeps a single GitHub Pages 404.html without a duplicate /404 route warning.",
          "Settings YARK updates and Log retention clear busy state when IPC fails.",
        ],
      },
      {
        title: "Security",
        items: [
          "Every renderer→main IPC invoke validates arguments with Zod.",
          "GitHub Actions are SHA-pinned; CurseForge proxy URL is baked from a protected Actions variable (no source fallback).",
          "CurseForge proxy adds rate limits, body/time bounds, caching, and an abuse runbook.",
          "Open release notes and target=_blank opens use the shared host allowlist; move-install cleanup is path-gated.",
        ],
      },
    ],
  },
  {
    version: "0.8.1",
    date: "2026-08-09",
    sections: [
      {
        title: "Added",
        items: [
          "Quiet YARK updates check (and Settings Check now) shows an operator toast when a new desktop build is available or ready to install.",
        ],
      },
      {
        title: "Fixed",
        items: ["Public docs body links under GitHub Pages keep the /yark base path."],
      },
    ],
  },
  {
    version: "0.8.0",
    date: "2026-08-09",
    sections: [
      {
        title: "Added",
        items: [
          "Workspace Launch tab with curated ASA flags, Extra arguments, command preview, and a browsable launch-options catalog.",
          "Quick jump (Ctrl+K) to pages and servers, with a small Recent list.",
          "Custom / CurseForge Maps launch tokens with map-mod linking, Start/Launch alerts, and CurseForge logos as map art.",
          "Shared YarkDataTable for backup history and Mods load order, plus right-click context menus on cards and table rows.",
          "Sidebar and workspace icon-rail chrome with remembered Full ↔ rail modes.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Mods and Extra arguments live on the Mods / Launch workspace tabs (not the create/edit Server form); new mods start disabled.",
          "Servers health feedback, AppMetricCard fleet strip, Accordion/Timeline logs, and shared console ScrollArea surfaces.",
          "Operator docs and screenshots cover Launch, Quick jump, and custom Maps flows; gallery capture uses an isolated demo fleet.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Stale fleet refresh and Launch/Mods persist races no longer clobber newer UI after overlapping polls or server switches.",
          "External links open only allowlisted hosts; CurseForge proxy follows HTTPS on-host redirects only.",
          "Fleet poll identity and quiet player-list updates stop resetting Mods/Backups mid-edit chrome.",
        ],
      },
      {
        title: "Removed",
        items: ["Redundant Back to servers control from the workspace header (use the sidebar Servers nav)."],
      },
    ],
  },
  {
    version: "0.7.0",
    date: "2026-08-07",
    sections: [
      {
        title: "Added",
        items: [
          "Create server can join an existing fleet cluster (or none), with live port-conflict checks against other profiles.",
          "Copy configuration between server profiles: selective INI, mods, launch args, backup policy, and opt-in passwords to stopped targets.",
          "Create cluster and add/remove membership from the Clusters workspace (stopped servers only).",
          "Cluster INI templates with Promote, Restore, and opt-in Seed when adding servers; Game.ini and/or GameUserSettings.ini selectable.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Enable server no longer requires installation files to be ready; Start, Restart, and auto-start still do.",
          "Server and cluster INI editors share GameUserSettings / Game.ini switching and denser Clusters chrome.",
          "INI setting metadata is built from defaults only; catalog wiki scrape tooling is removed.",
          "Public operator docs cover Copy configuration and workspace RCON; Getting started and Clusters match create/join flows.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "INI editors ignore stale loads when switching server or cluster mid-fetch; dirty leave-guards stay accurate.",
          "Cluster and Copy configuration wizards remount cleanly when reopened.",
          "Copy configuration category toggles, GameUserSettings rates with mods/launch args, and Replace blocked-key handling.",
          "YARK in-app updates no longer 404 on space-rewritten installer asset names.",
        ],
      },
    ],
  },
  {
    version: "0.6.0",
    date: "2026-08-05",
    sections: [
      {
        title: "Added",
        items: [
          "In-app YARK updates from GitHub Releases (Settings + accented sidebar version), with safe busy-state blocking and an assisted Windows installer.",
          "Log retention for YARK-owned events and SteamCMD update logs, with Settings controls and manual cleanup preview.",
          "Portable backup export/import and per-archive delete, with compact local date stamps on managed filenames.",
          "Move installation for same-drive rename or cross-drive copy with progress, then profile path commit.",
          "Opt-in Auto-start with YARK per server profile after leave-running reattach.",
          "Map artwork thumbs for known ASA maps on the server list and workspace header.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Sidebar Backups no longer resets unsaved schedule edits on App polling, and idle stopped servers no longer false-alarm on missing world backups.",
          "Backup create/restore require Ready installs; export works to Windows drive roots with a real .zip extension.",
          "Move installation recovers orphaned cross-drive staging and improves cancel/progress guidance.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Sidebar Backups health badges and fleet alerts use clearer tooltips and a compact Alerts panel.",
          "Filesystem paths use shared read-only chips with Browse/Clear across Settings, servers, clusters, and backups.",
        ],
      },
    ],
  },
  {
    version: "0.5.2",
    date: "2026-08-02",
    sections: [
      {
        title: "Changed",
        items: [
          "Reworked the repository README with product guidance, release badges, screenshots, architecture, and contribution information.",
          "Updated the public roadmap after 0.5.1 and aligned the Settings guide with the current Stop/Cancel quit behavior.",
          "Expanded release documentation so download-verification guidance stays synchronized with published artifacts.",
        ],
      },
      {
        title: "Security",
        items: [
          "Added SHA-256 verification instructions for prerelease installer downloads.",
          "Documented the current SQLite, ASA INI, and backup credential-storage boundary.",
        ],
      },
    ],
  },
  {
    version: "0.5.1",
    date: "2026-08-02",
    sections: [
      {
        title: "Added",
        items: [
          "Enable, disable, and clone server profiles.",
          "Installation health checks for missing, partial, invalid, and ready server folders.",
          "TCP/UDP host-port probes before start, with retry and session-port override actions.",
        ],
      },
      {
        title: "Changed",
        items: [
          "ARK Version is displayed separately from the Steam build used for update decisions.",
          "Quitting with active servers always confirms Stop or Cancel.",
        ],
      },
      {
        title: "Security",
        items: [
          "Updated Electron and the Windows packaging toolchain to remove known dependency vulnerabilities.",
          "Enabled renderer sandboxing, blocked untrusted navigation/window creation, and bounded CurseForge proxy requests.",
        ],
      },
    ],
  },
  {
    version: "0.5.0",
    date: "2026-08-01",
    sections: [
      {
        title: "Added",
        items: [
          "Windows system tray with Close window to tray and Start with Windows settings.",
          "Quit policy when servers are active (Ask / Stop), with safe stop progress.",
          "Critical-job crash recovery and idempotent resume for install/update/verify, pre-update backup, and restore.",
          "Original Windows application icon for window, tray, and installer.",
          "Public project site rebuilt with Astro + Starlight (docs, FAQ, changelog, download).",
        ],
      },
      {
        title: "Changed",
        items: ["Official version and local install probes run less often to avoid UI freezes."],
      },
      {
        title: "Fixed",
        items: [
          "Quit cancel no longer leaves a dead tray-only process when Close window to tray is off.",
          "Quit Stop waits for starting servers and runs save + pre-stop backup with progress.",
          "Pre-update backup recovery requires verified evidence before treating a backup as complete.",
        ],
      },
    ],
  },
  {
    version: "0.4.0",
    date: "2026-07-30",
    sections: [
      {
        title: "Added",
        items: [
          "Restart is one backend operation: stop → fail-hard pre_restart backup → start, under a single instance lock.",
          "Safe-update real-host validation helper and unit coverage for the stop → pre_update → SteamCMD → conditional restart/rollback path.",
        ],
      },
      {
        title: "Changed",
        items: [
          "UI stack upgraded to React 19.2 and Mantine 9.",
          "Operator-facing lock, status, update-check, backups, mods, cluster, and logs copy simplified for clearer actions.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Safe-update docs and UpdateService contract aligned with the implemented auto-stop / single pre_update / conditional-restart behavior.",
        ],
      },
    ],
  },
  {
    version: "0.3.2",
    date: "2026-07-29",
    sections: [
      {
        title: "Added",
        items: [
          "Runtime logs in piped mode follow ShooterGame/Saved/Logs into the in-memory buffer with live refresh.",
          "Runtime Source filter: All / System / Server log / Process.",
          "Shared log datetime formatting across Events, Updates, Backups, and Runtime.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Server card actions are icon-only (Play/Pause, Restart, Update).",
          "Server list drops the Files column; Version uses color + weight for update state.",
        ],
      },
    ],
  },
  {
    version: "0.3.0",
    date: "2026-07-28",
    sections: [
      {
        title: "Highlights",
        items: [
          "CurseForge Mods tab with Project IDs, enable/disable, and Worker-backed metadata.",
          "Safer update and restart paths with pre-operation backups.",
        ],
      },
    ],
  },
];

function normalizeVersion(version: string): string {
  return version.trim().replace(/^v/i, "");
}

/** Find a curated entry for an installed/app version string (optional `v` prefix). */
export function getChangelogForVersion(
  version: string,
  entries: readonly ChangelogEntry[] = changelog,
): ChangelogEntry | null {
  const needle = normalizeVersion(version);
  if (needle.length === 0) {
    return null;
  }
  return entries.find((entry) => normalizeVersion(entry.version) === needle) ?? null;
}

/** Newest-first slice for the in-app Recent tab (source array is already newest-first). */
export function getRecentChangelog(
  limit: number = DEFAULT_RECENT_CHANGELOG_LIMIT,
  entries: readonly ChangelogEntry[] = changelog,
): ChangelogEntry[] {
  const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  return entries.slice(0, safeLimit);
}

/** True when auto What's new should open (version changed and curated notes exist). */
export function shouldShowWhatsNewForVersion(
  appVersion: string,
  lastSeenVersion: string | null | undefined,
  entries: readonly ChangelogEntry[] = changelog,
): boolean {
  const current = normalizeVersion(appVersion);
  if (current.length === 0) {
    return false;
  }
  if (getChangelogForVersion(current, entries) === null) {
    return false;
  }
  const seen = lastSeenVersion === null || lastSeenVersion === undefined ? "" : normalizeVersion(lastSeenVersion);
  return seen !== current;
}
