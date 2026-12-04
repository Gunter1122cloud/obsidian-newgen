import { describe, expect, it } from "vitest";
import {
  allowsPrereleaseUpdates,
  compareSemver,
  createIdleAppUpdateStatus,
  installBlockMessage,
  isAppUpdateInFlight,
  parseReleaseVersion,
  pickNewestAllowedRelease,
  shouldPreserveAppUpdateProgress,
  stripVersionPrefix,
  APP_UPDATE_FEED_NOT_READY_MESSAGE,
  isTransientAppUpdateFeedError,
  operatorFacingAppUpdateError,
  restorePhaseAfterQuietFeedFailure,
} from "../src/shared/settings/app-update";

describe("app-update helpers", () => {
  it("uses the NewGen release channel, not the upstream NewGen release channel", () => {
    expect(createIdleAppUpdateStatus("0.28.0", true).releasePageUrl).toBe(
      "https://github.com/Gunter1122cloud/obsidian-newgen/releases",
    );
  });

  it("strips optional v prefix", () => {
    expect(stripVersionPrefix("v1.2.3")).toBe("1.2.3");
    expect(stripVersionPrefix("1.2.3")).toBe("1.2.3");
    expect(stripVersionPrefix("v")).toBe("");
    expect(stripVersionPrefix("V")).toBe("");
  });

  it("rejects empty bodies after stripping the version prefix", () => {
    expect(parseReleaseVersion("v1.2.3")).toBe("1.2.3");
    expect(parseReleaseVersion("1.2.3")).toBe("1.2.3");
    expect(parseReleaseVersion("v")).toBeNull();
    expect(parseReleaseVersion("V")).toBeNull();
    expect(parseReleaseVersion("   ")).toBeNull();
  });

  it("compares semver cores and prerelease order", () => {
    expect(compareSemver("0.5.2", "0.5.3")).toBeLessThan(0);
    expect(compareSemver("v0.6.0", "0.5.9")).toBeGreaterThan(0);
    expect(compareSemver("1.0.0", "1.0.0")).toBe(0);
    expect(compareSemver("1.0.0-alpha", "1.0.0")).toBeLessThan(0);
    expect(compareSemver("1.0.0-alpha.2", "1.0.0-alpha.10")).toBeLessThan(0);
    expect(compareSemver("1.0.0-alpha.10", "1.0.0-beta.1")).toBeLessThan(0);
    expect(compareSemver("1.0.0-rc.1", "1.0.0")).toBeLessThan(0);
  });

  it("allows GitHub prereleases only while on 0.x", () => {
    expect(allowsPrereleaseUpdates("0.5.2")).toBe(true);
    expect(allowsPrereleaseUpdates("v0.9.9")).toBe(true);
    expect(allowsPrereleaseUpdates("1.0.0")).toBe(false);
    expect(allowsPrereleaseUpdates("1.2.3")).toBe(false);
  });

  it("picks the newest allowed release, including 0.x GitHub prereleases", () => {
    const releases = [
      {
        tag_name: "v0.5.1",
        html_url: "https://github.com/Gunter1122cloud/obsidian-newgen/releases/tag/v0.5.1",
        prerelease: true,
        draft: false,
      },
      {
        tag_name: "v0.4.0",
        prerelease: true,
        draft: false,
      },
      {
        tag_name: "v0.5.2",
        prerelease: true,
        draft: true,
      },
    ];
    const newest = pickNewestAllowedRelease(releases, "0.5.0");
    expect(newest?.tag_name).toBe("v0.5.1");
  });

  it("skips tags that are only a version prefix", () => {
    const releases = [
      { tag_name: "v", prerelease: true, draft: false },
      { tag_name: "V", prerelease: true, draft: false },
      { tag_name: "v0.5.1", prerelease: true, draft: false },
    ];
    expect(pickNewestAllowedRelease(releases, "0.5.0")?.tag_name).toBe("v0.5.1");
  });

  it("ignores GitHub prereleases once the app is 1.0+", () => {
    const releases = [
      { tag_name: "v1.0.1", prerelease: true, draft: false },
      { tag_name: "v1.0.0", prerelease: false, draft: false },
    ];
    expect(pickNewestAllowedRelease(releases, "1.0.0")?.tag_name).toBe("v1.0.0");
  });

  it("marks unpackaged builds as install-blocked (dev)", () => {
    const status = createIdleAppUpdateStatus("0.5.2", false);
    expect(status.installBlockedReason).toBe("dev");
    expect(status.installBlockedMessage).toBe(installBlockMessage("dev"));
  });

  it("marks packaged idle builds as not-ready until download completes", () => {
    const status = createIdleAppUpdateStatus("0.5.2", true);
    expect(status.installBlockedReason).toBe("not-ready");
  });

  it("treats downloading and ready as in-flight update phases", () => {
    expect(isAppUpdateInFlight("downloading")).toBe(true);
    expect(isAppUpdateInFlight("ready")).toBe(true);
    expect(isAppUpdateInFlight("available")).toBe(false);
    expect(isAppUpdateInFlight("checking")).toBe(false);
  });

  it("preserves download progress when a later check reports the same version", () => {
    expect(shouldPreserveAppUpdateProgress("ready", "0.9.1", "0.9.1")).toBe(true);
    expect(shouldPreserveAppUpdateProgress("downloading", "0.9.1", "0.9.1")).toBe(true);
    expect(shouldPreserveAppUpdateProgress("ready", "0.9.1", "0.9.0")).toBe(true);
    expect(shouldPreserveAppUpdateProgress("ready", "0.9.1", "0.9.2")).toBe(false);
    expect(shouldPreserveAppUpdateProgress("available", "0.9.1", "0.9.1")).toBe(false);
  });

  it("classifies missing latest.yml and network blips as transient feed errors", () => {
    expect(
      isTransientAppUpdateFeedError(
        new Error(
          "Cannot find latest.yml in the latest release artifacts (https://github.com/Gunter1122cloud/obsidian-newgen/releases/download/v0.18.1/latest.yml): HttpError: 404",
        ),
      ),
    ).toBe(true);
    expect(isTransientAppUpdateFeedError(new Error('HttpError: 404 "Not Found"\n  at ...\nlatest.yml'))).toBe(true);
    expect(
      isTransientAppUpdateFeedError(
        Object.assign(new Error("getaddrinfo ENOTFOUND github.com"), {
          code: "ENOTFOUND",
        }),
      ),
    ).toBe(true);
    expect(isTransientAppUpdateFeedError(new Error("Downloaded update had an invalid version."))).toBe(false);
    expect(isTransientAppUpdateFeedError(new Error("Check for a NewGen update before downloading."))).toBe(false);
  });

  it("maps transient feed errors to short operator copy and trims hard errors", () => {
    expect(
      operatorFacingAppUpdateError(
        new Error("Cannot find latest.yml in the latest release artifacts (.../latest.yml): HttpError: 404"),
      ),
    ).toBe(APP_UPDATE_FEED_NOT_READY_MESSAGE);
    expect(operatorFacingAppUpdateError(new Error("Line one\nAuthorization: Bearer secret"))).toBe("Line one");
  });

  it("restores a non-error phase after a quiet transient feed failure", () => {
    expect(restorePhaseAfterQuietFeedFailure("idle")).toBe("idle");
    expect(restorePhaseAfterQuietFeedFailure("up-to-date")).toBe("up-to-date");
    expect(restorePhaseAfterQuietFeedFailure("available")).toBe("available");
    expect(restorePhaseAfterQuietFeedFailure("checking")).toBe("idle");
    expect(restorePhaseAfterQuietFeedFailure("error")).toBe("idle");
    expect(restorePhaseAfterQuietFeedFailure("ready")).toBe("ready");
  });
});
