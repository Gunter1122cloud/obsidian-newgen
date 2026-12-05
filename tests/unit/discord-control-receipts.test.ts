import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DISCORD_RECEIPT_MAX_AGE_MS, pruneDiscordReceipts } from "../../src/main/discord-control";

let dir: string | null = null;

afterEach(() => {
  if (dir !== null) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

describe("pruneDiscordReceipts (L4)", () => {
  it("removes receipts older than the max age and keeps recent ones", () => {
    dir = mkdtempSync(join(tmpdir(), "yark-dc-receipts-"));
    const now = Date.now();
    const old = join(dir, "old-request");
    const recent = join(dir, "recent-request");
    writeFileSync(old, "");
    writeFileSync(recent, "");
    const oldSeconds = (now - DISCORD_RECEIPT_MAX_AGE_MS - 60_000) / 1000;
    utimesSync(old, oldSeconds, oldSeconds);
    mkdirSync(join(dir, "not-a-receipt"));

    expect(pruneDiscordReceipts(dir, now)).toBe(1);
    expect(readdirSync(dir).sort()).toEqual(["not-a-receipt", "recent-request"]);
  });

  it("keeps every receipt inside the 60 s replay window", () => {
    expect(DISCORD_RECEIPT_MAX_AGE_MS).toBeGreaterThan(60_000 * 10);
  });

  it("ignores a missing folder", () => {
    expect(pruneDiscordReceipts(join(tmpdir(), "yark-dc-missing-folder-xyz"))).toBe(0);
  });
});
