import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  authorizeDiscordControl,
  dispatchDiscordControl,
  validDiscordControlSettings,
} from "../src/main/discord-control";
import {
  DISCORD_JOB_ACTIONS,
  type DiscordControlServices,
  type DiscordJobAction,
  DiscordJobs,
  isOwnerAction,
  safeDiscordText,
  validateDiscordAction,
} from "../src/main/discord-control-extra";

const admin = "100000000000000005";
const owner = "100000000000000007";
const map = "12345678-1234-1234-1234-123456789012";
const other = "12345678-1234-1234-1234-123456789013";
const backupId = "22345678-1234-1234-1234-123456789012";
const credential = "a".repeat(64);
let counter = 0;
const nextId = (): string => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

function fixture(options: { live?: boolean; ownerRoleIds?: string[] } = {}) {
  const live = options.live ?? true;
  const calls = {
    list: vi.fn().mockReturnValue([
      { id: map, name: "Island", installDir: ".", extraArgs: [], useAsaApi: true },
      { id: other, name: "Center", installDir: ".", extraArgs: [], useAsaApi: true },
    ]),
    statuses: vi
      .fn()
      .mockReturnValue([{ serverId: map, status: live ? "running" : "stopped", processLive: live, pid: null }]),
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
    restart: vi.fn().mockResolvedValue(undefined),
    kill: vi.fn().mockResolvedValue(undefined),
    sendRcon: vi.fn().mockResolvedValue(""),
    execRcon: vi.fn().mockResolvedValue("World Saved"),
    listPlayers: vi.fn().mockResolvedValue([{ key: "abc", name: "Player" }]),
    kickPlayer: vi.fn().mockResolvedValue("kicked"),
    banPlayer: vi.fn().mockResolvedValue("banned"),
    unbanPlayer: vi.fn().mockResolvedValue({ banned: [], warning: null }),
    listBannedPlayers: vi.fn().mockResolvedValue([{ id: "bad", name: null, flags: null }]),
    retryRconConnection: vi.fn().mockResolvedValue(undefined),
    getRconStatus: vi.fn().mockReturnValue({ status: "connected" }),
    isStopInProgress: vi.fn().mockReturnValue(false),
    withExclusiveServerFiles: vi.fn((_id: string, _why: string, work: () => Promise<unknown>) => work()),
    createManualBackup: vi.fn().mockResolvedValue([{ status: "completed", sizeBytes: 5 * 1048576 }]),
    listBackups: vi.fn().mockResolvedValue([
      { id: backupId, type: "manual", kind: "world", status: "completed", sizeBytes: 1, createdAt: "x", path: "C:\\p" },
      {
        id: other,
        type: "manual",
        kind: "world",
        status: "completed",
        sizeBytes: 1,
        createdAt: "x",
        diskMissing: true,
      },
      { id: map, type: "manual", kind: "ini", status: "completed", sizeBytes: 1, createdAt: "x" },
    ]),
    restoreBackup: vi.fn().mockResolvedValue(undefined),
    getPolicy: vi.fn().mockResolvedValue({ restartEnabled: true, nextRestartAt: null, countdownKind: null }),
    runRestartNow: vi.fn().mockResolvedValue({}),
    runUpdateNow: vi.fn().mockResolvedValue({}),
    cancelUpcoming: vi.fn().mockResolvedValue({}),
    clearSchedulePause: vi.fn().mockResolvedValue({}),
    crashPolicy: vi.fn().mockReturnValue({ enabled: true, paused: false, attempts: 1, maxAttempts: 3 }),
    resetAttempts: vi.fn(),
    enqueueUpdate: vi.fn().mockResolvedValue(undefined),
    readEvents: vi.fn().mockReturnValue([
      { serverId: map, createdAt: "x", severity: "info", message: "joined from 10.1.2.3" },
      { serverId: other, createdAt: "x", severity: "info", message: "other" },
    ]),
  };
  const services = {
    instances: calls,
    backups: {
      createManualBackup: calls.createManualBackup,
      list: calls.listBackups,
      restoreBackup: calls.restoreBackup,
    },
    maintenance: calls,
    crashRecovery: { getPolicy: calls.crashPolicy, resetAttempts: calls.resetAttempts },
    updates: calls,
    readEvents: calls.readEvents,
  } as unknown as DiscordControlServices;
  const jobs = new DiscordJobs(services);
  const audit = vi.fn();
  const claim = vi.fn().mockReturnValue(true);
  const extras = { services, jobs, ownerRoleIds: options.ownerRoleIds ?? [owner] };
  const send = async (fields: Record<string, unknown>, roleIds = [owner]) =>
    (await dispatchDiscordControl(
      calls as never,
      {
        requestId: nextId(),
        credential,
        guildId: "1",
        channelId: "1",
        userId: "9",
        roleIds,
        sentUtc: "",
        kind: "execute",
        ...fields,
      },
      "host",
      claim,
      () => true,
      new Map(),
      audit,
      undefined,
      extras,
    )) as { ok: boolean; error?: string; data: Record<string, never> & { operationId: string } };
  const run = async (action: string, fields: Record<string, unknown> = {}, roleIds = [owner]) => {
    const reply = await send({ action, mapIds: [map], track: true, ...fields }, roleIds);
    if (!reply.ok) return reply;
    await vi.waitFor(() => expect(jobs.get(reply.data.operationId)?.state).not.toBe("running"));
    return { ...reply, job: jobs.get(reply.data.operationId)! };
  };
  return { calls, jobs, audit, claim, send, run };
}

const extraFields: Partial<Record<DiscordJobAction, Record<string, string>>> = {
  broadcast: { text: "Hello" },
  rcon: { text: "ListPlayers" },
  kick: { playerKey: "abc" },
  ban: { playerKey: "abc" },
  unban: { playerKey: "abc" },
  restore: { backupId },
};

describe("extended Discord control", () => {
  it.each([
    ["start", "start"],
    ["stop", "stop"],
    ["restart", "restart"],
    ["kill", "kill"],
    ["save", "execRcon"],
    ["wipe", "execRcon"],
    ["broadcast", "execRcon"],
    ["rcon", "execRcon"],
    ["kick", "kickPlayer"],
    ["ban", "banPlayer"],
    ["unban", "unbanPlayer"],
    ["rcon-retry", "retryRconConnection"],
    ["restart-warned", "runRestartNow"],
    ["cancel-countdown", "cancelUpcoming"],
    ["schedule-resume", "clearSchedulePause"],
    ["crash-reset", "resetAttempts"],
    ["update", "runUpdateNow"],
    ["backup", "createManualBackup"],
    ["restore", "restoreBackup"],
  ] as const)("runs %s through %s once, audited, and reports the end", async (action, method) => {
    const f = fixture();
    const result = await f.run(action, extraFields[action]);
    expect(result).toMatchObject({ ok: true, job: { state: "done", action } });
    expect(f.calls[method]).toHaveBeenCalledTimes(1);
    expect(f.audit).toHaveBeenCalledWith(map, action, "9");
    expect(f.claim).toHaveBeenCalledTimes(1);
  });

  it("covers every advertised action in the table above", () => {
    expect(DISCORD_JOB_ACTIONS).toHaveLength(19);
  });

  it("keeps owner actions from other control roles and refuses them without owner roles", async () => {
    for (const action of DISCORD_JOB_ACTIONS.filter(isOwnerAction)) {
      const f = fixture();
      expect(await f.run(action, extraFields[action], [admin])).toMatchObject({ ok: false, error: "UM-DC-OWNER-ONLY" });
      const unset = fixture({ ownerRoleIds: [] });
      expect(await unset.run(action, extraFields[action])).toMatchObject({ ok: false, error: "UM-DC-OWNER-ONLY" });
      expect(f.claim).not.toHaveBeenCalled();
      expect(f.audit).not.toHaveBeenCalled();
    }
  });

  it("updates only the files of a stopped server", async () => {
    const f = fixture({ live: false });
    await f.run("update");
    expect(f.calls.enqueueUpdate).toHaveBeenCalledWith(map);
    expect(f.calls.runUpdateNow).not.toHaveBeenCalled();
  });

  it("reports a failed job with a safe reason and never retries it", async () => {
    const f = fixture();
    f.calls.start.mockRejectedValue(new Error("Port busy at 192.168.1.2:7777 password=abc"));
    const result = await f.run("start");
    expect(result).toMatchObject({ job: { state: "failed", message: "Port busy at [address] password=[hidden]" } });
    expect(f.calls.start).toHaveBeenCalledTimes(1);
  });

  it("allows one running job per map, but does not block another map", async () => {
    const f = fixture();
    let release: () => void = () => undefined;
    f.calls.restart.mockReturnValueOnce(new Promise<void>((resolve) => (release = resolve)));
    const first = await f.send({ action: "restart", mapIds: [map], track: true });
    expect(first.ok).toBe(true);
    expect(await f.send({ action: "stop", mapIds: [map], track: true })).toMatchObject({ error: "UM-DC-MAP-BUSY" });
    expect((await f.send({ action: "stop", mapIds: [other], track: true })).ok).toBe(true);
    release();
    await vi.waitFor(() => expect(f.jobs.get(first.data.operationId)?.state).toBe("done"));
  });

  it("rejects bad input before anything runs", async () => {
    expect(validateDiscordAction("broadcast", { text: "árvíz" })).toBe("UM-DC-TEXT-INVALID");
    expect(validateDiscordAction("broadcast", { text: "a\nb" })).toBe("UM-DC-TEXT-INVALID");
    expect(validateDiscordAction("rcon", { text: " cheat DoExit" })).toBe("UM-DC-USE-STOP");
    expect(validateDiscordAction("kick", { playerKey: "a b" })).toBe("UM-DC-PLAYER-INVALID");
    expect(validateDiscordAction("restore", { backupId: "..\\x" })).toBe("UM-DC-BACKUP-INVALID");
    const f = fixture();
    expect(await f.send({ action: "format", mapIds: [map], track: true })).toMatchObject({ ok: false });
    expect(await f.send({ action: "stop", mapIds: [map, other], track: true })).toMatchObject({ ok: false });
    expect(await f.send({ action: "stop", mapIds: [backupId], track: true })).toMatchObject({
      error: "UM-DC-MAP-NOT-FOUND",
    });
    expect(f.claim).not.toHaveBeenCalled();
  });

  it("keeps the original awaited contract for a bot that does not track jobs", async () => {
    const f = fixture();
    expect(await f.send({ action: "restart", mapIds: [map] })).toMatchObject({
      ok: true,
      data: { state: "dispatched" },
    });
    expect(await f.send({ action: "kill", mapIds: [map] })).toMatchObject({ ok: false, error: "UM-DC-METHOD-DENIED" });
    expect(f.calls.kill).not.toHaveBeenCalled();
  });

  it("answers read-only topics without paths, addresses or unusable backups", async () => {
    const f = fixture();
    const ask = (topic: string) => f.send({ kind: "query", topic, mapId: map }, [admin]);
    expect((await ask("details")).data).toMatchObject({ rcon: "connected", crashAttempts: 1, restartEnabled: true });
    expect((await ask("players")).data).toMatchObject({ players: [{ key: "abc", name: "Player" }] });
    expect((await ask("bans")).data).toMatchObject({ bans: [{ key: "bad", name: null }] });
    const backups = await ask("backups");
    expect(backups.data).toEqual({
      mapId: map,
      backups: [{ id: backupId, type: "manual", createdAt: "x", sizeBytes: 1 }],
    });
    expect((await ask("events")).data).toMatchObject({ events: [{ message: "joined from [address]" }] });
    expect(await ask("config")).toMatchObject({ ok: false, error: "UM-DC-METHOD-DENIED" });
    expect(f.claim).not.toHaveBeenCalled();
  });

  it("does not show a job under another map", async () => {
    const f = fixture();
    const done = await f.run("save");
    const operationId = done.data.operationId;
    expect((await f.send({ kind: "query", topic: "job", mapId: other, operationId })).data).toEqual({
      mapId: other,
      job: null,
    });
    expect((await f.send({ kind: "query", topic: "job", mapId: map, operationId })).data).toMatchObject({
      job: { state: "done", message: "World Saved" },
    });
  });

  it("lets only control roles query, and owner roles must be control roles", () => {
    const now = Date.now();
    const base = {
      bindIp: "192.168.1.10",
      botIp: "192.168.1.11",
      port: 18443,
      tokenSha256: createHash("sha256").update(credential).digest("hex"),
      guildId: "100000000000000001",
      controlChannelId: "100000000000000002",
      statusChannelId: "100000000000000003",
      serviceUserId: "100000000000000004",
      roleIds: [admin, owner],
      certPath: process.platform === "win32" ? "C:\\c.pem" : "/c.pem",
      keyPath: process.platform === "win32" ? "C:\\k.pem" : "/k.pem",
    };
    expect(validDiscordControlSettings({ ...base, ownerRoleIds: [owner] })).toBe(true);
    expect(validDiscordControlSettings({ ...base, ownerRoleIds: ["100000000000000009"] })).toBe(false);
    const q = {
      requestId: map,
      credential,
      guildId: base.guildId,
      channelId: base.controlChannelId,
      userId: "100000000000000006",
      roleIds: [admin],
      sentUtc: new Date(now).toISOString(),
      kind: "query",
    };
    expect(authorizeDiscordControl(base, q, now)).toBe(true);
    expect(authorizeDiscordControl(base, { ...q, roleIds: [] }, now)).toBe(false);
    expect(
      authorizeDiscordControl(base, { ...q, userId: base.serviceUserId, channelId: base.statusChannelId }, now),
    ).toBe(false);
  });

  it("clips long text and hides ids", () => {
    expect(safeDiscordText("x".repeat(2000))).toHaveLength(900);
    expect(safeDiscordText(`id ${"a1".repeat(16)}`)).toBe("id [id]");
  });
});
