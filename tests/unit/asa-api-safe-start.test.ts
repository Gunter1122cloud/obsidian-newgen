import { describe, expect, it, vi } from "vitest";
import { runAsaApiSafeStart, SafeStartCancelledError } from "@backend/domains/instances/asa-api-safe-start";

describe("ASA API safe startup", () => {
  it("uses the original API launch once when it succeeds", async () => {
    const attempt = vi.fn(async () => "ready" as const);
    const discardFailedAttempt = vi.fn(async () => {});
    await expect(runAsaApiSafeStart({ useApi: true, attempt, discardFailedAttempt })).resolves.toBe("api");
    expect(attempt.mock.calls).toEqual([[false]]);
    expect(discardFailedAttempt).not.toHaveBeenCalled();
  });

  it("discards the failed launch before the single direct fallback", async () => {
    const sequence: string[] = [];
    const result = await runAsaApiSafeStart({
      useApi: true,
      attempt: async (withoutApi) => {
        sequence.push(withoutApi ? "direct" : "api");
        return withoutApi ? "ready" : "failed";
      },
      discardFailedAttempt: async () => {
        sequence.push("discard");
      },
    });
    expect(result).toBe("fallback");
    expect(sequence).toEqual(["api", "discard", "direct"]);
  });

  it("cleans up both failed attempts and does not retry indefinitely", async () => {
    const attempt = vi.fn(async () => "failed" as const);
    const discardFailedAttempt = vi.fn(async () => {});
    await expect(runAsaApiSafeStart({ useApi: true, attempt, discardFailedAttempt })).rejects.toThrow(
      "with and without ASA API",
    );
    expect(attempt.mock.calls).toEqual([[false], [true]]);
    expect(discardFailedAttempt).toHaveBeenCalledTimes(2);
  });

  it("does not retry or discard a manually cancelled launch", async () => {
    const attempt = vi.fn(async () => "cancelled" as const);
    const discardFailedAttempt = vi.fn(async () => {});
    await expect(runAsaApiSafeStart({ useApi: true, attempt, discardFailedAttempt })).rejects.toBeInstanceOf(
      SafeStartCancelledError,
    );
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(discardFailedAttempt).not.toHaveBeenCalled();
  });

  it("does not start a second process when cleanup fails", async () => {
    const attempt = vi.fn(async () => "failed" as const);
    const discardFailedAttempt = vi.fn(async () => {
      throw new Error("process still live");
    });
    await expect(runAsaApiSafeStart({ useApi: true, attempt, discardFailedAttempt })).rejects.toThrow(
      "process still live",
    );
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("never adds an API attempt for profiles already configured without ASA API", async () => {
    const attempt = vi.fn(async () => "failed" as const);
    const discardFailedAttempt = vi.fn(async () => {});
    await expect(runAsaApiSafeStart({ useApi: false, attempt, discardFailedAttempt })).rejects.toThrow(
      "ASA server startup failed",
    );
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(discardFailedAttempt).toHaveBeenCalledTimes(1);
  });
});
