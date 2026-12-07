import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRendererApiMock } from "@renderer/test/createRendererApiMock";
import { defaultMaintenancePolicy } from "@shared/maintenance/maintenance-policy";
import type { IpcResult } from "@shared/ipc";
import type { MaintenancePolicyStatus } from "@shared/types";
import { useMaintenancePanel } from "./useMaintenancePanel";

function status(restartEnabled: boolean): MaintenancePolicyStatus {
  return {
    ...defaultMaintenancePolicy("srv-1", "2026-01-01T00:00:00.000Z"),
    restartEnabled,
    schedulePaused: false,
    nextRestartAt: null,
    countdownRemainingMs: null,
    countdownPhase: "idle",
    countdownKind: null,
    lastRestartAt: null,
    lastRestartOk: null,
    lastUpdateAt: null,
    lastUpdateOk: null,
    steamUpdateAvailable: false,
    lastWipeAt: null,
    lastWipeOk: null,
    cancelable: false,
  };
}

describe("useMaintenancePanel", () => {
  beforeEach(() => {
    window.api = createRendererApiMock();
  });

  it("drops a poll that started before a write and returns after it", async () => {
    let releaseStalePoll: (value: IpcResult<MaintenancePolicyStatus>) => void = () => {};
    let calls = 0;
    window.api.getMaintenancePolicy = vi.fn(() => {
      calls += 1;
      if (calls === 1) return Promise.resolve({ ok: true as const, data: status(false) });
      return new Promise<IpcResult<MaintenancePolicyStatus>>((resolve) => {
        releaseStalePoll = resolve;
      });
    });
    window.api.setMaintenancePolicy = vi.fn(() => Promise.resolve({ ok: true as const, data: status(true) }));

    const { result } = renderHook(() => useMaintenancePanel("srv-1"));
    await waitFor(() => {
      expect(result.current.policy?.restartEnabled).toBe(false);
    });

    // A poll is in flight (it read the policy before the write).
    let stalePoll: Promise<void> = Promise.resolve();
    act(() => {
      stalePoll = result.current.reload();
    });
    await act(async () => {
      await result.current.patch({ restartEnabled: true });
    });
    expect(result.current.policy?.restartEnabled).toBe(true);

    await act(async () => {
      releaseStalePoll({ ok: true, data: status(false) });
      await stalePoll;
    });
    expect(result.current.policy?.restartEnabled).toBe(true);
  });
});
