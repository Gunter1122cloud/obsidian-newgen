import type { UpdateGateStatus } from "@shared/maintenance/update-gate";

export interface UpdateGateView {
  color: "green" | "yellow" | "red" | "gray";
  /** English label key; `{canary}` and `{build}` are filled in after translation. */
  headline: string;
  canary: string;
  build: string;
  canRelease: boolean;
}

export function updateGateView(status: UpdateGateStatus): UpdateGateView {
  const canary = status.canaryServerName ?? "the canary map";
  const build = status.build ?? "?";
  const canRelease = status.build !== null && status.state !== "green";
  if (status.build === null) {
    return { color: "gray", headline: "Waiting for the first gate check.", canary, build, canRelease: false };
  }
  switch (status.state) {
    case "green":
      return { color: "green", headline: "Build {build} is green: every map may update.", canary, build, canRelease };
    case "failed":
      return {
        color: "red",
        headline: "{canary} is not running on build {build}. The other maps wait; NewGen keeps retrying.",
        canary,
        build,
        canRelease,
      };
    case "pending":
      return {
        color: "yellow",
        headline: "{canary} is taking build {build} first. The other maps wait until it runs green.",
        canary,
        build,
        canRelease,
      };
    case "unknown":
      return {
        color: "yellow",
        headline: "No gate result for build {build} yet. The other maps wait.",
        canary,
        build,
        canRelease,
      };
  }
}
