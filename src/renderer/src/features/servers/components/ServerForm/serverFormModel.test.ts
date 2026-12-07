import { describe, expect, it } from "vitest";
import type { ModMetadata } from "@shared/types";
import { rebaseServerFormOnLatest, type ServerFormState } from "./serverFormModel";

function form(overrides: Partial<ServerFormState> = {}): ServerFormState {
  return {
    name: "Island",
    map: "TheIsland_WP",
    mapModId: null,
    mapSaveFolder: null,
    installDir: "C:\\ARK\\Island",
    sessionName: "Island",
    maxPlayers: "70",
    gamePort: "7777",
    queryPort: "27015",
    rconPort: "27020",
    serverPassword: "",
    adminPassword: "secret",
    clusterId: "",
    clusterDir: "",
    autoStart: false,
    mods: ["100"],
    disabledMods: [],
    modMetadataCache: {},
    ...overrides,
  };
}

const meta = (id: string) => ({ id, name: `Mod ${id}` }) as unknown as ModMetadata;

describe("rebaseServerFormOnLatest", () => {
  it("keeps mods, cluster, and auto-start changed elsewhere while the form only renamed", () => {
    const baseline = form();
    const state = { ...baseline, name: "Island PvE" };
    const latest = form({
      mods: ["100", "200"],
      disabledMods: ["200"],
      modMetadataCache: { "200": meta("200") },
      clusterId: "uk",
      clusterDir: "D:\\Cluster",
      autoStart: true,
    });

    const next = rebaseServerFormOnLatest(state, baseline, latest);

    expect(next.name).toBe("Island PvE");
    expect(next.mods).toEqual(["100", "200"]);
    expect(next.disabledMods).toEqual(["200"]);
    expect(next.modMetadataCache["200"]).toBeDefined();
    expect(next.clusterId).toBe("uk");
    expect(next.autoStart).toBe(true);
  });

  it("applies the form's own mod add on top of a mod added elsewhere", () => {
    const baseline = form();
    const state = form({ mods: ["100", "300"], modMetadataCache: { "300": meta("300") } });
    const latest = form({ mods: ["100", "200"], modMetadataCache: { "200": meta("200") } });

    const next = rebaseServerFormOnLatest(state, baseline, latest);

    expect(next.mods).toEqual(["100", "200", "300"]);
    expect(Object.keys(next.modMetadataCache).sort()).toEqual(["200", "300"]);
  });

  it("applies the form's own remove and enable flip, and keeps its edited fields", () => {
    const baseline = form({ mods: ["100", "200"], disabledMods: ["200"], autoStart: false });
    const state = form({ mods: ["200"], disabledMods: [], autoStart: true });
    const latest = form({ mods: ["100", "200", "400"], disabledMods: ["200", "400"], autoStart: false });

    const next = rebaseServerFormOnLatest(state, baseline, latest);

    expect(next.mods).toEqual(["200", "400"]);
    expect(next.disabledMods).toEqual(["400"]);
    expect(next.autoStart).toBe(true);
  });
});
