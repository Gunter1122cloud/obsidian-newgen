import { existsSync, readFileSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  deployAsaApiPlugin,
  readAsaApiPluginFleet,
  snapshotServerPlugin,
  type AsaApiPluginFleetDeps,
  type FleetServer,
} from "@backend/domains/asa-api/asa-api-plugin-fleet";
import { AsaApiPluginLibrary } from "@backend/domains/asa-api/asa-api-plugin-library";

let root: string | null = null;

afterEach(() => {
  if (root !== null) {
    rmSync(root, { recursive: true, force: true });
    root = null;
  }
});

function pluginsDir(installDir: string): string {
  return join(installDir, "ShooterGame", "Binaries", "Win64", "ArkApi", "Plugins");
}

async function writePlugin(
  dir: string,
  name: string,
  dllBody: string,
  options?: { version?: string; config?: string; log?: string },
): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${name}.dll`), dllBody);
  if (options?.version !== undefined) {
    await writeFile(join(dir, "PluginInfo.json"), JSON.stringify({ FullName: name, Version: options.version }));
  }
  if (options?.config !== undefined) await writeFile(join(dir, "config.json"), options.config);
  if (options?.log !== undefined) await writeFile(join(dir, "plugin.log"), options.log);
}

async function setup(): Promise<{
  library: AsaApiPluginLibrary;
  servers: FleetServer[];
  base: string;
}> {
  root = await mkdtemp(join(tmpdir(), "newgen-plugin-fleet-"));
  const library = new AsaApiPluginLibrary(join(root, "library"), () => new Date("2026-12-18T10:00:00Z"));
  const servers: FleetServer[] = [
    { id: "a", name: "Island", installDir: join(root, "island") },
    { id: "b", name: "Ragnarok", installDir: join(root, "ragnarok") },
  ];
  for (const server of servers) await mkdir(pluginsDir(server.installDir), { recursive: true });
  return { library, servers, base: root };
}

function deps(
  library: AsaApiPluginLibrary,
  servers: FleetServer[],
  overrides?: Partial<AsaApiPluginFleetDeps> & { running?: Set<string> },
): AsaApiPluginFleetDeps & { events: string[]; rcon: string[] } {
  const events: string[] = [];
  const rcon: string[] = [];
  const running = overrides?.running ?? new Set<string>();
  return {
    library,
    servers: () => servers,
    isRunning: (id) => running.has(id),
    sendRcon:
      overrides?.sendRcon ??
      (async (id, command) => {
        rcon.push(`${id}:${command}`);
        return command.startsWith("plugins.load") ? "Successfully loaded plugin" : "Successfully unloaded plugin";
      }),
    withExclusiveServerFiles: async (_id, _purpose, work) => work(),
    addEvent: (id, type, severity, message) => events.push(`${id}|${type}|${severity}|${message}`),
    sleep: async () => undefined,
    events,
    rcon,
  };
}

describe("AsaApiPluginLibrary", () => {
  it("adds a build once, keyed by the DLL hash, and skips runtime data in snapshots", async () => {
    const { library, base } = await setup();
    const src = join(base, "src", "ArkShop");
    await writePlugin(src, "ArkShop", "dll-v182", { version: "1.82", config: "{}", log: "noise" });

    const first = await library.addFromDir(src, "ArkShop", "server-snapshot", "Island");
    const again = await library.addFromDir(src, "ArkShop", "server-snapshot", "Ragnarok");

    expect(first.buildId).toMatch(/^[0-9a-f]{12}$/);
    expect(first.version).toBe("1.82");
    expect(again).toEqual(first);
    const files = library.filesDir("ArkShop", first.buildId);
    expect(existsSync(join(files, "ArkShop.dll"))).toBe(true);
    expect(existsSync(join(files, "config.json"))).toBe(true);
    expect(existsSync(join(files, "plugin.log"))).toBe(false);
    expect(await library.list("ArkShop")).toHaveLength(1);
  });
});

describe("readAsaApiPluginFleet", () => {
  it("reports build and config drift across servers", async () => {
    const { library, servers } = await setup();
    await writePlugin(join(pluginsDir(servers[0]!.installDir), "ArkShop"), "ArkShop", "dll-v182", {
      version: "1.82",
      config: '{"a":1}',
    });
    await writePlugin(join(pluginsDir(servers[1]!.installDir), "ArkShop"), "ArkShop", "dll-v181", {
      version: "1.81",
      config: '{"a":2}',
    });

    const report = await readAsaApiPluginFleet(deps(library, servers));
    const row = report.plugins.find((p) => p.pluginName === "ArkShop");

    expect(row?.buildDrift).toBe(true);
    expect(row?.configDrift).toBe(true);
    expect(row?.servers.map((s) => s.version)).toEqual(["1.82", "1.81"]);
  });

  it("shows no drift when every server has the same build and config", async () => {
    const { library, servers } = await setup();
    for (const server of servers) {
      await writePlugin(join(pluginsDir(server.installDir), "Kits"), "Kits", "same", { config: "{}" });
    }
    const report = await readAsaApiPluginFleet(deps(library, servers));
    expect(report.plugins[0]?.buildDrift).toBe(false);
    expect(report.plugins[0]?.configDrift).toBe(false);
  });
});

describe("deployAsaApiPlugin", () => {
  it("swaps files on a stopped server, keeps its config, and snapshots the old build", async () => {
    const { library, servers, base } = await setup();
    const live = join(pluginsDir(servers[0]!.installDir), "ArkShop");
    await writePlugin(live, "ArkShop", "dll-v181", { version: "1.81", config: '{"operator":true}' });
    const src = join(base, "new", "ArkShop");
    await writePlugin(src, "ArkShop", "dll-v182", { version: "1.82", config: '{"default":true}' });
    const entry = await library.addFromDir(src, "ArkShop", "zip", "ArkShop-1.82.zip");
    const d = deps(library, servers);

    const result = await deployAsaApiPlugin(d, { pluginName: "ArkShop", buildId: entry.buildId, serverIds: ["a"] });

    expect(result.results[0]?.outcome).toBe("installed");
    expect(readFileSync(join(live, "ArkShop.dll"), "utf8")).toBe("dll-v182");
    expect(readFileSync(join(live, "config.json"), "utf8")).toBe('{"operator":true}');
    expect(d.rcon).toEqual([]);
    expect(await library.list("ArkShop")).toHaveLength(2);
    expect(d.events[0]).toContain("a|plugin_deployed|info|Plugin ArkShop v1.82");
  });

  it("unloads, swaps and loads on a running server", async () => {
    const { library, servers, base } = await setup();
    const live = join(pluginsDir(servers[1]!.installDir), "ArkShop");
    await writePlugin(live, "ArkShop", "dll-v181");
    const src = join(base, "new", "ArkShop");
    await writePlugin(src, "ArkShop", "dll-v182");
    const entry = await library.addFromDir(src, "ArkShop", "zip", "z.zip");
    const d = deps(library, servers, { running: new Set(["b"]) });

    const result = await deployAsaApiPlugin(d, { pluginName: "ArkShop", buildId: entry.buildId, serverIds: ["b"] });

    expect(result.results[0]?.outcome).toBe("installed-loaded");
    expect(d.rcon).toEqual(["b:plugins.unload ArkShop", "b:plugins.load ArkShop"]);
  });

  it("leaves a server alone when it already has the build", async () => {
    const { library, servers } = await setup();
    const live = join(pluginsDir(servers[0]!.installDir), "ArkShop");
    await writePlugin(live, "ArkShop", "same");
    const entry = await snapshotServerPlugin(deps(library, servers), "a", "ArkShop");
    const d = deps(library, servers, { running: new Set(["a"]) });

    const result = await deployAsaApiPlugin(d, { pluginName: "ArkShop", buildId: entry.buildId, serverIds: ["a"] });

    expect(result.results[0]?.outcome).toBe("unchanged");
    expect(d.rcon).toEqual([]);
  });

  it("does not touch files when unload fails", async () => {
    const { library, servers, base } = await setup();
    const live = join(pluginsDir(servers[0]!.installDir), "ArkShop");
    await writePlugin(live, "ArkShop", "old");
    const src = join(base, "new", "ArkShop");
    await writePlugin(src, "ArkShop", "new");
    const entry = await library.addFromDir(src, "ArkShop", "zip", "z.zip");
    const d = deps(library, servers, {
      running: new Set(["a"]),
      sendRcon: vi.fn(async () => {
        throw new Error("RCON not connected");
      }),
    });

    const result = await deployAsaApiPlugin(d, { pluginName: "ArkShop", buildId: entry.buildId, serverIds: ["a"] });

    expect(result.results[0]?.outcome).toBe("failed");
    expect(readFileSync(join(live, "ArkShop.dll"), "utf8")).toBe("old");
    expect(d.events[0]).toContain("|error|");
  });

  it("rolls back to the previous build when the new one does not load", async () => {
    const { library, servers, base } = await setup();
    const live = join(pluginsDir(servers[0]!.installDir), "ArkShop");
    await writePlugin(live, "ArkShop", "old");
    const src = join(base, "new", "ArkShop");
    await writePlugin(src, "ArkShop", "broken");
    const entry = await library.addFromDir(src, "ArkShop", "zip", "z.zip");
    let loads = 0;
    const d = deps(library, servers, {
      running: new Set(["a"]),
      sendRcon: async (_id, command) => {
        if (command.startsWith("plugins.load")) {
          loads += 1;
          return loads === 1 ? "Failed to load plugin - offsets" : "Successfully loaded plugin";
        }
        return "Successfully unloaded plugin";
      },
    });

    const result = await deployAsaApiPlugin(d, { pluginName: "ArkShop", buildId: entry.buildId, serverIds: ["a"] });

    expect(result.results[0]?.outcome).toBe("rolled-back");
    expect(readFileSync(join(live, "ArkShop.dll"), "utf8")).toBe("old");
    expect(d.events[0]).toContain("|warning|");
  });

  it("keeps a disabled plugin disabled and does not load it", async () => {
    const { library, servers, base } = await setup();
    const disabled = join(
      servers[0]!.installDir,
      "ShooterGame",
      "Binaries",
      "Win64",
      "ArkApi",
      "Disabled_Plugins",
      "ArkShop",
    );
    await writePlugin(disabled, "ArkShop", "old");
    const src = join(base, "new", "ArkShop");
    await writePlugin(src, "ArkShop", "new");
    const entry = await library.addFromDir(src, "ArkShop", "zip", "z.zip");
    const d = deps(library, servers, { running: new Set(["a"]) });

    const result = await deployAsaApiPlugin(d, { pluginName: "ArkShop", buildId: entry.buildId, serverIds: ["a"] });

    expect(result.results[0]?.outcome).toBe("installed-disabled");
    expect(readFileSync(join(disabled, "ArkShop.dll"), "utf8")).toBe("new");
    expect(d.rcon).toEqual([]);
  });

  it("refuses a build that is not in the library", async () => {
    const { library, servers } = await setup();
    await expect(
      deployAsaApiPlugin(deps(library, servers), { pluginName: "ArkShop", buildId: "0123456789ab", serverIds: ["a"] }),
    ).rejects.toThrow(/not in the plugin library/);
  });
});
