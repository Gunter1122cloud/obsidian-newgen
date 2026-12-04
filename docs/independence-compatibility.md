# Independence and upgrade compatibility

NewGen has its own package identity, Windows icon and publisher metadata, release feed, project links and optional proxy configuration. Release notifications only use explicitly configured NewGen repository credentials and channels. The original project is credited in the license and provenance notices; no upstream service is needed.

## Deliberately retained compatibility

The v0.32.0 installation's Windows application ID, product name and update feed stay unchanged. Do not rename or delete existing databases, SQLite recovery snapshots, renderer storage keys, temporary move directories, INI backups or parked ASA API loader files just to change branding. Old names in these local formats are compatibility identifiers, not network destinations. Keep the existing DPAPI key location. New and existing profile data must survive upgrading.

Old development isolation flags are still accepted so a developer cannot accidentally open a production profile after renaming test environment variables. A prepared self-hosted runner's registered label must be changed in GitHub before changing its workflow label.

The former project's metadata domains are deliberately named in a rejection check and negative tests; proxy redirects are refused. Original copyright notices and historical Git records remain intact.

## Release verification

Run the full Windows CI, packaged CurseForge DPAPI smoke, website build and source-reference audit. Verify an upgrade with existing profiles, backups, schedules, settings and a saved personal key using disposable test data. Review all remaining legacy references and classify them as legal, local compatibility, negative tests or remaining cleanup before merging.

The GitHub fork-network relationship is repository metadata, not source code. Request a non-destructive separation through GitHub Support rather than deleting the repository. No code change can remove another user's GitHub subscriptions.
