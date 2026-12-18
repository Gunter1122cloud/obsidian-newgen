import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  authorizeDiscordControl,
  dispatchDiscordControl,
  validDiscordControlSettings,
} from "../src/main/discord-control";
import type { InstanceService } from "../src/backend/domains/instances/instance-service";

const guild = "100000000000000001";
const control = "100000000000000002";
const status = "100000000000000003";
const service = "100000000000000004";
const admin = "100000000000000005";
const user = "100000000000000006";
const credential = "a".repeat(64);
const now = Date.parse("2026-11-26T12:00:00Z");
const id = "12345678-1234-1234-1234-123456789012";
const config = {
  bindIp: "192.168.1.10",
  botIp: "192.168.1.11",
  port: 18443,
  tokenSha256: createHash("sha256").update(credential).digest("hex"),
  guildId: guild,
  controlChannelId: control,
  statusChannelId: status,
  serviceUserId: service,
  roleIds: [admin],
  certPath: process.platform === "win32" ? "C:\\local\\cert.pem" : "/local/cert.pem",
  keyPath: process.platform === "win32" ? "C:\\local\\key.pem" : "/local/key.pem",
};
const request = {
  requestId: id,
  credential,
  guildId: guild,
  channelId: control,
  userId: user,
  roleIds: [admin],
  sentUtc: new Date(now).toISOString(),
  kind: "execute",
  action: "restart",
  mapIds: [id],
};

function fixture() {
  const handlers = {
    list: vi.fn().mockReturnValue([{ id, name: "Island", installDir: ".", extraArgs: ["-usestore"], useAsaApi: true }]),
    statuses: vi.fn().mockReturnValue([{ serverId: id, status: "running", processLive: true, pid: 10 }]),
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
    restart: vi.fn().mockResolvedValue(undefined),
    listPlayers: vi.fn().mockResolvedValue([{ playerId: "player-1" }]),
    sendRcon: vi.fn().mockResolvedValue(""),
    execRcon: vi.fn().mockResolvedValue("No Players Connected"),
  };
  return { handlers, instances: handlers as unknown as InstanceService };
}

describe("NewGen Discord control", () => {
  it("allows only a private host and scoped authorized requests", () => {
    expect(validDiscordControlSettings(config)).toBe(true);
    expect(validDiscordControlSettings({ ...config, bindIp: "0.0.0.0" })).toBe(false);
    expect(validDiscordControlSettings({ ...config, roleIds: [guild] })).toBe(false);
    expect(authorizeDiscordControl(config, request, now)).toBe(true);
    expect(authorizeDiscordControl(config, { ...request, credential: "b".repeat(64) }, now)).toBe(false);
    expect(authorizeDiscordControl(config, { ...request, roleIds: [] }, now)).toBe(false);
    expect(authorizeDiscordControl(config, { ...request, channelId: status }, now)).toBe(false);
    expect(authorizeDiscordControl(config, request, now + 61000)).toBe(false);
    expect(
      authorizeDiscordControl(config, { ...request, userId: service, channelId: status, kind: "status" }, now),
    ).toBe(true);
    expect(authorizeDiscordControl(config, { ...request, userId: service, channelId: status }, now)).toBe(false);
  });

  it("returns a read-only live player count for running maps", async () => {
    const { handlers, instances } = fixture();
    const result = await dispatchDiscordControl(
      instances,
      { ...request, userId: service, channelId: status, roleIds: [], kind: "status", action: undefined },
      "host",
      () => true,
      () => true,
    );
    expect(result).toMatchObject({ ok: true, data: { maps: [{ mapId: id, playerCount: 1 }] } });
    expect(handlers.listPlayers).toHaveBeenCalledExactlyOnceWith(id);
    expect(handlers.start).not.toHaveBeenCalled();
    expect(handlers.stop).not.toHaveBeenCalled();
    expect(handlers.restart).not.toHaveBeenCalled();
    expect(handlers.sendRcon).not.toHaveBeenCalled();
  });

  it("dispatches the original lifecycle only once, with no external approval", async () => {
    const { handlers, instances } = fixture();
    const claim = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    expect(await dispatchDiscordControl(instances, request, "host", claim, () => true)).toMatchObject({ ok: true });
    expect(await dispatchDiscordControl(instances, request, "host", claim, () => true)).toMatchObject({ ok: false });
    expect(handlers.restart).toHaveBeenCalledExactlyOnceWith(id);
  });

  it("serves the event feed only to the status service user", async () => {
    const { instances } = fixture();
    const events = [{ id: 5, serverId: id, type: "plugin_deployed", severity: "info", message: "m", createdAt: "x" }];
    const reader = vi.fn().mockReturnValue(events);
    const q = { ...request, userId: service, channelId: status, roleIds: [], kind: "events", afterId: 4 };
    expect(authorizeDiscordControl(config, q, now)).toBe(true);
    expect(authorizeDiscordControl(config, { ...q, userId: user, channelId: control, roleIds: [admin] }, now)).toBe(
      false,
    );
    const result = await dispatchDiscordControl(
      instances,
      q,
      "host",
      () => true,
      () => true,
      new Map(),
      undefined,
      reader,
    );
    expect(result).toMatchObject({
      ok: true,
      data: { hostId: "host", latestId: 5, events: [{ id: 5, serverName: "Island", channel: "updates" }] },
    });
  });

  it("audits a Discord lifecycle action with the Discord user id", async () => {
    const { instances } = fixture();
    const audit = vi.fn();
    await dispatchDiscordControl(
      instances,
      request,
      "host",
      () => true,
      () => true,
      new Map(),
      audit,
    );
    expect(audit).toHaveBeenCalledExactlyOnceWith(id, "restart", user);
  });

  it("still runs the action when the audit writer throws", async () => {
    const { handlers, instances } = fixture();
    const audit = vi.fn(() => {
      throw new Error("db locked");
    });
    expect(
      await dispatchDiscordControl(
        instances,
        request,
        "host",
        () => true,
        () => true,
        new Map(),
        audit,
      ),
    ).toMatchObject({ ok: true });
    expect(handlers.restart).toHaveBeenCalledExactlyOnceWith(id);
  });

  it("allows only fixed RCON commands for a tracked running server", async () => {
    const { handlers, instances } = fixture();
    for (const action of ["save", "wipe"]) {
      expect(
        await dispatchDiscordControl(
          instances,
          { ...request, action },
          "host",
          () => true,
          () => true,
        ),
      ).toMatchObject({ ok: true });
    }
    expect(handlers.sendRcon.mock.calls).toEqual([
      [id, "SaveWorld"],
      [id, "DestroyWildDinos"],
    ]);
    expect(
      await dispatchDiscordControl(
        instances,
        { ...request, action: "rcon" },
        "host",
        () => true,
        () => true,
      ),
    ).toMatchObject({ ok: false });
    handlers.statuses.mockReturnValue([]);
    expect(
      await dispatchDiscordControl(
        instances,
        { ...request, action: "wipe" },
        "host",
        () => true,
        () => true,
      ),
    ).toMatchObject({ ok: false });
    expect(handlers.sendRcon).toHaveBeenCalledTimes(2);
  });
});
