import { describe, expect, it } from "vitest";
import {
  assertStructuredCurationCatalogCoverage,
  argsIncludeServerPlatform,
  buildStructuredLaunchArgList,
  decodeServerPlatformSelection,
  encodeServerPlatformSelection,
  findLaunchArgConflicts,
  listStructuredLaunchUiOptions,
  parsePassiveModIds,
  parseWinLiveMaxPlayersValue,
  takeLegacyPassiveMods,
  takeLegacyWinLiveMaxPlayers,
  LEGACY_PASSIVE_MODS_OPTION_ID,
  STRUCTURED_LAUNCH_GROUP_ORDER,
} from "@shared/asa/structured-launch-options";

describe("structured-launch-options", () => {
  it("curation ids resolve to supported catalog entries", () => {
    expect(assertStructuredCurationCatalogCoverage()).toEqual([]);
    expect(listStructuredLaunchUiOptions().length).toBeGreaterThan(10);
  });

  it("builds tokens for flags and valued options", () => {
    expect(
      buildStructuredLaunchArgList({
        nobattleye: { enabled: true },
        "culture-lang_code": { enabled: true, value: "en" },
        forcerespawndinos: { enabled: false },
      }),
    ).toEqual(["-NoBattlEye", "-culture=en"]);
  });

  it("flags conflicts between structured and raw / NewGen-owned", () => {
    const issues = findLaunchArgConflicts({
      structured: { nobattleye: { enabled: true } },
      extraArgs: ["-NoBattlEye", "-mods=1", "-port=7777"],
    });
    expect(issues.some((i) => /duplicates a structured/i.test(i.message))).toBe(true);
    expect(issues.some((i) => /NewGen-owned/i.test(i.message))).toBe(true);
  });

  it("detects ?Option aliases as the same stem as structured flags", () => {
    const issues = findLaunchArgConflicts({
      structured: {
        usedynamicconfig: { enabled: true },
        "customdynamicconfigurl-url": {
          enabled: true,
          value: "http://example.com/dynamicconfig.ini",
        },
      },
      extraArgs: ['?CustomDynamicConfigUrl="http://other.example/x.ini"'],
    });
    expect(issues.some((i) => /duplicates a structured/i.test(i.message))).toBe(true);
  });

  it("only treats real ServerPlatform tokens as platform overrides", () => {
    expect(argsIncludeServerPlatform(['-CustomNotificationURL="http://example.com/ServerPlatform.html"'])).toBe(false);
    expect(argsIncludeServerPlatform(["-ServerPlatform=PC"])).toBe(true);
    expect(argsIncludeServerPlatform(["?ServerPlatform=ALL"])).toBe(true);
  });

  it("encodes ServerPlatform multi-select as ALL when every code is selected", () => {
    expect(encodeServerPlatformSelection(["PC", "PS5", "XSX", "WINGDK"])).toBe("ALL");
    expect(encodeServerPlatformSelection(["PC", "XSX"])).toBe("PC+XSX");
    expect(encodeServerPlatformSelection([])).toBe("");
    expect(decodeServerPlatformSelection("ALL")).toEqual(["PC", "PS5", "XSX", "WINGDK"]);
    expect(decodeServerPlatformSelection("")).toEqual([]);
    expect(decodeServerPlatformSelection("PC+PS5")).toEqual(["PC", "PS5"]);
    expect(
      buildStructuredLaunchArgList({
        "server-platform": { enabled: true, value: "ALL" },
      }),
    ).toEqual(["-ServerPlatform=ALL"]);
    expect(
      buildStructuredLaunchArgList({
        "server-platform": { enabled: true, value: "PC+XSX" },
      }),
    ).toEqual(["-ServerPlatform=PC+XSX"]);
  });

  it("does not emit valued options with empty values and flags the gap", () => {
    expect(
      buildStructuredLaunchArgList({
        usedynamicconfig: { enabled: true },
        "customdynamicconfigurl-url": { enabled: true, value: "" },
      }),
    ).toEqual(["-UseDynamicConfig"]);
    expect(
      findLaunchArgConflicts({
        structured: {
          usedynamicconfig: { enabled: true },
          "customdynamicconfigurl-url": { enabled: true, value: "" },
        },
        extraArgs: [],
      }).some((i) => /CustomDynamicConfigUrl/i.test(i.message)),
    ).toBe(true);
  });

  it("emits CustomDynamicConfigUrl only when UseDynamicConfig and the URL option are on", () => {
    expect(
      buildStructuredLaunchArgList({
        usedynamicconfig: { enabled: true },
        "customdynamicconfigurl-url": {
          enabled: true,
          value: "http://example.com/dynamicconfig.ini",
        },
      }),
    ).toEqual(["-UseDynamicConfig", '-CustomDynamicConfigUrl="http://example.com/dynamicconfig.ini"']);
    expect(
      buildStructuredLaunchArgList({
        usedynamicconfig: { enabled: false },
        "customdynamicconfigurl-url": {
          enabled: true,
          value: "http://example.com/dynamicconfig.ini",
        },
      }),
    ).toEqual([]);
    expect(
      buildStructuredLaunchArgList({
        usedynamicconfig: { enabled: true },
        "customdynamicconfigurl-url": {
          enabled: false,
          value: "http://example.com/dynamicconfig.ini",
        },
      }),
    ).toEqual(["-UseDynamicConfig"]);
  });

  it("requires the full game-log → tribe → RCON tribe chain (#93)", () => {
    expect(
      buildStructuredLaunchArgList({
        servergamelog: { enabled: true },
        servergamelogincludetribelogs: { enabled: true },
        serverrconoutputtribelogs: { enabled: true },
      }),
    ).toEqual(["-servergamelog", "-servergamelogincludetribelogs", "-ServerRCONOutputTribeLogs"]);
    expect(
      buildStructuredLaunchArgList({
        servergamelog: { enabled: false },
        servergamelogincludetribelogs: { enabled: true },
        serverrconoutputtribelogs: { enabled: true },
      }),
    ).toEqual([]);
    expect(
      buildStructuredLaunchArgList({
        servergamelog: { enabled: true },
        servergamelogincludetribelogs: { enabled: false },
        serverrconoutputtribelogs: { enabled: true },
      }),
    ).toEqual(["-servergamelog"]);
  });

  it("has no Cluster edge group and no curated passivemods (the Mods tab owns it)", () => {
    expect(STRUCTURED_LAUNCH_GROUP_ORDER).not.toContain("cluster");
    expect(listStructuredLaunchUiOptions().map((o) => o.curation.id)).not.toContain(LEGACY_PASSIVE_MODS_OPTION_ID);
    expect(
      buildStructuredLaunchArgList({ [LEGACY_PASSIVE_MODS_OPTION_ID]: { enabled: true, value: "111,222" } }),
    ).toEqual([]);
  });

  it("promotes the leftover Launch passivemods option into passiveMods", () => {
    const taken = takeLegacyPassiveMods({
      structuredLaunchArgs: {
        nobattleye: { enabled: true },
        [LEGACY_PASSIVE_MODS_OPTION_ID]: { enabled: true, value: "111,222" },
      },
      mods: ["111", "222", "333"],
      disabledMods: ["333"],
      passiveMods: ["444"],
    });
    expect(taken.passiveMods).toEqual(["111", "222"]);
    expect(taken.structuredLaunchArgs).toEqual({ nobattleye: { enabled: true } });
  });

  it("parses whitespace-separated IDs from manual passivemods args", () => {
    expect(parsePassiveModIds(['-passivemods="111 222,333"', "?passivemods=444 555"])).toEqual([
      "111",
      "222",
      "333",
      "444",
      "555",
    ]);
  });

  it("drops passivemods IDs that are not installed, disabled, or the option was off", () => {
    expect(
      takeLegacyPassiveMods({
        structuredLaunchArgs: { [LEGACY_PASSIVE_MODS_OPTION_ID]: { enabled: true, value: "111,999" } },
        mods: ["111", "222"],
        disabledMods: ["222"],
        passiveMods: [],
      }).passiveMods,
    ).toEqual(["111"]);
    expect(
      takeLegacyPassiveMods({
        structuredLaunchArgs: { [LEGACY_PASSIVE_MODS_OPTION_ID]: { enabled: false, value: "111" } },
        mods: ["111"],
        disabledMods: [],
        passiveMods: [],
      }).passiveMods,
    ).toEqual([]);
  });

  it("parses leftover 0.12 WinLiveMaxPlayers tokens; extra args win", () => {
    expect(parseWinLiveMaxPlayersValue("-WinLiveMaxPlayers=40")).toBe(40);
    expect(parseWinLiveMaxPlayersValue("?WinLiveMaxPlayers=9")).toBe(9);
    expect(parseWinLiveMaxPlayersValue("-WinLiveMaxPlayers=0")).toBe(0);
    expect(parseWinLiveMaxPlayersValue("-WinLiveMaxPlayers=256")).toBeNull();
    expect(parseWinLiveMaxPlayersValue("-NoBattlEye")).toBeNull();

    const taken = takeLegacyWinLiveMaxPlayers({
      structuredLaunchArgs: {
        nobattleye: { enabled: true },
        "winlivemaxplayers-integer": { enabled: true, value: "20" },
      },
      extraArgs: ["-NoBattlEye", "-WinLiveMaxPlayers=40"],
    });
    expect(taken.maxPlayers).toBe(40);
    expect(taken.extraArgs).toEqual(["-NoBattlEye"]);
    expect(taken.structuredLaunchArgs).toEqual({
      nobattleye: { enabled: true },
    });

    const omit = takeLegacyWinLiveMaxPlayers({
      structuredLaunchArgs: {
        "winlivemaxplayers-integer": { enabled: true, value: "20" },
      },
      extraArgs: ["-NoBattlEye", "-WinLiveMaxPlayers=0"],
    });
    expect(omit.maxPlayers).toBe(0);
    expect(omit.extraArgs).toEqual(["-NoBattlEye"]);
    expect(omit.structuredLaunchArgs).toEqual({});
  });
});
