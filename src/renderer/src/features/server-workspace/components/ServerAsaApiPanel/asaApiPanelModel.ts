import type { AsaApiPluginInfo } from "@shared/types";
import type { AsaApiPluginLiveAction } from "@shared/asa-api/asa-api-plugin-rcon";

/** localStorage: operator dismissed the ASA API experimental hint (#456). */
export const ASA_API_EXPERIMENTAL_HINT_STORAGE_KEY = "yark.asaApi.experimentalHint.dismissed.v1";

export type AsaApiBusyKind =
  "install" | "uninstall" | "addPlugin" | "deletePlugin" | "pluginToggle" | "flags" | "clearCache";

export type AsaApiConfirm =
  { kind: "uninstall" } | { kind: "clearCache" } | { kind: "deletePlugin"; plugin: AsaApiPluginInfo };

export type AsaApiPluginLiveBusy = {
  pluginName: string;
  action: AsaApiPluginLiveAction;
};

/** Operator-facing reason Live Load/Unload is unavailable (null = ready). */
export function asaApiPluginLiveBlockedReason(input: {
  serverRunning: boolean;
  rconConnected: boolean;
  plugin: Pick<AsaApiPluginInfo, "enabled" | "dllPresent">;
}): string | null {
  if (!input.plugin.enabled) {
    return "Turn the plugin On for next Start first (folder must be under Plugins).";
  }
  if (!input.plugin.dllPresent) {
    return "DLL missing — fix the plugin folder before live Load/Unload.";
  }
  if (!input.serverRunning) {
    return "Start the server and wait for RCON to use live Load/Unload.";
  }
  if (!input.rconConnected) {
    return "Waiting for RCON…";
  }
  return null;
}

/** Extra reason for a specific live button (after the shared gate is clear). */
export function asaApiPluginLiveActionBlockedReason(
  action: AsaApiPluginLiveAction,
  liveLoaded: boolean,
): string | null {
  if (action === "unload" && !liveLoaded) {
    return "Plugin is not loaded in memory.";
  }
  return null;
}

export function asaApiPluginLiveActionLabel(action: AsaApiPluginLiveAction): string {
  if (action === "reload") return "Reload";
  if (action === "load") return "Load";
  return "Unload";
}

/** Enabled On-disk plugins are assumed loaded after Start until Unload succeeds. */
export function asaApiPluginIsLiveLoaded(pluginName: string, unloadedNames: ReadonlySet<string>): boolean {
  return !unloadedNames.has(pluginName);
}

export function pluginCountLabel(plugins: AsaApiPluginInfo[]): string {
  const enabled = plugins.filter((p) => p.enabled).length;
  if (plugins.length === 0) return "None yet";
  return `${plugins.length} total · ${enabled} on`;
}

export function asaApiInjectLabel(asaOn: boolean, loaderOn: boolean): string {
  if (!asaOn) return "Off";
  return loaderOn ? "Loader" : "Version.dll";
}

export function asaApiConfirmCopy(confirm: AsaApiConfirm | null): {
  title: string;
  meta: string | undefined;
  confirmLabel: string;
  busyKind: AsaApiBusyKind | null;
} {
  if (confirm === null) {
    return {
      title: "",
      meta: undefined,
      confirmLabel: "Confirm",
      busyKind: null,
    };
  }
  if (confirm.kind === "uninstall") {
    return {
      title: "Remove Ark Server API?",
      meta: "Removes API files from this server folder",
      confirmLabel: "Remove",
      busyKind: "uninstall",
    };
  }
  if (confirm.kind === "clearCache") {
    return {
      title: "Clear download cache?",
      meta: "YARK app data only – not this server’s files",
      confirmLabel: "Clear cache",
      busyKind: "clearCache",
    };
  }
  return {
    title: `Delete ${confirm.plugin.name}?`,
    meta: "Deletes the plugin folder from this install",
    confirmLabel: "Delete plugin",
    busyKind: "deletePlugin",
  };
}
