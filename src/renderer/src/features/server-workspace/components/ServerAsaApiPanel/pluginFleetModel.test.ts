import { describe, expect, it } from "vitest";
import type { AsaApiPluginFleetRow, AsaApiPluginFleetServerState } from "@shared/asa-api/asa-api-plugin-fleet";
import { buildLabel, defaultFleetPlugin, deploySummary, majorityValue } from "./pluginFleetModel";

function server(id: string, buildId: string | null, installed = true): AsaApiPluginFleetServerState {
  return {
    serverId: id,
    serverName: id,
    running: false,
    installed,
    enabled: installed ? true : null,
    buildId,
    version: null,
    configHash: null,
    configFile: null,
    error: null,
  };
}

function row(name: string, drift: boolean): AsaApiPluginFleetRow {
  return { pluginName: name, library: [], servers: [], buildDrift: drift, configDrift: false };
}

describe("pluginFleetModel", () => {
  it("finds the majority build among installed servers", () => {
    const servers = [server("a", "aaa"), server("b", "bbb"), server("c", "bbb"), server("d", "zzz", false)];
    expect(majorityValue(servers, (s) => s.buildId)).toBe("bbb");
    expect(majorityValue([], (s) => s.buildId)).toBeNull();
  });

  it("labels builds with and without a version", () => {
    expect(buildLabel("1.82", "0123456789ab")).toBe("v1.82 · 0123456789ab");
    expect(buildLabel(null, "0123456789ab")).toBe("0123456789ab");
    expect(buildLabel(null, null)).toBe("—");
  });

  it("opens the preferred plugin, else the first one with drift", () => {
    const rows = [row("Alpha", false), row("ArkShop", true)];
    expect(defaultFleetPlugin(rows, null)).toBe("ArkShop");
    expect(defaultFleetPlugin(rows, "Alpha")).toBe("Alpha");
    expect(defaultFleetPlugin(rows, "Missing")).toBe("ArkShop");
    expect(defaultFleetPlugin([], null)).toBeNull();
  });

  it("summarizes deploy outcomes", () => {
    const summary = deploySummary({
      pluginName: "ArkShop",
      buildId: "0123456789ab",
      results: [
        { serverId: "a", serverName: "a", outcome: "installed-loaded", previousBuildId: null, message: "", steps: [] },
        { serverId: "b", serverName: "b", outcome: "rolled-back", previousBuildId: null, message: "", steps: [] },
        { serverId: "c", serverName: "c", outcome: "failed", previousBuildId: null, message: "", steps: [] },
        { serverId: "d", serverName: "d", outcome: "unchanged", previousBuildId: null, message: "", steps: [] },
      ],
    });
    expect(summary).toEqual({ ok: 2, failed: 1, rolledBack: 1 });
  });
});
