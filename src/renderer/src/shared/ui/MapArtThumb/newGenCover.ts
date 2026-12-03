import { resolveMapArtUrl } from "./mapArt";

/** Bundled, static map art is keyed by the actual map identifier. Unknown mod maps use the existing thumbnail fallback. */
export function resolveNewGenCover(mapId: string): string | null {
  return resolveMapArtUrl(mapId);
}
