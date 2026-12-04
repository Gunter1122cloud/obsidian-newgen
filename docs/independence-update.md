# Independence update: compatibility boundaries

NewGen has its own package identity, Windows icons, community links, website and GitHub release feed. The original project's metadata service and download-count Worker are not used. Original copyright and GPL notices remain in place.

## Existing installations

The Windows application ID, release repository, installer asset naming and user-local DPAPI credential path are unchanged. The application locates an existing profile database before opening it. Existing database names, saved settings, localStorage preferences, backup/recovery naming, loader parking suffixes, and pending filesystem operations retain their established compatibility identifiers. They are local data contracts, not external network destinations. Do not bulk-rename them or move operator data as part of branding.

The new build uses NEWGEN-prefixed proxy settings and release notification credentials. No inherited release notification secret or channel variable is used. A personal CurseForge key continues to use the official API. An explicitly configured independent proxy is optional; known former-project hosts and proxy redirects are rejected.

## Repository network

Fork-network membership, repository homepage metadata, subscriptions, and existing GitHub webhooks are repository settings rather than source code. Detachment must be performed separately with preservation of repository history, issues, pull requests, releases and the updater URL. The code changes do not detach the fork or alter another account's subscriptions.

## Verification

Run the complete Windows CI, packaged CurseForge tests, website build and independence audit before release. Verify an existing installation with a backed-up profile and the ordinary GitHub update mechanism before rolling out to production hosts.
