import { resolveServerInstallDir } from "@shared/server/server-install-path";
import {
  DEFAULT_GAME_PORT,
  DEFAULT_QUERY_PORT,
  DEFAULT_RCON_PORT,
  suggestNextPortTriplet,
} from "@shared/server/port-suggest";
import { KNOWN_MAPS, type ModMetadata, type ServerProfile, type ServerProfileInput } from "@shared/types";

export interface ServerFormState {
  name: string;
  map: string;
  mapModId: string | null;
  mapSaveFolder: string | null;
  installDir: string;
  sessionName: string;
  maxPlayers: string;
  gamePort: string;
  queryPort: string;
  rconPort: string;
  serverPassword: string;
  adminPassword: string;
  clusterId: string;
  clusterDir: string;
  autoStart: boolean;
  mods: string[];
  disabledMods: string[];
  modMetadataCache: Record<string, ModMetadata>;
}

/** Create-time port suggestion metadata for honest UI copy (#55). */
export type CreatePortSuggestion = {
  offset: number;
  exhausted: boolean;
};

export function resolveCreatePortFields(
  fleetProfiles: ReadonlyArray<Pick<ServerProfile, "id" | "name" | "gamePort" | "queryPort" | "rconPort">> = [],
): {
  gamePort: string;
  queryPort: string;
  rconPort: string;
  suggestion: CreatePortSuggestion;
} {
  const suggested = suggestNextPortTriplet({ profiles: fleetProfiles });
  if (suggested === null) {
    return {
      gamePort: String(DEFAULT_GAME_PORT),
      queryPort: String(DEFAULT_QUERY_PORT),
      rconPort: String(DEFAULT_RCON_PORT),
      suggestion: { offset: 0, exhausted: true },
    };
  }
  return {
    gamePort: String(suggested.gamePort),
    queryPort: String(suggested.queryPort),
    rconPort: String(suggested.rconPort),
    suggestion: { offset: suggested.offset, exhausted: false },
  };
}

export function toServerFormState(
  profile: ServerProfile | null,
  defaultBaseFolder?: string | null,
  preferredCluster?: { clusterId: string; clusterDir: string } | null,
  createPorts?: {
    gamePort: string;
    queryPort: string;
    rconPort: string;
  },
): ServerFormState {
  if (profile === null) {
    const base = defaultBaseFolder?.trim() ?? "";
    const ports = createPorts ?? resolveCreatePortFields([]);
    return {
      name: "",
      map: KNOWN_MAPS[0],
      mapModId: null,
      mapSaveFolder: null,
      installDir: base,
      sessionName: "",
      maxPlayers: "70",
      gamePort: ports.gamePort,
      queryPort: ports.queryPort,
      rconPort: ports.rconPort,
      serverPassword: "",
      adminPassword: "",
      clusterId: preferredCluster?.clusterId ?? "",
      clusterDir: preferredCluster?.clusterDir ?? "",
      autoStart: false,
      mods: [],
      disabledMods: [],
      modMetadataCache: {},
    };
  }

  return {
    name: profile.name,
    map: profile.map,
    mapModId: profile.mapModId ?? null,
    mapSaveFolder: profile.mapSaveFolder ?? null,
    installDir: profile.installDir,
    sessionName: profile.sessionName,
    maxPlayers: String(profile.maxPlayers),
    gamePort: String(profile.gamePort),
    queryPort: String(profile.queryPort),
    rconPort: String(profile.rconPort),
    serverPassword: profile.serverPassword ?? "",
    adminPassword: profile.adminPassword,
    clusterId: profile.clusterId ?? "",
    clusterDir: profile.clusterDir ?? "",
    autoStart: profile.autoStart,
    mods: profile.mods ?? [],
    disabledMods: profile.disabledMods ?? [],
    modMetadataCache: profile.modMetadataCache ?? {},
  };
}

function sameIdList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/**
 * Put the operator's form edits on top of the latest saved profile.
 *
 * The workspace form is not remounted when mods, cluster, or auto-start change
 * elsewhere (Mods tab, cluster modals), so its own copy of those fields can be
 * stale. A field the operator did not touch takes the latest value; for the mod
 * lists only the form's own adds, removes, and enable/disable flips are applied.
 */
export function rebaseServerFormOnLatest(
  state: ServerFormState,
  baseline: ServerFormState,
  latest: ServerFormState,
): ServerFormState {
  const next = { ...latest };
  const scalarKeys = (Object.keys(state) as Array<keyof ServerFormState>).filter(
    (key) => key !== "mods" && key !== "disabledMods" && key !== "modMetadataCache",
  );
  for (const key of scalarKeys) {
    if (state[key] !== baseline[key]) {
      (next as Record<string, unknown>)[key] = state[key];
    }
  }

  const modsTouched =
    !sameIdList(state.mods, baseline.mods) ||
    !sameIdList(state.disabledMods, baseline.disabledMods) ||
    state.modMetadataCache !== baseline.modMetadataCache;
  if (!modsTouched) return next;

  const baseMods = new Set(baseline.mods);
  const formMods = new Set(state.mods);
  const removed = new Set(baseline.mods.filter((id) => !formMods.has(id)));
  const added = state.mods.filter((id) => !baseMods.has(id));
  const mods = [...latest.mods.filter((id) => !removed.has(id))];
  for (const id of added) {
    if (!mods.includes(id)) mods.push(id);
  }

  const baseDisabled = new Set(baseline.disabledMods);
  const formDisabled = new Set(state.disabledMods);
  const disabled = new Set(latest.disabledMods);
  for (const id of state.mods) {
    const wasDisabled = baseMods.has(id) ? baseDisabled.has(id) : null;
    const isDisabled = formDisabled.has(id);
    if (wasDisabled === isDisabled) continue;
    if (isDisabled) disabled.add(id);
    else disabled.delete(id);
  }
  const modSet = new Set(mods);
  const modMetadataCache: Record<string, ModMetadata> = { ...latest.modMetadataCache };
  for (const id of added) {
    const detail = state.modMetadataCache[id];
    if (detail !== undefined) modMetadataCache[id] = detail;
  }
  for (const id of Object.keys(modMetadataCache)) {
    if (!modSet.has(id)) delete modMetadataCache[id];
  }
  return {
    ...next,
    mods,
    disabledMods: [...disabled].filter((id) => modSet.has(id)),
    modMetadataCache,
  };
}

export function serverFormToInput(
  state: ServerFormState,
  isCreate: boolean,
  initial: ServerProfile | null,
): ServerProfileInput {
  const name = state.name.trim();
  const baseOrInstall = state.installDir.trim();
  return {
    name,
    map: state.map.trim(),
    mapModId: state.mapModId,
    mapSaveFolder: state.mapSaveFolder,
    installDir: isCreate ? resolveServerInstallDir(baseOrInstall, name) : baseOrInstall,
    sessionName: state.sessionName.trim(),
    maxPlayers: parseOptionalMaxPlayers(state.maxPlayers),
    gamePort: Number(state.gamePort),
    queryPort: Number(state.queryPort),
    rconPort: Number(state.rconPort),
    serverPassword: state.serverPassword.trim().length > 0 ? state.serverPassword.trim() : null,
    adminPassword: state.adminPassword,
    clusterId: state.clusterId.trim().length > 0 ? state.clusterId.trim() : null,
    clusterDir: state.clusterDir.trim().length > 0 ? state.clusterDir.trim() : null,
    extraArgs: initial?.extraArgs ?? [],
    structuredLaunchArgs: initial?.structuredLaunchArgs ?? {},
    mods: state.mods,
    disabledMods: state.disabledMods,
    modMetadataCache: state.modMetadataCache,
    autoStart: state.autoStart,
    useAsaApi: initial?.useAsaApi === true,
    useAsaApiLoader: initial?.useAsaApiLoader === true,
  };
}

/** Empty / NaN → 0 (omit -WinLiveMaxPlayers; ASA then defaults to 70). */
export function parseOptionalMaxPlayers(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return 0;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : 0;
}
