/** Live AsaApi plugin management via RCON (`plugins.load` / `plugins.unload`). */

import { isAsaApiPluginName } from "./asa-api-plugin-name";

export type AsaApiPluginLiveAction = "load" | "unload" | "reload";

/**
 * LoadLibrary / Plugin_Unload can exceed the default 5s RCON wait.
 * Session send uses this for `plugins.load` / `plugins.unload` only.
 */
export const ASA_API_PLUGIN_LIVE_RCON_TIMEOUT_MS = 60_000;

/** Pause between unload and load so the DLL can finish tearing down. */
export const ASA_API_PLUGIN_RELOAD_GAP_MS = 750;

export function isAsaApiPluginLiveRconCommand(command: string): boolean {
  const normalized = command.trim().toLowerCase();
  return normalized.startsWith("plugins.load ") || normalized.startsWith("plugins.unload ");
}

/**
 * Build AsaApi RCON command(s) for a plugin folder / DLL basename.
 * Reload is unload then load (AsaApi has no `plugins.reload`).
 * Returns null when the name is empty or outside the AsaApi name allowlist.
 */
export function asaApiPluginLiveRconCommands(
  action: AsaApiPluginLiveAction,
  pluginName: string,
): readonly string[] | null {
  // Exact allowlist match (no trim) so RCON targets the same stem as on disk.
  if (!isAsaApiPluginName(pluginName)) return null;
  if (action === "reload") {
    return [`plugins.unload ${pluginName}`, `plugins.load ${pluginName}`];
  }
  return [`plugins.${action} ${pluginName}`];
}

/** Single-command helper for load/unload (not reload). */
export function asaApiPluginLiveRconCommand(
  action: Exclude<AsaApiPluginLiveAction, "reload">,
  pluginName: string,
): string | null {
  const commands = asaApiPluginLiveRconCommands(action, pluginName);
  return commands?.[0] ?? null;
}

export type AsaApiPluginLiveRconInterpretation = {
  ok: boolean;
  /** Operator-facing detail (AsaApi body or a short fallback). */
  message: string;
};

/**
 * Interpret AsaApi's RCON reply for `plugins.load` / `plugins.unload`.
 * Success is the literal "Successfully …" reply (or load "already loaded").
 * Empty / Failed / Plugin not found → not ok (do not flip UI loaded state).
 */
export function interpretAsaApiPluginLiveRconReply(
  command: string,
  responseBody: string | null | undefined,
): AsaApiPluginLiveRconInterpretation {
  const body = (responseBody ?? "").trim();
  const normalizedCommand = command.trim().toLowerCase();
  const isLoad = normalizedCommand.startsWith("plugins.load ");
  const isUnload = normalizedCommand.startsWith("plugins.unload ");
  if (!isLoad && !isUnload) {
    return { ok: false, message: body.length > 0 ? body : "Unexpected RCON command." };
  }

  const lower = body.toLowerCase();
  if (lower.startsWith("successfully ")) {
    return { ok: true, message: body };
  }
  // LoadPlugin throws "was already loaded" — treat as loaded in memory.
  if (isLoad && lower.includes("already loaded")) {
    return { ok: true, message: body };
  }
  if (body.length === 0) {
    return { ok: false, message: "No confirmation from AsaApi." };
  }
  return { ok: false, message: body };
}
