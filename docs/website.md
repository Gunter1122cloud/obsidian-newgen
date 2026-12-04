# NewGen website and operator documentation

The static site is under `website/` (Astro and Starlight). GitHub Actions builds it, checks the canonical 404, and uploads the result as an artifact. No external deployment or original-project statistics endpoint is configured.

## Local development

Run `npm ci` and `npm run dev` in `website/`. Build with `npm run build`. The current reserved canonical project URL is https://gunter1122cloud.github.io/obsidian-newgen; this is not a claim that the site is published there.

The installer URL and version are derived from the root package and the [NewGen releases](https://github.com/Gunter1122cloud/obsidian-newgen/releases). The site uses the independent project branding. Refresh screenshots using `npm run website:screenshots` in an isolated Electron test profile; never capture production credentials or logs.

See [visual testing](visual-testing.md), [versioning](versioning.md), and [security policy](../SECURITY.md).
