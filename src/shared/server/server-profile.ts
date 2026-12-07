import type { ServerProfile, ServerProfileInput, ServerProfilePatch } from "../types";

/** Convert a persisted profile to create/update input (drops generated fields). */
export function serverProfileToInput(server: ServerProfile): ServerProfileInput {
  return {
    name: server.name,
    map: server.map,
    mapModId: server.mapModId ?? null,
    mapSaveFolder: server.mapSaveFolder ?? null,
    installDir: server.installDir,
    sessionName: server.sessionName,
    maxPlayers: server.maxPlayers,
    gamePort: server.gamePort,
    queryPort: server.queryPort,
    rconPort: server.rconPort,
    serverPassword: server.serverPassword,
    adminPassword: server.adminPassword,
    clusterId: server.clusterId,
    clusterDir: server.clusterDir,
    extraArgs: server.extraArgs,
    structuredLaunchArgs: server.structuredLaunchArgs ?? {},
    mods: server.mods,
    disabledMods: server.disabledMods ?? [],
    passiveMods: server.passiveMods ?? [],
    modMetadataCache: server.modMetadataCache ?? {},
    autoStart: server.autoStart,
    useAsaApi: server.useAsaApi === true,
    useAsaApiLoader: server.useAsaApiLoader === true,
  };
}

/**
 * Apply a field-group patch on top of the latest persisted profile.
 * Untouched groups are preserved from `existing` (server-side merge for #209).
 */
export function applyServerProfilePatch(existing: ServerProfile, patch: ServerProfilePatch): ServerProfileInput {
  const base = serverProfileToInput(existing);
  if (patch.group === "launch") {
    return {
      ...base,
      extraArgs: patch.extraArgs,
      structuredLaunchArgs: patch.structuredLaunchArgs,
    };
  }
  if (patch.group === "asaApi") {
    return {
      ...base,
      useAsaApi: patch.useAsaApi === true,
      useAsaApiLoader: patch.useAsaApiLoader === true,
    };
  }
  if (patch.group === "cluster") {
    return {
      ...base,
      clusterId: patch.clusterId,
      clusterDir: patch.clusterDir,
    };
  }
  if (patch.group === "identity") {
    return {
      ...base,
      sessionName: patch.sessionName,
      gamePort: patch.gamePort,
      queryPort: patch.queryPort,
      rconPort: patch.rconPort,
      adminPassword: patch.adminPassword,
      serverPassword: patch.serverPassword,
    };
  }
  return {
    ...base,
    mods: patch.mods,
    disabledMods: patch.disabledMods,
    passiveMods: normalizePassiveMods(patch.mods, patch.disabledMods, patch.passiveMods),
    modMetadataCache: patch.modMetadataCache ?? base.modMetadataCache,
  };
}

/**
 * Keep trimmed `disabledMods` within `mods`. Omitted
 * `disabledMods` defaults to every mod disabled — the create/stage default.
 * Import install passes `[]` when the operator opts to enable all (#637).
 */
export function normalizeDisabledMods(mods: readonly string[], disabledMods?: readonly string[] | null): string[] {
  const modSet = new Set(mods.map((id) => id.trim()));
  return [...new Set((disabledMods ?? mods).map((id) => id.trim()).filter((id) => modSet.has(id)))];
}

/**
 * Keep `passiveMods` within `mods` and outside `disabledMods` — passive implies
 * enabled, so a disabled ID can never stay passive (it is silently cleared).
 */
export function normalizePassiveMods(
  mods: readonly string[],
  disabledMods: readonly string[],
  passiveMods?: readonly string[] | null,
): string[] {
  const modSet = new Set(mods.map((id) => id.trim()));
  const disabledSet = new Set(disabledMods.map((id) => id.trim()));
  return [
    ...new Set((passiveMods ?? []).map((id) => id.trim()).filter((id) => modSet.has(id) && !disabledSet.has(id))),
  ];
}

export function isServerProfilePatch(value: unknown): value is ServerProfilePatch {
  if (value === null || typeof value !== "object") return false;
  const body = value as Record<string, unknown>;
  if (body.group === "launch") {
    return (
      Array.isArray(body.extraArgs) &&
      body.extraArgs.every((item) => typeof item === "string") &&
      body.structuredLaunchArgs !== null &&
      typeof body.structuredLaunchArgs === "object" &&
      !Array.isArray(body.structuredLaunchArgs)
    );
  }
  if (body.group === "mods") {
    return (
      Array.isArray(body.mods) &&
      body.mods.every((item) => typeof item === "string") &&
      Array.isArray(body.disabledMods) &&
      body.disabledMods.every((item) => typeof item === "string") &&
      Array.isArray(body.passiveMods) &&
      body.passiveMods.every((item) => typeof item === "string") &&
      (body.modMetadataCache === undefined ||
        (body.modMetadataCache !== null &&
          typeof body.modMetadataCache === "object" &&
          !Array.isArray(body.modMetadataCache))) &&
      (body.allowUnverifiedModIds === undefined ||
        (Array.isArray(body.allowUnverifiedModIds) &&
          body.allowUnverifiedModIds.every((item) => typeof item === "string")))
    );
  }
  if (body.group === "asaApi") {
    return typeof body.useAsaApi === "boolean" && typeof body.useAsaApiLoader === "boolean";
  }
  if (body.group === "identity") {
    return (
      typeof body.sessionName === "string" &&
      Number.isInteger(body.gamePort) &&
      Number.isInteger(body.queryPort) &&
      Number.isInteger(body.rconPort) &&
      typeof body.adminPassword === "string" &&
      (body.serverPassword === null || typeof body.serverPassword === "string")
    );
  }
  if (body.group === "cluster") {
    return (
      (body.clusterId === null || typeof body.clusterId === "string") &&
      (body.clusterDir === null || typeof body.clusterDir === "string")
    );
  }
  return false;
}
