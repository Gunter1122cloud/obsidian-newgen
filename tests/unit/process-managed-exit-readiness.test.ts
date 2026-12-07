import { describe, expect, it, vi } from "vitest";
import { handleManagedProcessExit, type ManagedExitProcess } from "@backend/infra/process/process-managed-exit";

function makeHost(managed: ManagedExitProcess) {
  const unexpected = vi.fn();
  const host = {
    getManaged: () => managed,
    flushRuntimePartials: vi.fn(),
    appendRuntimeLog: vi.fn(),
    clearProcessCheckpoint: vi.fn(),
    getRuntimeLogSnapshot: () => [],
    deleteManagedUnlessError: vi.fn(),
    emitOperatorClosed: vi.fn(),
    emitUnexpectedExit: unexpected,
    emitStatus: vi.fn(),
  };
  return { host, unexpected };
}

function managedWith(partial: Partial<ManagedExitProcess>): ManagedExitProcess {
  return {
    status: "running",
    lastError: null,
    readinessGeneration: 1,
    logTailer: null,
    installDir: "Z:\\does-not-exist",
    logSessionAnchor: { identity: null, size: 0, mtimeMs: 0 },
    ...partial,
  };
}

describe("handleManagedProcessExit after a readiness timeout (N-H2)", () => {
  it("reports the kill that follows a readiness timeout as a failed start", () => {
    const managed = managedWith({
      status: "error",
      readinessTimedOut: true,
      lastError: "Server did not become ready in time",
    });
    const { host, unexpected } = makeHost(managed);
    handleManagedProcessExit(host, "s1", managed, 1);
    expect(unexpected).toHaveBeenCalledTimes(1);
    expect(unexpected.mock.calls[0]?.[0]).toMatchObject({
      serverId: "s1",
      phase: "starting",
      lastError: "Server did not become ready in time",
    });
  });

  it("still ignores an exit after a different error (no timeout flag)", () => {
    const managed = managedWith({ status: "error", lastError: "stuck" });
    const { host, unexpected } = makeHost(managed);
    handleManagedProcessExit(host, "s1", managed, 1);
    expect(unexpected).not.toHaveBeenCalled();
  });

  it("does not treat a clean stop as a crash", () => {
    const managed = managedWith({ status: "stopping", readinessTimedOut: true });
    const { host, unexpected } = makeHost(managed);
    handleManagedProcessExit(host, "s1", managed, 0);
    expect(unexpected).not.toHaveBeenCalled();
  });
});
