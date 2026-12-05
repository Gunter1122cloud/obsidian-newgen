import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { RconClient } from "@backend/infra/rcon/rcon-client";

function packet(id: number, type: number, body: string): Buffer {
  const bodyBuf = Buffer.from(body, "utf8");
  const buf = Buffer.alloc(14 + bodyBuf.length);
  buf.writeInt32LE(10 + bodyBuf.length, 0);
  buf.writeInt32LE(id, 4);
  buf.writeInt32LE(type, 8);
  bodyBuf.copy(buf, 12);
  return buf;
}

function rawSize(size: number): Buffer {
  const buf = Buffer.alloc(16);
  buf.writeInt32LE(size, 0);
  return buf;
}

const servers: Server[] = [];

async function fakeServer(onAuth: (socket: Socket, authId: number) => void): Promise<number> {
  const server = createServer((socket) => {
    socket.on("error", () => undefined);
    socket.once("data", (chunk) => onAuth(socket, chunk.readInt32LE(4)));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  return (server.address() as AddressInfo).port;
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe("RconClient authentication", () => {
  it("rejects a wrong password when the server sends an empty RESPONSE_VALUE before AUTH_RESPONSE -1", async () => {
    const port = await fakeServer((socket, id) => {
      socket.write(Buffer.concat([packet(id, 0, ""), packet(-1, 2, "")]));
    });
    const client = new RconClient("127.0.0.1", port, "wrong", 2_000, true);
    await expect(client.connect()).rejects.toThrow("authentication rejected");
  });

  it("accepts a correct password with the Source ordering (empty RESPONSE_VALUE, then AUTH_RESPONSE id)", async () => {
    const port = await fakeServer((socket, id) => {
      socket.write(Buffer.concat([packet(id, 0, ""), packet(id, 2, "")]));
    });
    const client = new RconClient("127.0.0.1", port, "right", 2_000, true);
    await expect(client.connect()).resolves.toBeUndefined();
    client.close();
  });

  it("accepts a correct password when only AUTH_RESPONSE is sent (ASA style)", async () => {
    const port = await fakeServer((socket, id) => {
      socket.write(packet(id, 2, ""));
    });
    const client = new RconClient("127.0.0.1", port, "right", 2_000, true);
    await expect(client.connect()).resolves.toBeUndefined();
    client.close();
  });
});

describe("RconClient packet framing", () => {
  it.each([0, -4, 5, 0x7fffffff])("fails pending commands and drops the socket on size %i", async (size) => {
    let serverSocket: Socket | null = null;
    const port = await fakeServer((socket, id) => {
      serverSocket = socket;
      socket.write(packet(id, 2, ""));
    });
    const client = new RconClient("127.0.0.1", port, "right", 2_000, true);
    await client.connect();
    const command = client.send("ListPlayers");
    // Wait until the command is on the wire, then answer with a malformed frame.
    await new Promise((resolve) => setTimeout(resolve, 50));
    (serverSocket as Socket | null)?.write(rawSize(size));
    await expect(command).rejects.toThrow(/Invalid RCON packet size|closed/);
    expect(client.socket).toBeNull();
  });
});
