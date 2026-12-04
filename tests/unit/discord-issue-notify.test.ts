import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("independent GitHub notifications", () => {
  it("does not include the retired automatic upstream issue notifier", () => {
    expect(existsSync(".github/workflows/discord-issue-notify.yml")).toBe(false);
    expect(existsSync("scripts/ci/discord-issue-notify.py")).toBe(false);
  });

  it("requires independently configured release notification credentials", () => {
    const release = readFileSync(".github/workflows/release.yml", "utf8");
    expect(release).toContain("vars.NEWGEN_DISCORD_RELEASES_CHANNEL_ID");
    expect(release).toContain("secrets.NEWGEN_DISCORD_BOT_TOKEN");
    expect(release).toContain("secrets.NEWGEN_DISCORD_RELEASES_WEBHOOK_URL");
    expect(release).not.toContain("secrets.DISCORD_BOT_TOKEN");
    expect(release).not.toContain("vars.DISCORD_RELEASES_CHANNEL_ID");
    expect(release).not.toContain("secrets.DISCORD_RELEASES_WEBHOOK_URL");
  });
});
