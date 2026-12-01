import { describe, expect, it } from "vitest";
import {
  appendRuntimeLogRing,
  hasReadyLogLine,
  isStartupAdvertisement,
  shouldDelayRconProbe,
  splitRuntimeLogChunk,
} from "@backend/infra/process/process-readiness";

describe("process-readiness helpers", () => {
  it("detects ready log lines", () => {
    expect(hasReadyLogLine(["[system] Server has completed startup"])).toBe(true);
    expect(hasReadyLogLine(["still booting"])).toBe(false);
  });

  it("requires the full advertising message from the current ShooterGame log stream", () => {
    const message = "Server has completed startup and is now advertising for join.";
    expect(isStartupAdvertisement("log", message)).toBe(true);
    expect(isStartupAdvertisement("log", `[2026.12.01-18.00.00:000][  0]LogShooter: ${message}`)).toBe(true);
    expect(isStartupAdvertisement("system", message)).toBe(false);
    expect(isStartupAdvertisement("stdout", message)).toBe(false);
    expect(isStartupAdvertisement("log", "Server has completed startup")).toBe(false);
    expect(isStartupAdvertisement("log", "RCON listening")).toBe(false);
  });

  it("delays RCON probes until min wait or log signal", () => {
    expect(
      shouldDelayRconProbe({
        sawLogSignal: false,
        elapsedMs: 1000,
        minWaitMs: 5000,
      }),
    ).toBe(true);
    expect(
      shouldDelayRconProbe({
        sawLogSignal: true,
        elapsedMs: 1000,
        minWaitMs: 5000,
      }),
    ).toBe(false);
  });

  it("splits runtime log chunks and trims ring buffer", () => {
    expect(splitRuntimeLogChunk("", "line1\npartial")).toEqual({
      completeLines: ["line1"],
      remainder: "partial",
    });
    const ring = appendRuntimeLogRing(["a"], "b", 2);
    expect(ring).toEqual(["a", "b"]);
  });
});
