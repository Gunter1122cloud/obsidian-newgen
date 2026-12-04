import { withBase } from "./site";

export type Screenshot = {
  src: string;
  alt: string;
  caption: string;
};

/** Basename without extension (`overview.png` → `overview`) for `/media/{slug}-*.webp`. */
export function screenshotSlug(shot: Screenshot): string {
  const file = shot.src.split("/").pop() ?? "";
  return file.replace(/\.png$/i, "");
}

export const screenshots: Screenshot[] = [
  {
    src: withBase("/screenshots/overview.png"),
    alt: "NewGen Windows overview listing ARK Survival Ascended server profiles with map artwork, status, fleet metric strip, survivors, RAM/CPU, sort controls, and Update All",
    caption:
      "Servers overview — fleet metric strip, survivors and process RAM/CPU, sort/view controls, Update All, and queue status that opens Downloads.",
  },
  {
    src: withBase("/screenshots/downloads.png"),
    alt: "NewGen Downloads queue with an active SteamCMD verify job, queued servers, and the live console panel on Windows",
    caption:
      "Downloads — SteamCMD install, update, and verify jobs in one queue, with Pause/Resume and a live console.",
  },
  {
    src: withBase("/screenshots/setup-assistant.png"),
    alt: "NewGen first-run setup assistant showing SteamCMD and the default server-folder controls",
    caption:
      "Setup assistant — configure shared paths and Windows behavior, then create or import the first server.",
  },
  {
    src: withBase("/screenshots/workspace-server.png"),
    alt: "NewGen ASA dedicated server configuration with identity, ports, access, cluster, and Auto-start controls",
    caption:
      "Server configuration — identity, ports, access, cluster membership, and Auto-start in one panel.",
  },
  {
    src: withBase("/screenshots/workspace-map-search.png"),
    alt: "NewGen Map search modal opened from ASA dedicated server configuration, with searchable official and map-mod choices",
    caption:
      "Map search — open the picker from server configuration to search official maps and map mods before assigning one.",
  },
  {
    src: withBase("/screenshots/workspace-launch.png"),
    alt: "NewGen Launch tab filtering curated ASA command-line flags with search while showing Extra arguments and the command preview",
    caption:
      "Launch tab — search curated ASA flags by token, description, or group; Extra arguments and the command preview stay visible.",
  },
  {
    src: withBase("/screenshots/workspace-mods.png"),
    alt: "NewGen Mods tab with Discover CurseForge browse, load-order table, enable toggles, and detail screenshots",
    caption:
      "Mods — Discover browse with categories and pagination, dense load-order table, and detail screenshots/description on inspect.",
  },
  {
    src: withBase("/screenshots/workspace-ini.png"),
    alt: "Visual INI editor in NewGen showing GameUserSettings.ini options with toggles, values, and descriptions",
    caption:
      "Visual INI editor — edit GameUserSettings.ini with searchable, described controls.",
  },
  {
    src: withBase("/screenshots/workspace-backups.png"),
    alt: "Per-server Backups tab in NewGen with shared destination, Backup now, schedule, Import, and history for an ASA world",
    caption:
      "Server Backups — shared destination, Backup now in the history toolbar, world schedule, and restore for world / players / INI.",
  },
  {
    src: withBase("/screenshots/workspace-maintenance.png"),
    alt: "NewGen Maintenance tab with Up next, restart schedule, wild dino wipe, and auto-update controls for an ASA dedicated server",
    caption:
      "Maintenance — schedule restarts, optional wild dino wipe, and opt-in auto-update with in-game chat warnings while NewGen is open.",
  },
  {
    src: withBase("/screenshots/workspace-asa-api.png"),
    alt: "NewGen Ark Server API tab for installing community API, Load on Start, and plugin zip management on an ASA dedicated server",
    caption:
      "Ark Server API — optional community API install, Load on Start, and plugin enable/disable (experimental; not Wildcard).",
  },
  {
    src: withBase("/screenshots/configuration-wizard.png"),
    alt: "NewGen configuration assistant with experience-profile cards and a six-step wizard",
    caption:
      "Configuration assistant — experience cards and a guided six-step wizard; nothing is written until the final review.",
  },
  {
    src: withBase("/screenshots/hosted-resources.png"),
    alt: "NewGen Hosted Resources page showing local URL resources, status, and diagnostics for text, INI, and JSON",
    caption:
      "Hosted Resources — serve text, INI, or JSON from this PC at a local URL instead of maintaining a separate Gist.",
  },
  {
    src: withBase("/screenshots/backups.png"),
    alt: "NewGen backups dashboard with fleet health badges, disk usage, volumes, and per-server destinations on Windows",
    caption:
      "Backups — fleet health badges, disk usage, destinations, and alerts across servers.",
  },
  {
    src: withBase("/screenshots/clusters.png"),
    alt: "NewGen Clusters page for ARK Ascended transfers with create/membership, INI templates, and Cluster ID compliance",
    caption:
      "Clusters — create and membership, INI templates, and Cluster ID / shared directory compliance.",
  },
  {
    src: withBase("/screenshots/logs.png"),
    alt: "NewGen Logs page listing recent ASA server problems and activity with severity filters",
    caption:
      "Logs — problems and activity across servers, with drill-down into each server’s Logs tab.",
  },
  {
    src: withBase("/screenshots/settings.png"),
    alt: "NewGen Settings on Windows with category navigation and the setup assistant entry point",
    caption:
      "Settings — app-wide preferences by category, including Desktop alerts and the setup assistant.",
  },
];
