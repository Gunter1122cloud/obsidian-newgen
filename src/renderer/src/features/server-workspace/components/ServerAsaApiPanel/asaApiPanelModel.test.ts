import { describe, expect, it } from "vitest";
import {
  asaApiPluginIsLiveLoaded,
  asaApiPluginLiveActionBlockedReason,
  asaApiPluginLiveBlockedReason,
} from "./asaApiPanelModel";

describe("asaApiPluginLiveBlockedReason", () => {
  const readyPlugin = { enabled: true, dllPresent: true };

  it("allows live actions when running, RCON connected, and plugin on disk", () => {
    expect(
      asaApiPluginLiveBlockedReason({
        serverRunning: true,
        rconConnected: true,
        plugin: readyPlugin,
      }),
    ).toBeNull();
  });

  it("blocks when the plugin is disabled for next Start", () => {
    expect(
      asaApiPluginLiveBlockedReason({
        serverRunning: true,
        rconConnected: true,
        plugin: { enabled: false, dllPresent: true },
      }),
    ).toMatch(/On for next Start/i);
  });

  it("blocks when the server is stopped or RCON is down", () => {
    expect(
      asaApiPluginLiveBlockedReason({
        serverRunning: false,
        rconConnected: true,
        plugin: readyPlugin,
      }),
    ).toMatch(/Start the server/i);
    expect(
      asaApiPluginLiveBlockedReason({
        serverRunning: true,
        rconConnected: false,
        plugin: readyPlugin,
      }),
    ).toMatch(/Waiting for RCON/i);
  });
});

describe("asaApiPluginLiveActionBlockedReason", () => {
  it("disables Unload when the plugin is not loaded in memory", () => {
    expect(asaApiPluginLiveActionBlockedReason("unload", false)).toMatch(/not loaded/i);
    expect(asaApiPluginLiveActionBlockedReason("unload", true)).toBeNull();
    expect(asaApiPluginLiveActionBlockedReason("load", false)).toBeNull();
    expect(asaApiPluginLiveActionBlockedReason("reload", true)).toBeNull();
  });
});

describe("asaApiPluginIsLiveLoaded", () => {
  it("treats plugins as loaded until Unload records them", () => {
    expect(asaApiPluginIsLiveLoaded("Permissions", new Set())).toBe(true);
    expect(asaApiPluginIsLiveLoaded("Permissions", new Set(["Permissions"]))).toBe(false);
  });
});
