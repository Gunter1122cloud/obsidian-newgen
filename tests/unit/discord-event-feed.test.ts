import { describe, expect, it } from "vitest";
import { discordFeedChannel, planDiscordEventFeed } from "../../src/shared/discord/discord-event-feed";
import type { AppEvent } from "../../src/shared/types";

function ev(id: number, partial: Partial<AppEvent> = {}): AppEvent {
  return {
    id,
    serverId: "s1",
    type: "plugin_deployed",
    severity: "info",
    message: `event ${id}`,
    createdAt: "2026-12-18T10:00:00.000Z",
    ...partial,
  } as AppEvent;
}

const name = (id: string | null) => (id === "s1" ? "Aberration" : "NewGen");

describe("discordFeedChannel", () => {
  it("routes schedule, app and Discord actions", () => {
    const action = (source: string, severity: AppEvent["severity"] = "info") => ({
      type: "operator_action" as const,
      severity,
      details: { context: { source } },
    });
    expect(discordFeedChannel(action("discord"))).toBeNull();
    expect(discordFeedChannel(action("ui"))).toBe("audit");
    expect(discordFeedChannel(action("schedule"))).toBe("updates");
    expect(discordFeedChannel(action("schedule", "warning"))).toBe("alerts");
  });

  it("sends failures and crashes to alerts and skips routine events", () => {
    expect(discordFeedChannel({ type: "plugin_deployed", severity: "info" })).toBe("updates");
    expect(discordFeedChannel({ type: "plugin_deployed", severity: "warning" })).toBe("alerts");
    expect(discordFeedChannel({ type: "update_failed", severity: "error" })).toBe("alerts");
    expect(discordFeedChannel({ type: "server_crashed", severity: "error" })).toBe("alerts");
    expect(discordFeedChannel({ type: "server_started", severity: "info" })).toBeNull();
  });
});

describe("planDiscordEventFeed", () => {
  it("returns only the baseline on the first poll, so history is not replayed", () => {
    expect(planDiscordEventFeed([ev(7), ev(6)], undefined, name)).toEqual({ latestId: 7, events: [] });
  });

  it("returns newer postable events oldest first and advances past skipped ones", () => {
    const feed = planDiscordEventFeed(
      [ev(9, { type: "server_started" }), ev(8, { severity: "warning" }), ev(7), ev(5)],
      6,
      name,
    );
    expect(feed.latestId).toBe(9);
    expect(feed.events.map((e) => [e.id, e.channel, e.serverName])).toEqual([
      [7, "updates", "Aberration"],
      [8, "alerts", "Aberration"],
    ]);
  });

  it("caps one reply and continues from the last item next time", () => {
    const events = Array.from({ length: 30 }, (_, i) => ev(30 - i));
    const first = planDiscordEventFeed(events, 0 + 1, name, 20);
    expect(first.events).toHaveLength(20);
    expect(first.latestId).toBe(21);
    const second = planDiscordEventFeed(events, first.latestId, name, 20);
    expect(second.events.map((e) => e.id)).toEqual([22, 23, 24, 25, 26, 27, 28, 29, 30]);
  });

  it("resets to the baseline when the cursor is ahead of the database", () => {
    expect(planDiscordEventFeed([ev(3)], 99, name)).toEqual({ latestId: 3, events: [] });
  });

  it("clips long messages and removes control characters", () => {
    const feed = planDiscordEventFeed([ev(2, { message: `a\u0007b${"x".repeat(700)}` }), ev(1)], 1, name);
    expect(feed.events[0]!.message.startsWith("a b")).toBe(true);
    expect(feed.events[0]!.message.length).toBe(600);
  });
});
