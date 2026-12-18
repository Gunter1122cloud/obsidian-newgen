# Maintenance (scheduled jobs)

Per-server **Maintenance** workspace tab for scheduled restart, wipe-after-restart, and
opt-in auto-update (#315). Jobs only run while YARK is open (tray-hidden is fine; quit is not) —
same honesty as [backups.md](backups.md) world schedule.

## Status

| Slice                     | Issue | State |
| ------------------------- | ----- | ----- |
| Tab + job model           | #486  | Done  |
| Restart + warnings        | #487  | Done  |
| Wipe after restart        | #488  | Done  |
| Auto-update (Steam newer) | #489  | Done  |

MagicPath UX mock: https://magicpath.ai/files/444694713119952896

## Building blocks

| Role               | Path                                                                                                                   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Policies (SQLite)  | `maintenance_policies` (migration 18+), `MaintenanceRepository`                                                        |
| Orchestration      | `MaintenanceService`                                                                                                   |
| Restart + wipe     | `MaintenanceRestartRuntime`                                                                                            |
| Steam-newer update | `MaintenanceUpdateRuntime`                                                                                             |
| Scheduler          | `MaintenanceScheduler` (~60s; fires once on start; overlapping ticks coalesce; `.unref()`)                             |
| Shared helpers     | `src/shared/maintenance/maintenance-schedule.ts`, `maintenance-policy.ts`, `maintenance-restart-days.ts` (same folder) |
| Crash recovery     | `crash_recovery_policies` (migration 23), `CrashRecoveryRepository`, `CrashRecoveryService` (#563)                     |
| UI                 | `src/renderer/src/features/maintenance/`, `src/renderer/src/features/crash-recovery/`                                  |

## IPC

No push channel — the Maintenance tab polls `getPolicy` while mounted.

| Shared key                      | Channel                                  | Preload                         | Behavior                                        |
| ------------------------------- | ---------------------------------------- | ------------------------------- | ----------------------------------------------- |
| `maintenanceGetPolicy`          | `maintenance:get-policy`                 | `getMaintenancePolicy`          | `ensurePolicy` then status                      |
| `maintenanceSetPolicy`          | `maintenance:set-policy`                 | `setMaintenancePolicy`          | zod `maintenancePolicyWriteSchema`              |
| `maintenanceClearSchedulePause` | `maintenance:clear-schedule-pause`       | `clearMaintenanceSchedulePause` | Clears **both** runtimes’ pauses + fail streaks |
| `maintenanceRunRestartNow`      | `maintenance:run-restart-now`            | `runMaintenanceRestartNow`      | Short lead → countdown                          |
| `maintenanceRunRestartWarning`  | `maintenance:run-manual-restart-warning` | `runMaintenanceRestartWarning`  | Opt-in manual warning window → graceful restart |
| `maintenanceRunUpdateNow`       | `maintenance:run-update-now`             | `runMaintenanceUpdateNow`       | Requires running + Steam newer                  |
| `maintenanceCancelUpcoming`     | `maintenance:cancel-upcoming`            | `cancelMaintenanceUpcoming`     | Cancels both runtimes’ active windows           |

## Constants

| Constant                            | Value                                          | Notes                                                              |
| ----------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------ |
| `MAINTENANCE_RUN_NOW_LEAD_MS`       | 10s                                            | Run now confirm → warning window                                   |
| `MAINTENANCE_FAIL_LIMIT`            | 3                                              | Hard failures before session pause (per runtime)                   |
| `MAINTENANCE_RCON_SOFT_FAIL_LIMIT`  | 3                                              | Consecutive ServerChat fails in one window → hard-fail that window |
| `MAINTENANCE_WIPE_POST_READY_MS`    | 10 min                                         | Extra wait after `running` before wipe                             |
| `MAINTENANCE_WIPE_READY_TIMEOUT_MS` | 10 min                                         | Cap waiting for post-restart ready + RCON                          |
| Update retry cooldown               | 5 min                                          | Private in update-runtime; failed Steam build key                  |
| Steam availability UI cache         | 30s                                            | Update-runtime snapshot reuse                                      |
| Official Steam build cache          | 15 min                                         | Same as [updates-steamcmd.md](updates-steamcmd.md)                 |
| Scheduler tick                      | 60s                                            | Immediate first cycle on start                                     |
| UI poll                             | idle 10s / warning 3s / last_minute+execute 1s | Paused while `document.hidden`                                     |

## Warning presets

From `maintenance-policy.ts` (labels in UI: Off / Minimal / Regular / Frequent / Custom):

| Job            | quiet | standard        | strict              |
| -------------- | ----- | --------------- | ------------------- |
| Restart        | `5m`  | `30m,15m,5m,1m` | `30m,15m,10m,5m,1m` |
| Update         | `5m`  | `15m,5m,1m`     | `15m,10m,5m,1m`     |
| Manual restart | `5m`  | `5m,1m`         | `10m,5m,1m`         |

Defaults: Sunday **04:00**, templates `Server restart/update in {time}`, `lastMinuteChat: true`.
Last-minute lines are **fixed** (not editable): `Restart in {n}s` / `Update in {n}s`.
**Custom** with no valid times → Off; choosing Custom again selects all default chips
(`30m|15m|10m|5m|1m`). ASA warnings use **`ServerChat`**, not `Broadcast`.

## Manual restart warnings (#573)

The Maintenance tab has a separate per-server **Manual restart warnings** toggle,
off by default. When enabled, the Restart split button offers **Restart with
player warning** without changing the immediate **Restart now** action. Manual
warnings use three short fixed presets so the action stays easy to scan:

| Preset            | Messages before restart |
| ----------------- | ----------------------- |
| Minimal           | `5m`                    |
| Regular (default) | `5m`, `1m`              |
| Frequent          | `10m`, `5m`, `1m`       |

The optional last-minute chat countdown uses the fixed `Restart in {n}s` copy.
The operator can cancel while the warning window is active; if players already
received a warning, YARK sends one `Server restart canceled. The server will
remain online.` ServerChat message. Stop stays unavailable until the operator
cancels the queued restart; Force close remains an emergency action. At zero the
existing graceful restart path runs. Manual warning settings are separate from
the weekly restart schedule and do not add a second permanent restart button.

## Session runtime state

Pause after fail-streak, fail counts, `completedTargets` (restart occurrences already
run or cancelled), `handledAvailability` (Steam builds already armed), and last
restart/update/wipe outcome live **only in memory for the current YARK process**.

- Quitting YARK clears them. A server auto-paused after 3 failures will schedule again
  on the next launch until it fails again (or the operator uses **Resume**).
- Restart and update keep **separate** fail-streak counters, but hitting the
  fail limit on either job **pauses both** for that server this session (banner
  and Resume match). UI `schedulePaused` is the **OR** of both pause sets;
  Resume clears both.
- A restart occurrence cancelled or completed in this session will not re-arm until
  YARK restarts (`completedTargets`). Update cancel **releases** the availability key
  and **may re-arm** the same Steam build later.
- Countdown timers call `.unref()` so idle timers alone do not keep Node alive; the
  Electron main process always has other refs.

Persisting pause across launches is intentionally out of scope for #315.

## Cancel upcoming

`cancelable` only while phase is `warning` | `last_minute` (not restarting / updating / wiping).

| Job                                    | Cancel effect                                                       |
| -------------------------------------- | ------------------------------------------------------------------- |
| Restart                                | Mark schedule target in `completedTargets` → no re-arm this session |
| Update                                 | `releaseAvailability(key)` → may re-arm later                       |
| Intentional stop mid-window            | Quiet abort (same mark/release rules)                               |
| Unexpected process death mid-countdown | Hard-fail (counts toward fail-streak)                               |

## Restart schedule (#487)

Weekly uses **restartDaysOfWeek** (0=Sun … 6=Sat), local `HH:mm`, and per-job
`lastMinuteChat` (last ≤60s ServerChat every second; Run now always does this).

Execute path (schedule or Run now):

1. Requires enabled + running + not paused + peer update countdown idle.
2. Arms only when remaining ≤ max warning lead (at least one scheduler tick when
   warnings are Off, so T0 still runs without chat).
3. At T0: `InstanceService.restart` (omit `openNativeConsole`) → stop `{ backup: false }` →
   fail-hard `pre_restart` → `startForMaintenance` (Settings **Show server console on start**
   fills when omitted — see [server-lifecycle.md](server-lifecycle.md)). If the backup fails after stop,
   attempt one recovery start under the same restart lock, report the backup failure, and skip wild wipe.
4. Late: if remaining &lt; **-30s**, skip and mark `completedTargets`.

## Wild wipe after restart (#488)

When **Wild dino wipe** is On (toggle in Up next; turning wipe On enables restart):

1. After a **successful** maintenance restart, wait until status is `running`.
2. Ensure RCON, wait `MAINTENANCE_WIPE_POST_READY_MS` (10 minutes) for settle / wildlife spawn.
3. `SaveWorld`, then `DestroyWildDinos` (`wipeSaveWorldFirst` is always written `true` from the UI).
4. Wipe failure is recorded (`lastWipeOk`); it does **not** inflate the restart fail-streak.
5. Launch `-ForceRespawnDinos` (wipe on every start) stays on the Launch tab — unchanged.

## Auto-update (#489)

**Trigger:** Steam `buildid` mismatch (`isServerUpdateAvailable` via
`instances.installationInfo`). Warning presets do **not** change how often Steam is checked.

1. Scheduler tick finds `updateEnabled` + outdated + not busy.
2. **Running:** arm ServerChat window from `updateWarnings` (last ≤60s = 1 Hz
   `Update in {n}s`).
3. At T0: **stop immediately** (`backup: false`) so the map goes offline when
   warnings hit 0 — even if another Downloads job is still running (#498).
4. Then `UpdateService.enqueueUpdateForMaintenance(serverId, { wasRunning: true })`
   and **wait** for `pre_update` world → SteamCMD → start (or rollback).
   Callers that already stopped for player-aligned downtime must pass
   `wasRunning: true`; otherwise the queue would see a stopped process and leave
   it stopped after SteamCMD. See [updates-steamcmd.md](updates-steamcmd.md).
5. **Stopped:** start `updateServer` **without awaiting inside the policy loop**
   (completion still updates `lastUpdate*` off-loop).
6. Does not overlap a restart countdown on the same server.
7. Skips arming / Run update now / T0 stop while Downloads is **paused** (or otherwise
   held for the operator) so a live map is not taken offline behind that hold. Scheduled
   **restart** maintenance does not yet share this gate — follow-up if restart countdowns
   should also defer while Downloads is held.
8. Fail-streak pause (`MAINTENANCE_FAIL_LIMIT`) with Resume; failed Steam builds also
   cool down 5 minutes before re-arm. Availability key = `${serverId}:${officialBuild}`.
9. **Run update now** requires `updateEnabled` + running + Steam newer; stopped servers
   get an error (“use Downloads”).

`getPolicy` on the repository is read-only (defaults when no row). Rows seed via
`ensurePolicy` / `ensurePoliciesForServers` (`INSERT OR IGNORE`) from UI open + each
scheduler cycle.

## Canary update gate (NewGen #11)

One map (the **canary**, e.g. Aberration) takes a new ARK build first. All other maps, on this manager and on other machines, auto-update to that build only after the canary ran it **green**. The state lives in a shared MariaDB table, so the two machines never need to reach each other.

- **Off** unless `update-gate.json` is in the app data folder (`%APPDATA%\yark-server-manager\`). The DB password stays in that local file only.
  ```json
  {
    "role": "canary",
    "canaryServerName": "Aberration",
    "db": { "host": "192.168.1.200", "port": 3306, "user": "…", "password": "…", "database": "lethalquests" },
    "checkIntervalMinutes": 10,
    "stableMinutes": 5
  }
  ```
  `role: "follower"` (no `canaryServerName`) on every other manager. `table` defaults to `newgen_update_gate`.
- **Table** (created by the operator, not by NewGen):
  `CREATE TABLE newgen_update_gate (build_id VARCHAR(20) PRIMARY KEY, state ENUM('pending','green','failed') NOT NULL, detail VARCHAR(500) NOT NULL DEFAULT '', reported_by VARCHAR(64) NOT NULL, updated_utc DATETIME NOT NULL);`
- **Check**: every `checkIntervalMinutes` (and at once when Steam shows a new build). One short connection per check (connect → one query → close).
- **Canary** (needs Auto-update on): it updates as before. It is **green** when it runs the official build, the process has been up for `stableMinutes` and RCON answers. When it is down on the new build (status `error`), the row becomes `failed`, one alert event is written, and NewGen starts it again on every check, unless crash recovery is about to. A canary that someone stopped (`stopped`) is not started. Failed canary updates retry on the gate interval and never hit the fail-streak pause: **no fixed retry limit**.
- **Followers** (every other server with Auto-update): they skip the new build while its row is not `green`. A database error counts as "wait", never as green. One `update_gate` info event per build explains the wait.
- **Manual release**: Overview → Update gate → _Release update by hand_ writes `green` (logged as a warning `update_gate` event). A green row is never written back down.
- Manual **Update** / **Update all outdated** in the app are operator actions and are not gated.
- `update_gate` events go to the Discord bot feed (failures to alerts, the rest to updates).

## Crash recovery (#563)

**Optional, default off** per-server policy (block at the bottom of this tab) that
restarts a dedicated after a **real unexpected exit**. Intentional Stop/Restart,
disabled profiles, active Maintenance windows, held lifecycle locks, and an
exhausted budget never restart. Reattach (#59) and assisted restore (#525) stay
separate. Operator-closed console exits are classified as clean stops (#524) and
never reach this path.

| Setting              | Default | Meaning                                                                                                                                                             |
| -------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Enable               | Off     | Opt in per server                                                                                                                                                   |
| Restart attempts     | 3       | Quick automatic restarts; after these it keeps retrying every 15 min                                                                                                |
| Delay before retry   | 30s     | Attempt N waits `N × base` (linear: 30/60/90s) so short-lived causes have time to clear                                                                             |
| Reset attempts after | 10 min  | Measured from the live process uptime: once it has been up this long the attempts start over (a later crash counts as attempt 1). Time spent stopped is not counted |

- Reset semantics: a run past the window clears the counter to 0, so the next crash
  is attempt 1. The reset is applied both while the run is live (when the policy is
  read) and recomputed at crash time, so it does not depend on opening the panel.
  Stopped/idle time and intentional Stop/Restart never reset or consume the budget.

- Attempt budget, `paused`, and last failure reason persist in
  `crash_recovery_policies` (migration 23). Quitting YARK does not resume a pending
  retry, but reopening does **not** reset the budget.
- `exhausted` = `attempts >= maxAttempts`. Recovery does **not** give up: after the
  quick attempts it keeps retrying every 15 minutes (`CRASH_RECOVERY_SLOW_RETRY_SECONDS`)
  until a run passes the stability window, so a boot that fails for an outside reason
  (CurseForge/Steam unreachable at mod download) comes back on its own after the
  outage. The card shows **Slow retry**. **Reset attempts** restores the quick
  attempts. **Pause auto-restart** halts pending/future retries without disabling
  the policy.
- A crash during `starting` (never reached ready) uses the **same** budget — there is
  no separate corrupt-save heuristic.
- Restart goes through `InstanceService.start`, so port/install/profile guards still
  apply; a failed start is recorded as `auto_restart_failed` (once per distinct
  reason) and retried every 15 minutes.
- While a retry is pending, the ServerCard (Overview and workspace) and the workspace
  header show a live `Restarting in Ns` notice; clicking the card notice opens Runtime
  logs. It clears when the retry fires, the server comes back up another way (manual
  Start/Restart, maintenance), or it is paused or turned off.
- Events: `auto_restart_scheduled`, `auto_restart_failed`, `auto_restart_exhausted`
  (Events tab; the existing crash notification is unchanged).

## UI model

- `MaintenancePanel` + `MaintenanceUpNext` + `MaintenanceRestartSchedule` +
  `MaintenanceJobSections` + `MaintenancePlayerWarnings`
- Crash recovery block: `features/crash-recovery/` (`CrashRecoverySection` +
  `useCrashRecoveryPanel`, own 5s poll while the tab is open)
- Model: `model/maintenancePanelModel.ts`; hook: `hooks/useMaintenancePanel.ts`
- Wipe toggle in Up next; On forces `restartEnabled`
- **Run update now** only when `steamUpdateAvailable`
- Run restart now confirm mentions graceful restart **with backup** (`pre_restart`)

## Schema notes

- Canonical days: `restart_days_of_week_json` (migration 19). Legacy `restart_cadence` /
  `restart_day_of_week` still written for older readers.
- World backup schedule stays on the Backups tab; log retention stays in Settings.

## Pitfalls

| Symptom                                     | Likely cause                                                                                               |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Jobs never fire                             | YARK quit (tray-hidden is OK); jobs need the app process                                                   |
| Schedule paused banner                      | 3 hard failures this session — use Resume (clears both jobs)                                               |
| Cancelled restart comes back after relaunch | `completedTargets` is in-memory only                                                                       |
| Cancelled update returns                    | Availability was released; cooldown may still apply after a fail                                           |
| Run update now disabled / errors            | Need running + Steam newer; stopped → Downloads                                                            |
| Update countdown never arms                 | Downloads is paused or held for the operator                                                               |
| Players still online at update T0           | T0 stop failed or was skipped; check stop errors / cancel race                                             |
| Wipe ran but animals returned               | `-ForceRespawnDinos` on Launch is separate; wipe is one-shot after restart                                 |
| Console missing after maintenance start     | Settings **Show server console on start** was off                                                          |
| Crash recovery not restarting               | Policy off/paused, profile Inactive, budget exhausted, or a Maintenance window/lock held                   |
| Crash recovery restarts twice quickly       | Expected: attempt N waits `N × backoff`; a run shorter than the stability window does not reset the budget |

## Tests / e2e

- Unit / panel: `MaintenancePanel.test.tsx`, shared schedule helpers
- Playwright: `npm run e2e:maintenance` (Up next, schedule, wipe, warnings Off) —
  see [e2e-validation.md](e2e-validation.md)
