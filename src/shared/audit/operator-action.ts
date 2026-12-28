import type { AppEvent, AppEventDetails } from "../types";

/** Who started a lifecycle action (NewGen #20 audit trail). */
export type OperatorActionSource = "ui" | "discord" | "schedule";

export type OperatorAction =
  | "start"
  | "stop"
  | "restart"
  | "kill"
  | "save"
  | "wipe"
  | "scheduled-restart"
  | "restart-warned"
  | "cancel-countdown"
  | "update"
  | "backup"
  | "restore"
  | "broadcast"
  | "kick"
  | "ban"
  | "unban"
  | "rcon"
  | "rcon-retry"
  | "crash-reset"
  | "schedule-resume";

const ACTION_LABEL: Readonly<Record<OperatorAction, string>> = {
  start: "Start",
  stop: "Stop",
  restart: "Restart",
  kill: "Force close",
  save: "SaveWorld",
  wipe: "Wild dino wipe",
  "scheduled-restart": "Scheduled restart",
  "restart-warned": "Warned restart",
  "cancel-countdown": "Cancel countdown",
  update: "Update",
  backup: "Backup",
  restore: "Backup restore",
  broadcast: "Chat message",
  kick: "Kick player",
  ban: "Ban player",
  unban: "Unban player",
  rcon: "RCON command",
  "rcon-retry": "RCON reconnect",
  "crash-reset": "Reset crash restarts",
  "schedule-resume": "Resume schedules",
};

const SOURCE_LABEL: Readonly<Record<OperatorActionSource, string>> = {
  ui: "NewGen app",
  discord: "Discord",
  schedule: "Schedule",
};

export interface OperatorActionEvent {
  type: Extract<AppEvent["type"], "operator_action">;
  severity: AppEvent["severity"];
  message: string;
  details: AppEventDetails;
}

/** Event row for one operator or scheduled lifecycle action. */
export function planOperatorActionEvent(input: {
  source: OperatorActionSource;
  action: OperatorAction;
  serverName: string;
  /** Discord user id, or null for the app and the schedule. */
  actor?: string | null;
  /** Result text for scheduled actions. */
  result?: string;
  severity?: AppEvent["severity"];
}): OperatorActionEvent {
  const actor = input.actor ?? null;
  const who = input.source === "discord" && actor !== null ? `Discord user ${actor}` : SOURCE_LABEL[input.source];
  const result = input.result !== undefined && input.result.trim().length > 0 ? ` — ${input.result.trim()}` : "";
  return {
    type: "operator_action",
    severity: input.severity ?? "info",
    message: `${ACTION_LABEL[input.action]} "${input.serverName}" by ${who}${result}`,
    details: {
      what: `${ACTION_LABEL[input.action]} requested from ${SOURCE_LABEL[input.source]}.`,
      context: {
        source: input.source,
        action: input.action,
        actor,
      },
    },
  };
}

/** Event types the Logs "Actions" filter shows: what someone (or the schedule) did. */
const AUDIT_EVENT_TYPES: ReadonlySet<AppEvent["type"]> = new Set<AppEvent["type"]>([
  "operator_action",
  "plugin_deployed",
  "rcon_command",
  "backup_restored",
  "backup_deleted",
  "server_created",
  "server_updated",
  "server_deleted",
  "server_enabled",
  "server_disabled",
  "update_started",
  "install_move_started",
]);

export function isAuditEvent(event: Pick<AppEvent, "type">): boolean {
  return AUDIT_EVENT_TYPES.has(event.type);
}

function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV export of events (Excel-safe: formula-looking cells are prefixed with '). */
export function eventsToCsv(events: readonly AppEvent[], serverName: (id: string | null) => string): string {
  const rows = [["time_utc", "server", "type", "severity", "message", "source", "actor"].join(",")];
  for (const event of events) {
    const context = event.details?.context ?? {};
    rows.push(
      [
        event.createdAt,
        serverName(event.serverId),
        event.type,
        event.severity,
        event.message,
        typeof context.source === "string" ? context.source : "",
        typeof context.actor === "string" ? context.actor : "",
      ]
        .map((cell) => csvCell(String(cell)))
        .join(","),
    );
  }
  return `\uFEFF${rows.join("\r\n")}\r\n`;
}
