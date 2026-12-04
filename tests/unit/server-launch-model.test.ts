import { describe, expect, it } from "vitest";
import { buildMapUrlArg } from "@shared/asa/launch-map-url";
import type { ServerProfile } from "@shared/types";
import {
  joinRawExtraArgs,
  parseRawExtraArgs,
  newGenOwnedPreviewTokens,
} from "@features/server-workspace/components/ServerLaunchPanel/serverLaunchModel";

function profile(partial: Partial<ServerProfile> = {}): ServerProfile {
  return {
    id: "srv-a",
    name: "Island",
    map: "TheIsland_WP",
    installDir: "C:\\ark\\a",
    sessionName: "Island",
    maxPlayers: 70,
    gamePort: 7777,
    queryPort: 27015,
    rconPort: 27020,
    serverPassword: null,
    adminPassword: "admin",
    clusterId: null,
    clusterDir: null,
    extraArgs: [],
    structuredLaunchArgs: {},
    mods: [],
    disabledMods: [],
    modMetadataCache: {},

    autoStart: false,

    useAsaApi: false,
    useAsaApiLoader: false,
    enabled: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

describe("parseRawExtraArgs", () => {
  it("keeps double-quoted values with spaces as one token", () => {
    expect(parseRawExtraArgs('-CustomNotificationURL="hello world" -NoBattlEye')).toEqual([
      '-CustomNotificationURL="hello world"',
      "-NoBattlEye",
    ]);
  });

  it("preserves escaped quotes inside a quoted span", () => {
    expect(parseRawExtraArgs('-Name="say \\"hi\\"" -x')).toEqual(['-Name="say \\"hi\\""', "-x"]);
  });

  it("round-trips through joinRawExtraArgs for quoted tokens", () => {
    const raw = '-CustomNotificationURL="hello world" -NoBattlEye';
    expect(joinRawExtraArgs(parseRawExtraArgs(raw))).toBe(raw);
  });
});

describe("newGenOwnedPreviewTokens", () => {
  it("escapes sessionName the same way as buildMapUrlArg / spawn", () => {
    const server = profile({ sessionName: 'Gabo "server"\\path' });
    const tokens = newGenOwnedPreviewTokens(server);
    expect(tokens[0]).toBe(buildMapUrlArg(server.map, server.sessionName));
    expect(tokens[0]).toBe('"TheIsland_WP"?SessionName="Gabo \\"server\\"\\\\path"');
  });

  it("omits -WinLiveMaxPlayers when maxPlayers is 0", () => {
    const tokens = newGenOwnedPreviewTokens(profile({ maxPlayers: 0 }));
    expect(tokens.some((token) => /WinLiveMaxPlayers/i.test(token))).toBe(false);
  });
});
