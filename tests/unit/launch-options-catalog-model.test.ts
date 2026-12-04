import { describe, expect, it } from "vitest";
import { asaLaunchOptionEntries, lookupLaunchOptionById } from "@shared/asa/asa-launch-options-catalog";
import {
  CATALOG_STATUS_FILTERS,
  catalogBrowseSecondary,
  catalogStatusFilterTooltip,
  catalogStatusLabel,
  shouldShowCatalogNotes,
  NEWGEN_OWNED_CATALOG_IDS,
  newGenManagedLaunchCopy,
  newGenManagedSurfaceForCatalogId,
} from "@features/servers/components/LaunchOptionsCatalogModal/launchOptionsCatalogModel";

describe("launchOptionsCatalogModel (#381)", () => {
  it("exposes operator tooltips for every browse filter", () => {
    expect(CATALOG_STATUS_FILTERS.map(catalogStatusLabel)).toEqual(["All", "Supported", "Uncertain", "NewGen-managed"]);
    for (const filter of CATALOG_STATUS_FILTERS) {
      const tooltip = catalogStatusFilterTooltip(filter);
      expect(tooltip.trim().length).toBeGreaterThan(20);
      expect(tooltip).not.toMatch(/extraArgs:/);
    }
    expect(catalogStatusFilterTooltip("all")).toMatch(/unsupported/i);
    expect(catalogStatusFilterTooltip("supported")).toMatch(/Launch tab/);
    expect(catalogStatusFilterTooltip("uncertain")).toMatch(/not sure/i);
    expect(catalogStatusFilterTooltip("newGenOwned")).toMatch(/Extra arguments/);
  });

  it("maps every catalog newGenOwned id to managed-in copy", () => {
    const catalogNewGenOwnedIds = asaLaunchOptionEntries
      .filter((entry) => entry.status === "newGenOwned")
      .map((entry) => entry.id)
      .sort();
    expect(catalogNewGenOwnedIds).toEqual([...NEWGEN_OWNED_CATALOG_IDS].sort());
    expect(newGenManagedSurfaceForCatalogId("mods")).toBe("Mods");
    expect(newGenManagedSurfaceForCatalogId("port")).toBe("Server settings");
    expect(newGenManagedLaunchCopy("port")).toBe(
      "NewGen already manages this from Server settings. Do not add it in Extra arguments.",
    );
    expect(newGenManagedLaunchCopy("mods")).toBe(
      "NewGen already manages this from Mods. Do not add it in Extra arguments.",
    );

    for (const id of NEWGEN_OWNED_CATALOG_IDS) {
      const entry = lookupLaunchOptionById(id);
      expect(entry, id).toBeDefined();
      expect(entry!.status).toBe("newGenOwned");
      const secondary = catalogBrowseSecondary(entry!);
      expect(secondary?.kind).toBe("managed");
      if (secondary?.kind !== "managed") return;
      expect(secondary.text).toBe(newGenManagedLaunchCopy(id));
      expect(secondary.text).not.toMatch(/extraArgs:/);
      expect(shouldShowCatalogNotes(entry!)).toBe(false);
    }
  });

  it("throws when a NewGen-managed id has no managed-surface mapping", () => {
    expect(() => newGenManagedSurfaceForCatalogId("not-a-mapped-yark-owned")).toThrow(/no managed-surface mapping/i);
  });

  it("keeps Conflicts metadata for non–NewGen-managed rows", () => {
    expect(
      catalogBrowseSecondary({
        id: "nobattleye",
        status: "supported",
        conflicts: ["extraArgs:-NoBattlEye"],
      }),
    ).toEqual({
      kind: "conflicts",
      items: ["extraArgs:-NoBattlEye"],
    });
    expect(
      catalogBrowseSecondary({
        id: "nobattleye",
        status: "supported",
        conflicts: [],
      }),
    ).toBeNull();
  });
});
