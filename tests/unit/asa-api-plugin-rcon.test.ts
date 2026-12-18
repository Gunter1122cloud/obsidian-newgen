import { describe, expect, it } from "vitest";
import {
  asaApiPluginLiveRconCommand,
  asaApiPluginLiveRconCommands,
  interpretAsaApiPluginLiveRconReply,
  isAsaApiPluginLiveRconCommand,
} from "../../src/shared/asa-api/asa-api-plugin-rcon";

describe("asaApiPluginLiveRconCommands", () => {
  it("builds load and unload commands for a safe plugin folder name", () => {
    expect(asaApiPluginLiveRconCommands("load", "Permissions")).toEqual(["plugins.load Permissions"]);
    expect(asaApiPluginLiveRconCommands("unload", "ArkShop")).toEqual(["plugins.unload ArkShop"]);
    expect(asaApiPluginLiveRconCommand("load", "Permissions")).toBe("plugins.load Permissions");
  });

  it("builds reload as unload then load", () => {
    expect(asaApiPluginLiveRconCommands("reload", "AdvancedMessages")).toEqual([
      "plugins.unload AdvancedMessages",
      "plugins.load AdvancedMessages",
    ]);
  });

  it("allows dotted legacy plugin stems", () => {
    expect(asaApiPluginLiveRconCommands("load", "My.Plugin")).toEqual(["plugins.load My.Plugin"]);
  });

  it("rejects empty, path-like, padded, or non-allowlisted names", () => {
    expect(asaApiPluginLiveRconCommands("load", "")).toBeNull();
    expect(asaApiPluginLiveRconCommands("load", "   ")).toBeNull();
    expect(asaApiPluginLiveRconCommands("load", "  Foo  ")).toBeNull();
    expect(asaApiPluginLiveRconCommands("unload", "Plugins\\Evil")).toBeNull();
    expect(asaApiPluginLiveRconCommands("unload", "../Evil")).toBeNull();
    expect(asaApiPluginLiveRconCommands("load", ".")).toBeNull();
    expect(asaApiPluginLiveRconCommands("load", "Evil;ListPlayers")).toBeNull();
    expect(asaApiPluginLiveRconCommands("load", 'Quote"Name')).toBeNull();
    expect(asaApiPluginLiveRconCommands("load", "Has Space")).toBeNull();
  });
});

describe("isAsaApiPluginLiveRconCommand", () => {
  it("matches plugins.load / plugins.unload only", () => {
    expect(isAsaApiPluginLiveRconCommand("plugins.load Permissions")).toBe(true);
    expect(isAsaApiPluginLiveRconCommand("plugins.unload ArkShop")).toBe(true);
    expect(isAsaApiPluginLiveRconCommand("ListPlayers")).toBe(false);
    expect(isAsaApiPluginLiveRconCommand("plugins.list")).toBe(false);
  });
});

describe("interpretAsaApiPluginLiveRconReply", () => {
  it("accepts Successfully replies", () => {
    expect(interpretAsaApiPluginLiveRconReply("plugins.load Permissions", "Successfully loaded plugin")).toEqual({
      ok: true,
      message: "Successfully loaded plugin",
    });
    expect(interpretAsaApiPluginLiveRconReply("plugins.unload Permissions", "Successfully unloaded plugin")).toEqual({
      ok: true,
      message: "Successfully unloaded plugin",
    });
  });

  it("treats already-loaded as success for load", () => {
    expect(
      interpretAsaApiPluginLiveRconReply(
        "plugins.load Permissions",
        "Failed to load plugin - Plugin Permissions was already loaded",
      ).ok,
    ).toBe(true);
  });

  it("rejects Failed / empty / not found", () => {
    expect(
      interpretAsaApiPluginLiveRconReply("plugins.load Permissions", "Failed to load plugin - does not exist").ok,
    ).toBe(false);
    expect(interpretAsaApiPluginLiveRconReply("plugins.unload Permissions", "Plugin not found").ok).toBe(false);
    expect(interpretAsaApiPluginLiveRconReply("plugins.load Permissions", "").ok).toBe(false);
    expect(interpretAsaApiPluginLiveRconReply("plugins.load Permissions", "   ").message).toMatch(/No confirmation/i);
  });
});
