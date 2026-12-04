# GitHub Actions supply chain

NewGen pins every third-party Action to a full **immutable commit SHA** and keeps a
human-readable version comment on the line above each `uses:` entry. Mutable tags
(`@v4`, `@v2.3.2`, `@main`) are rejected by `npm run lint` via
[`scripts/lint-actions-pins.cjs`](../scripts/lint-actions-pins.cjs) (#148).

## Inventory

| Workflow                                                                                          | Purpose                                                                                                                            | Default permissions                                                       |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)                                         | Parallel `windows-latest` jobs: typecheck + lint + knip + test; build + Electron E2E CRUD / install-health / host-port-probe (#12) | `contents: read`                                                          |
| [`.github/workflows/website-ci.yml`](../.github/workflows/website-ci.yml)                         | Astro site build                                                                                                                   | `contents: read`                                                          |
| [`.github/workflows/changelog.yml`](../.github/workflows/changelog.yml)                           | Require Unreleased changelog                                                                                                       | `contents: read`, `pull-requests: read`                                   |
| [`.github/workflows/pages.yml`](../.github/workflows/pages.yml)                                   | Build and retain a GitHub website artifact                                                                                        | `contents: read`                                                          |
| [`.github/workflows/release.yml`](../.github/workflows/release.yml)                               | Windows NSIS → GitHub Release; Discord `#releases` notify after assets upload                                                      | workflow `contents: read`; job elevates `contents: write` only to publish |
| [`.github/workflows/open-code-review.yml`](../.github/workflows/open-code-review.yml)             | On-demand AI review for a PR with primary/fallback model selection; no automatic run on pushes                                     | `contents: read`, `pull-requests: write`                                  |
| [`.github/workflows/real-host-validation.yml`](../.github/workflows/real-host-validation.yml)     | Manual `workflow_dispatch` real-ASA lifecycle + safe-update on a prepared self-hosted Windows runner (`yark-asa`); not PR CI (#12) | `contents: read`                                                          |

Release runs only when `github.repository == 'Gunter1122cloud/obsidian-newgen'` (tag push or
`workflow_dispatch`). It does not run on pull requests, so fork PRs cannot publish
releases or consume release write tokens.

Prepared-runner inputs, SteamCMD/ASA prerequisites, and sanitized evidence:
[e2e-validation.md](e2e-validation.md#prepared-runner-automation).

### OpenCodeReview

The reviewer runs only when an authorized collaborator comments on a pull request
or when it is started from **Actions → OpenCodeReview → Run workflow**. It does not
run for every PR push.

Configure these repository **Variables**:

- `OCR_PRIMARY_URL` — primary OpenAI-compatible endpoint.
- `OCR_PRIMARY_MODEL` — primary model name.
- `OCR_PRIMARY_PROTOCOL` — `openai` (default, Chat Completions) or `openai-responses` (Responses API, e.g. GPT Luna).
- `OCR_FALLBACK_URL` — fallback OpenAI-compatible endpoint.
- `OCR_FALLBACK_MODEL` — fallback model name.
- `OCR_FALLBACK_PROTOCOL` — same values as `OCR_PRIMARY_PROTOCOL` (default `openai`).

Configure these repository **Secrets**:

- `OCR_PRIMARY_API_KEY` — credential for the primary endpoint.
- `OCR_FALLBACK_API_KEY` — credential for the fallback endpoint.

Use these exact PR comments (`/ocr` is an alias of `/open-code-review`):

- `/open-code-review` or `/ocr` — review with the primary provider.
- `/open-code-review primary` or `/ocr primary` — review with the primary provider.
- `/open-code-review retry` or `/ocr retry` — force a full review with the primary provider.
- `/open-code-review fallback` or `/ocr fallback` — review with the fallback provider.
- `/open-code-review high` or `/ocr high` — force high-effort review with the primary provider.

Repeated reviews use sticky summaries, incremental comments, and checkpoint ranges
to avoid repeating already reviewed changes. The explicit `retry` command bypasses
the checkpoint and reviews the full PR again.

Before OCR starts, the workflow sends a minimal authenticated preflight request to
the selected provider. Request/response shape follows the configured protocol
(`messages` / `choices` for `openai`, `input` / `output` for `openai-responses`).
The configured URL must be the provider's exact endpoint for that protocol; the
workflow does not append a path.
The job installs OpenCodeReview itself into a runner-local npm prefix, waits until
the CLI answers, and exposes it through a wrapper in a directory npm never
rewrites. Leaving the install to the action races: the package's postinstall
fetches its platform binary with a nested npm run that outlives the parent, and
npm relinks the global `bin/ocr` as `.ocr-<random>` while it does, so the action's
next step can exec a path that does not exist yet ("No such file or directory").
The preflight reports the HTTP status and sanitized response body without printing
the API key. OCR's default `thinking` body is explicitly overridden with `{}` for
providers that reject that optional field. OpenCode Go requests also include a
stable `x-opencode-session` value for the repository and PR, plus a
preflight-only `User-Agent` for efficient provider routing. OCR's reserved
`User-Agent` header is left to the action's dedicated HTTP client.

After a successful review, a follow-up step enriches the sticky OCR summary with
the result, finding counts, reviewed range, and selected provider/model. Findings
remain inline review comments; the extra summary is presentation metadata and
does not replace those comments. Summary LLM calls use the same protocol as the
selected provider; Responses summaries omit unsupported sampling fields such as
`temperature` (needed for reasoning models like GPT Luna).

Normal reviews automatically select `low` effort for PRs with up to 5 changed
files and 120 changed lines; larger PRs use `medium`. High effort is never
selected automatically and must be requested with `/open-code-review high`,
`/ocr high`, or the manual workflow's effort input. Effort is measured from the whole PR, so an
incremental re-review of a small follow-up push on a large PR still uses `medium`.

### Discord release notify

After **Release Windows** finishes creating the GitHub Release **with installer
assets**, the same job posts the tag and release-notes body to Discord
(`scripts/ci/discord-release-notify.py`) **as the NewGen bot Discord application**.
It refuses to post if the release has no assets yet.

The body is the curated entry for the released version from the in-app What's new
(`src/shared/settings/changelog.ts`), so `#releases` reads like the app (Highlights
/ Changed / Fixed) instead of the auto-generated PR list with `@` mentions and PR
links. Keep that curated entry in sync at release cut
([versioning.md](versioning.md)); when it has no entry for the tag, the bot falls
back to the GitHub release notes body. If repo variable
`NEWGEN_DISCORD_RELEASES_CHANNEL_ID` is unset, Discord notify is **skipped** (no
hardcoded channel fallback).

1. Discord Developer Portal → your **NewGen bot** application → Bot → copy the
   token. Ensure the bot is invited to the NewGen server with **Send Messages** in
   `#releases`.
2. In GitHub: repo **Settings → Secrets and variables → Actions**:
   - Secret `NEWGEN_DISCORD_BOT_TOKEN` → bot token
   - Variable `NEWGEN_DISCORD_RELEASES_CHANNEL_ID` → `#releases` channel snowflake
     (Developer Mode → right-click channel → Copy Channel ID)
3. The notifier supports a local dry run using a release JSON fixture; do not send a live message during validation.
4. Legacy fallback: secret `NEWGEN_DISCORD_RELEASES_WEBHOOK_URL` still works if the bot
   token is unset (posts under the webhook’s own name, not NewGen bot) — only when
   the channel variable is also set.

The notifier uses Python + the Discord HTTP API only (no third-party Discord
Action). Requests set an explicit `User-Agent` (Cloudflare returns `403` /
error `1010` for Python-urllib’s default UA). Auto-generated “What’s Changed”
bullets whose title is the SemVer cut PR (`release: vX.Y.Z`) are stripped before
posting — they are not operator changelog. Message `flags` include
`SUPPRESS_EMBEDS` so GitHub links do not expand into preview cards. Long release
notes are truncated to Discord’s 2000-character limit with a pointer to the full
GitHub release page. On **Release Windows**, Discord notify uses
`continue-on-error` so a Discord outage does not fail the packaging job after
assets are already published.

### Issue notifications

The inherited upstream issue notifier has been removed. No issue is sent to another project.

Official Windows packages may optionally use repository variable
`YARK_CURSEFORGE_PROXY_URL` (baked into main at build time; see
[curseforge-proxy.md](curseforge-proxy.md)). The package job fails if that variable
is empty.

## Pin format

Put the human-readable version on the **same line** as the SHA. Dependabot uses that
inline comment when it proposes pin bumps; a comment on the previous line alone is not
enough for reliable updates.

```yaml
- name: Checkout
  uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
```

- `# vX.Y.Z` records the upstream release that was reviewed (required by lint).
- `uses` must pin a **40-character** git SHA (not a tag, branch, or short SHA).
- Prefer Actions that already run on the current Actions Node runtime (Node 24 as of
  the #148 upgrade) so CI does not emit deprecated-runtime warnings.

Local composite Actions under `./…` are allowed without a SHA (none today).

## Reviewing Dependabot Action updates

Dependabot ([`.github/dependabot.yml`](../.github/dependabot.yml)) opens weekly PRs
that bump Action pins. For each PR:

1. Confirm the new SHA matches the tagged release (`git rev-parse` / GitHub release
   page “commit” link), not only the floating major tag.
2. Skim the upstream changelog / diff for the bump (especially for
   `softprops/action-gh-release`, which publishes with `contents: write`).
3. Prefer keeping SHA pins; do not merge a PR that reintroduces `@vN` tags.
4. Run or wait for CI; merge with the usual review.

Dependabot PRs that only touch workflows may use the `skip-changelog` label when
there is no operator-facing product change (or add a short Security/Changed note if
the bump is worth calling out).

## Emergency rollback

1. Identify the last known-good workflow commit on `main` (or the prior pin SHA from
   git history / the inline `# vX.Y.Z` comment).
2. Open a PR that restores the previous `uses: …@<sha>` lines (and matching comments).
3. Merge promptly; for a broken **release** workflow, use
   **Actions → Release Windows → Run workflow** on a known-good tag after the pin
   is restored.
4. If an upstream Action is actively compromised, remove or replace that step and
   rotate any secrets that workflow could have exposed (`GITHUB_TOKEN` scopes are
   job-limited; still treat write jobs as high risk).

## Provenance (Windows release)

1. Tag `vX.Y.Z` on the commit that passed CI on `main` (see [versioning.md](versioning.md)).
2. `release.yml` checks out **that tag** (`ref: steps.tag.outputs.name`), verifies
   `package.json` version alignment, runs typecheck + tests, then packages NSIS.
   After packaging, `npm run verify:fuses` asserts `build.electronFuses` on
   `dist/win-unpacked` (#217). That script `require.resolve`s `@electron/fuses`
   (direct `devDependency`; electron-builder's nested copy is not on Node's
   resolve path).
3. Artifacts upload and the GitHub Release attach the same `dist/*.exe` / `*.yml`
   built from that tagged tree — not from an unrelated branch tip.

Do **not** treat a SHA pin as a substitute for reading upstream release notes when
bumping Actions.
