# Obsidian Command NewGen

Independent Windows desktop manager for local ARK: Survival Ascended dedicated servers.

[![CI](https://github.com/Gunter1122cloud/obsidian-newgen/actions/workflows/ci.yml/badge.svg)](https://github.com/Gunter1122cloud/obsidian-newgen/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Gunter1122cloud/obsidian-newgen?include_prereleases)](https://github.com/Gunter1122cloud/obsidian-newgen/releases)

![Obsidian Command NewGen](src/renderer/src/assets/brand/obsidian-logo.svg)

## Install and update

Download the Windows Setup or Portable build from [NewGen Releases](https://github.com/Gunter1122cloud/obsidian-newgen/releases). Verify the installer using the accompanying SHA256SUMS. Existing installations use the same GitHub update feed.

Configure your personal CurseForge API key in Settings or Mod Center. The key stays encrypted for the current Windows user; an authorized independent proxy is optional. No external project account is required.

## Features

- Multi-map ASA profiles, SteamCMD, start/stop/restart, monitoring and recovery.
- RCON, scheduled maintenance, backups and restoration, cluster management, INI editing, mods and Discord control.
- Windows-local SQLite data and personal settings, retained during compatible updates.

## Documentation and development

See [operator guides](docs/), [security policy](SECURITY.md), [changelog](CHANGELOG.md) and [versioning](docs/versioning.md). Report bugs to [this repository's issues](https://github.com/Gunter1122cloud/obsidian-newgen/issues), with sanitized diagnostics only.

Use Node.js 22 on Windows: `npm ci`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run knip`, `npm test`, and `npm run build`. GitHub Actions verifies Windows builds and publishes release assets. Website builds are GitHub artifacts only; no external deployment is configured.

## License and provenance

This is a modified independent distribution based on YARK 0.28.0 by Gabriel (gabomarin). NewGen is maintained separately by Gunter1122cloud; changes are recorded in [CHANGELOG.md](CHANGELOG.md), including the independence update initiated on 2026-12-04. Original source: [YARK](https://github.com/gabomarin/yark). This attribution does not imply affiliation or endorsement.

The software remains [GPL-3.0-only](LICENSE). Original copyright and license notices and [third-party notices](THIRD_PARTY_NOTICES.md) remain in force. ARK and related marks belong to their respective owners.
