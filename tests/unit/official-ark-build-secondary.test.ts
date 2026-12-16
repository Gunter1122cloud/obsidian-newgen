import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** steamcmd.net payload that lags Steam (2026-12-16 incident). */
let mirrorBuild = "27369476";

vi.mock("node:https", () => ({
  get: vi.fn((_url: string, ...rest: unknown[]) => {
    const callback = rest.find((arg) => typeof arg === "function") as ((res: unknown) => void) | undefined;
    const req = Object.assign(new EventEmitter(), {
      setTimeout: vi.fn(),
      destroy: vi.fn(),
    });
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200,
      setEncoding: vi.fn(),
      resume: vi.fn(),
    });
    setImmediate(() => {
      callback?.(res);
      res.emit(
        "data",
        JSON.stringify({ data: { "2430930": { depots: { branches: { public: { buildid: mirrorBuild } } } } } }),
      );
      res.emit("end");
    });
    return req;
  }),
}));

async function loadProbe() {
  vi.resetModules();
  return await import("@backend/domains/instances/official-ark-probe");
}

describe("newerOfficialBuild", () => {
  it("picks the higher buildid and never lets a missing side hide the other", async () => {
    const { newerOfficialBuild } = await loadProbe();
    expect(newerOfficialBuild("build 27369476", "build 27425485")).toBe("build 27425485");
    expect(newerOfficialBuild("build 27425485", "build 27369476")).toBe("build 27425485");
    expect(newerOfficialBuild(null, "build 27425485")).toBe("build 27425485");
    expect(newerOfficialBuild("build 27369476", null)).toBe("build 27369476");
    expect(newerOfficialBuild(null, null)).toBeNull();
  });
});

describe("readOfficialArkBuildCached with a direct Steam source", () => {
  beforeEach(() => {
    mirrorBuild = "27369476";
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("without a secondary source behaves as before (steamcmd.net only)", async () => {
    const probe = await loadProbe();
    await expect(probe.readOfficialArkBuildCached(true)).resolves.toBe("build 27369476");
  });

  it("forced check reports the newer Steam build when steamcmd.net lags", async () => {
    const probe = await loadProbe();
    const source = vi.fn(async () => "build 27425485");
    probe.setSecondaryOfficialBuildSource(source);
    await expect(probe.readOfficialArkBuildCached(true)).resolves.toBe("build 27425485");
    expect(source).toHaveBeenCalledTimes(1);
  });

  it("normal poll does not wait for SteamCMD, then uses its result once it lands", async () => {
    const probe = await loadProbe();
    let release: (value: string | null) => void = () => undefined;
    const source = vi.fn(
      () =>
        new Promise<string | null>((resolve) => {
          release = resolve;
        }),
    );
    probe.setSecondaryOfficialBuildSource(source);

    await expect(probe.readOfficialArkBuildCached(false)).resolves.toBe("build 27369476");
    expect(source).toHaveBeenCalledTimes(1);

    release("build 27425485");
    await new Promise((resolve) => setImmediate(resolve));
    await expect(probe.readOfficialArkBuildCached(false)).resolves.toBe("build 27425485");
    // Still fresh: no second SteamCMD run.
    expect(source).toHaveBeenCalledTimes(1);
  });

  it("a failing SteamCMD probe falls back to steamcmd.net", async () => {
    const probe = await loadProbe();
    probe.setSecondaryOfficialBuildSource(async () => {
      throw new Error("steamcmd broke");
    });
    await expect(probe.readOfficialArkBuildCached(true)).resolves.toBe("build 27369476");
  });

  it("a stale SteamCMD answer does not override a newer steamcmd.net build", async () => {
    mirrorBuild = "27500000";
    const probe = await loadProbe();
    probe.setSecondaryOfficialBuildSource(async () => "build 27425485");
    await expect(probe.readOfficialArkBuildCached(true)).resolves.toBe("build 27500000");
  });
});
