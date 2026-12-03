import type { ReactElement } from "react";
import emblem0 from "@renderer/assets/monolith/emblems/Astraeos_WP.svg";
import emblem1 from "@renderer/assets/monolith/emblems/TheIsland_WP.svg";
import emblem2 from "@renderer/assets/monolith/emblems/Ragnarok_WP.svg";
import emblem3 from "@renderer/assets/monolith/emblems/Aberration_WP.svg";
import emblem4 from "@renderer/assets/monolith/emblems/ScorchedEarth_WP.svg";
import emblem5 from "@renderer/assets/monolith/emblems/TheCenter_WP.svg";
import emblem6 from "@renderer/assets/monolith/emblems/Valguero_WP.svg";
import emblem7 from "@renderer/assets/monolith/emblems/Extinction_WP.svg";
import emblem8 from "@renderer/assets/monolith/emblems/Genesis_WP.svg";
import emblem9 from "@renderer/assets/monolith/emblems/LostColony_WP.svg";
import emblem10 from "@renderer/assets/monolith/emblems/Asa_N_Chill_Hub.svg";
import emblem11 from "@renderer/assets/monolith/emblems/fleet.svg";
import astraeosHeader from "@renderer/assets/monolith/emblems/Astraeos_header.svg";

const emblems: Readonly<Record<string, string>> = {
  Astraeos_WP: emblem0,
  TheIsland_WP: emblem1,
  Ragnarok_WP: emblem2,
  Aberration_WP: emblem3,
  ScorchedEarth_WP: emblem4,
  TheCenter_WP: emblem5,
  Valguero_WP: emblem6,
  Extinction_WP: emblem7,
  Genesis_WP: emblem8,
  LostColony_WP: emblem9,
  Asa_N_Chill_Hub: emblem10,
};

/** Decorative, locally bundled map heraldry keyed by the map token. */
export function MapEmblem({
  mapId,
  className,
  header,
}: {
  mapId: string;
  className?: string;
  header?: boolean;
}): ReactElement {
  const key = mapId.trim();
  const source =
    header && key === "Astraeos_WP" ? astraeosHeader : Object.hasOwn(emblems, key) ? emblems[key] : emblem11;
  return <img src={source} alt="" aria-hidden="true" draggable={false} className={className} />;
}
