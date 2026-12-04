import type { AsaLaunchOptionEntry, AsaLaunchOptionStatus } from "@shared/asa/asa-launch-options-catalog";

/** Filters shown in the browse modal (`unsupported` rows omitted). */
export type CatalogStatusFilter = "all" | "supported" | "uncertain" | "newGenOwned";

export const CATALOG_STATUS_FILTERS: readonly CatalogStatusFilter[] = [
  "all",
  "supported",
  "uncertain",
  "newGenOwned",
] as const;

export function catalogStatusLabel(status: CatalogStatusFilter | "unsupported"): string {
  switch (status) {
    case "all":
      return "All";
    case "supported":
      return "Supported";
    case "unsupported":
      return "Unsupported";
    case "uncertain":
      return "Uncertain";
    case "newGenOwned":
      return "NewGen-managed";
  }
}

export function catalogStatusToneClass(status: Exclude<AsaLaunchOptionStatus, "unsupported">): string {
  switch (status) {
    case "supported":
      return "toneOk";
    case "uncertain":
      return "toneWarn";
    case "newGenOwned":
      return "toneCryo";
  }
}

export function catalogStatusFilterTooltip(filter: CatalogStatusFilter): string {
  switch (filter) {
    case "all":
      return "ASA options you can browse here. Rows marked unsupported stay hidden.";
    case "supported":
      return "These work on ASA. You can turn them on from the Launch tab.";
    case "uncertain":
      return "The wiki is not sure these work on ASA. They stay here for reference, not on the Launch tab.";
    case "newGenOwned":
      return "NewGen already manages these values through Server settings, Mods, or cluster. Do not add them again in Extra arguments.";
  }
}

/** Operator-facing surface that already manages this launch token. */
export type NewGenManagedSurface = "Server settings" | "Mods" | "GameUserSettings (GUS) INI" | "Game INI" | "Launch";

export const NEWGEN_OWNED_CATALOG_IDS = [
  "map-session",
  "port",
  "winlivemaxplayers-integer",
  "mods",
  "clusterid",
  "cluster-dir",
  "no-transfer-from-filtering",
] as const;

type NewGenOwnedCatalogId = (typeof NEWGEN_OWNED_CATALOG_IDS)[number];

const NEWGEN_MANAGED_SURFACE_BY_ID: Record<NewGenOwnedCatalogId, NewGenManagedSurface> = {
  "map-session": "Server settings",
  port: "Server settings",
  "winlivemaxplayers-integer": "Server settings",
  mods: "Mods",
  clusterid: "Server settings",
  "cluster-dir": "Server settings",
  "no-transfer-from-filtering": "Server settings",
};

function isNewGenOwnedCatalogId(id: string): id is NewGenOwnedCatalogId {
  return (NEWGEN_OWNED_CATALOG_IDS as readonly string[]).includes(id);
}

export function newGenManagedSurfaceForCatalogId(id: string): NewGenManagedSurface {
  if (!isNewGenOwnedCatalogId(id)) {
    throw new Error(
      `NewGen-managed catalog id "${id}" has no managed-surface mapping; add it to the managed-surface map.`,
    );
  }
  return NEWGEN_MANAGED_SURFACE_BY_ID[id];
}

export function newGenManagedLaunchCopy(id: string): string {
  return `NewGen already manages this from ${newGenManagedSurfaceForCatalogId(id)}. Do not add it in Extra arguments.`;
}

export type CatalogBrowseSecondary =
  { kind: "managed"; text: string } | { kind: "conflicts"; items: readonly string[] };

/** List/detail secondary line: hide extraArgs audit tokens on NewGen-owned rows. */
export function catalogBrowseSecondary(
  entry: Pick<AsaLaunchOptionEntry, "id" | "status" | "conflicts">,
): CatalogBrowseSecondary | null {
  if (entry.status === "newGenOwned") {
    return { kind: "managed", text: newGenManagedLaunchCopy(entry.id) };
  }
  if (entry.conflicts.length > 0) {
    return { kind: "conflicts", items: entry.conflicts };
  }
  return null;
}

/** Internal manager-owned notes stay out of the browse UI; Managed copy covers them. */
export function shouldShowCatalogNotes(entry: Pick<AsaLaunchOptionEntry, "status" | "notes">): boolean {
  if (entry.status === "newGenOwned") return false;
  return Boolean(entry.notes?.trim());
}

/** Hide boilerplate “stays off / built-in default” rows in the browse UI. */
export function isInformativeDefaultSemantics(text: string): boolean {
  const value = text.trim().toLowerCase();
  if (!value) return false;
  if (value === "if omitted, this option stays off.") return false;
  if (value === "if omitted, asa keeps its built-in default.") return false;
  return true;
}
