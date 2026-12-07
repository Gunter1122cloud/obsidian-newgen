import { existsSync, renameSync, rmSync } from "node:fs";
import { asaApiCoreDllPath, asaApiVersionDllDisabledPath, asaApiVersionDllPath } from "./asa-api-paths";

export type AsaApiInjectMode = "off" | "versionDll" | "loader";

/** Resolve on-disk inject mode from profile flags (#243). */
export function resolveAsaApiInjectMode(profile: { useAsaApi?: boolean; useAsaApiLoader?: boolean }): AsaApiInjectMode {
  if (profile.useAsaApi !== true) return "off";
  if (profile.useAsaApiLoader === true) return "loader";
  return "versionDll";
}

/**
 * Keep Version.dll mutually exclusive with AsaApiLoader starts.
 * Official AsaApiLoader release notes: do not leave Version.dll active when
 * using AsaApiLoader.exe.
 *
 * When both the active and YARK-off copies exist (e.g. Install extracted a fresh
 * Version.dll while a parked copy remained), prefer the active file — never
 * delete the fresh DLL in favor of a stale park.
 */
/**
 * What the sync did, so callers can tell the operator (audit N-M7):
 * - `parked`: Version.dll was renamed to `.yark-off`
 * - `restored`: a parked copy was put back
 * - `left-foreign`: AsaApi is off and Version.dll does not look like the
 *   AsaApi loader (no ArkApi\AsaApi.dll), so it was left alone
 */
export type AsaApiVersionDllSyncResult = "none" | "parked" | "restored" | "left-foreign";

export function syncAsaApiVersionDll(installDir: string, mode: AsaApiInjectMode): AsaApiVersionDllSyncResult {
  const active = asaApiVersionDllPath(installDir);
  const disabled = asaApiVersionDllDisabledPath(installDir);

  if (mode === "versionDll") {
    if (existsSync(active)) {
      if (existsSync(disabled)) {
        rmSync(disabled, { force: true });
      }
      return "none";
    }
    if (existsSync(disabled)) {
      renameSync(disabled, active);
      return "restored";
    }
    throw new Error(
      `version.dll was not found at ${active}. Install AsaApi from the AsaApi tab (includes the Version.dll loader).`,
    );
  }

  // off or loader — side-load must not fire when starting ArkAscendedServer.exe
  if (!existsSync(active)) return "none";
  if (mode === "off" && !existsSync(asaApiCoreDllPath(installDir))) {
    // Not the AsaApi loader (or AsaApi was installed by hand elsewhere): an
    // AsaApi-off profile has no reason to touch someone else's Version.dll.
    return "left-foreign";
  }
  if (existsSync(disabled)) {
    // Stale park + fresh extract: drop the park, then park the active copy.
    rmSync(disabled, { force: true });
  }
  renameSync(active, disabled);
  return "parked";
}

/** Sync Version.dll from profile Load-on-Start / loader flags (#243). */
export function syncAsaApiVersionDllForProfile(
  installDir: string,
  profile: { useAsaApi?: boolean; useAsaApiLoader?: boolean },
): AsaApiVersionDllSyncResult {
  return syncAsaApiVersionDll(installDir, resolveAsaApiInjectMode(profile));
}
