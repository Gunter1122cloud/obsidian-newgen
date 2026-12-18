import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseUpdateGateConfig, type UpdateGateConfig } from "../shared/maintenance/update-gate";

export const UPDATE_GATE_CONFIG_FILE = "update-gate.json";

/**
 * Canary update gate (#11). Off unless `update-gate.json` is provisioned in the
 * app data folder by the operator (the DB password stays in that local file,
 * never in the NewGen database or the UI).
 */
export function readUpdateGateConfig(profileRoot: string): UpdateGateConfig | null {
  const path = join(profileRoot, UPDATE_GATE_CONFIG_FILE);
  if (!existsSync(path)) return null;
  try {
    const config = parseUpdateGateConfig(JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, "")));
    if (config === null) console.warn("Update gate configuration is invalid; the gate stays off");
    return config;
  } catch {
    console.warn("Update gate configuration could not be read; the gate stays off");
    return null;
  }
}
