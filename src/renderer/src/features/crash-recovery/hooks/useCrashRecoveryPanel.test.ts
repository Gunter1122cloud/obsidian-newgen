import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRendererApiMock } from "@renderer/test/createRendererApiMock";
import { defaultCrashRecoveryPolicy } from "@shared/crash-recovery/crash-recovery-policy";
import type { IpcResult } from "@shared/ipc";
import type { CrashRecoveryPolicy } from "@shared/types";
import { useCrashRecoveryPanel } from "./useCrashRecoveryPanel";

function policy(enabled: boolean): CrashRecoveryPolicy {
  return { ...defaultCrashRecoveryPolicy("srv-1", "2026-01-01T00:00:00.000Z"), enabled };
}

describe("useCrashRecoveryPanel", () => {
  beforeEach(() => {
    window.api = createRendererApiMock();
  });

  it("drops a poll that started before a write, so the next patch keeps the new value", async () => {
    let releaseStalePoll: (value: IpcResult<CrashRecoveryPolicy>) => void = () => {};
    let calls = 0;
    window.api.getCrashRecoveryPolicy = vi.fn(() => {
      calls += 1;
      if (calls === 1) return Promise.resolve({ ok: true as const, data: policy(false) });
      return new Promise<IpcResult<CrashRecoveryPolicy>>((resolve) => {
        releaseStalePoll = resolve;
      });
    });
    const setCrashRecoveryPolicy = vi.fn((_id: string, next: Omit<CrashRecoveryPolicy, "serverId">) =>
      Promise.resolve({ ok: true as const, data: { ...policy(next.enabled), maxAttempts: next.maxAttempts } }),
    );
    window.api.setCrashRecoveryPolicy = setCrashRecoveryPolicy as unknown as typeof window.api.setCrashRecoveryPolicy;

    const { result } = renderHook(() => useCrashRecoveryPanel("srv-1"));
    await waitFor(() => {
      expect(result.current.policy?.enabled).toBe(false);
    });

    let stalePoll: Promise<void> = Promise.resolve();
    act(() => {
      stalePoll = result.current.reload();
    });
    await act(async () => {
      await result.current.patch({ enabled: true });
    });
    await act(async () => {
      releaseStalePoll({ ok: true, data: policy(false) });
      await stalePoll;
    });
    expect(result.current.policy?.enabled).toBe(true);

    await act(async () => {
      await result.current.patch({ maxAttempts: 7 });
    });
    expect(setCrashRecoveryPolicy).toHaveBeenLastCalledWith(
      "srv-1",
      expect.objectContaining({ enabled: true, maxAttempts: 7 }),
    );
  });
});
