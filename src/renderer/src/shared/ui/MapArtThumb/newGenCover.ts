import chillHubCover from "@renderer/assets/newgen/Asa_N_Chill_Hub.svg";
import astraeosPanorama from "@renderer/assets/monolith/astraeos-panorama.webp";
import { resolveMapArtUrl } from "./mapArt";

/** Bundled, static map art keyed by the actual map identifier. */
export function resolveNewGenCover(mapId: string): string | null {
  return mapId.trim() === "Asa_N_Chill_Hub" ? chillHubCover : resolveMapArtUrl(mapId);
}

/** The approved Astraeos panorama is reserved for its detailed map header. */
export function resolveNewGenHeaderCover(mapId: string): string | null {
  return mapId.trim() === "Astraeos_WP" ? astraeosPanorama : resolveNewGenCover(mapId);
}
