import { describe, expect, it, vi } from "vitest";
import {
  evaluateCanary,
  gateBuildFromSteamLabel,
  gateWriteForVerdict,
  parseUpdateGateConfig,
  type UpdateGateConfig,
  type UpdateGateState,
} from "../../src/shared/maintenance/update-gate";
import { UpdateGateRuntime, type UpdateGateDeps } from "../../src/backend/domains/maintenance/update-gate-runtime";
import { MariaDbUpdateGateStore, type UpdateGateRow } from "../../src/backend/domains/maintenance/update-gate-store";
import { updateGateView } from "../../src/renderer/src/features/overview/components/UpdateGateBanner/updateGateModel";
import { stubInstallationInfo } from "../helpers/installation-info";

const db = { host: "192.168.1.200", port: 3306, user: "gate", password: "pw", database: "lethalquests" };

describe("parseUpdateGateConfig", () => {
  it("reads a canary config with defaults", () => {
    const config = parseUpdateGateConfig({ role: "canary", canaryServerName: " Aberration ", db });
    expect(config).toMatchObject({
      role: "canary",
      canaryServerName: "Aberration",
      table: "newgen_update_gate",
      checkIntervalMs: 600_000,
      stableMs: 300_000,
    });
  });

  it("turns the gate off for missing or unsafe values", () => {
    expect(parseUpdateGateConfig({ role: "canary", db })).toBeNull();
    expect(parseUpdateGateConfig({ role: "boss", db })).toBeNull();
    expect(parseUpdateGateConfig({ role: "follower", db: { ...db, host: "" } })).toBeNull();
    expect(parseUpdateGateConfig({ role: "follower", db, table: "x; DROP TABLE y" })).toBeNull();
    expect(parseUpdateGateConfig({ role: "follower", db: { ...db, database: "a`b" } })).toBeNull();
    expect(parseUpdateGateConfig(null)).toBeNull();
  });

  it("a follower ignores any canary name and keeps custom intervals", () => {
    const config = parseUpdateGateConfig({
      role: "follower",
      canaryServerName: "Aberration",
      db,
      checkIntervalMinutes: 5,
      stableMinutes: 2,
    });
    expect(config).toMatchObject({ canaryServerName: null, checkIntervalMs: 300_000, stableMs: 120_000 });
  });
});

describe("gate rules", () => {
  it("parses Steam build labels", () => {
    expect(gateBuildFromSteamLabel("build 21345678")).toBe("21345678");
    expect(gateBuildFromSteamLabel("21345678")).toBe("21345678");
    expect(gateBuildFromSteamLabel("v58.1")).toBeNull();
    expect(gateBuildFromSteamLabel(null)).toBeNull();
  });

  it("is green only on the new build, running for the stable time", () => {
    const base = { onOfficialBuild: true, running: true, uptimeMs: 400_000, stableMs: 300_000 };
    expect(evaluateCanary(base)).toBe("green");
    expect(evaluateCanary({ ...base, uptimeMs: 10_000 })).toBe("settling");
    expect(evaluateCanary({ ...base, running: false })).toBe("down");
    expect(evaluateCanary({ ...base, onOfficialBuild: false })).toBe("updating");
  });

  it("never writes green back down and writes each state once", () => {
    expect(gateWriteForVerdict("down", "green")).toBeNull();
    expect(gateWriteForVerdict("green", "pending")).toBe("green");
    expect(gateWriteForVerdict("down", "pending")).toBe("failed");
    expect(gateWriteForVerdict("down", "failed")).toBeNull();
    expect(gateWriteForVerdict("updating", "unknown")).toBe("pending");
    expect(gateWriteForVerdict("updating", "pending")).toBeNull();
    expect(gateWriteForVerdict("settling", "failed")).toBeNull();
  });
});

function gateConfig(role: "canary" | "follower"): UpdateGateConfig {
  return parseUpdateGateConfig({ role, canaryServerName: role === "canary" ? "Aberration" : undefined, db })!;
}

function harness(
  role: "canary" | "follower",
  opts: { canaryBuild?: string; status?: string; startedAgoMs?: number } = {},
) {
  let now = Date.parse("2026-12-18T12:00:00Z");
  const rows = new Map<string, UpdateGateRow>();
  const store = {
    read: vi.fn(async (build: string) => rows.get(build) ?? null),
    write: vi.fn(async (build: string, state: Exclude<UpdateGateState, "unknown">, detail: string, by: string) => {
      const current = rows.get(build);
      if (current?.state === "green" && state !== "green") return;
      rows.set(build, { state, detail, reportedBy: by, updatedUtc: "" });
    }),
  };
  const runtime = {
    status: opts.status ?? "running",
    startedAt: new Date(now - (opts.startedAgoMs ?? 600_000)).toISOString(),
  };
  const deps: UpdateGateDeps = {
    config: gateConfig(role),
    store,
    hostName: "UK-HOME-02",
    servers: () =>
      [
        { id: "ab", name: "Aberration" },
        { id: "rag", name: "Ragnarok" },
      ] as never,
    installation: async () => ({
      officialSteamBuild: "build 500",
      servers: [
        stubInstallationInfo({ serverId: "ab", health: "ready", steamBuild: `build ${opts.canaryBuild ?? "500"}` }),
        stubInstallationInfo({ serverId: "rag", health: "ready", steamBuild: "build 400" }),
      ],
    }),
    runtime: (serverId) =>
      ({
        serverId,
        status: runtime.status,
        processLive: runtime.status === "running",
        pid: 1,
        startedAt: runtime.startedAt,
        lastError: null,
      }) as never,
    recoveryPending: vi.fn(() => false),
    rconAlive: vi.fn(async () => true),
    startServer: vi.fn(async () => undefined),
    addEvent: vi.fn(),
    now: () => now,
  };
  const gate = new UpdateGateRuntime(deps);
  return { gate, deps, rows, store, runtime, advance: (ms: number) => (now += ms) };
}

describe("UpdateGateRuntime", () => {
  it("canary on the new build and stable → writes green, then followers may update", async () => {
    const h = harness("canary");
    expect(h.gate.mayAutoUpdate("rag", "build 500")).toBe(false);
    await h.gate.tick();
    expect(h.rows.get("500")?.state).toBe("green");
    expect(h.gate.mayAutoUpdate("rag", "build 500")).toBe(true);
    expect(h.gate.mayAutoUpdate("ab", "build 500")).toBe(true);
  });

  it("canary still updating → pending; followers wait and log the wait once", async () => {
    const h = harness("canary", { canaryBuild: "400" });
    await h.gate.tick();
    expect(h.rows.get("500")?.state).toBe("pending");
    expect(h.gate.mayAutoUpdate("rag", "build 500")).toBe(false);
    expect(h.gate.mayAutoUpdate("rag", "build 500")).toBe(false);
    expect(h.deps.addEvent).toHaveBeenCalledTimes(1);
    expect(h.gate.mayAutoUpdate("ab", "build 500")).toBe(true);
  });

  it("checks at most once per interval, so a stable canary turns green on the 10-minute check", async () => {
    const h = harness("canary", { startedAgoMs: 60_000 });
    await h.gate.tick();
    expect(h.rows.get("500")?.state).toBe("pending");
    h.advance(5 * 60_000);
    await h.gate.tick();
    expect(h.store.read).toHaveBeenCalledTimes(1);
    h.advance(5 * 60_000);
    await h.gate.tick();
    expect(h.rows.get("500")?.state).toBe("green");
  });

  it("a crashed canary is marked failed, alerted once, and started again on every check", async () => {
    const h = harness("canary", { status: "error" });
    await h.gate.tick();
    expect(h.rows.get("500")?.state).toBe("failed");
    expect(h.deps.startServer).toHaveBeenCalledWith("ab");
    h.advance(10 * 60_000);
    await h.gate.tick();
    expect(h.deps.startServer).toHaveBeenCalledTimes(2);
    expect(vi.mocked(h.deps.addEvent).mock.calls.filter((call) => call[2] === "error")).toHaveLength(1);
    expect(h.gate.mayAutoUpdate("rag", "build 500")).toBe(false);
  });

  it("does not start a canary someone stopped, or one crash recovery is restarting", async () => {
    const stopped = harness("canary", { status: "stopped" });
    await stopped.gate.tick();
    expect(stopped.deps.startServer).not.toHaveBeenCalled();
    const recovering = harness("canary", { status: "error" });
    vi.mocked(recovering.deps.recoveryPending).mockReturnValue(true);
    await recovering.gate.tick();
    expect(recovering.deps.startServer).not.toHaveBeenCalled();
  });

  it("is not green while RCON does not answer", async () => {
    const h = harness("canary");
    vi.mocked(h.deps.rconAlive).mockResolvedValue(false);
    await h.gate.tick();
    expect(h.rows.get("500")?.state).toBe("pending");
  });

  it("a follower only reads, and waits when the database is down", async () => {
    const h = harness("follower");
    await h.gate.tick();
    expect(h.store.write).not.toHaveBeenCalled();
    expect(h.gate.mayAutoUpdate("ab", "build 500")).toBe(false);
    h.rows.set("500", { state: "green", detail: "", reportedBy: "UK-HOME-02", updatedUtc: "" });
    h.store.read.mockRejectedValueOnce(new Error("connect ETIMEDOUT"));
    await h.gate.tick(true);
    expect(h.gate.status().lastError).toBe("connect ETIMEDOUT");
    expect(h.gate.mayAutoUpdate("rag", "build 500")).toBe(false);
    await h.gate.tick(true);
    expect(h.gate.mayAutoUpdate("rag", "build 500")).toBe(true);
  });

  it("manual release writes green and logs a warning", async () => {
    const h = harness("follower");
    await h.gate.tick();
    await h.gate.releaseManually("500");
    expect(h.rows.get("500")?.state).toBe("green");
    expect(h.gate.mayAutoUpdate("rag", "build 500")).toBe(true);
    expect(vi.mocked(h.deps.addEvent).mock.calls.some((call) => call[2] === "warning")).toBe(true);
  });
});

describe("MariaDbUpdateGateStore", () => {
  function fakeConnection(rows: unknown[] = []) {
    return { query: vi.fn(async () => [rows, []]), end: vi.fn(async () => undefined), destroy: vi.fn() };
  }

  it("reads one row with a bound build id and always closes the connection", async () => {
    const connection = fakeConnection([
      { state: "green", detail: "ok", reported_by: "UK-HOME-02", updated_utc: "2026-12-18 12:00:00" },
    ]);
    const store = new MariaDbUpdateGateStore(gateConfig("follower"), async () => connection as never);
    expect(await store.read("500")).toEqual({
      state: "green",
      detail: "ok",
      reportedBy: "UK-HOME-02",
      updatedUtc: "2026-12-18 12:00:00",
    });
    const query = (connection.query.mock.calls[0] as unknown as [{ sql: string; values: unknown[] }])[0];
    expect(query.sql).toContain("FROM `newgen_update_gate` WHERE build_id = ?");
    expect(query.values).toEqual(["500"]);
    expect(connection.end).toHaveBeenCalledTimes(1);
  });

  it("upserts without lowering a green row and closes even when the query fails", async () => {
    const connection = fakeConnection();
    const store = new MariaDbUpdateGateStore(gateConfig("canary"), async () => connection as never);
    await store.write("500", "failed", "down", "UK-HOME-02");
    const query = (connection.query.mock.calls[0] as unknown as [{ sql: string; values: unknown[] }])[0];
    expect(query.sql).toMatch(/ON DUPLICATE KEY UPDATE[\s\S]*state = IF\(state = 'green', state, VALUES\(state\)\)$/);
    expect(query.values).toEqual(["500", "failed", "down", "UK-HOME-02"]);
    connection.query.mockRejectedValueOnce(new Error("boom"));
    await expect(store.read("500")).rejects.toThrow("boom");
    expect(connection.end).toHaveBeenCalledTimes(2);
  });
});

describe("updateGateView", () => {
  const base = {
    role: "canary" as const,
    canaryServerName: "Aberration",
    build: "500",
    verdict: null,
    lastCheckedUtc: null,
    lastError: null,
  };
  it("offers the manual release only while the build is not green", () => {
    expect(updateGateView({ ...base, state: "pending" })).toMatchObject({ color: "yellow", canRelease: true });
    expect(updateGateView({ ...base, state: "failed" })).toMatchObject({ color: "red", canRelease: true });
    expect(updateGateView({ ...base, state: "green" })).toMatchObject({ color: "green", canRelease: false });
    expect(updateGateView({ ...base, build: null, state: "unknown" })).toMatchObject({ canRelease: false });
  });
});
