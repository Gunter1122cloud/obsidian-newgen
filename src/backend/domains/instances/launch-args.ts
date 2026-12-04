import { join } from "node:path";
import type { ServerProfile } from "@shared/types";
import { buildMapUrlArg } from "@shared/asa/launch-map-url";
import { linkedOfficialMapModLaunchId } from "@shared/asa/map-identity";
import {
  argsIncludeServerPlatform,
  buildStructuredLaunchArgList,
  isManagedModListArg,
  isWinLiveMaxPlayersArg,
  resolveLaunchModLists,
  NEWGEN_DEFAULT_SERVER_PLATFORM_ARG,
  newGenClusterArgs,
  newGenModsArg,
  newGenPassiveModsArg,
  newGenPortArg,
  newGenWinLiveMaxPlayersArg,
} from "@shared/asa/structured-launch-options";

export { buildMapUrlArg } from "@shared/asa/launch-map-url";

/** Path to the dedicated server executable inside the install. */
export function serverBinaryPath(installDir: string): string {
  return join(installDir, "ShooterGame", "Binaries", "Win64", "ArkAscendedServer.exe");
}

/** Path to community AsaApiLoader.exe (same Win64 folder) (#243). */
function asaApiLoaderBinaryPath(installDir: string): string {
  return join(installDir, "ShooterGame", "Binaries", "Win64", "AsaApiLoader.exe");
}

/**
 * Executable NewGen should spawn for Start. When AsaApi is on and loader mode is
 * selected, prefers AsaApiLoader.exe; otherwise ArkAscendedServer.exe
 * (Version.dll inject when useAsaApi without loader).
 */
export function resolveLaunchBinaryPath(profile: ServerProfile): string {
  if (profile.useAsaApi === true && profile.useAsaApiLoader === true) {
    return asaApiLoaderBinaryPath(profile.installDir);
  }
  return serverBinaryPath(profile.installDir);
}

/** True for the ASA/Unreal map URL argument. */
export function isUnrealMapUrlArg(arg: string): boolean {
  return /SessionName=/.test(arg) && !arg.startsWith("-");
}

/**
 * Quote a Windows CreateProcess argument when it contains whitespace or quotes.
 * Leaves simple flags untouched. Map-URL tokens must bypass this function so
 * their map and SessionName quotes remain separate on ASA's raw command line.
 */
export function quoteWindowsArg(value: string): string {
  if (value.length === 0) {
    return '""';
  }
  if (!/[\s"]/.test(value)) {
    return value;
  }
  let quoted = '"';
  let backslashes = 0;

  for (const char of value) {
    if (char === "\\") {
      backslashes += 1;
      continue;
    }
    if (char === '"') {
      quoted += `${"\\".repeat(backslashes * 2 + 1)}"`;
      backslashes = 0;
      continue;
    }
    quoted += `${"\\".repeat(backslashes)}${char}`;
    backslashes = 0;
  }

  return `${quoted}${"\\".repeat(backslashes * 2)}"`;
}

/**
 * Builds the exact Windows lpCommandLine for CreateProcess, including a quoted
 * executable when needed and a literal map URL (`"Map"?SessionName="..."`).
 */
export function buildWindowsCreateProcessCommandLine(binaryPath: string, args: string[]): string {
  const parts: string[] = [quoteWindowsArg(binaryPath)];
  for (const arg of args) {
    if (isUnrealMapUrlArg(arg)) {
      parts.push(arg);
      continue;
    }
    parts.push(quoteWindowsArg(arg));
  }
  return parts.join(" ");
}

/**
 * Args for `spawn(exe, args, { windowsVerbatimArguments: true })`.
 * The map URL remains literal so ASA receives no extra outer quote pair.
 * Other arguments are quoted individually when Windows whitespace requires it.
 */
export function buildWindowsVerbatimSpawnArgs(args: string[]): string[] {
  return args.map((arg) => (isUnrealMapUrlArg(arg) ? arg : quoteWindowsArg(arg)));
}

/**
 * Builds launch arguments for ArkAscendedServer.exe (logical Unreal shape).
 *
 * Shape (ASA manager parity):
 * `"Map"?SessionName="..." -port=N -WinLiveMaxPlayers=N -ServerPlatform=ALL ...`
 *
 * On Windows, ProcessManager converts these with
 * {@link buildWindowsVerbatimSpawnArgs} and enables
 * `windowsVerbatimArguments`. This prevents Node from wrapping the complete
 * spaced map URL in another pair of quotes.
 */
export function buildLaunchArgs(profile: ServerProfile): string[] {
  const mapUrl = buildMapUrlArg(profile.map, profile.sessionName);
  const structuredArgs = buildStructuredLaunchArgList(profile.structuredLaunchArgs).filter(
    (arg) => !isWinLiveMaxPlayersArg(arg),
  );
  const extraArgs = profile.extraArgs.filter((arg) => !isWinLiveMaxPlayersArg(arg));
  let trailingArgs = [...structuredArgs, ...extraArgs];
  const args: string[] = [mapUrl, newGenPortArg(profile.gamePort)];
  if (profile.maxPlayers > 0) {
    args.push(newGenWinLiveMaxPlayersArg(profile.maxPlayers));
  }

  if (!argsIncludeServerPlatform(trailingArgs)) {
    args.push(NEWGEN_DEFAULT_SERVER_PLATFORM_ARG);
  }

  const { mods, passive } = resolveLaunchModLists(profile, trailingArgs);
  trailingArgs = trailingArgs.filter((arg) => !isManagedModListArg(arg));
  const mapModLaunchId = linkedOfficialMapModLaunchId({
    map: profile.map,
    mapModId: profile.mapModId,
  });
  if (mapModLaunchId !== null && mods.includes(mapModLaunchId)) {
    args.push(`-MapModID=${mapModLaunchId}`);
  }
  if (mods.length > 0) args.push(newGenModsArg(mods));
  if (passive.length > 0) args.push(newGenPassiveModsArg(passive));
  if (profile.clusterId !== null && profile.clusterDir !== null) {
    args.push(...newGenClusterArgs(profile.clusterId, profile.clusterDir));
  }
  args.push(...trailingArgs);
  return args;
}

/**
 * Formats the dedicated-server command line for UI/logs (logical quotes, not `\"`).
 * When `binaryPath` is set, prefixes the exe with Windows path quoting only.
 */
export function formatLaunchCommandLine(profile: ServerProfile, binaryPath?: string): string {
  const args = buildLaunchArgs(profile);
  if (binaryPath === undefined) {
    return args.join(" ");
  }
  return [quoteWindowsArg(binaryPath), ...args].join(" ");
}
