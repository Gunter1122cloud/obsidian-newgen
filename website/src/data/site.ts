import rootPackage from "../../../package.json";

const version = rootPackage.version;

/**
 * Must match `build.artifactName` in the root package.json. The name is
 * space-free so GitHub keeps it verbatim and electron-updater's `latest.yml`
 * URL resolves.
 */
function windowsSetupDownloadUrl(ver: string): string {
  const asset = `Obsidian-NewGen-Setup-${ver}.exe`;
  return `https://github.com/Gunter1122cloud/obsidian-newgen/releases/download/v${ver}/${asset}`;
}

/**
 * Public site origin for canonical / Open Graph / JSON-LD.
 * Reserved GitHub Pages project URL; the current workflow only builds artifacts.
 */
export const siteOrigin = "https://gunter1122cloud.github.io/obsidian-newgen";

/** Site content config — version + download URL come from the root package.json. */
export const site = {
  name: "Obsidian NewGen",
  /** Primary SEO title fragment for the marketing home */
  seoTitle:
    "NewGen — ARK Survival Ascended dedicated server manager for Windows",
  tagline:
    "Built for people who host local ARK: Survival Ascended dedicated servers on Windows.",
  description:
    "NewGen is a free Windows desktop app to manage local ARK: Survival Ascended dedicated servers — profiles, SteamCMD updates, CurseForge mod IDs, backups, logs, clusters, and INI configuration in one place. Public prerelease.",
  keywords: [
    "ARK Survival Ascended server manager",
    "ASA dedicated server manager",
    "ARK Ascended server admin",
    "ARK dedicated server Windows",
    "SteamCMD ASA",
    "ARK server backup",
    "CurseForge ASA mods",
    "Obsidian NewGen",
  ],
  version,
  statusLabel: `Public prerelease · v${version} · not production-ready`,
  repoUrl: "https://github.com/Gunter1122cloud/obsidian-newgen",
  releasesUrl: "https://github.com/Gunter1122cloud/obsidian-newgen/releases",
  discordUrl: "https://discord.gg/zrrNaCc9Y",
  downloadUrl: windowsSetupDownloadUrl(version),
  downloadLabel: "Download for Windows",
  ogImagePath: "/screenshots/overview.png",
} as const;

export function absoluteUrl(path = "/"): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${siteOrigin}${normalized}`;
}

/** Prefix an in-app path with Astro `base` (custom domain root: `/`). */
export function withBase(path = "/"): string {
  const base = import.meta.env.BASE_URL;
  if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("mailto:")) {
    return path;
  }
  if (path === "/") {
    return base;
  }
  return `${base}${path.replace(/^\//, "")}`;
}

export const nav = [
  { href: "/", label: "Home" },
  { href: "/screenshots/", label: "Screenshots" },
  { href: "/docs/", label: "Docs" },
  { href: "/changelog/", label: "Changelog" },
  { href: "/faq/", label: "FAQ" },
] as const;
