import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  assertConfigTransferSelection,
  composeModLists,
  composeStringList,
  configTransferSelectionHasWork,
  type ConfigTransferSelection,
} from "@shared/ini/config-transfer";
import type {
  BackupPolicy,
  ConfigTransferCommitResult,
  ConfigTransferDescribeResult,
  ConfigTransferPreview,
  ConfigTransferProfileDiff,
  ServerIniPayload,
  ServerProfile,
  ServerStatus,
} from "@shared/types";
import type { InstanceLockManager } from "../../orchestration/instance-lock-manager";
import type { ServerRepository } from "../../infra/db/server-repository";
import type { BackupService } from "../backups/backup-service";
import type { InstanceService } from "../instances/instance-service";
import { finalizeClusterIniApplyPreview } from "./ini-compose";
import { buildIniPreview } from "./ini-preview";
import type { IniService } from "./ini-service";
import { composeIniPayloadFromSelection, profileToIniIdentity } from "./ini-selection-compose";
import { listIniUiCategoryTree } from "@shared/ini/ini-ui-category-tree";
import { buildStructuredLaunchArgList } from "@shared/asa/structured-launch-options";

export interface ServerRuntimeStatusReader {
  getStatus(serverId: string): { status: ServerStatus };
}

function assertStopped(status: ServerStatus, serverName: string): void {
  if (status !== "stopped") {
    throw new Error(`Server “${serverName}” must be stopped before configuration copy (status: ${status})`);
  }
}

function policyFingerprint(policy: BackupPolicy): string {
  return JSON.stringify({
    enabled: policy.enabled,
    intervalMinutes: policy.intervalMinutes,
    retainCountWorld: policy.retainCountWorld,
    retainCountPlayers: policy.retainCountPlayers,
    retainCountIni: policy.retainCountIni,
    backupDir: policy.backupDir,
    protectNewManualWorld: policy.protectNewManualWorld,
    protectNewManualIni: policy.protectNewManualIni,
  });
}

function profileTransferFingerprint(profile: ServerProfile): string {
  // Do not include password plaintext — profile.updatedAt already changes on
  // password edits, and CodeQL treats password→sha256 as insecure storage.
  return JSON.stringify({
    updatedAt: profile.updatedAt,
    mods: profile.mods,
    disabledMods: profile.disabledMods ?? [],
    passiveMods: profile.passiveMods ?? [],
    extraArgs: profile.extraArgs,
    structuredLaunchArgs: profile.structuredLaunchArgs ?? {},
    modMetadataCache: profile.modMetadataCache ?? {},
  });
}

function hashParts(parts: string[]): string {
  return createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 24);
}

/**
 * One-shot selective configuration copy between profiles (#95).
 * Not sync — no persistent source/target relationship.
 */
export class ConfigTransferService {
  constructor(
    private readonly servers: ServerRepository,
    private readonly instances: InstanceService,
    private readonly ini: IniService,
    private readonly locks: InstanceLockManager,
    private readonly backups: BackupService,
    private readonly runtime: ServerRuntimeStatusReader,
  ) {}

  async describeSource(sourceId: string): Promise<ConfigTransferDescribeResult> {
    const source = this.requireServer(sourceId);
    const snapshot = await this.ini.readServerIni(sourceId);
    return {
      sourceId,
      sourceName: source.name,
      sourceStatus: this.runtime.getStatus(sourceId).status,
      gameUserSettings: listIniUiCategoryTree(snapshot.payload.gameUserSettings, "gameUserSettings", {
        excludeOwnedGusKeys: true,
      }),
      game: listIniUiCategoryTree(snapshot.payload.game, "game"),
      mods: source.mods,
      disabledMods: source.disabledMods ?? [],
      extraArgs: source.extraArgs,
      structuredLaunchArgs: buildStructuredLaunchArgList(source.structuredLaunchArgs),
      hasPasswords: Boolean(
        (source.adminPassword?.trim().length ?? 0) > 0 || (source.serverPassword?.trim().length ?? 0) > 0,
      ),
    };
  }

  async preview(sourceId: string, targetId: string, rawSelection: unknown): Promise<ConfigTransferPreview> {
    const selection = assertConfigTransferSelection(rawSelection);
    if (!configTransferSelectionHasWork(selection)) {
      throw new Error("Select at least one configuration category to copy");
    }
    if (sourceId === targetId) {
      throw new Error("Source and target must be different servers");
    }

    const source = this.requireServer(sourceId);
    const target = this.requireServer(targetId);
    assertStopped(this.runtime.getStatus(targetId).status, target.name);

    const sourceIni = await this.ini.readServerIni(sourceId);
    const targetIni = await this.ini.readServerIni(targetId);
    const targetPolicy = this.backups.getPolicy(targetId);
    const sourcePolicy = this.backups.getPolicy(sourceId);

    const composed = this.composePayload(source, target, sourceIni.payload, targetIni.payload, selection);

    const iniPreview = finalizeClusterIniApplyPreview(buildIniPreview(targetIni.payload, composed.ini));

    const profileDiff = this.buildProfileDiff(source, target, selection, sourcePolicy, targetPolicy);
    const fingerprint = this.buildFingerprint(
      source,
      target,
      sourceIni.payload,
      targetIni.payload,
      sourcePolicy,
      targetPolicy,
      selection,
    );

    return {
      sourceId,
      targetId,
      sourceName: source.name,
      targetName: target.name,
      sourceStatus: this.runtime.getStatus(sourceId).status,
      targetStatus: this.runtime.getStatus(targetId).status,
      fingerprint,
      selection,
      iniPreview,
      profileDiff,
      warnings: this.buildWarnings(source, selection),
    };
  }

  async commit(
    sourceId: string,
    targetId: string,
    rawSelection: unknown,
    fingerprint: string,
  ): Promise<ConfigTransferCommitResult> {
    const selection = assertConfigTransferSelection(rawSelection);
    if (!configTransferSelectionHasWork(selection)) {
      throw new Error("Select at least one configuration category to copy");
    }
    if (sourceId === targetId) {
      throw new Error("Source and target must be different servers");
    }
    if (typeof fingerprint !== "string" || fingerprint.trim().length === 0) {
      throw new Error("Preview fingerprint is required");
    }

    const source = this.requireServer(sourceId);

    return this.locks.withLock(targetId, "config-transfer", async () => {
      const target = this.requireServer(targetId);
      assertStopped(this.runtime.getStatus(targetId).status, target.name);

      const sourceIni = await this.ini.readServerIni(sourceId);
      const targetIni = await this.ini.readServerIni(targetId);
      const targetPolicy = this.backups.getPolicy(targetId);
      const sourcePolicy = this.backups.getPolicy(sourceId);

      const freshFingerprint = this.buildFingerprint(
        source,
        target,
        sourceIni.payload,
        targetIni.payload,
        sourcePolicy,
        targetPolicy,
        selection,
      );
      if (freshFingerprint !== fingerprint.trim()) {
        throw new Error("Configuration changed since preview — regenerate the preview and try again");
      }

      const composed = this.composePayload(source, target, sourceIni.payload, targetIni.payload, selection);
      const iniPreview = finalizeClusterIniApplyPreview(buildIniPreview(targetIni.payload, composed.ini));
      if (!iniPreview.valid) {
        throw new Error(`Invalid INI: ${iniPreview.issues.map((i) => `${i.fileKey}: ${i.message}`).join(" | ")}`);
      }

      const profileSnapshot = { ...target };
      const policySnapshot = { ...targetPolicy };
      const { backupId, snapshotDir } = await this.createPreCopySnapshot(targetId, targetIni);

      try {
        // INI first: instances.update syncs owned keys to GUS asynchronously and
        // must not race-clobber rates written by this transfer.
        if (selection.gameUserSettings.enabled || selection.game.enabled) {
          await this.writeIniPayload(targetIni, composed.ini, selection);
        }

        // Profile fields (mods / extraArgs / passwords)
        if (selection.mods.enabled || selection.extraArgs.enabled || selection.passwords) {
          const composedMods = selection.mods.enabled
            ? composeModLists(
                {
                  mods: source.mods,
                  disabledMods: source.disabledMods ?? [],
                  passiveMods: source.passiveMods ?? [],
                  modMetadataCache: source.modMetadataCache ?? {},
                },
                {
                  mods: target.mods,
                  disabledMods: target.disabledMods ?? [],
                  passiveMods: target.passiveMods ?? [],
                  modMetadataCache: target.modMetadataCache ?? {},
                },
                selection.mods.strategy,
              )
            : null;
          this.instances.update(targetId, {
            name: target.name,
            map: target.map,
            mapModId: target.mapModId ?? null,
            mapSaveFolder: target.mapSaveFolder ?? null,
            installDir: target.installDir,
            autoStart: target.autoStart,
            useAsaApi: target.useAsaApi === true,
            useAsaApiLoader: target.useAsaApiLoader === true,
            sessionName: target.sessionName,
            maxPlayers: target.maxPlayers,
            gamePort: target.gamePort,
            queryPort: target.queryPort,
            rconPort: target.rconPort,
            serverPassword: selection.passwords ? source.serverPassword : target.serverPassword,
            adminPassword: selection.passwords ? source.adminPassword : target.adminPassword,
            clusterId: target.clusterId,
            clusterDir: target.clusterDir,
            extraArgs: selection.extraArgs.enabled
              ? composeStringList(source.extraArgs, target.extraArgs, selection.extraArgs.strategy)
              : [...target.extraArgs],
            structuredLaunchArgs: selection.extraArgs.enabled
              ? selection.extraArgs.strategy === "replace"
                ? { ...(source.structuredLaunchArgs ?? {}) }
                : {
                    ...(target.structuredLaunchArgs ?? {}),
                    ...(source.structuredLaunchArgs ?? {}),
                  }
              : { ...(target.structuredLaunchArgs ?? {}) },
            mods: composedMods !== null ? composedMods.mods : [...target.mods],
            disabledMods: composedMods !== null ? composedMods.disabledMods : [...(target.disabledMods ?? [])],
            passiveMods: composedMods !== null ? composedMods.passiveMods : [...(target.passiveMods ?? [])],
            modMetadataCache:
              composedMods !== null ? composedMods.modMetadataCache : { ...(target.modMetadataCache ?? {}) },
          });
        }

        if (selection.backupPolicy) {
          this.backups.setPolicy(targetId, {
            enabled: sourcePolicy.enabled,
            intervalMinutes: sourcePolicy.intervalMinutes,
            retainCountWorld: sourcePolicy.retainCountWorld,
            retainCountPlayers: sourcePolicy.retainCountPlayers,
            retainCountIni: sourcePolicy.retainCountIni,
            // Keep the target's backup root — never inherit the source path.
            backupDir: targetPolicy.backupDir,
            protectNewManualWorld: sourcePolicy.protectNewManualWorld,
            protectNewManualIni: sourcePolicy.protectNewManualIni,
          });
        }
      } catch (error) {
        await this.rollbackTarget(targetId, profileSnapshot, policySnapshot, targetIni, snapshotDir, selection);
        throw new Error(
          `Configuration copy failed; previous target settings restored${
            backupId !== null ? ` (backup ${backupId})` : ""
          }${snapshotDir !== null ? ` (snapshot ${snapshotDir})` : ""}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }

      this.servers.addEvent(
        targetId,
        "server_updated",
        "info",
        `Copied configuration from “${source.name}” (${iniPreview.changedCount} INI changes)`,
      );

      return {
        sourceId,
        targetId,
        sourceName: source.name,
        targetName: target.name,
        fingerprint: freshFingerprint,
        iniPreview,
        profileDiff: this.buildProfileDiff(source, target, selection, sourcePolicy, targetPolicy),
        backupId,
        snapshotDir,
      };
    });
  }

  private composePayload(
    source: ServerProfile,
    target: ServerProfile,
    sourceIni: ServerIniPayload,
    targetIni: ServerIniPayload,
    selection: ConfigTransferSelection,
  ): { ini: ServerIniPayload } {
    const passwordsFromSource = selection.passwords
      ? {
          ...profileToIniIdentity(target),
          adminPassword: source.adminPassword,
          serverPassword: source.serverPassword,
        }
      : undefined;

    return {
      ini: composeIniPayloadFromSelection(sourceIni, targetIni, selection, profileToIniIdentity(target), {
        passwordsFromSource,
      }),
    };
  }

  private buildFingerprint(
    source: ServerProfile,
    target: ServerProfile,
    sourceIni: ServerIniPayload,
    targetIni: ServerIniPayload,
    sourcePolicy: BackupPolicy,
    targetPolicy: BackupPolicy,
    selection: ConfigTransferSelection,
  ): string {
    return hashParts([
      source.id,
      target.id,
      profileTransferFingerprint(source),
      profileTransferFingerprint(target),
      sourceIni.gameUserSettings,
      sourceIni.game,
      targetIni.gameUserSettings,
      targetIni.game,
      policyFingerprint(sourcePolicy),
      policyFingerprint(targetPolicy),
      JSON.stringify(selection),
    ]);
  }

  private buildProfileDiff(
    source: ServerProfile,
    target: ServerProfile,
    selection: ConfigTransferSelection,
    sourcePolicy: BackupPolicy,
    targetPolicy: BackupPolicy,
  ): ConfigTransferProfileDiff {
    const composedMods = selection.mods.enabled
      ? composeModLists(
          {
            mods: source.mods,
            disabledMods: source.disabledMods ?? [],
            // Same inputs as the commit, so the preview matches what is written (audit N-L4).
            passiveMods: source.passiveMods ?? [],
            modMetadataCache: source.modMetadataCache ?? {},
          },
          {
            mods: target.mods,
            disabledMods: target.disabledMods ?? [],
            passiveMods: target.passiveMods ?? [],
            modMetadataCache: target.modMetadataCache ?? {},
          },
          selection.mods.strategy,
        )
      : null;
    return {
      mods:
        composedMods !== null
          ? {
              before: [...target.mods],
              after: composedMods.mods,
              disabledBefore: [...(target.disabledMods ?? [])],
              disabledAfter: composedMods.disabledMods,
            }
          : null,
      extraArgs: selection.extraArgs.enabled
        ? {
            before: [...target.extraArgs],
            after: composeStringList(source.extraArgs, target.extraArgs, selection.extraArgs.strategy),
          }
        : null,
      structuredLaunchArgs: selection.extraArgs.enabled
        ? {
            before: buildStructuredLaunchArgList(target.structuredLaunchArgs),
            after: buildStructuredLaunchArgList(
              selection.extraArgs.strategy === "replace"
                ? { ...(source.structuredLaunchArgs ?? {}) }
                : {
                    ...(target.structuredLaunchArgs ?? {}),
                    ...(source.structuredLaunchArgs ?? {}),
                  },
            ),
          }
        : null,
      backupPolicy: selection.backupPolicy
        ? {
            before: {
              enabled: targetPolicy.enabled,
              intervalMinutes: targetPolicy.intervalMinutes,
              retainCountWorld: targetPolicy.retainCountWorld,
              retainCountPlayers: targetPolicy.retainCountPlayers,
              retainCountIni: targetPolicy.retainCountIni,
              backupDir: targetPolicy.backupDir,
              protectNewManualWorld: targetPolicy.protectNewManualWorld,
              protectNewManualIni: targetPolicy.protectNewManualIni,
            },
            after: {
              enabled: sourcePolicy.enabled,
              intervalMinutes: sourcePolicy.intervalMinutes,
              retainCountWorld: sourcePolicy.retainCountWorld,
              retainCountPlayers: sourcePolicy.retainCountPlayers,
              retainCountIni: sourcePolicy.retainCountIni,
              backupDir: targetPolicy.backupDir,
              protectNewManualWorld: sourcePolicy.protectNewManualWorld,
              protectNewManualIni: sourcePolicy.protectNewManualIni,
            },
          }
        : null,
      passwords: selection.passwords ? { changed: true, redacted: true } : null,
    };
  }

  private buildWarnings(source: ServerProfile, selection: ConfigTransferSelection): string[] {
    const warnings: string[] = [];
    if (this.runtime.getStatus(source.id).status !== "stopped") {
      warnings.push("Source is running — we copy saved settings, not live game memory.");
    }
    if (selection.passwords) {
      warnings.push("Passwords will be copied (hidden in this preview).");
    }
    return warnings;
  }

  private async createPreCopySnapshot(
    serverId: string,
    current: Awaited<ReturnType<IniService["readServerIni"]>>,
  ): Promise<{ backupId: string | null; snapshotDir: string }> {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const snapshotDir = join(dirname(current.gameUserSettingsPath), ".yark-pre-copy", stamp);
    await mkdir(snapshotDir, { recursive: true });
    await this.copyOrWrite(
      current.gameUserSettingsPath,
      join(snapshotDir, "GameUserSettings.ini"),
      current.payload.gameUserSettings,
    );
    await this.copyOrWrite(current.gameIniPath, join(snapshotDir, "Game.ini"), current.payload.game);

    // Persist a JSON snapshot of profile+policy for rollback.
    const target = this.requireServer(serverId);
    const policy = this.backups.getPolicy(serverId);
    await writeFile(
      join(snapshotDir, "profile-policy.json"),
      JSON.stringify({ profile: target, policy }, null, 2),
      "utf8",
    );

    let backupId: string | null = null;
    try {
      const records = await this.backups.createManualBackup(serverId, ["ini"]);
      backupId = records.find((row) => row.kind === "ini")?.id ?? null;
    } catch {
      // Local snapshot is enough when catalog backup is unavailable.
    }

    return { backupId, snapshotDir };
  }

  private async copyOrWrite(sourcePath: string, destPath: string, fallbackText: string): Promise<void> {
    try {
      await copyFile(sourcePath, destPath);
    } catch {
      await writeFile(destPath, fallbackText, "utf8");
    }
  }

  private async writeIniPayload(
    current: Awaited<ReturnType<IniService["readServerIni"]>>,
    payload: ServerIniPayload,
    selection: ConfigTransferSelection,
  ): Promise<void> {
    await mkdir(dirname(current.gameUserSettingsPath), { recursive: true });
    const hadPending = this.ini.hasPendingServerIni(current.serverId);
    const writeGus = hadPending || selection.gameUserSettings.enabled;
    const writeGame = hadPending || selection.game.enabled;
    // When a pending draft exists, `payload` already carries the merged
    // non-selected file from that draft — both files must hit disk before we
    // drop the queue or Game.ini / GUS edits are lost (#530).
    if (writeGus) {
      await writeFile(current.gameUserSettingsPath, payload.gameUserSettings, "utf8");
    }
    if (writeGame) {
      await writeFile(current.gameIniPath, payload.game, "utf8");
    }
    this.ini.clearPendingServerIni(current.serverId);
  }

  private async rollbackTarget(
    targetId: string,
    profileSnapshot: ServerProfile,
    policySnapshot: BackupPolicy,
    targetIni: Awaited<ReturnType<IniService["readServerIni"]>>,
    snapshotDir: string,
    selection: ConfigTransferSelection,
  ): Promise<void> {
    try {
      if (selection.mods.enabled || selection.extraArgs.enabled || selection.passwords) {
        this.instances.update(targetId, {
          name: profileSnapshot.name,
          map: profileSnapshot.map,
          mapModId: profileSnapshot.mapModId ?? null,
          mapSaveFolder: profileSnapshot.mapSaveFolder ?? null,
          installDir: profileSnapshot.installDir,
          autoStart: profileSnapshot.autoStart,
          useAsaApi: profileSnapshot.useAsaApi === true,
          useAsaApiLoader: profileSnapshot.useAsaApiLoader === true,
          sessionName: profileSnapshot.sessionName,
          maxPlayers: profileSnapshot.maxPlayers,
          gamePort: profileSnapshot.gamePort,
          queryPort: profileSnapshot.queryPort,
          rconPort: profileSnapshot.rconPort,
          serverPassword: profileSnapshot.serverPassword,
          adminPassword: profileSnapshot.adminPassword,
          clusterId: profileSnapshot.clusterId,
          clusterDir: profileSnapshot.clusterDir,
          extraArgs: [...profileSnapshot.extraArgs],
          structuredLaunchArgs: {
            ...(profileSnapshot.structuredLaunchArgs ?? {}),
          },
          mods: [...profileSnapshot.mods],
          disabledMods: [...(profileSnapshot.disabledMods ?? [])],
          passiveMods: [...(profileSnapshot.passiveMods ?? [])],
          modMetadataCache: { ...(profileSnapshot.modMetadataCache ?? {}) },
        });
      }
      if (selection.backupPolicy) {
        this.backups.setPolicy(targetId, {
          enabled: policySnapshot.enabled,
          intervalMinutes: policySnapshot.intervalMinutes,
          retainCountWorld: policySnapshot.retainCountWorld,
          retainCountPlayers: policySnapshot.retainCountPlayers,
          retainCountIni: policySnapshot.retainCountIni,
          backupDir: policySnapshot.backupDir,
          protectNewManualWorld: policySnapshot.protectNewManualWorld,
          protectNewManualIni: policySnapshot.protectNewManualIni,
        });
      }
      if (selection.gameUserSettings.enabled || selection.game.enabled) {
        const gus = await readFile(join(snapshotDir, "GameUserSettings.ini"), "utf8").catch(
          () => targetIni.payload.gameUserSettings,
        );
        const game = await readFile(join(snapshotDir, "Game.ini"), "utf8").catch(() => targetIni.payload.game);
        await this.writeIniPayload(
          targetIni,
          {
            gameUserSettings: gus,
            game,
          },
          selection,
        );
      }
    } catch (rollbackError) {
      throw new Error(
        `Configuration copy failed and rollback also failed (snapshot ${snapshotDir}): ${
          rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
        }`,
      );
    }
  }

  private requireServer(serverId: string): ServerProfile {
    const server = this.servers.get(serverId);
    if (server === null) {
      throw new Error("Server does not exist");
    }
    return server;
  }
}
