import { createConnection, type Connection, type RowDataPacket } from "mysql2/promise";
import type { UpdateGateConfig, UpdateGateState } from "@shared/maintenance/update-gate";

export interface UpdateGateRow {
  state: UpdateGateState;
  detail: string;
  reportedBy: string;
  updatedUtc: string;
}

export interface UpdateGateStore {
  /** Null when there is no row for the build. Throws when the database cannot be read. */
  read(build: string): Promise<UpdateGateRow | null>;
  write(build: string, state: Exclude<UpdateGateState, "unknown">, detail: string, reportedBy: string): Promise<void>;
}

const CONNECT_TIMEOUT_MS = 5_000;

/**
 * Shared gate table in the cluster MariaDB. One short connection per call
 * (connect → one query → close), so the manager never holds a DB slot open.
 *
 * The table is created by the operator, not by NewGen:
 *   CREATE TABLE newgen_update_gate (
 *     build_id VARCHAR(20) NOT NULL PRIMARY KEY,
 *     state ENUM('pending','green','failed') NOT NULL,
 *     detail VARCHAR(500) NOT NULL DEFAULT '',
 *     reported_by VARCHAR(64) NOT NULL,
 *     updated_utc DATETIME NOT NULL
 *   );
 */
export class MariaDbUpdateGateStore implements UpdateGateStore {
  constructor(
    private readonly config: UpdateGateConfig,
    private readonly connect: (config: UpdateGateConfig) => Promise<Connection> = (c) =>
      createConnection({
        host: c.db.host,
        port: c.db.port,
        user: c.db.user,
        password: c.db.password,
        database: c.db.database,
        connectTimeout: CONNECT_TIMEOUT_MS,
        dateStrings: true,
        timezone: "Z",
      }),
  ) {}

  private async withConnection<T>(work: (connection: Connection) => Promise<T>): Promise<T> {
    const connection = await this.connect(this.config);
    try {
      return await work(connection);
    } finally {
      await connection.end().catch(() => connection.destroy());
    }
  }

  async read(build: string): Promise<UpdateGateRow | null> {
    return this.withConnection(async (connection) => {
      const [rows] = await connection.query<RowDataPacket[]>({
        sql: `SELECT state, detail, reported_by, updated_utc FROM \`${this.config.table}\` WHERE build_id = ?`,
        values: [build],
        timeout: CONNECT_TIMEOUT_MS,
      });
      const row = rows[0];
      if (row === undefined) return null;
      const state = row.state === "pending" || row.state === "green" || row.state === "failed" ? row.state : "unknown";
      return {
        state,
        detail: String(row.detail ?? ""),
        reportedBy: String(row.reported_by ?? ""),
        updatedUtc: String(row.updated_utc ?? ""),
      };
    });
  }

  async write(
    build: string,
    state: Exclude<UpdateGateState, "unknown">,
    detail: string,
    reportedBy: string,
  ): Promise<void> {
    await this.withConnection(async (connection) => {
      // A green row is final for its build: only another green (manual release) may touch it.
      await connection.query({
        sql:
          `INSERT INTO \`${this.config.table}\` (build_id, state, detail, reported_by, updated_utc) ` +
          "VALUES (?, ?, ?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE " +
          "detail = IF(state = 'green' AND VALUES(state) <> 'green', detail, VALUES(detail)), " +
          "reported_by = IF(state = 'green' AND VALUES(state) <> 'green', reported_by, VALUES(reported_by)), " +
          "updated_utc = IF(state = 'green' AND VALUES(state) <> 'green', updated_utc, VALUES(updated_utc)), " +
          "state = IF(state = 'green', state, VALUES(state))",
        values: [build, state, detail.slice(0, 500), reportedBy.slice(0, 64)],
        timeout: CONNECT_TIMEOUT_MS,
      });
    });
  }
}
