import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import sitemap from "@astrojs/sitemap";
import { remarkBaseLinks } from "./src/plugins/remark-base-links.mjs";
import { optimizeMarketingImages } from "./src/integrations/optimize-marketing-images.mjs";

const siteBase = "/";

/** Independent static website build; no external deployment is configured. */
export default defineConfig({
  site: "https://gunter1122cloud.github.io/obsidian-newgen",
  base: siteBase,
  trailingSlash: "always",
  vite: {
    // Shared curated changelog lives in the Electron app package (`src/shared`).
    server: {
      fs: {
        allow: [".."],
      },
    },
  },
  server: {
    port: 4321,
  },
  markdown: {
    // Content body links like `/docs/logs/` do not get `base` automatically
    // (Starlight sidebar/prev-next do). Keep authoring root-relative paths.
    remarkPlugins: [remarkBaseLinks(siteBase)],
  },
  integrations: [
    optimizeMarketingImages(),
    starlight({
      title: "NewGen Docs",
      description:
        "Operator docs for NewGen — Windows manager for local ARK: Survival Ascended dedicated servers (SteamCMD, backups, mods, INI).",
      // Keep Starlight from injecting its own `/404` — the canonical page is
      // `src/pages/404.astro` → `dist/404.html` for Cloudflare Pages (#149).
      disable404Route: true,
      favicon: "/favicon.ico",
      logo: {
        src: "./public/favicon-32x32.png",
        alt: "NewGen",
        replacesTitle: false,
      },
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/Gunter1122cloud/obsidian-newgen",
        },
        {
          icon: "discord",
          label: "Discord",
          href: "https://discord.gg/zrrNaCc9Y",
        },
      ],
      editLink: {
        baseUrl: "https://github.com/Gunter1122cloud/obsidian-newgen/edit/main/website/",
      },
      customCss: ["./src/styles/starlight.css"],
      components: {
        Head: "./src/components/starlight/Head.astro",
        ThemeProvider: "./src/components/starlight/ForceDarkTheme.astro",
        ThemeSelect: "./src/components/starlight/EmptyThemeSelect.astro",
        SiteTitle: "./src/components/starlight/SiteTitle.astro",
        SocialIcons: "./src/components/starlight/SocialIcons.astro",
      },
      head: [
        {
          tag: "link",
          attrs: {
            rel: "icon",
            type: "image/png",
            sizes: "32x32",
            href: "/favicon-32x32.png",
          },
        },
        {
          tag: "link",
          attrs: {
            rel: "icon",
            type: "image/png",
            sizes: "48x48",
            href: "/favicon-48x48.png",
          },
        },
        {
          tag: "link",
          attrs: {
            rel: "icon",
            type: "image/png",
            sizes: "192x192",
            href: "/favicon-192x192.png",
          },
        },
        {
          tag: "meta",
          attrs: {
            name: "keywords",
            content:
              "NewGen docs, ARK Survival Ascended server manager, ASA SteamCMD, ARK dedicated server backup, ASA mods, ARK Ascended INI",
          },
        },
        {
          tag: "meta",
          attrs: { property: "og:site_name", content: "Obsidian NewGen" },
        },
        {
          tag: "meta",
          attrs: {
            property: "og:image",
            content: "https://gunter1122cloud.github.io/obsidian-newgen/screenshots/overview.png",
          },
        },
        {
          tag: "meta",
          attrs: { name: "twitter:card", content: "summary_large_image" },
        },
      ],
      sidebar: [
        {
          label: "Site",
          items: [{ label: "← Product site", link: "/" }],
        },
        {
          label: "Start here",
          items: [
            { label: "Docs overview", link: "/docs/" },
            { label: "Getting started", link: "/docs/getting-started/" },
            { label: "Profiles & ports", link: "/docs/profiles-and-ports/" },
          ],
        },
        {
          label: "Day-to-day operations",
          items: [
            { label: "Start, stop, restart", link: "/docs/lifecycle/" },
            { label: "Maintenance", link: "/docs/maintenance/" },
            { label: "Ark Server API", link: "/docs/ark-server-api/" },
            { label: "RCON console", link: "/docs/rcon/" },
            { label: "Hosted Resources", link: "/docs/hosted-resources/" },
            { label: "Updates & SteamCMD", link: "/docs/updates-and-steamcmd/" },
            { label: "Backups", link: "/docs/backups/" },
            { label: "Logs & diagnostics", link: "/docs/logs/" },
          ],
        },
        {
          label: "Configuration",
          items: [
            { label: "INI & wizard", link: "/docs/ini-and-wizard/" },
            { label: "Copy configuration", link: "/docs/copy-configuration/" },
            { label: "Mods", link: "/docs/mods/" },
            { label: "Clusters", link: "/docs/clusters/" },
            { label: "Settings", link: "/docs/settings/" },
          ],
        },
        {
          label: "Reference",
          items: [
            { label: "Troubleshooting", link: "/docs/troubleshooting/" },
            { label: "Security & privacy", link: "/docs/security-privacy/" },
          ],
        },
      ],
    }),
    sitemap({
      serialize(item) {
        return {
          ...item,
          lastmod: new Date(),
        };
      },
    }),
  ],
});
