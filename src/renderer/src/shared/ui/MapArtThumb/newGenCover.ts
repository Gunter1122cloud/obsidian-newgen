import astraeosPanorama from "@renderer/assets/monolith/astraeos-panorama.webp";
import { resolveMapArtUrl } from "./mapArt";

/** Bundled, static map art keyed by the actual map identifier. */
export function resolveNewGenCover(mapId: string): string | null {
  return resolveMapArtUrl(mapId);
}

/** The approved Astraeos panorama is reserved for its detailed map header. */
export function resolveNewGenHeaderCover(mapId: string): string | null {
  return mapId.trim() === "Astraeos_WP" ? astraeosPanorama : resolveNewGenCover(mapId);
}
