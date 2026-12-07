import type { DatabaseSync } from "node:sqlite";
import type { ServerIniPayload } from "@shared/types";

export interface PendingServerIni {
  serverId: string;
  payload: ServerIniPayload;
  /**
   * Disk content the first draft of this queue was built from. Flush merges
   * only the base→draft changes onto the current disk (audit N-H4). `null`
   * for drafts queued by an older build (whole-file write fallback).
   */
  base: ServerIniPayload | null;
  updatedAt: string;
}

interface PendingServerIniRow {
  server_id: string;
  game_user_settings_ini: string;
  game_ini: string;
  base_game_user_settings_ini: string | null;
  base_game_ini: string | null;
  updated_at: string;
}

function rowToPending(row: PendingServerIniRow): PendingServerIni {
  return {
    serverId: row.server_id,
    payload: {
      gameUserSettings: row.game_user_settings_ini,
      game: row.game_ini,
    },
    base:
      row.base_game_user_settings_ini === null || row.base_game_ini === null
        ? null
        : { gameUserSettings: row.base_game_user_settings_ini, game: row.base_game_ini },
    updatedAt: row.updated_at,
  };
}

/**
 * Durable pending GUS/Game.ini drafts while the dedicated process is live (#530).
 * Last save wins; flushed to the install after stop / before start.
 */
export class PendingServerIniRepository {
  constructor(private readonly db: DatabaseSync) {}

  get(serverId: string): PendingServerIni | null {
    const id = serverId.trim();
    if (id.length === 0) {
      return null;
    }
    const row = this.db
      .prepare(
        `SELECT server_id, game_user_settings_ini, game_ini,
                base_game_user_settings_ini, base_game_ini, updated_at
         FROM pending_server_ini WHERE server_id = ?`,
      )
      .get(id) as unknown as PendingServerIniRow | undefined;
    return row === undefined ? null : rowToPending(row);
  }

  /**
   * Insert or replace the draft. `base` is only stored when the queue starts:
   * later saves keep the original base so flush still sees every queued change.
   */
  upsert(serverId: string, payload: ServerIniPayload, base: ServerIniPayload | null = null): PendingServerIni {
    const id = serverId.trim();
    if (id.length === 0) {
      throw new Error("Server ID is required");
    }
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO pending_server_ini (
           server_id, game_user_settings_ini, game_ini,
           base_game_user_settings_ini, base_game_ini, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(server_id) DO UPDATE SET
           game_user_settings_ini = excluded.game_user_settings_ini,
           game_ini = excluded.game_ini,
           base_game_user_settings_ini = pending_server_ini.base_game_user_settings_ini,
           base_game_ini = pending_server_ini.base_game_ini,
           updated_at = excluded.updated_at`,
      )
      .run(id, payload.gameUserSettings, payload.game, base?.gameUserSettings ?? null, base?.game ?? null, now);
    const saved = this.get(id);
    if (saved === null) {
      throw new Error("Failed to persist pending server INI");
    }
    return saved;
  }

  delete(serverId: string): boolean {
    const id = serverId.trim();
    if (id.length === 0) {
      return false;
    }
    const result = this.db.prepare(`DELETE FROM pending_server_ini WHERE server_id = ?`).run(id);
    return Number(result.changes) > 0;
  }
}
