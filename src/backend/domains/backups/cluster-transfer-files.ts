import { join } from "node:path";
import type { ServerProfile } from "@shared/types";
import { buildStructuredLaunchArgList } from "@shared/asa/structured-launch-options";

/**
 * Where a server keeps its cross-ARK transfer files.
 *
 * - `none`: the server is not in a cluster, so nobody can arrive by transfer.
 * - `dir`: `<ClusterDirOverride>/clusters/<clusterId>` (ASA layout); one file per
 *   player, named after the lower-case EOS id. ASA rewrites the file when the
 *   player uploads and again (emptied / shrunk) when the character is downloaded.
 * - `unknown`: clustered, but the folder cannot be determined. Callers must then
 *   treat every arrival as a possible transfer.
 */
export type ClusterTransferLocation =
  { kind: "none" } | { kind: "dir"; clusterId: string; path: string } | { kind: "unknown"; clusterId: string };

function launchTokens(server: ServerProfile): string[] {
  return [...buildStructuredLaunchArgList(server.structuredLaunchArgs), ...server.extraArgs].map((token) =>
    token.trim(),
  );
}

function argValue(tokens: string[], name: string): string | null {
  const prefix = `-${name.toLowerCase()}=`;
  for (const token of tokens) {
    if (token.toLowerCase().startsWith(prefix)) {
      const value = token
        .slice(prefix.length)
        .trim()
        .replace(/^"(.*)"$/, "$1");
      if (value.length > 0) return value;
    }
  }
  return null;
}

export function resolveClusterTransferLocation(server: ServerProfile): ClusterTransferLocation {
  const tokens = launchTokens(server);
  const clusterId = server.clusterId?.trim() || argValue(tokens, "clusterid");
  if (!clusterId) return { kind: "none" };
  const dir = server.clusterDir?.trim() || argValue(tokens, "ClusterDirOverride");
  if (!dir) {
    // No override: ASA keeps cluster data under the install's Saved folder.
    return {
      kind: "dir",
      clusterId,
      path: join(server.installDir, "ShooterGame", "Saved", "clusters", clusterId),
    };
  }
  return { kind: "dir", clusterId, path: join(dir, "clusters", clusterId) };
}

/** `-usestore`: characters live inside the `.ark`; no `.arkprofile` files exist. */
export function usesStoreSaves(server: ServerProfile): boolean {
  return launchTokens(server).some((token) => token.toLowerCase() === "-usestore");
}

/** Transfer file of one player; keys are normalised lower-case EOS ids. */
export function clusterTransferFile(location: ClusterTransferLocation, playerKey: string): string | null {
  if (location.kind !== "dir") return null;
  if (!/^[a-z0-9_-]+$/i.test(playerKey)) return null;
  return join(location.path, playerKey.toLowerCase());
}
