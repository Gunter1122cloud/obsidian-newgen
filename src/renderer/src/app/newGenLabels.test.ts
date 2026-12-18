import { describe, expect, it } from "vitest";
import { newGenLabel } from "./newGenLabels";
import { resolveNewGenCover, resolveNewGenHeaderCover } from "@ui/MapArtThumb/newGenCover";

describe("NewGen visual presentation", () => {
  it("uses Hungarian labels without changing English or unknown text", () => {
    expect(newGenLabel("Running", "hu")).toBe("Fut");
    expect(newGenLabel("Running", "en")).toBe("Running");
    expect(newGenLabel("Untamed Kingdom", "hu")).toBe("Untamed Kingdom");
    expect(newGenLabel("constructor", "hu")).toBe("constructor");
    expect(newGenLabel("Uptime", "hu")).toBe("Üzemidő");
    expect(newGenLabel("Start server", "hu")).toBe("Szerver indítása");
    expect(newGenLabel("Search servers", "hu")).toBe("Szerverek keresése");
    expect(newGenLabel("Launch options", "hu")).toBe("Indítási beállítások");
    expect(newGenLabel("Loading map catalog…", "hu")).toBe("Pályakatalógus betöltése…");
  });

  it("uses a separate approved Astraeos panorama and keeps the original fallback for other maps", () => {
    expect(resolveNewGenHeaderCover("Astraeos_WP")).toBeTruthy();
    expect(resolveNewGenHeaderCover("Astraeos_WP")).not.toBe(resolveNewGenCover("Astraeos_WP"));
    expect(resolveNewGenHeaderCover("Ragnarok_WP")).toBe(resolveNewGenCover("Ragnarok_WP"));
    expect(resolveNewGenHeaderCover("FutureMap_WP")).toBeNull();
  });

  it("resolves bundled covers for the fleet and keeps custom-map fallback", () => {
    for (const map of [
      "TheIsland_WP",
      "ScorchedEarth_WP",
      "TheCenter_WP",
      "Aberration_WP",
      "Extinction_WP",
      "Ragnarok_WP",
      "Astraeos_WP",
      "Genesis_WP",
      "LostColony_WP",
      "Valguero_WP",
      "Dragontopia_WP",
      "Asa_N_Chill_Hub",
    ]) {
      expect(resolveNewGenCover(map)).toBeTruthy();
    }
    expect(resolveNewGenCover("FutureMap_WP")).toBeNull();
    expect(resolveNewGenCover("constructor")).toBeNull();
  });
});
