import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  clusterTransferFile,
  resolveClusterTransferLocation,
  usesStoreSaves,
} from "@backend/domains/backups/cluster-transfer-files";
import type { ServerProfile } from "@shared/types";

function profile(overrides: Partial<ServerProfile> = {}): ServerProfile {
  return {
    id: "srv",
    name: "Ragnarok",
    map: "Ragnarok_WP",
    installDir: "C:\\Servers\\Ragnarok",
    enabled: true,
    autoStart: false,
    useAsaApi: false,
    useAsaApiLoader: false,
    sessionName: "Ragnarok",
    maxPlayers: 70,
    gamePort: 7777,
    queryPort: 27015,
    rconPort: 27020,
    serverPassword: null,
    adminPassword: "admin",
    clusterId: null,
    clusterDir: null,
    extraArgs: [],
    mods: [],
    createdAt: "2026-12-17T00:00:00.000Z",
    updatedAt: "2026-12-17T00:00:00.000Z",
    ...overrides,
  };
}

describe("cluster transfer files", () => {
  it("uses the profile cluster id and dir with the ASA clusters/<id> layout", () => {
    const location = resolveClusterTransferLocation(
      profile({ clusterId: "KovaCluster", clusterDir: "\\\\192.168.1.200\\UKClusterRoot" }),
    );
    expect(location).toEqual({
      kind: "dir",
      clusterId: "KovaCluster",
      path: join("\\\\192.168.1.200\\UKClusterRoot", "clusters", "KovaCluster"),
    });
    expect(clusterTransferFile(location, "0002ABCdef")).toBe(
      join(location.kind === "dir" ? location.path : "", "0002abcdef"),
    );
  });

  it("falls back to launch arguments", () => {
    const location = resolveClusterTransferLocation(
      profile({ extraArgs: ["-clusterid=Kova", '-ClusterDirOverride="D:\\Cluster"'] }),
    );
    expect(location).toEqual({ kind: "dir", clusterId: "Kova", path: join("D:\\Cluster", "clusters", "Kova") });
  });

  it("uses Saved/clusters when there is no override", () => {
    const location = resolveClusterTransferLocation(profile({ clusterId: "Kova" }));
    expect(location).toEqual({
      kind: "dir",
      clusterId: "Kova",
      path: join("C:\\Servers\\Ragnarok", "ShooterGame", "Saved", "clusters", "Kova"),
    });
  });

  it("reports none for servers outside a cluster", () => {
    expect(resolveClusterTransferLocation(profile())).toEqual({ kind: "none" });
    expect(clusterTransferFile({ kind: "none" }, "0002abc")).toBeNull();
  });

  it("rejects keys that could escape the folder", () => {
    const location = resolveClusterTransferLocation(profile({ clusterId: "Kova", clusterDir: "D:\\C" }));
    expect(clusterTransferFile(location, "..\\evil")).toBeNull();
  });

  it("detects -usestore", () => {
    expect(usesStoreSaves(profile({ extraArgs: ["-usestore", "-QueryPort=27015"] }))).toBe(true);
    expect(usesStoreSaves(profile({ extraArgs: ["-USESTORE"] }))).toBe(true);
    expect(usesStoreSaves(profile({ extraArgs: ["-QueryPort=27015"] }))).toBe(false);
  });
});
