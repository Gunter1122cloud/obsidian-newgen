# Security Policy

Obsidian NewGen is a **local Windows Electron** app (no NewGen cloud account). This
policy covers how to report vulnerabilities in this repository and what we treat as
in scope.

Operator-facing storage and network expectations live in
[Security & privacy](website/src/content/docs/docs/security-privacy.mdx)
(source: [`website/src/content/docs/docs/security-privacy.mdx`](website/src/content/docs/docs/security-privacy.mdx)).

## Supported versions

| Version                                                                                          | Supported                                                             |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Latest release on [GitHub Releases](https://github.com/Gunter1122cloud/obsidian-newgen/releases) | Yes                                                                   |
| Older `0.x` releases                                                                             | Best-effort only — upgrade to the latest installer when possible      |
| Unreleased / `main` builds                                                                       | Not a support channel for production; security fixes land there first |

`0.x` builds are evolving prereleases. Prefer the newest tagged release when verifying a
fix.

## Reporting a vulnerability

**Do not** open a public GitHub issue, discussion, or pull request for security
vulnerabilities (including exploit PoCs, credential-theft paths, or remote-code risks).

Prefer one of:

1. **GitHub private vulnerability reporting** (preferred when enabled on this repo):  
   [Security advisories → Report a vulnerability](https://github.com/Gunter1122cloud/obsidian-newgen/security/advisories/new)
2. Contact the maintainer privately via the email on their
   [GitHub profile](https://github.com/Gunter1122cloud) if private reporting is unavailable.

Please include:

- NewGen version (`vX.Y.Z` from the sidebar or installer name)
- Clear description and impact (what an attacker gains, and from which trust boundary)
- Steps to reproduce on a clean or minimal profile set
- Whether the issue needs a local Windows session, filesystem access, a crafted path, IPC abuse, a malicious ASA tree, or network access
- Sanitized logs or screenshots (strip admin / RCON / server passwords and player PII)

We aim to **acknowledge** private reports within a few business days and to keep you
informed while we investigate. Coordinated disclosure timing can be discussed after a
fix is confirmed.

## Scope

### In scope (examples)

- Privilege escalation or unexpected code execution from the packaged NewGen app
- IPC / preload boundary bypasses that expose privileged main-process capabilities to untrusted renderer content
- Path traversal or unsafe wipe/import/move that can destroy or overwrite data **outside** the intended install/backup roots when used through normal UI or documented IPC
- Escape of recursive **copy / restore / move / cache sync** through **Windows directory junctions** or other reparse points under an approved root (#322 (upstream history)). Recursive wipe already removes link entries without following targets (Node `fs.rm`)
- Supply-chain issues in our release artifacts (installer contents vs tagged source) or in first-party release CI that would ship attacker-controlled code
- Secrets inadvertently shipped in the repository or installer (API keys, private credentials)

### Out of scope / known product limits (report only if you find a new escalation)

These are documented product boundaries, not “free pass” bugs by themselves:

- **Local Windows account access** reading ASA INI files, INI backup ZIPs, or the local SQLite profile (which may contain plaintext passwords and an optional Discord webhook token), or another process already running as the same user — documented residual risk (#144 (upstream history), [docs/credential-threat-model.md](docs/credential-threat-model.md))
- **Operator-configured Discord webhook delivery** — NewGen accepts only official `https://discord.com/api/webhooks/...` URLs, sends outbound event embeds with mentions disabled, and never exposes remote control commands. Revoke a webhook in Discord if its URL is disclosed.
- **Unsigned installers** and SmartScreen warnings until Authenticode lands (#142 (upstream history)) — always verify the GitHub Release SHA-256
- Vulnerabilities **only** in ARK / ASA, SteamCMD, CurseForge, or other third-party binaries NewGen launches or downloads
- Issues that require the operator to deliberately point `installDir` / backup paths at untrusted trees and then run Install / wipe / restore (still report if the app ignores its own wipe-safety or nested-path guards)
- **Automatic public-IP lookup** for the workspace (`app:get-public-ip`) — the main process calls `ipify.org` over HTTPS when a server starts, when **Share connection details** opens without a detected address, or when the operator refreshes it. The lookup returns only the detected IPv4; revealing the public IP to that service is inherent to the lookup. It is best-effort, and the address is read-only in the dialog.
- **Operator-initiated http(s) fetches** for RCON AdminListURL Validate / remote list load (`admin-list:validate-url`, `admin-list:get`) — the local operator is the trust boundary today; SSRF hardening would be required if that IPC were ever exposed beyond the desktop session ([docs/rcon.md](docs/rcon.md))
- **Experimental Hosted Resources loopback host** (#564 (upstream history), default off) — binds `127.0.0.1` only, serves the published immutable revision of **enabled** resources by opaque token over `GET`/`HEAD`, fails closed when the port is busy or foreign-owned, and is not a LAN/WAN/HTTPS server. Disabling stops serving immediately (including after restart) and is reversible; deleting removes the resource and its revisions. It is a local, same-machine capability; the URL is disclosed to whatever can read the INI, and it stops working when NewGen exits ([docs/hosted-resources.md](docs/hosted-resources.md))
- Social engineering, physical access, or compromised GitHub/npm accounts outside this project’s control

## Safe harbor

We will not pursue legal action against good-faith research that:

- Follows this policy and avoids public disclosure before a fix or agreed date
- Does not destroy other people’s data, pivot off the researcher’s machine, or disrupt GitHub / Steam / third-party services
- Stops testing when asked and keeps credentials or player data private

## Hardening already in product docs

- Prefer official [Releases](https://github.com/Gunter1122cloud/obsidian-newgen/releases) / [repository](https://github.com/Gunter1122cloud/obsidian-newgen) downloads and compare installer SHA-256 digests
- Packaged builds enable Electron fuses and ASAR integrity (see [docs/versioning.md](docs/versioning.md))
- Personal CurseForge API keys are encrypted with Windows-user DPAPI; no key is embedded in the installer
- In-app external browser opens are host-allowlisted
- Packaged releases disable Electron DevTools (no F12 / Ctrl+Shift+I). Use unpackaged `npm run dev` when debugging renderer issues locally

Thank you for helping keep operators’ hosts and ASA fleets safer.
