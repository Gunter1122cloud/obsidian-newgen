# Clusters and transfer compliance

Profile-level checks for Cross-ARK Data Transfer setup: shared **Cluster ID**
and **cluster directory**. The Clusters page surfaces backend reports; it does
**not** probe live creature/item transfers. A real-host two-map transfer
checklist was completed (#22 (upstream history));
runbook + redacted evidence: [spikes/22-cluster-live-transfers.md](spikes/22-cluster-live-transfers.md).

## Intent

- Group servers that share a `clusterId` and verify they can plausibly transfer.
- Catch common misconfigurations before launch (mismatched dirs, missing dir,
  port clashes, divergent mods).
- Guide operators via the Clusters page, Create / Edit server forms, and the
  skippable first-run setup wizard (optional Cluster ID + folder persisted until
  the first successful create or import).

A cluster is **transfer-ready** (`ok: true`) when it has **no error-severity
issues**. Warnings alone (single server, mod mismatch) still leave `ok: true`.
Multiple servers on the same map in one cluster are allowed and not flagged.

## Module map

| Role                              | Path                                                                                                                                                                                                                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Compliance rules                  | `src/backend/domains/cluster/compliance.ts` (`checkClusterCompliance`)                                                                                                                                                                                                                                                         |
| Instance facade                   | `src/backend/domains/instances/instance-service.ts` (`checkClusters`)                                                                                                                                                                                                                                                          |
| Launch args (cluster trio)        | `src/backend/domains/instances/launch-args.ts`                                                                                                                                                                                                                                                                                 |
| Profile validation                | `src/backend/domains/instances/validation.ts`                                                                                                                                                                                                                                                                                  |
| Port conflicts helper             | `src/shared/port-conflicts.ts` (`findPortConflicts`)                                                                                                                                                                                                                                                                           |
| Contracts                         | `src/shared/types.ts` (`ClusterComplianceReport`, `ClusterComplianceIssue`)                                                                                                                                                                                                                                                    |
| IPC channel                       | `src/shared/ipc.ts` (`cluster:check`) → `window.api.checkCluster()`                                                                                                                                                                                                                                                            |
| IPC handler                       | `src/main/ipc-handlers.ts`                                                                                                                                                                                                                                                                                                     |
| Preload                           | `src/preload/index.ts`                                                                                                                                                                                                                                                                                                         |
| Fleet UI                          | `src/renderer/src/features/clusters/` (`ClustersPage`, `clusterModel`, `createClusterModel`, `membershipModel`, `CreateClusterModal`, `AddServersModal`, `RemoveServersModal`, `ClusterIniTemplateModal`)                                                                                                                      |
| Cluster INI templates             | `src/backend/domains/config/cluster-ini-template-service.ts`, `src/backend/domains/config/cluster-ini-template-apply-service.ts`, `src/backend/domains/config/ini-compose.ts`, `src/backend/infra/db/cluster-ini-template-repository.ts`, `src/shared/asa/newgen-owned-ini-keys.ts`, `src/shared/ini/ini-setting-decisions.ts` |
| Known cluster picker              | `src/renderer/src/features/clusters/knownClusterOptions.ts`                                                                                                                                                                                                                                                                    |
| First-run setup (pending cluster) | `src/renderer/src/features/setup-wizard/` — optional Cluster ID/dir persisted in `onboarding.v1` until the first successful create/import (#298)                                                                                                                                                                               |
| Create / edit form                | `src/renderer/src/features/servers/components/ServerForm/`                                                                                                                                                                                                                                                                     |
| Onboarding (experience + files)   | `src/renderer/src/features/server-workspace/components/ServerOnboardingChecklist/`                                                                                                                                                                                                                                             |
| Visual helper                     | `scripts/visual-clusters.cjs`                                                                                                                                                                                                                                                                                                  |

Reports refresh on App bootstrap/`refresh()` and whenever the Clusters view
opens (the page calls refresh on mount). There is no separate Recheck button.

## Profile fields

| Field        | Type             | Meaning                                                              |
| ------------ | ---------------- | -------------------------------------------------------------------- |
| `clusterId`  | `string \| null` | Shared cluster name ID (`-clusterid=`)                               |
| `clusterDir` | `string \| null` | Shared storage path (`-ClusterDirOverride=`) — Windows absolute path |

### Validation (`validateProfileInput`)

- `clusterDir`, when set, must be a valid Windows absolute path.
- **`clusterId` without `clusterDir` is rejected** (“requires a cluster directory”).
- `clusterDir` **without** `clusterId` is allowed on save, but that server is
  **not** a cluster member for compliance (grouping keys only on `clusterId`).
  The Clusters empty state calls out these incomplete configs.

### Launch args

Only when **both** fields are non-null does `buildLaunchArgs` append:

```text
-clusterid={clusterId}
-ClusterDirOverride={clusterDir}
-NoTransferFromFiltering
```

See [server-lifecycle.md](server-lifecycle.md) for full argv order. Passwords,
RCON, and query port stay in INI — not on this trio.

Example (two maps, same cluster):

```ts
{
  clusterId: "my-fleet",
  clusterDir: "D:\\ASA\\SharedCluster",
  // …distinct game/query/RCON ports per member…
}
```

## Compliance rules

`checkClusterCompliance(profiles)`:

1. Skip profiles with `clusterId === null`.
2. Group remaining profiles by exact `clusterId` string.
3. For each group, emit issues and one `ClusterComplianceReport`.

| Condition                                               | Severity  | Effect on `ok` |
| ------------------------------------------------------- | --------- | -------------- |
| Fewer than 2 servers                                    | `warning` | still `ok`     |
| Members use different `clusterDir` values (incl. empty) | `error`   | `ok: false`    |
| A server has null/empty `clusterDir`                    | `error`   | `ok: false`    |
| Port conflict among servers (`game` / `query` / `rcon`) | `error`   | `ok: false`    |
| Sorted mod-id lists differ across servers               | `warning` | still `ok`     |

Port conflicts use `findPortConflicts(members)` — **only servers in that
cluster group**, not the whole fleet. Fleet-wide port checks live on Create /
Edit server (`ServerFormPortConflictAlert`) and on save/start in the backend.

`ok` is `!issues.some(i => i.severity === "error")`. `checkedAt` is an ISO
timestamp at evaluation time (not persisted).

Report shape:

```ts
{
  clusterId: string;
  ok: boolean;
  members: string[]; // profile ids
  issues: Array<{
    serverId: string | null;
    severity: "error" | "warning";
    message: string;
  }>;
  checkedAt: string; // ISO
}
```

## UI surfaces

### Clusters page

- Guidance card: both ID + directory required; page ≠ live transfer validation.
- **Create cluster** wizard: pick one or more stopped unclustered servers, set/generate a
  unique Cluster ID (`newgen-cluster-` plus 8 hex digits, for example `newgen-cluster-7f3a9c2e`, retried if this PC already uses that suffix), choose a shared Windows directory, preview, then save
  membership via `servers:update` (no standalone cluster entity). Partial save
  failures roll profiles back to the previous cluster fields when possible.
- Summary badges: cluster count, ready (no errors), error clusters, warning-only
  clusters, unclustered servers (`clusterId === null`), dir-without-id count.
- Empty state when no reports: explains missing IDs; lists servers that have a
  directory but no ID, grouped by path; offers Create cluster when servers exist.
- List + detail: select a cluster, inspect servers / shared dir / issues;
  “Open server” jumps to workspace; **Add servers** / **Remove servers** manage membership
  (header Remove is subtle red; filled red stays on the confirm modal). Member rows show
  map art, name, and status — the shared directory lives once in the meta strip.
  when the cluster has a canonical ID and one shared directory (#41). Partial save
  failures roll profiles back when possible. Removal clears profile fields only.
  **Create / Edit INI template** opens a cluster-scoped Game.ini /
  GameUserSettings.ini editor (#88) with the same visual table patterns as the
  server INI editor (file segmented switch, search, category groups, typed
  controls). Templates persist in SQLite by cluster ID
  and never write member install directories. NewGen-owned keys (session name, ports,
  passwords) and ASE-legacy mod keys (`ActiveMods`, `ActiveMapMod`,
  `ActiveTotalConversion`) are hidden and stripped on save — ASA mods use
  CurseForge `-mods=` from the profile. Per-member **Promote** / **Restore** and
  opt-in **Seed** on Add servers are #89; operators can choose Game.ini and/or
  GameUserSettings.ini per operation (#181). Bulk apply remains #90 (deferred).

### Cluster INI templates (#88 / #89 / #181)

- One optional template per `clusterId` (`cluster_ini_templates` table).
- IPC: `cluster-ini:get` / `get-or-draft` / `preview` / `save` / `delete`.
- Apply IPC (#89 / #181): `preview-restore` / `preview-promote` / `preview-seed` /
  `restore` / `promote` / `seed` (one member at a time; optional `files`
  selects entire Game.ini and/or GameUserSettings.ini — default both).
- Composition: template overlay → strip owned keys and INI `MaxPlayers` →
  reapply the **target member’s current** ports/passwords/session (fallback to
  profile when missing) via `ini-compose.ts`. Slot limit at start is
  `-WinLiveMaxPlayers` from the profile (ASA ignores INI `MaxPlayers`, so
  templates must not author it). Owned keys and INI MaxPlayers are omitted from
  operator previews; secrets are redacted. Unselected files are left unchanged
  on disk / in the template — except when the member still has a
  `pending_server_ini` draft: restore/seed materialize **both** INI files from
  the composed payload before clearing the queue (same contract as config
  transfer; #530 / #545). Details:
  [server-lifecycle.md](server-lifecycle.md) (INI read / save / sanitize).
- Restore/seed take a local `.yark-pre-template` snapshot before write, and a
  cataloged INI backup when the install is Ready.
- Promote updates only the selected SQLite template files (member installs
  unchanged).
- Add servers can opt into **Seed INI from cluster template** after membership
  saves (with the same file pickers); seed failures keep membership and report
  which members failed.
- The **Configuration wizard** can also **Match cluster defaults** when the
  server is a cluster member and a template exists: Profile → Review skip, then
  Apply runs Seed (new/default INI) or Restore (existing) with both files — same
  composition and idle requirements as Clusters (#230).
- Deleting a template does not delete any server INI files on disk.
- Clusters that exist only as profile fields can still own a template (including
  after all members leave — the row remains until deleted).
- Owned keys / decisions: `src/shared/asa/newgen-owned-ini-keys.ts`, `src/shared/ini/ini-setting-decisions.ts` ([ini-metadata.md](ini-metadata.md))
  - **profileSync**: RCON / passwords / SessionName / Port / QueryPort
    (`syncProfileSettingsToIni` / `applyProfileOwnedKeysToGameUserSettings`)
  - **aseLegacy**: `ActiveMods`, `ActiveMapMod`, `ActiveTotalConversion` (ASE /
    Steam Workshop INI path; unused on ASA — NewGen launches `-mods=` from
    profile CurseForge IDs)

### Transfer / tribute settings (#325)

The Clusters page uses a tab for each cluster. One member table combines each
server's map and runtime status, its `GameUserSettings.ini` `[ServerSettings]`
transfer values, and row actions. Values are compared across members and
against the saved cluster template; missing settings are identified as missing,
and the adjacent catalog default is informational rather than a saved file
value. Compliance status is shown beside the cluster name, with issue details
available from its tooltip.

The **Cluster-wide settings** group aligns these keys across members:

- `TributeItemExpirationSeconds`, `TributeDinoExpirationSeconds`, and
  `TributeCharacterExpirationSeconds` — entered and stored in seconds, with a
  readable duration shown alongside the saved value.
  Values above 31,536,000 seconds (one year) are rejected. Different timers can
  delete ARK Data when a player opens tribute on a map with a shorter timer.
- `MaxTributeItems` (catalog default 50), `MaxTributeDinos` (20), and
  `MaxTributeCharacters` (10) — values below the catalog defaults are rejected.
  The catalog warns that increases may corrupt cluster/player data; its item
  and creature upper-limit figures are community claims marked unverified, so
  NewGen displays that guidance without presenting it as a confirmed safe cap.

The editor saves the cluster template by default. When the template is missing
or its `GameUserSettings.ini` only contains the six cluster-wide tribute keys,
Save re-reads each member's INI and seeds from a current non-sparse file before
writing those keys — so a later full **Apply INI template** cannot wipe
unrelated settings (and Transfer panel snapshots left stale under the server
workspace overlay are not reused as the seed). **Save and apply to
servers** also patches the six cluster-wide keys onto eligible stopped members
(same as the row **Apply cluster transfer settings** action) without replacing
the rest of `GameUserSettings.ini`. Table actions promote a member to the
template, apply the full INI template, apply only the six cluster-wide
settings, or remove a member. Applying only the six settings leaves other INI
values unchanged. Per-map transfer overrides remain in each server's INI
editor. Full **Apply INI template** restore replaces selected INI files from
the template (then re-applies profile-owned keys) and checks again that each
server is stopped before writing.

Per-map settings such as `PreventUploadItems`, `PreventDownloadItems`,
`PreventUploadDinos`, `PreventDownloadDinos`, `PreventUploadSurvivors`,
`PreventDownloadSurvivors`, `noTributeDownloads`, and
`CrossARKAllowForeignDinoDownloads` remain available in each server's INI Files
tab. They are excluded from cluster-wide drift checks and applies.
`MinimumDinoReuploadInterval` is not included in the cluster settings surface.

### Server form / onboarding

- **Create server (#178):** Cluster section is a **Cluster** select (**None** or
  a known `{clusterId, clusterDir}` pair from the fleet). Choosing a cluster
  fills read-only ID and shared directory; **None** leaves both empty. Does not
  create a new cluster ID and does not seed INI. When no clusters exist yet,
  shows **Create a cluster first…** (navigates to Clusters). Networking shows a
  live **Port conflicts** alert vs the rest of the fleet (same helper as
  backend save/start; create suggests non-conflicting ports among NewGen profiles —
  see #55 / `src/shared/port-suggest.ts`).
- **Edit server:** free-text `clusterId` / browse `clusterDir` (unchanged); same
  live port-conflict preview when fleet profiles are passed in.
- Clusters workspace: create a brand-new cluster ID + directory on one or more
  stopped servers (#42); add or remove stopped servers from an existing cluster
  in the detail panel (#41); edit optional cluster INI templates (#88); promote
  or restore a stopped member against the template, or seed on add (#89).
- Onboarding checklist: play experience + install files only (cluster and ports
  are set on Create / Edit, not duplicated here).

## Operator workflow

1. Pick one shared Windows folder for ARK cluster storage.
2. Create the cluster from **Clusters → Create cluster**, or join an existing
   one while creating a server (#178), or by setting the same `clusterId` /
   `clusterDir` on edit.
3. Add more stopped servers from the cluster detail **Add servers** action, or
   remove stopped servers with **Remove** (does not delete transfer files).
4. Optionally create a cluster **INI template** for shared settings (not ports /
   session identity — those stay per server). Promote a known-good member into
   the template, restore a member from it, or seed new members when adding them
   — choosing Game.ini and/or GameUserSettings.ini each time (#181).
5. Ensure distinct game / query / RCON ports across servers.
6. Prefer matching CurseForge mod Project ID lists if players transfer mod items.
7. Open **Clusters** (compliance refreshes on open); fix any `error` issues
   before relying on transfers in-game. Repeat the live checklist in
   [spikes/22-cluster-live-transfers.md](spikes/22-cluster-live-transfers.md)
   after cluster-dir or launch-arg changes if you need to reconfirm ASA itself.

## Constraints and non-goals

- **No live transfer probe in the app** — reports are static profile math only.
  In-game transfers were validated once on a real host (#22); see
  [spikes/22-cluster-live-transfers.md](spikes/22-cluster-live-transfers.md).
- **No persistence** of reports — recomputed on each `cluster:check`.
- **No filesystem check** that `clusterDir` exists or is writable.
- **No bulk template apply** in this doc’s #89 / #181 surface — multi-member
  apply is #90 (deferred).
- Product target is **Windows**; path validation and ASA cluster dirs assume
  Windows-style absolute paths.

## Troubleshooting

| Symptom                                           | Likely cause                                 | What to do                                                     |
| ------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------- |
| Cluster missing from Clusters list                | Server has `clusterDir` but null `clusterId` | Set both fields; reopen Clusters                               |
| `ok: false` / different directories               | Typo or per-server dirs                      | Align `clusterDir` on every member                             |
| Port conflict error                               | Overlapping ports inside the cluster         | Change ports on one member                                     |
| Warning: only one server                          | Only one server tagged with that ID          | Add another server or ignore if intentional                    |
| Warning: different mod lists                      | Divergent `mods` arrays                      | Align Project IDs if transfers matter                          |
| Launch missing `-clusterid=`                      | One of ID/dir is null                        | Both required for the CLI trio                                 |
| Save rejected                                     | `clusterId` set without `clusterDir`         | Provide a Windows absolute cluster path                        |
| Template missing ports / SessionName / ActiveMods | By design — profileSync + ASE-legacy keys    | Set identity/ports on each profile; ASA mods on the Mods panel |

## Tests and visual review

| Artifact                                                                       | Coverage                                                                                                                                      |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/compliance.test.ts`                                                | Ready cluster, ignore unclustered, single-server warning, dir mismatch, port conflict, mod mismatch                                           |
| `src/renderer/src/features/clusters/ClustersPage.test.tsx`                     | Empty / ready / broken UI, dir-without-id copy, create-cluster wizard, add/remove membership, INI template modal, promote/restore/seed        |
| `src/renderer/src/features/clusters/components/ClusterTributePanel/*.test.tsx` | Tribute drift/missing display, stopped-member preview/apply, per-map-only write behavior                                                      |
| `src/renderer/src/features/clusters/tributeModel.test.ts`                      | Catalog defaults, sparse-template seed re-reads, missing/different values, expiration and slot validation                                     |
| `tests/unit/create-cluster-model.test.ts`                                      | Eligibility, ID/dir validation, create input                                                                                                  |
| `tests/unit/membership-model.test.ts`                                          | Add/remove eligibility, join ports, leave input                                                                                               |
| `tests/unit/newgen-owned-ini-keys.test.ts`                                     | Owned-key strip / match                                                                                                                       |
| `tests/unit/cluster-ini-template.test.ts`                                      | Template repo/service CRUD + validation                                                                                                       |
| `tests/unit/ini-compose.test.ts`                                               | Template↔member composition + secret redaction                                                                                                |
| `tests/unit/cluster-ini-template-apply.test.ts`                                | Restore/promote/seed commit + selective files (#181) + failure preservation                                                                   |
| `tests/unit/known-cluster-options.test.ts`                                     | Fleet `{clusterId, clusterDir}` picker options (#178)                                                                                         |
| `src/renderer/src/features/servers/components/ServerForm/ServerForm.test.tsx`  | Create Cluster select (None / join) + empty-fleet CTA; edit keeps free-text Cluster ID + PathField dir (#178 / #222); port-conflict preview   |
| `node scripts/e2e-clusters-membership.cjs`                                     | Playwright create (PathField Browse stub) → add → remove membership; tribute-panel screenshot/overflow matrix at HD / Full HD / QHD (Windows) |
| `node scripts/visual-clusters.cjs`                                             | Playwright sidebar → Clusters compliance UI                                                                                                   |

Visible Clusters UI changes still follow [visual-testing.md](visual-testing.md)
(HD / Full HD / QHD).
