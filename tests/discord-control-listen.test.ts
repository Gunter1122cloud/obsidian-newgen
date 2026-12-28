import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { startDiscordControl } from "../src/main/discord-control";
import type { InstanceService } from "../src/backend/domains/instances/instance-service";

// The retry is plain socket behaviour; a real certificate would add nothing here.
vi.mock("node:tls", async () => {
  const net = await import("node:net");
  return { createServer: () => net.createServer() };
});

const privateAddress = Object.values(networkInterfaces())
  .flat()
  .find((a) => a?.family === "IPv4" && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))?.address;

it.skipIf(privateAddress === undefined)("starts listening once a busy control port becomes free", async () => {
  const blocker = createServer();
  await new Promise<void>((resolve) => blocker.listen(0, privateAddress, resolve));
  const { port } = blocker.address() as AddressInfo;
  const dir = mkdtempSync(join(tmpdir(), "newgen-listen-"));
  const empty = join(dir, "empty.pem");
  writeFileSync(empty, "");
  const id = (n: number): string => `10000000000000000${n}`;
  writeFileSync(
    join(dir, "discord-control.json"),
    JSON.stringify({
      bindIp: privateAddress,
      botIp: privateAddress,
      port,
      tokenSha256: "a".repeat(64),
      guildId: id(1),
      controlChannelId: id(2),
      statusChannelId: id(3),
      serviceUserId: id(4),
      roleIds: [id(5)],
      certPath: empty,
      keyPath: empty,
    }),
  );
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const server = startDiscordControl(dir, {} as InstanceService, () => true, undefined, undefined, undefined, 25)!;
  try {
    await vi.waitFor(() => expect(warn.mock.calls.length).toBeGreaterThan(1));
    expect(server.listening).toBe(false);
    await new Promise((resolve) => blocker.close(resolve));
    await vi.waitFor(() => expect(server.listening).toBe(true));
  } finally {
    server.close();
    warn.mockRestore();
  }
});
