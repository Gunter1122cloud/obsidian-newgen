import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { defaultGameIni, defaultGameUserSettingsIni } from "@shared/ini/ini-defaults";
import { IniStaleDocumentError, iniFingerprintsMatch } from "@shared/ini/ini-fingerprints";
import {
  applyNamedEngramEdits,
  collectNamedEngramConflicts,
  type NamedEngramEdit,
} from "@shared/ini/engram-named-entries";
import {
  applySupplyCrateEdits,
  collectSupplyCrateConflicts,
  type SupplyCrateEdit,
} from "@shared/ini/supply-crate-entries";
import { IniConflictReviewError } from "@shared/ini/ini-conflict";
import { applyIniSemanticOps, collectIniSemanticConflicts, type IniSemanticOp } from "@shared/ini/ini-semantic-ops";
import { sanitizeServerIniPayload } from "@shared/ini/ini-text";
import { threeWayMergeIniPayload } from "@shared/ini/ini-three-way-merge";
import type { ServerIniChangedPush } from "@shared/ipc";
import { MAX_INI_FILE_CHARS } from "@shared/ipc/primitives";
import type {
  IniFileFingerprints,
  IniPreview,
  ServerIniPayload,
  ServerIniSaveResult,
  ServerIniSemanticSaveResult,
  ServerIniSnapshot,
  ServerProfile,
} from "@shared/types";
import type { PendingServerIniRepository } from "../../infra/db/pending-server-ini-repository";
import type { ServerRepository } from "../../infra/db/server-repository";
import type { InstanceLockManager } from "../../orchestration/instance-lock-manager";
import { clearIniFilesReadOnly } from "../../infra/fs/ini-file-attrs";
import { applyProfileOwnedKeysToGameUserSettings } from "./ini-compose";
import { fingerprintIniPayload } from "./ini-fingerprint";
import { buildIniPreview } from "./ini-preview";

export interface IniServiceOptions {
  pending: PendingServerIniRepository;
  /** True while ASA may still overwrite live install INIs (#530). */
  isServerActive: (serverId: string) => boolean;
}

/**
 * Read / preview / save GameUserSettings.ini + Game.ini under an install.
 * While the process is live, save queues a durable draft and flush writes it
 * after stop (or before the next start) (#530).
 *
 * Profile-owned GUS keys (SessionName, ports, passwords, …) are always taken
 * from the Server profile when queueing, reading a pending draft, or flushing,
 * so Server-tab edits are not clobbered by an older INI draft.
 */
export class IniService extends EventEmitter {
  /**
   * Per-server FIFO for pending/disk mutations. Instance locks are still used so
   * save conflicts with stop/start, but `isLocked` reentry must not let a
   * concurrent Server-tab sync clobber an in-flight INI save (#530).
   */
  private readonly iniMutationChains = new Map<string, Promise<unknown>>();

  constructor(
    private readonly repo: ServerRepository,
    private readonly locks: InstanceLockManager,
    private readonly options?: IniServiceOptions,
  ) {
    super();
  }

  /** True when a durable queued draft exists for this server. */
  hasPendingServerIni(serverId: string): boolean {
    return (this.options?.pending.get(serverId) ?? null) !== null;
  }

  private withIniMutation<T>(serverId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.iniMutationChains.get(serverId) ?? Promise.resolve();
    const run = previous.then(work, work);
    this.iniMutationChains.set(
      serverId,
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  }

  async readServerIni(serverId: string): Promise<ServerIniSnapshot> {
    const disk = await this.readDiskSnapshot(serverId);
    const pending = this.options?.pending.get(serverId) ?? null;
    if (pending === null) {
      return this.withFingerprints({
        ...disk,
        pending: false,
        pendingUpdatedAt: null,
      });
    }
    return this.withFingerprints({
      ...disk,
      payload: this.withProfileOwnedKeys(serverId, sanitizeServerIniPayload(pending.payload)),
      pending: true,
      pendingUpdatedAt: pending.updatedAt,
    });
  }

  async previewServerIni(serverId: string, payload: ServerIniPayload): Promise<IniPreview> {
    const current = await this.readServerIni(serverId);
    return this.previewWithCurrent(current.payload, sanitizeServerIniPayload(payload));
  }

  async saveServerIni(
    serverId: string,
    payload: ServerIniPayload,
    expectedFingerprints: IniFileFingerprints,
  ): Promise<ServerIniSaveResult> {
    return this.locks.withLock(serverId, "ini-save", () =>
      this.withIniMutation(serverId, async () => {
        const current = await this.readServerIni(serverId);
        if (!iniFingerprintsMatch(current.fingerprints, expectedFingerprints)) {
          throw new IniStaleDocumentError();
        }
        const sanitized = sanitizeServerIniPayload(payload);
        const committed = await this.commitSanitizedPayload(serverId, current, sanitized);
        const { payload: _payload, ...result } = committed;
        return result;
      }),
    );
  }

  /**
   * Apply visual Set/Unset ops to the latest read payload under the lock (#667).
   * Expected-previous values are the concurrency check — whole-file fingerprints
   * are not required (non-overlapping external edits can coexist).
   */
  async saveServerIniSemantic(
    serverId: string,
    ops: readonly IniSemanticOp[],
    engramEdits: readonly NamedEngramEdit[] = [],
    supplyCrateEdits: readonly SupplyCrateEdit[] = [],
  ): Promise<ServerIniSemanticSaveResult> {
    return this.locks.withLock(serverId, "ini-save", () =>
      this.withIniMutation(serverId, async () => {
        const current = await this.readServerIni(serverId);
        const conflicts = [
          ...collectIniSemanticConflicts(current.payload, ops),
          ...collectNamedEngramConflicts(current.payload.game, engramEdits),
          ...collectSupplyCrateConflicts(current.payload.game, supplyCrateEdits),
        ];
        if (conflicts.length > 0) {
          throw new IniConflictReviewError(conflicts);
        }
        const patched = applyIniSemanticOps(current.payload, ops);
        const sanitized = sanitizeServerIniPayload(patched);
        const withEngrams =
          engramEdits.length === 0 ? sanitized.game : applyNamedEngramEdits(sanitized.game, engramEdits);
        const game = supplyCrateEdits.length === 0 ? withEngrams : applySupplyCrateEdits(withEngrams, supplyCrateEdits);
        const next = game === sanitized.game ? sanitized : { ...sanitized, game };
        return this.commitSanitizedPayload(serverId, current, next);
      }),
    );
  }

  /**
   * Rewrite GameUserSettings.ini text through the normal save gate: instance
   * lock, mutation chain, and a pending draft while the server runs (audit
   * N-M6 — admin-list settings used to write the live file directly).
   */
  async transformGameUserSettings(
    serverId: string,
    transform: (text: string) => string,
  ): Promise<ServerIniSemanticSaveResult> {
    return this.locks.withLock(serverId, "ini-save", () =>
      this.withIniMutation(serverId, async () => {
        const current = await this.readServerIni(serverId);
        const next = transform(current.payload.gameUserSettings);
        const sanitized = sanitizeServerIniPayload({ ...current.payload, gameUserSettings: next });
        return this.commitSanitizedPayload(serverId, current, sanitized);
      }),
    );
  }

  private assertIniPayloadWithinLimit(payload: ServerIniPayload): void {
    if (payload.gameUserSettings.length > MAX_INI_FILE_CHARS || payload.game.length > MAX_INI_FILE_CHARS) {
      throw new Error(`INI save exceeds ${MAX_INI_FILE_CHARS} characters per file`);
    }
  }

  private async commitSanitizedPayload(
    serverId: string,
    current: ServerIniSnapshot,
    sanitized: ServerIniPayload,
  ): Promise<ServerIniSemanticSaveResult> {
    const preview = this.previewWithCurrent(current.payload, sanitized);
    if (!preview.valid) {
      throw new Error(`Invalid INI: ${preview.issues.map((i) => `${i.fileKey}: ${i.message}`).join(" | ")}`);
    }

    const active = this.options?.isServerActive(serverId) === true;
    if (active) {
      if (this.options === undefined) {
        throw new Error("Pending INI queue is not configured");
      }
      // Bake current profile identity into the draft so Server-tab values
      // stay aligned; read/flush also re-apply from the live profile (#530).
      const queued = this.withProfileOwnedKeys(serverId, sanitized);
      // Validate after profile-owned keys — passwords/SessionName can grow the string (#667).
      this.assertIniPayloadWithinLimit(queued);
      // The first draft of a queue remembers the disk it started from so flush
      // can merge only what was changed (N-H4); later saves keep that base.
      const base = current.pending ? null : (await this.readDiskSnapshot(serverId)).payload;
      this.options.pending.upsert(serverId, queued, base);
      this.repo.addEvent(
        serverId,
        "server_updated",
        "info",
        `INI configuration queued (${preview.changedCount} changes; applies when stopped)`,
      );
      this.emitChanged(serverId, true);
      return { ...preview, pending: true, fingerprints: fingerprintIniPayload(queued), payload: queued };
    }

    const written = this.withProfileOwnedKeys(serverId, sanitized);
    this.assertIniPayloadWithinLimit(written);
    await this.writePayloadToDisk(current, written);
    this.options?.pending.delete(serverId);
    this.repo.addEvent(
      serverId,
      "server_updated",
      "info",
      `INI configuration updated (${preview.changedCount} changes)`,
    );
    this.emitChanged(serverId, false);
    return { ...preview, pending: false, fingerprints: fingerprintIniPayload(written), payload: written };
  }

  /**
   * Apply profile-owned GUS keys through the same queue/disk gate as INI save (#530).
   * While the process is live: merge into the pending draft (create one from disk
   * if needed) — never write live install files unless `writeLiveDisk` (post-ready
   * heal after ASA regenerates GUS). While idle: write disk and clear pending.
   * Optional `profile` covers Start session-port overlays.
   */
  async syncProfileOwnedKeys(
    serverId: string,
    profile?: ServerProfile,
    options?: { writeLiveDisk?: boolean; abortIf?: () => boolean },
  ): Promise<void> {
    const run = (): Promise<void> =>
      this.withIniMutation(serverId, () => this.syncProfileOwnedKeysBody(serverId, profile, options));
    // Reentrant for stop/start/restart that already hold the instance lock, but
    // still serialize with save/flush via withIniMutation.
    if (this.locks.isLocked(serverId)) {
      await run();
      return;
    }
    await this.locks.withLock(serverId, "ini-save", run);
  }

  private async syncProfileOwnedKeysBody(
    serverId: string,
    profileOverride?: ServerProfile,
    options?: { writeLiveDisk?: boolean; abortIf?: () => boolean },
  ): Promise<void> {
    if (options?.abortIf?.() === true) {
      return;
    }
    const server = profileOverride ?? this.repo.get(serverId);
    if (server === null) {
      throw new Error("Server does not exist");
    }

    const disk = await this.readDiskSnapshot(serverId);
    if (options?.abortIf?.() === true) {
      return;
    }
    const pending = this.options?.pending.get(serverId) ?? null;
    // Post-ready heal must start from live disk (ASA rewrite), not a stale draft.
    const base =
      options?.writeLiveDisk === true || pending === null ? disk.payload : sanitizeServerIniPayload(pending.payload);

    const gameUserSettings = applyProfileOwnedKeysToGameUserSettings(base.gameUserSettings, server);
    const next: ServerIniPayload = {
      gameUserSettings,
      game: base.game,
    };

    const active = this.options?.isServerActive(serverId) === true;
    if (active && options?.writeLiveDisk !== true) {
      if (this.options === undefined) {
        throw new Error("Pending INI queue is not configured");
      }
      this.options.pending.upsert(serverId, next, pending === null ? disk.payload : null);
      this.emitChanged(serverId, true);
      return;
    }

    if (options?.abortIf?.() === true) {
      return;
    }
    await this.writePayloadToDisk(disk, next);
    this.options?.pending.delete(serverId);
    this.emitChanged(serverId, false);
  }

  /**
   * Write any queued draft to the install and clear the row.
   * Idempotent when nothing is pending. Safe to call after stop and before start.
   * Skips taking `ini-save` when the caller already holds the instance lock
   * (stop / restart / start).
   */
  async flushPendingServerIni(serverId: string): Promise<boolean> {
    const run = (): Promise<boolean> => this.withIniMutation(serverId, () => this.flushPendingServerIniBody(serverId));
    if (this.locks.isLocked(serverId)) {
      return run();
    }
    return this.locks.withLock(serverId, "ini-save", run);
  }

  private async flushPendingServerIniBody(serverId: string): Promise<boolean> {
    const pending = this.options?.pending.get(serverId) ?? null;
    if (pending === null) {
      return false;
    }
    if (this.options?.isServerActive(serverId) === true) {
      throw new Error("Cannot flush pending INI while the server process is still active");
    }

    const disk = await this.readDiskSnapshot(serverId);
    const draft = sanitizeServerIniPayload(pending.payload);
    // Merge only the queued changes onto the current files, so edits made on
    // disk after the draft was queued survive the flush (N-H4). Drafts from
    // older builds have no base and keep the whole-file behaviour.
    const merged =
      pending.base === null
        ? { payload: draft, conflicts: [] }
        : threeWayMergeIniPayload(sanitizeServerIniPayload(pending.base), draft, disk.payload);
    const sanitized = this.withProfileOwnedKeys(serverId, merged.payload);
    const preview = this.previewWithCurrent(disk.payload, sanitized);
    if (!preview.valid) {
      throw new Error(`Invalid pending INI: ${preview.issues.map((i) => `${i.fileKey}: ${i.message}`).join(" | ")}`);
    }

    await this.writePayloadToDisk(disk, sanitized);
    this.options?.pending.delete(serverId);
    this.repo.addEvent(
      serverId,
      "server_updated",
      "info",
      `Pending INI applied to disk (${preview.changedCount} changes)`,
    );
    if (merged.conflicts.length > 0) {
      const keys = merged.conflicts.map((c) => `${c.section}/${c.key}`);
      this.repo.addEvent(
        serverId,
        "server_updated",
        "warning",
        `Pending INI overrode ${keys.length} key(s) that were also changed on disk while the server ran: ${keys.slice(0, 10).join(", ")}${keys.length > 10 ? ", …" : ""}`,
      );
    }
    this.emitChanged(serverId, false);
    return true;
  }

  /** Drop a queued draft without writing (e.g. after another path rewrote disk). */
  clearPendingServerIni(serverId: string): boolean {
    const cleared = this.options?.pending.delete(serverId) === true;
    if (cleared) {
      this.emitChanged(serverId, false);
    }
    return cleared;
  }

  private withProfileOwnedKeys(serverId: string, payload: ServerIniPayload): ServerIniPayload {
    const server = this.repo.get(serverId);
    if (server === null) {
      return payload;
    }
    return {
      gameUserSettings: applyProfileOwnedKeysToGameUserSettings(payload.gameUserSettings, server),
      game: payload.game,
    };
  }

  private withFingerprints(snapshot: Omit<ServerIniSnapshot, "fingerprints">): ServerIniSnapshot {
    return {
      ...snapshot,
      fingerprints: fingerprintIniPayload(snapshot.payload),
    };
  }

  private emitChanged(serverId: string, pending: boolean): void {
    const payload: ServerIniChangedPush = { serverId, pending };
    this.emit("changed", payload);
  }

  private async readDiskSnapshot(
    serverId: string,
  ): Promise<Omit<ServerIniSnapshot, "pending" | "pendingUpdatedAt" | "fingerprints">> {
    const server = this.repo.get(serverId);
    if (server === null) {
      throw new Error("Server does not exist");
    }

    const gameUserSettingsPath = this.gameUserSettingsPath(server.installDir);
    const gameIniPath = this.gameIniPath(server.installDir);
    const gameUserSettingsExisted = existsSync(gameUserSettingsPath);
    const gameIniExisted = existsSync(gameIniPath);

    const [gameUserSettings, game] = await Promise.all([
      this.readTextOrDefault(gameUserSettingsPath, defaultGameUserSettingsIni),
      this.readTextOrDefault(gameIniPath, defaultGameIni),
    ]);

    return {
      serverId,
      gameUserSettingsPath,
      gameIniPath,
      gameUserSettingsExisted,
      gameIniExisted,
      payload: sanitizeServerIniPayload({
        gameUserSettings,
        game,
      }),
    };
  }

  private async writePayloadToDisk(
    current: Pick<ServerIniSnapshot, "gameUserSettingsPath" | "gameIniPath">,
    sanitized: ServerIniPayload,
  ): Promise<void> {
    await clearIniFilesReadOnly([current.gameUserSettingsPath, current.gameIniPath]);
    await Promise.all([
      this.writeText(current.gameUserSettingsPath, sanitized.gameUserSettings),
      this.writeText(current.gameIniPath, sanitized.game),
    ]);
  }

  private previewWithCurrent(current: ServerIniPayload, next: ServerIniPayload): IniPreview {
    return buildIniPreview(current, next);
  }

  private async readTextOrDefault(path: string, defaultText: string): Promise<string> {
    try {
      return await readFile(path, "utf8");
    } catch {
      const normalized = defaultText.endsWith("\n") ? defaultText : `${defaultText}\n`;
      await this.writeText(path, normalized);
      return normalized;
    }
  }

  private async writeText(path: string, text: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text, "utf8");
  }

  private gameUserSettingsPath(installDir: string): string {
    return join(installDir, "ShooterGame", "Saved", "Config", "WindowsServer", "GameUserSettings.ini");
  }

  private gameIniPath(installDir: string): string {
    return join(installDir, "ShooterGame", "Saved", "Config", "WindowsServer", "Game.ini");
  }
}
