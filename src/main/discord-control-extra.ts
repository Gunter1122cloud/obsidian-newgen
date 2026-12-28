import type { BackupService } from "../backend/domains/backups/backup-service";
import type { CrashRecoveryService } from "../backend/domains/crash-recovery/crash-recovery-service";
import type { InstanceService } from "../backend/domains/instances/instance-service";
import type { MaintenanceService } from "../backend/domains/maintenance/maintenance-service";
import type { UpdateService } from "../backend/domains/updates/update-service";
import type { AppEvent } from "../shared/types";

/** Actions any configured control role may start. */
const ADMIN_ACTIONS = [
  "start",
  "stop",
  "restart",
  "save",
  "wipe",
  "kill",
  "restart-warned",
  "cancel-countdown",
  "update",
  "backup",
  "broadcast",
  "kick",
  "rcon-retry",
  "crash-reset",
  "schedule-resume",
] as const;

/** Actions that also need one of `ownerRoleIds`; refused for everyone when none is configured. */
const OWNER_ACTIONS = ["restore", "ban", "unban", "rcon"] as const;

export type DiscordJobAction = (typeof ADMIN_ACTIONS)[number] | (typeof OWNER_ACTIONS)[number];

export const DISCORD_JOB_ACTIONS: readonly DiscordJobAction[] = [...ADMIN_ACTIONS, ...OWNER_ACTIONS];
export const DISCORD_QUERY_TOPICS = ["details", "players", "bans", "backups", "events", "job"] as const;

export const isOwnerAction = (action: string): boolean => (OWNER_ACTIONS as readonly string[]).includes(action);

export interface DiscordJob {
  operationId: string;
  mapId: string;
  action: DiscordJobAction;
  state: "running" | "done" | "failed";
  message: string;
  startedUtc: string;
  finishedUtc: string | null;
}

export interface DiscordControlServices {
  instances: Pick<
    InstanceService,
    | "start"
    | "stop"
    | "restart"
    | "kill"
    | "statuses"
    | "execRcon"
    | "listPlayers"
    | "kickPlayer"
    | "banPlayer"
    | "unbanPlayer"
    | "listBannedPlayers"
    | "retryRconConnection"
    | "getRconStatus"
    | "isStopInProgress"
    | "withExclusiveServerFiles"
  >;
  backups: Pick<BackupService, "createManualBackup" | "list" | "restoreBackup">;
  maintenance: Pick<
    MaintenanceService,
    "getPolicy" | "runRestartNow" | "runUpdateNow" | "cancelUpcoming" | "clearSchedulePause"
  >;
  crashRecovery: Pick<CrashRecoveryService, "getPolicy" | "resetAttempts">;
  updates: Pick<UpdateService, "enqueueUpdate">;
  readEvents: (limit: number) => AppEvent[];
}

export interface DiscordActionInput {
  playerKey?: string;
  backupId?: string;
  text?: string;
}

const MAX_JOBS = 100;
const EVENT_SCAN = 500;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** RCON exits bypass the tracked stop, so crash recovery would treat them as a crash. */
const EXIT_COMMAND = /^\s*(?:cheat\s+|admincheat\s+)?(?:doexit|exit|quit)\b/i;

/** Operator text for Discord: one paragraph, no addresses and no long ids. */
export function safeDiscordText(value: unknown, max = 900): string {
  const text = (value instanceof Error ? value.message : String(value ?? ""))
    .replace(/[\u0000-\u0009\u000b-\u001f]/g, " ")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "[address]")
    .replace(/\b[0-9a-f]{32,}\b/gi, "[id]")
    .replace(/(password|token|secret)(\s*[=:]\s*)\S+/gi, "$1$2[hidden]")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const plainText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max && /^[\x20-\x7e]+$/.test(value);

/** Error code when the extra fields do not fit the action, or null. */
export function validateDiscordAction(action: DiscordJobAction, input: DiscordActionInput): string | null {
  switch (action) {
    case "broadcast":
      return plainText(input.text, 200) ? null : "UM-DC-TEXT-INVALID";
    case "rcon":
      if (!plainText(input.text, 300)) return "UM-DC-TEXT-INVALID";
      return EXIT_COMMAND.test(input.text) ? "UM-DC-USE-STOP" : null;
    case "kick":
    case "ban":
    case "unban":
      return typeof input.playerKey === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(input.playerKey)
        ? null
        : "UM-DC-PLAYER-INVALID";
    case "restore":
      return typeof input.backupId === "string" && uuid.test(input.backupId) ? null : "UM-DC-BACKUP-INVALID";
    default:
      return null;
  }
}

/** Tracks Discord-started work so the bot can report how it really ended. */
export class DiscordJobs {
  private readonly jobs = new Map<string, DiscordJob>();

  constructor(private readonly services: DiscordControlServices) {}

  get(operationId: string): DiscordJob | null {
    return this.jobs.get(operationId.toLowerCase()) ?? null;
  }

  /** One running job per map: a second click must not stack on the first. */
  isBusy(mapId: string): boolean {
    return [...this.jobs.values()].some((job) => job.mapId === mapId && job.state === "running");
  }

  start(operationId: string, mapId: string, action: DiscordJobAction, input: DiscordActionInput): DiscordJob {
    const job: DiscordJob = {
      operationId,
      mapId,
      action,
      state: "running",
      message: "",
      startedUtc: new Date().toISOString(),
      finishedUtc: null,
    };
    this.jobs.set(operationId.toLowerCase(), job);
    for (const [key, old] of this.jobs) {
      if (this.jobs.size <= MAX_JOBS) break;
      if (old.state !== "running") this.jobs.delete(key);
    }
    void this.run(mapId, action, input).then(
      (message) => this.finish(job, "done", message),
      (error: unknown) => this.finish(job, "failed", error),
    );
    return job;
  }

  private finish(job: DiscordJob, state: "done" | "failed", message: unknown): void {
    job.state = state;
    job.message = safeDiscordText(message);
    job.finishedUtc = new Date().toISOString();
  }

  private async run(id: string, action: DiscordJobAction, input: DiscordActionInput): Promise<string> {
    const { instances, backups, maintenance, crashRecovery, updates } = this.services;
    const rcon = (command: string): Promise<string> => instances.execRcon(id, command);
    switch (action) {
      case "start":
        await instances.start(id);
        return "";
      case "stop":
        await instances.stop(id);
        return "";
      case "restart":
        await instances.restart(id);
        return "";
      case "kill":
        await instances.kill(id);
        return "";
      case "save":
        return rcon("SaveWorld");
      case "wipe":
        return rcon("DestroyWildDinos");
      case "broadcast":
        return rcon(`ServerChat ${input.text!.trim()}`);
      case "rcon":
        return rcon(input.text!.trim());
      case "kick":
        return instances.kickPlayer(id, input.playerKey!);
      case "ban":
        return instances.banPlayer(id, input.playerKey!);
      case "unban":
        return (await instances.unbanPlayer(id, input.playerKey!)).warning ?? "";
      case "rcon-retry":
        await instances.retryRconConnection(id);
        return "";
      case "restart-warned":
        await maintenance.runRestartNow(id);
        return "";
      case "cancel-countdown":
        await maintenance.cancelUpcoming(id);
        return "";
      case "schedule-resume":
        await maintenance.clearSchedulePause(id);
        return "";
      case "crash-reset":
        crashRecovery.resetAttempts(id);
        return "";
      case "update":
        // A live server gets the warned stop/update/start; a stopped one only new files.
        if (instances.statuses().find((row) => row.serverId === id)?.processLive) await maintenance.runUpdateNow(id);
        else await updates.enqueueUpdate(id);
        return "";
      case "backup": {
        if (instances.isStopInProgress(id)) throw new Error("Server stop backup is already in progress");
        const rows = await backups.createManualBackup(id);
        const failed = rows.filter((row) => row.status !== "completed");
        if (rows.length === 0 || failed.length > 0) throw new Error("The backup did not complete");
        return `${rows.length} archive(s), ${Math.round(rows.reduce((sum, row) => sum + row.sizeBytes, 0) / 1048576)} MB`;
      }
      case "restore":
        if (instances.isStopInProgress(id)) throw new Error("Cannot restore while stop backup is in progress");
        await instances.withExclusiveServerFiles(id, "restore", () => backups.restoreBackup(id, input.backupId!));
        return "";
    }
  }
}

/** Read-only details for the bot; never returns paths, addresses or passwords. */
export async function answerDiscordQuery(
  services: DiscordControlServices,
  jobs: DiscordJobs,
  topic: string,
  mapId: string,
  operationId: string | undefined,
): Promise<unknown> {
  const { instances, backups, maintenance, crashRecovery, readEvents } = services;
  switch (topic) {
    case "job": {
      const job = operationId === undefined ? null : jobs.get(operationId);
      return { mapId, job: job !== null && job.mapId === mapId ? job : null };
    }
    case "players":
      return {
        mapId,
        players: (await instances.listPlayers(mapId)).slice(0, 100).map((p) => ({ key: p.key, name: p.name })),
      };
    case "bans":
      return {
        mapId,
        bans: (await instances.listBannedPlayers(mapId)).slice(0, 100).map((p) => ({ key: p.id, name: p.name })),
      };
    case "backups":
      return {
        mapId,
        backups: (await backups.list(mapId, 60))
          .filter((row) => row.status === "completed" && !row.diskMissing && row.kind === "world")
          .slice(0, 25)
          .map((row) => ({ id: row.id, type: row.type, createdAt: row.createdAt, sizeBytes: row.sizeBytes })),
      };
    case "events":
      return {
        mapId,
        events: readEvents(EVENT_SCAN)
          .filter((event) => event.serverId === mapId)
          .slice(0, 12)
          .map((event) => ({
            createdAt: event.createdAt,
            severity: event.severity,
            message: safeDiscordText(event.message, 220),
          })),
      };
    default: {
      const [policy, crash] = [await maintenance.getPolicy(mapId), crashRecovery.getPolicy(mapId)];
      const state = instances.statuses().find((row) => row.serverId === mapId);
      return {
        mapId,
        status: state?.status ?? "unknown",
        processLive: state?.processLive === true,
        rcon: instances.getRconStatus(mapId)?.status ?? null,
        stopInProgress: instances.isStopInProgress(mapId),
        restartEnabled: policy.restartEnabled,
        nextRestartAt: policy.nextRestartAt,
        updateEnabled: policy.updateEnabled,
        updateAvailable: policy.steamUpdateAvailable,
        schedulePaused: policy.schedulePaused,
        countdownKind: policy.countdownKind,
        countdownRemainingMs: policy.countdownRemainingMs,
        cancelable: policy.cancelable,
        lastRestartAt: policy.lastRestartAt,
        lastRestartOk: policy.lastRestartOk,
        crashEnabled: crash.enabled,
        crashPaused: crash.paused,
        crashAttempts: crash.attempts,
        crashMaxAttempts: crash.maxAttempts,
      };
    }
  }
}
