import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import type { DatabaseSync } from "node:sqlite";
import { openDatabase } from "@backend/infra/db/database";
import { ServerRepository } from "@backend/infra/db/server-repository";
import { InstanceLockManager } from "@backend/orchestration/instance-lock-manager";
import { InstanceService } from "@backend/domains/instances/instance-service";
import type { BackupService } from "@backend/domains/backups/backup-service";
import type { ProcessManager } from "@backend/infra/process/process-manager";
import {
  applyServerProfilePatch,
  isServerProfilePatch,
  normalizeDisabledMods,
  serverProfileToInput,
} from "@shared/server/server-profile";
import type { ServerProfile, ServerProfileInput } from "@shared/types";

vi.mock("@backend/domains/instances/sync-profile-ini", () => {
  const syncProfileSettingsToIni = vi.fn(async (_profile?: unknown) => undefined);
  return {
    syncProfileSettingsToIni,
    applyProfileOwnedIni: vi.fn(
      async (profile: { id: string }, syncVia?: (serverId: string, profile?: unknown) => Promise<void>) => {
        if (syncVia !== undefined) {
          await syncVia(profile.id, profile);
          return;
        }
        await syncProfileSettingsToIni(profile);
      },
    ),
    gameUserSettingsIniPath: vi.fn(() => "C:\\asa\\island\\GameUserSettings.ini"),
  };
});

function input(overrides: Partial<ServerProfileInput> = {}): ServerProfileInput {
  return {
    name: "Island",
    map: "TheIsland_WP",
    installDir: "C:\\asa\\island",
    sessionName: "My Island",
    maxPlayers: 70,
    gamePort: 7777,
    queryPort: 27015,
    rconPort: 27020,
    serverPassword: null,
    adminPassword: "admin1234",
    clusterId: null,
    clusterDir: null,
    extraArgs: ["-NoBattlEye"],
    structuredLaunchArgs: {},
    mods: ["111"],
    disabledMods: [],
    modMetadataCache: {},
    autoStart: false,
    useAsaApi: false,
    useAsaApiLoader: false,
    ...overrides,
  };
}

describe("server-profile patch helpers (#209)", () => {
  it("applies launch and mods patches without touching the other group", () => {
    const existing = {
      ...input(),
      id: "s1",
      enabled: true,
      createdAt: "t0",
      updatedAt: "t0",
    } satisfies ServerProfile;

    const afterLaunch = applyServerProfilePatch(existing, {
      group: "launch",
      extraArgs: ["-ForceAllowCaveFlyers"],
      structuredLaunchArgs: { forcerespawndinos: { enabled: true } },
    });
    expect(afterLaunch.extraArgs).toEqual(["-ForceAllowCaveFlyers"]);
    expect(afterLaunch.mods).toEqual(["111"]);

    const afterMods = applyServerProfilePatch(
      { ...existing, ...afterLaunch, id: "s1", enabled: true, createdAt: "t0", updatedAt: "t1" },
      {
        group: "mods",
        mods: ["111", "222"],
        disabledMods: ["222"],
        passiveMods: [],
      },
    );
    expect(afterMods.extraArgs).toEqual(["-ForceAllowCaveFlyers"]);
    expect(afterMods.mods).toEqual(["111", "222"]);
    expect(afterMods.disabledMods).toEqual(["222"]);
  });

  it("validates patch shapes", () => {
    expect(
      isServerProfilePatch({
        group: "launch",
        extraArgs: [],
        structuredLaunchArgs: {},
      }),
    ).toBe(true);
    expect(
      isServerProfilePatch({
        group: "mods",
        mods: ["1"],
        disabledMods: [],
        passiveMods: [],
      }),
    ).toBe(true);
    expect(isServerProfilePatch({ group: "launch" })).toBe(false);
    expect(isServerProfilePatch({ group: "identity" })).toBe(false);
  });

  it("serverProfileToInput drops generated fields", () => {
    const profile = {
      ...input({ mapModId: "962796" }),
      id: "s1",
      enabled: true,
      createdAt: "t0",
      updatedAt: "t1",
    } satisfies ServerProfile;
    expect(serverProfileToInput(profile)).toEqual(
      expect.objectContaining({
        mapModId: "962796",
        mods: ["111"],
      }),
    );
    expect(serverProfileToInput(profile)).not.toHaveProperty("id");
  });
});

describe("InstanceService.updatePatch concurrency (#209)", () => {
  let db: DatabaseSync;
  let repo: ServerRepository;
  let instances: InstanceService;

  beforeEach(() => {
    db = openDatabase(":memory:");
    repo = new ServerRepository(db);
    const processes = Object.assign(new EventEmitter(), {
      syncRuntimeAuth: () => undefined,
    }) as unknown as ProcessManager;
    instances = new InstanceService(repo, processes, {} as BackupService, new InstanceLockManager());
  });

  afterEach(() => {
    db.close();
  });

  it("keeps launch args when a mods patch races after a launch patch", async () => {
    const created = repo.create(input());

    const launch = instances.updatePatch(created.id, {
      group: "launch",
      extraArgs: ["-ForceAllowCaveFlyers"],
      structuredLaunchArgs: { servergamelog: { enabled: true } },
    });
    const mods = instances.updatePatch(created.id, {
      group: "mods",
      mods: ["111", "222"],
      disabledMods: ["222"],
      passiveMods: [],
      modMetadataCache: {},
    });

    await Promise.all([launch, mods]);
    const final = repo.get(created.id)!;
    expect(final.extraArgs).toEqual(["-ForceAllowCaveFlyers"]);
    expect(final.structuredLaunchArgs).toEqual({
      servergamelog: { enabled: true },
    });
    expect(final.mods).toEqual(["111", "222"]);
    expect(final.disabledMods).toEqual(["222"]);
    // Settled chains drop their Map entry so deleted/churned IDs cannot leak.
    await Promise.resolve();
    expect(
      (
        instances as unknown as {
          profileWrites: { hasPending: (id: string) => boolean };
        }
      ).profileWrites.hasPending(created.id),
    ).toBe(false);
  });

  it("applies asaApi patch without clearing mods", async () => {
    const created = repo.create(input());
    const updated = await instances.updatePatch(created.id, {
      group: "asaApi",
      useAsaApi: true,
      useAsaApiLoader: true,
    });
    expect(updated.useAsaApi).toBe(true);
    expect(updated.useAsaApiLoader).toBe(true);
    expect(updated.mods).toEqual(["111"]);
    expect(
      isServerProfilePatch({
        group: "asaApi",
        useAsaApi: false,
        useAsaApiLoader: false,
      }),
    ).toBe(true);
  });

  it("accepts optional allowUnverifiedModIds on mods patches (#698)", () => {
    expect(
      isServerProfilePatch({
        group: "mods",
        mods: ["932759"],
        disabledMods: ["932759"],
        passiveMods: [],
        allowUnverifiedModIds: ["932759"],
      }),
    ).toBe(true);
    expect(
      isServerProfilePatch({
        group: "mods",
        mods: ["932759"],
        disabledMods: ["932759"],
        passiveMods: [],
        allowUnverifiedModIds: [1],
      }),
    ).toBe(false);
  });
});

describe("normalizeDisabledMods (#637)", () => {
  it("defaults to every mod disabled and drops IDs not on the list", () => {
    expect(normalizeDisabledMods(["111", "222"])).toEqual(["111", "222"]);
    expect(normalizeDisabledMods(["111", "222"], ["222", "999"])).toEqual(["222"]);
    expect(normalizeDisabledMods(["111", "222"], [])).toEqual([]);
    expect(normalizeDisabledMods([], ["111"])).toEqual([]);
    expect(normalizeDisabledMods(["111", "111"], ["111"])).toEqual(["111"]);
  });
});

describe("cluster profile patch (N-L11)", () => {
  it("changes only cluster membership and keeps every other group", () => {
    const now = "2026-12-07T00:00:00.000Z";
    const existing: ServerProfile = {
      ...input({ extraArgs: ["-NoBattlEye"], mods: ["111"], disabledMods: [], clusterId: null, clusterDir: null }),
      id: "srv",
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    const patch = { group: "cluster" as const, clusterId: "uk", clusterDir: "D:\\Cluster" };
    expect(isServerProfilePatch(patch)).toBe(true);
    expect(isServerProfilePatch({ group: "cluster", clusterId: 5, clusterDir: null })).toBe(false);
    const merged = applyServerProfilePatch(existing, patch);
    expect(merged).toEqual({ ...serverProfileToInput(existing), clusterId: "uk", clusterDir: "D:\\Cluster" });
  });
});
