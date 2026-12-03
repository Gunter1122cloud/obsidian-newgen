import type { Socket } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { RconClient } from "@backend/infra/rcon/rcon-client";

function fixture() {
  const client = new RconClient("127.0.0.1", 27020, "test-password", 5_000, true);
  const socket = { write: vi.fn(), destroy: vi.fn() };
  client.socket = socket as unknown as Socket;
  const receive = (id: number, body: string) => {
    const response = Buffer.alloc(14 + Buffer.byteLength(body));
    response.writeInt32LE(response.length - 4, 0);
    response.writeInt32LE(id, 4);
    response.writeInt32LE(0, 8);
    response.write(body, 12);
    (client as unknown as { onData(chunk: Buffer): void }).onData(response);
  };
  return { client, socket, receive };
}

describe("RconClient response timeouts", () => {
  it("accepts a slow SaveWorld response with an override but retains the default for manual commands", async () => {
    vi.useFakeTimers();
    try {
      const { client, socket, receive } = fixture();
      const save = client.send("SaveWorld", 120_000);
      await vi.advanceTimersByTimeAsync(6_000);
      expect(socket.destroy).not.toHaveBeenCalled();
      receive(1, "ok");
      await expect(save).resolves.toBe("ok");
      const manual = client.send("ListPlayers");
      const rejected = expect(manual).rejects.toThrow("Timeout waiting for RCON response");
      await vi.advanceTimersByTimeAsync(5_000);
      await rejected;
      expect(socket.destroy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops the socket on a wipe response timeout without writing the command again", async () => {
    vi.useFakeTimers();
    try {
      const { client, socket } = fixture();
      const wipe = client.send("DestroyWildDinos", 180_000);
      const rejected = expect(wipe).rejects.toThrow("Timeout waiting for RCON response");
      await vi.advanceTimersByTimeAsync(180_000);
      await rejected;
      expect(socket.write).toHaveBeenCalledTimes(1);
      expect(socket.destroy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
