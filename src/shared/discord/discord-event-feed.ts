import type { AppEvent } from "../types";

/** Private bot channel an event is posted to (UK bot `obsidian-control.mjs` CHANNELS keys). */
export type DiscordFeedChannel = "updates" | "alerts" | "audit";

export interface DiscordFeedItem {
  id: number;
  createdAt: string;
  serverId: string | null;
  serverName: string;
  type: AppEvent["type"];
  severity: AppEvent["severity"];
  channel: DiscordFeedChannel;
  message: string;
  detail: string;
}

export interface DiscordEventFeed {
  /** Highest event id seen; the bot sends it back as `afterId` next time. */
  latestId: number;
  events: DiscordFeedItem[];
}

export const DISCORD_FEED_MAX_ITEMS = 20;
const MESSAGE_MAX = 600;
const DETAIL_MAX = 400;

function clip(text: string, max: number): string {
  const flat = text.replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/**
 * Which channel an event goes to, or null when the bot should not post it.
 * Discord-started actions are already logged by the bot itself, so they are skipped.
 */
export function discordFeedChannel(
  event: Pick<AppEvent, "type" | "severity"> & { details?: AppEvent["details"] },
): DiscordFeedChannel | null {
  const problem = event.severity === "warning" || event.severity === "error";
  switch (event.type) {
    case "operator_action": {
      const source = event.details?.context?.source;
      if (source === "discord") return null;
      if (source === "schedule") return problem ? "alerts" : "updates";
      return "audit";
    }
    case "update_gate":
      return event.severity === "error" ? "alerts" : "updates";
    case "plugin_deployed":
    case "update_started":
    case "update_completed":
      return problem ? "alerts" : "updates";
    case "update_failed":
    case "update_rolled_back":
    case "server_crashed":
    case "auto_restart_exhausted":
      return "alerts";
    default:
      return null;
  }
}

/**
 * Events after `afterId`, oldest first, for the bot to post.
 * Without a cursor (first poll) it returns only the baseline, so history is never replayed.
 */
export function planDiscordEventFeed(
  newestFirst: readonly AppEvent[],
  afterId: number | undefined,
  serverName: (id: string | null) => string,
  maxItems = DISCORD_FEED_MAX_ITEMS,
): DiscordEventFeed {
  const newest = newestFirst.reduce((max, event) => Math.max(max, event.id), 0);
  if (afterId === undefined || !Number.isSafeInteger(afterId) || afterId <= 0 || afterId > newest) {
    return { latestId: newest, events: [] };
  }
  const pending = newestFirst
    .filter((event) => event.id > afterId)
    .sort((a, b) => a.id - b.id)
    .slice(0, maxItems);
  const events: DiscordFeedItem[] = [];
  for (const event of pending) {
    const channel = discordFeedChannel(event);
    if (channel === null) continue;
    events.push({
      id: event.id,
      createdAt: event.createdAt,
      serverId: event.serverId,
      serverName: serverName(event.serverId),
      type: event.type,
      severity: event.severity,
      channel,
      message: clip(event.message, MESSAGE_MAX),
      detail: clip(event.details?.cause ?? event.details?.what ?? "", DETAIL_MAX),
    });
  }
  const latestId = pending.length > 0 ? pending[pending.length - 1]!.id : afterId;
  return { latestId, events };
}
