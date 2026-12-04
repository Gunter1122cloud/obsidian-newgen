# Mods (workspace CurseForge load order)

Per-server CurseForge Project ID inventory for ASA dedicated servers: discover /
add by ID or ASA mod URL, enable/disable without dropping IDs, mark **passive**
(load data, no spawns → `-passivemods=`), drag load order, and emit `-mods=` on
launch for **enabled, non-passive** IDs only.

Worker abuse controls and URL ownership:
[curseforge-proxy.md](curseforge-proxy.md). Custom map packs (`mapModId`) and
Start blockers: [server-lifecycle.md](server-lifecycle.md#custom--modded-maps-65-phase-1).
Research archive: [spikes/65-modded-asa-maps.md](spikes/65-modded-asa-maps.md).

## Intent

- Keep mod identity on the **profile** (`mods` / `disabledMods`), not in INI.
  `syncProfileSettingsToIni` never writes mods — ASA receives them via `-mods=`.
- Resolve display metadata through the CurseForge **proxy Worker**. The Electron
  app never holds a CurseForge API key.
- Allow operators to stage mods **disabled** (new adds start disabled) so load
  order can be prepared before a restart.
- Dedicated servers with the default `-ServerPlatform=ALL` cannot load Custom
  Cosmetics / PC-only mods; CFCore then logs “Not all mods were installed” and
  ASA may exit. Runtime + `server_crashed` Events surface that (#326).
- Persist Mods and Launch edits as **narrow patches** (`servers:update-patch`) so
  concurrent panel saves merge instead of last-write-wins (#209).

## Module map

| Role                                       | Path                                                                                                                       |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Metadata client                            | `src/backend/domains/mods/mods-service.ts`                                                                                 |
| Offline / unit mock catalog                | `src/backend/domains/mods/mock-mod-catalog.ts`                                                                             |
| Add-input parse / batched URL resolve      | `src/shared/mod-add-input.ts`                                                                                              |
| Proxy URL normalize + not-configured error | `src/shared/mods/curseforge-proxy-url.ts`                                                                                  |
| Build-time official URL inject             | `src/shared/mods/curseforge-proxy-build-url.ts`                                                                            |
| Launch `-mods=`                            | `src/backend/domains/instances/launch-args.ts`                                                                             |
| Map-mod category / token heuristics        | `src/shared/asa/map-token-suggest.ts`, `src/shared/asa/map-identity.ts`                                                    |
| Profile patch merge                        | `src/shared/server/server-profile.ts`                                                                                      |
| Workspace UI                               | `…/ServerModsPanel/*` (`AppSurfaceCard` shell, Discover `SearchField`, `serverModsModel.ts`, `serverModsListMutations.ts`) |
| Load-order table                           | `ServerModsTable.tsx` via [NewGenDataTable](datatable.md)                                                                  |
| Local `{projectId}_{fileId}` folders       | `src/backend/domains/mods/asa-mod-local-files.ts` (list / delete; Explorer open in IPC)                                    |
| Enrich on create / full update / patch     | `src/main/ipc-handlers.ts` → `ModsService.enrichNewServerMods`                                                             |
| IPC                                        | `mods:*` channels in `src/shared/ipc.ts` (+ Zod in `channel-schemas.ts`)                                                   |

## Profile fields

| Field              | Storage            | Meaning                                                                                                        |
| ------------------ | ------------------ | -------------------------------------------------------------------------------------------------------------- |
| `mods`             | SQLite JSON array  | Configured Project IDs in **load order**                                                                       |
| `disabledMods`     | SQLite JSON array  | Subset of `mods` omitted from `-mods=`                                                                         |
| `passiveMods`      | SQLite JSON array  | Subset of enabled `mods` emitted only on `-passivemods=` (load data, no spawns); passive implies enabled       |
| `modMetadataCache` | SQLite JSON object | Last known `ModMetadata` per ID (name, thumb, capped screenshot URLs, description when fetched, categories, …) |
| `mapModId`         | column (nullable)  | Linked Maps pack for custom `map` — **not** managed on the Mods tab; set under Server Information → Map        |

`disabledMods` entries that are not in `mods` are stripped on enrich/persist.
`passiveMods` entries that are not enabled `mods` are stripped too — disabling a
row clears its passive mark, and nothing is allowed on both `-mods=` and
`-passivemods=`.

## Operator workflows

Workspace → **Mods** has two views (`SegmentedControl`):

### Server (inventory)

1. Rows follow profile load order (`NewGenDataTable` + drag handle).
2. **Header quick actions** (Server view): **IDs** menu copies All / Enabled
   (`-mods=`) / Disabled Project IDs (comma-separated, load order). Paste a list
   into **Add** (same field). **Enable all** clears `disabledMods`, **Disable
   all** stages every configured ID, and **Remove all disabled** (confirm, same
   copy as single Remove) drops the disabled IDs from `mods` / `disabledMods`
   and clears their cache entries. Each bulk write is **one**
   `servers:update-patch`; the buttons are disabled while a write is in flight
   or the list is empty. Enabling several Maps mods shows **one** aggregated map
   toast, not one per row (#634, #637).
   While one or more inventory rows are checked, the header bulk buttons are
   **replaced in place** by **Enable** / **Disable** / **Remove** (same icons as
   the all-actions; Remove stays red) and an icon **Clear** selection. Status
   counts (**N selected** · active · disabled) sit on one line under those
   actions, right-aligned. **IDs** stays (including **Copy selected**); Enable
   all / Disable all / Remove all disabled return when the selection clears.
   Still one patch per enable/disable/remove; drag stays off while the write
   runs; selection clears on view switch, server switch, successful remove, or
   when a refresh drops those IDs (#635).
3. **Toolbar + inventory filters**. With mods on the list, **Add** (compact) and
   **Find** / **Status** share one row — Add left, filters right. Empty inventory
   keeps a prominent Add with the full paste help; compact Add exposes that help
   via an info tooltip. Status is a fixed-height combobox (Enabled / Disabled /
   Passive). Filters narrow visible rows only; header counts stay the full
   inventory. Drag stays in the layout but is disabled while a filter hides rows
   (toolbar **Clear** / handle tooltip); clearing restores load-order drag (#636).
4. **Enable / disable** toggles membership in `disabledMods` (ID stays in `mods`).
   Disabled rows use a quieter background so the switch stays the control; the
   header also shows how many IDs are disabled when any are staged off Start.
   The Mod column shows one CurseForge category under the name (Maps uses
   attention color; extra tags collapse to **+N** with a hover list).
   Remaining tags stay in the detail drawer.
5. **Passive** (row action icon, row context menu, and detail drawer) toggles
   membership in `passiveMods` for **enabled** rows. Passive mods load their data
   with functionality disabled (cluster transfer / no spawns): the row shows a
   **Passive** badge and the ID moves from `-mods=` to `-passivemods=`. A disabled
   row cannot be marked passive — enable it first (#509).
6. **Remove** drops the ID from `mods` / `disabledMods` / `passiveMods` and clears
   its cache entry (confirm dialog). Row context also offers **Copy Project ID**
   and **Copy CurseForge URL** (#634).
7. **Open local folder** (row **More actions** kebab, context menu, and detail
   drawer) opens every matching `{projectId}_{fileId}` directory under both ASA
   `Mods/83374` trees in File Explorer (`mods:open-local-folder`). Disabled until
   `mods:list-local-presence` finds folders for that Project ID. NewGen never
   downloads mod bytes (#702).
8. **Clear downloaded files** (kebab, context menu, and detail drawer) deletes
   those local folders after confirm so the next Start lets ASA fetch them again
   (`mods:redownload-local-files`). It does **not** download now — only clears
   disk. Disabled when no local folders exist, or while this server or another
   profile on the same install is active/ops-locked. Presence refreshes after
   Stop and after Clear. The Project ID stays on the list (#702).
9. Column sort is **view-only** — clear sort before drag-reorder (drag disabled
   while sorted, filtered, or while any row mutation / reorder persist is busy).
   Without drag: row **More actions** kebab and context menu offer **Move to top /
   up / down / bottom**, **Alt+↑/↓** on a focused row moves load order, and
   **Apply sort as load order** writes the current column order into `mods` in
   one patch then returns to load-order view (disabled while a filter is active).
   The actions column keeps shortcuts: Discover is **Add**, View details, and
   Open CurseForge (no kebab); Server keeps View details, kebab, and Remove. On
   Server, kebab and right-click share the same full action list (#638).
10. Detail drawer / Open on CurseForge uses cached metadata or
    `mods:get-by-reference`; external open is fail-closed to a validated ASA
    CurseForge mod URL (`mods:open-curseforge`). Configured mods can also be
    enabled/disabled, marked passive/active, opened locally, cleared on disk, and
    removed from the drawer (same persist as the table). Discover inspect can
    **Add to this server** (same persist as table Add; starts disabled). Maps packs
    show a launch-token hint in the drawer; NewGen does not change `map` /
    `mapModId` from that surface.

### Discover

1. Opening **Discover mods** browses the ASA catalog (empty query, popularity
   sort) via `mods:search`. Category / sort / page use the same IPC with
   `classId` / `categoryId` / `sortField` / `sortOrder` / `index` / `pageSize`.
2. Categories load from `mods:list-categories` (Worker `GET /v1/categories`).
   IDs come from CurseForge — NewGen does not invent them. If the Worker is older
   than this route, Discover still browses/searches; Category stays **All** only.
3. Text search stays a **Submit** flow (`SearchField` in-field search icon /
   Enter), not live-as-you-type.
4. Catalog order is **column sort** on the table (Name / Downloads / Updated) —
   each click re-queries CurseForge for the full result set, not only the page.
   **Clear sort** restores Popularity descending (default browse).
5. **Hide already added** (checkbox, off by default) filters configured rows out
   of the **current CurseForge page** without a re-query (#639). Pagination still
   walks the full catalog; a page can look sparse or empty when every result on
   it is already configured. Turning the checkbox off shows them again.
6. Add resolves the row through `mods:get-by-reference`, then persists. New IDs
   start disabled (same toast as Add by URL).
7. Switching Server ↔ Discover keeps the last Discover query / category / sort /
   page for this server session (Discover stays mounted after the first visit).
   Changing servers resets it.

A dismissible **Project ID vs Discover** hint explains that Discover is search
and Add by ID is paste — operators can close it for this PC.

### Add by Project ID / URL

Project IDs and/or ASA CurseForge mod URLs separated by commas, whitespace, or
newlines (`parseModAddInput` / `prepareModAddApply`). URLs resolve in batches of
**5** (`MOD_ADD_URL_BATCH_SIZE`) with progress UI; each successful batch
persists immediately so a partial import is not lost.

**New IDs start disabled.** After Add, NewGen toasts **Mod Added** (at most two of
those toasts stay on screen; a third add dismisses the oldest). Re-adding an
already-configured ID keeps its enable state and refreshes cache when metadata
is returned.

When CurseForge (or the proxy) cannot return a usable ASA page for a **numeric
Project ID**, Add does not write yet. An attention alert offers **Add Project
ID**: the ID is stored with no metadata cache entry, starts disabled, and shows
as **Project {id}** / **No CurseForge page yet** with a **No page** badge. Start
still emits the ID once enabled. Explicit non-ASA pages and non-numeric tokens
do not get that action. The detail drawer can **Check CurseForge again** to fill
metadata when a page appears (#698). Ordinary create / update / mods patch still
reject unresolved new IDs unless the write includes `allowUnverifiedModIds`.

**Import install** (#254)
discovers Project IDs from
`ShooterGame/Binaries/Win64/ShooterGame/Mods/83374/{projectId}_{fileId}/`
(and optionally top-level `ShooterGame/Mods/83374/`), then persists them all in
`mods` + `disabledMods` until the operator enables them here. The import review
step batch-fetches CurseForge names via `mods:get-many` when the proxy is
configured (IDs without metadata still import). Its scan section has an
**Enable all imported mods** toggle so the scanned IDs import enabled
(`disabledMods` empty) instead of staged disabled (#637). **On by default**;
turn it off to stage the scan disabled.

### Maps mods (#192)

Enabling a mod whose metadata categories match `/\bmaps?\b/i` shows a toast:
map is **unchanged**; pick under Server Information → Map → **Mod Maps**,
**Search Maps…**, or **Custom…** when inference failed. The detail drawer
shows the same guidance (and the inferred token when
`suggestMapTokenFromMetadata` finds one) without writing `map` / `mapModId`.
If no launch token can be inferred, NewGen may re-fetch metadata
(Worker description) to enrich the cache, then still leave map selection to the
operator. Operator copy says **map mod** (singular), not “pack”.

### Detail drawer inspect (#342)

Opening mod details (`mods:get-by-reference` / get-by-id) can show:

- A **screenshot slider** (`@mantine/carousel`) when the Worker forwarded capped
  HTTPS screenshot URLs from CurseForge Get Mod (hidden when empty; click
  enlarges in a Modal).
- A clamped plain-text **description** when the Worker returned stripped text
  (all mods on get-by-id; Maps-only on batch; null on search). No HTML render.

The extra `/description` upstream call runs only when something invokes
get-by-id (`mods:get-by-reference`) — drawer inspect, add-by-URL, catalog add,
etc. Batch profile refresh and search do **not** fetch long descriptions for
every mod, so browsing the table without opening the drawer does not burn quota.

`buildLaunchArgs` splits `profile.mods` with `disabledMods` / `passiveMods`:

```text
-mods=<enabledId1>,<enabledId2>,...
-passivemods=<passiveId1>,<passiveId2>,...
```

Order matches the `mods` array in both buckets. Empty set → no flag. Any ID
marked passive is emitted **only** on `-passivemods=`; it is removed from
`-mods=` even when a legacy/manual `-passivemods=` or extra arg would also list
it. Once the profile declares passive mods, NewGen strips conflicting manual
`-passivemods=` tokens from structured Launch / extra args so the Mods tab is the
single source of truth (#509).

The Launch tab no longer offers a `-passivemods=` field — the Mods tab owns it.
Schema migration **29** promotes any saved selection into `passive_mods` before
removing it (same one-shot pattern as the `-WinLiveMaxPlayers` → `max_players`
backfill), so upgrading servers keep their passive mods. IDs that are not in
`mods`, or are disabled, are dropped. Hand-typed `-passivemods=` extra args are
left as-is.

Example (logical argv fragment):

```text
"TheIsland_WP"?SessionName="MyServer" -port=7777 -WinLiveMaxPlayers=70 -ServerPlatform=ALL -mods=929420,947033 -passivemods=962796
```

## Metadata resolution

`ModsService.getBaseUrl()` precedence (no silent fallback to a committed Worker
URL in source):

1. `process.env.NEWGEN_CURSEFORGE_PROXY_URL` (non-empty → normalize or throw)
2. Constructor `baseUrl` (tests / DI)
3. Build-injected `BUILD_CURSEFORGE_PROXY_URL` (release bake; empty in local
   source builds without env)

Malformed non-empty values throw. Missing endpoint →
`MetadataServiceNotConfiguredError` (`METADATA_SERVICE_NOT_CONFIGURED`). Existing
configured IDs still launch; search / refresh / new-ID enrich need an endpoint.

| Method           | Worker route                    | Notes                                            |
| ---------------- | ------------------------------- | ------------------------------------------------ |
| `getMod`         | `GET /v1/mods/:id`              |                                                  |
| `getMods`        | `POST /v1/mods`                 | Returns only resolved items; skipped IDs omitted |
| `search`         | `GET /v1/mods/search`           | Forwards classId/categoryId/sort/index/pageSize  |
| `listCategories` | `GET /v1/categories`            | ASA classes/categories (#297)                    |
| `getByReference` | ID → get; ASA URL/slug → search | Rejects non-ASA CurseForge URLs                  |

`useMockCatalog: true` serves `MOCK_MOD_CATALOG` (unit tests). Production main
leaves this false.

IPC accepts an optional `forceRefresh` boolean on get/get-many; `ModsService`
currently ignores it (Worker Cache-API still applies on the edge).

### Enrich on write

`enrichNewServerMods` runs on create, full `servers:update`, and
`servers:update-patch` (mods group):

- **New** Project IDs must be numeric (no leading zeros) and Worker-resolvable
  as ASA mods; client-supplied cache for new IDs is **not** trusted.
- Exception: `allowUnverifiedModIds` on a mods patch (#698) stages those new IDs
  without Worker metadata (operator-confirmed Add Project ID only). Other new
  IDs in the same write still require resolution.
- Existing IDs keep prior cache without re-fetch (offline / legacy edits).
- Cache keys not in the configured list are pruned.

## Persist path (#209)

Mods panel writes:

```ts
window.api.updateServerPatch(serverId, {
  group: "mods",
  mods,
  disabledMods,
  passiveMods,
  modMetadataCache,
});
```

Main merges the patch onto the latest SQLite profile inside
`instances.withProfileWrite` / `updateWithPrepare`, then re-runs enrich. Launch
panel uses `group: "launch"` the same way so Launch and Mods do not clobber each
other.

## IPC surface

| Channel                 | Preload API                                 |
| ----------------------- | ------------------------------------------- |
| `mods:get`              | `getModMetadata(modId, forceRefresh?)`      |
| `mods:get-many`         | `getModsMetadata(modIds, forceRefresh?)`    |
| `mods:search`           | `searchMods(query, options?)`               |
| `mods:list-categories`  | `listModCategories()`                       |
| `mods:get-by-reference` | `getModByReference(ref)`                    |
| `mods:open-curseforge`  | `openCurseForgeMod(url)`                    |
| `servers:update-patch`  | `updateServerPatch(id, patch)` (mods group) |

Args are Zod-validated — [ipc-validation.md](ipc-validation.md).

## Related surfaces

| Topic                                     | Doc / location                                                                      |
| ----------------------------------------- | ----------------------------------------------------------------------------------- |
| Proxy rate limits, cache, secret rotation | [curseforge-proxy.md](curseforge-proxy.md)                                          |
| Custom map Start blockers / `mapModId`    | [server-lifecycle.md](server-lifecycle.md)                                          |
| Copy mods between profiles                | [config-transfer.md](config-transfer.md) (mods category; map identity never copied) |
| Cluster compliance hint on mod lists      | [clusters.md](clusters.md)                                                          |
| Table UX contract                         | [datatable.md](datatable.md)                                                        |
| Public operator guide                     | website `docs/mods.mdx`                                                             |

## Pitfalls

- **No key in the desktop app.** Point local/dev builds at a Worker with
  `NEWGEN_CURSEFORGE_PROXY_URL`; do not embed Overwolf secrets in Electron.
- **New mods are disabled** until the operator enables them — easy to miss when
  checking the Launch command preview.
- **Column sort or inventory filter blocks drag.** Clear sort / Clear filter to
  edit load order; view sort and filters never mutate `mods`.
- **Batch get is partial.** Callers that need every ID must compare result length
  to the request (enrich already fails hard on missing new IDs).
- **Not-configured vs hard errors.** UI treats the not-configured message as a
  warning so inventory stays usable offline; other proxy failures surface as
  errors.
- **Open external is ASA-only.** Non-ASA CurseForge URLs are rejected before
  `shell.openExternal`.
- **Map toast ≠ map change.** Enabling a Maps mod never writes `map` /
  `mapModId`; Start still enforces identity rules on the Server / Launch path.

## Verification

```bash
npm test -- tests/unit/mods-service.test.ts
npm test -- src/renderer/src/features/server-workspace/components/ServerModsPanel
npm run typecheck
```

Also covered by shared patch / map-identity unit tests and workspace panel tests
under `ServerModsPanel/*.test.*`.
