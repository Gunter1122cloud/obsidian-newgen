# NewGen: personal CurseForge API access

Open Settings → CurseForge, enter your personal API key, then select Verify and save. NewGen checks a read-only ASA catalog request before saving. Replace key verifies the replacement before changing the old credential; Remove key deletes the local credential. The Discover tab offers the same settings without leaving the mod list. No application restart is needed after a successful change.

The existing [configure-curseforge-key.ps1](../scripts/configure-curseforge-key.ps1) format remains supported: Windows DPAPI encrypts the key for the current account and machine under `%LOCALAPPDATA%\ObsidianCommandNewGen\curseforge-key.dpapi`. An existing file is loaded on startup without prompting. This location is outside the installer and remains across upgrades. Configure each host/account separately; do not copy the encrypted file to another PC.

A saved personal key takes precedence over every configured proxy. The Electron main process sends it only in the `x-api-key` header to the official HTTPS CurseForge API, with redirects disabled. The renderer receives only credential status and operation results, never a stored key. A failed direct request does not retry through a proxy. Without a local key, an existing authorized proxy remains supported. Without either configuration, existing mod IDs are preserved, but live metadata/search are unavailable.

The GitHub application updater is unaffected. Never publish keys, place them in GitHub repository variables, or bake them into downloadable EXEs. Rotate a key that has already been exposed.

## Validation

The Windows unit test uses actual DPAPI and a disposable credential file with test-only keys and simulated HTTP responses. The Electron gallery captures the Settings surface in English and Hungarian. A separate PR-only Windows workflow builds the packaged app without publishing, checks its production fuses, temporarily enables the inspector on the disposable binary for Playwright HTTP simulation, then restores the fuse. It exercises packaged IPC, real DPAPI, restart persistence and legacy provisioning. No test binary is uploaded. These tests do not establish that a real CurseForge credential or a normal GitHub installer update has been exercised.
