import { z } from "zod";
import { BACKUP_OPERATOR_NOTE_MAX_LENGTH, PORT_MAX, PORT_MIN } from "../types";
import { MAX_WINDOWS_PATH_LENGTH } from "../server/server-install-path";
import { MAX_LOG_RETENTION_DAYS, MIN_LOG_RETENTION_DAYS } from "../settings/log-retention";
import { THEME_FAMILY_IDS, THEME_SCHEMES, WORKSPACE_PANELS_IDS } from "../settings/appearance";

/** Absolute Windows path (drive letter or UNC). */
const WINDOWS_ABS_PATH = /^(?:[a-zA-Z]:[\\/]|\\\\)/;

const MAX_SERVER_ID_LENGTH = 128;
export const MAX_PATH_LENGTH = MAX_WINDOWS_PATH_LENGTH;
const MAX_RCON_COMMAND_LENGTH = 2_000;
export const MAX_BACKUP_ID_LENGTH = 256;
export const MAX_BACKUP_IDS_PER_REQUEST = 200;
export const MAX_STRING_PARAM_LENGTH = 512;
const MAX_PLAYER_KEY_LENGTH = 256;
/** Max characters per Game.ini / GameUserSettings.ini payload string. */
export const MAX_INI_FILE_CHARS = 2_000_000;
export const MAX_MOD_IDS_PER_REQUEST = 200;
export const MAX_MOD_QUERY_LENGTH = 200;
const MAX_LOG_FILE_NAME_LENGTH = 255;
export const MAX_URL_LENGTH = 2_048;

/**
 * Zod 3 tuples treat `.optional()` slots as still requiring that array length.
 * Pad short invoke arg lists with `undefined` so 1-/2-arg calls work.
 */
function padIpcArgs(minLength: number): (raw: unknown) => unknown {
  return (raw) => {
    if (!Array.isArray(raw)) {
      return raw;
    }
    if (raw.length >= minLength) {
      return raw;
    }
    const padded = raw.slice();
    while (padded.length < minLength) {
      padded.push(undefined);
    }
    return padded;
  };
}

/** Tuple schema that accepts shorter arg lists by padding with `undefined`. */
export function ipcTuple<T extends [z.ZodTypeAny, ...z.ZodTypeAny[]]>(
  ...items: T
): z.ZodEffects<z.ZodTuple<T>, z.output<z.ZodTuple<T>>, unknown> {
  return z.preprocess(padIpcArgs(items.length), z.tuple(items));
}

export const serverIdSchema = z
  .string()
  .min(1, "Server id required")
  .max(MAX_SERVER_ID_LENGTH, "Server id too long")
  .refine((value) => value.trim() === value, {
    message: "Server id must not have leading or trailing whitespace",
  });

export const clusterIdSchema = z
  .string()
  .min(1, "Cluster id required")
  .max(MAX_SERVER_ID_LENGTH, "Cluster id too long")
  .refine((value) => value.trim() === value, {
    message: "Cluster id must not have leading or trailing whitespace",
  });

export const nonEmptyStringSchema = (label: string, max = MAX_STRING_PARAM_LENGTH) =>
  z.string().trim().min(1, `${label} required`).max(max, `${label} too long`);

/** AsaApi plugin folder name (no path separators / `..`). */
export const asaApiPluginBuildIdSchema = z.string().regex(/^[0-9a-f]{12}$/, { message: "Invalid plugin build id" });

export const asaApiPluginNameSchema = nonEmptyStringSchema("Plugin name", 128).refine(
  (value) => !/[\\/]/.test(value) && !value.includes("..") && value !== "." && value !== "..",
  { message: "Invalid plugin name" },
);

/** Free-text commands — do not trim (leading spaces may be meaningful). */
export const rconCommandTextSchema = z
  .string()
  .min(1, "RCON command required")
  .max(MAX_RCON_COMMAND_LENGTH, "RCON command too long")
  .refine((value) => value.trim().length > 0, {
    message: "RCON command required",
  });

export const playerKeySchema = nonEmptyStringSchema("Player key", MAX_PLAYER_KEY_LENGTH);

export const windowsAbsPathSchema = z
  .string()
  .trim()
  .min(3, "Path required")
  .max(MAX_PATH_LENGTH, "Path too long")
  .regex(WINDOWS_ABS_PATH, "Must be an absolute Windows path");

const portSchema = z
  .number()
  .int()
  .min(PORT_MIN, `Port must be >= ${PORT_MIN}`)
  .max(PORT_MAX, `Port must be <= ${PORT_MAX}`);

export const steamCmdCacheKindSchema = z.enum(["depot", "content"]);

export const backupKindSchema = z.enum(["world", "players", "ini"]);

export const pickPathKindSchema = z.enum(["directory", "file", "save"]);

export const appDataFolderKindSchema = z.enum(["app", "backups", "updateLogs", "steamcmd", "asaApiCache"]);

export const iniFileKeySchema = z.enum(["gameUserSettings", "game"]);

export const uiDensitySchema = z.enum(["comfortable", "compact"]);

/** Appearance preference: theme family + independent scheme + workspace panels. */
export const appearanceSettingsSchema = z
  .object({
    themeFamily: z.enum(THEME_FAMILY_IDS),
    scheme: z.enum(THEME_SCHEMES),
    panels: z.enum(WORKSPACE_PANELS_IDS),
    backgroundImage: z.boolean(),
  })
  .strict();

export const installationServersModeSchema = z.union([z.boolean(), z.literal("when-official-changed")]);

export const logFileNameSchema = z
  .string()
  .min(1, "Log file name required")
  .max(MAX_LOG_FILE_NAME_LENGTH, "Log file name too long")
  .refine(
    (name) =>
      name !== "." &&
      name !== ".." &&
      !name.includes("..") &&
      !name.includes("/") &&
      !name.includes("\\") &&
      !name.includes(":") &&
      !name.includes("\0"),
    { message: "Invalid log file name" },
  );

/** Non-array plain object (profile / selection payloads refined in domain). */
export const plainObjectSchema = z
  .object({})
  .passthrough()
  .refine((value) => value !== null && !Array.isArray(value), {
    message: "Expected an object",
  });

const sessionPortSetSchema = z.object({
  gamePort: portSchema,
  queryPort: portSchema,
  rconPort: portSchema,
});

export const startServerOptionsSchema = z
  .object({
    skipPortValidation: z.boolean().optional(),
    sessionPorts: sessionPortSetSchema.optional(),
    launchArgsOverride: z.array(z.string().max(MAX_STRING_PARAM_LENGTH)).max(200).optional(),
    skipReadinessCheck: z.boolean().optional(),
    openNativeConsole: z.boolean().optional(),
  })
  .strict();

export const cloneWithParamsSchema = z
  .object({
    name: nonEmptyStringSchema("Name", 64),
    sessionName: nonEmptyStringSchema("Session name", 96),
    gamePort: portSchema,
    queryPort: portSchema,
    rconPort: portSchema,
    installDir: windowsAbsPathSchema,
    /** When true, copy the source install tree into the new folder (#160). */
    copyInstallFolder: z.boolean().optional(),
  })
  .strict();

export const backupCleanupOptionsSchema = z
  .object({
    serverIds: z.array(serverIdSchema).max(500).nullable(),
    includeFailed: z.boolean(),
    enforceRetention: z.boolean(),
    olderThanDays: z.number().int().positive().max(3650).nullable(),
    keepLastPerKind: z.number().int().positive().max(10_000).nullable(),
    protectNewestWorld: z.boolean(),
    confirmedBackupIds: z
      .array(nonEmptyStringSchema("Backup id", MAX_BACKUP_ID_LENGTH))
      .max(MAX_BACKUP_IDS_PER_REQUEST)
      .nullable()
      .optional(),
  })
  .strict();

export const backupPolicyWriteSchema = z
  .object({
    enabled: z.boolean(),
    intervalMinutes: z.number().int().min(5).max(10_080),
    retainCountWorld: z.number().int().min(1).max(500),
    retainCountPlayers: z.number().int().min(1).max(500),
    retainCountIni: z.number().int().min(1).max(500),
    backupDir: z.preprocess(
      (value) => (typeof value === "string" && value.trim().length === 0 ? null : value),
      z.union([windowsAbsPathSchema, z.null()]),
    ),
    protectNewManualWorld: z.boolean(),
    protectNewManualIni: z.boolean(),
  })
  .strict();

export const backupSetProtectionSchema = z
  .object({
    isProtected: z.boolean(),
    operatorNote: z.string().max(BACKUP_OPERATOR_NOTE_MAX_LENGTH),
  })
  .strict();

const maintenanceBroadcastPresetSchema = z.enum(["none", "quiet", "standard", "strict", "custom"]);

const maintenanceJobWarningsSchema = z
  .object({
    preset: maintenanceBroadcastPresetSchema,
    customOffsets: z.array(z.string().min(1).max(8)).max(12),
    template: z.string().min(1).max(500),
    lastMinuteChat: z.boolean(),
  })
  .strict();

export const maintenancePolicyWriteSchema = z
  .object({
    restartEnabled: z.boolean(),
    wipeEnabled: z.boolean(),
    updateEnabled: z.boolean(),
    manualRestartWarningsEnabled: z.boolean(),
    manualRestartWarnings: maintenanceJobWarningsSchema,
    restartDaysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    restartTimeLocal: z.string().regex(/^\d{2}:\d{2}$/),
    primaryRestartEnabled: z.boolean().optional(),
    additionalRestartTimers: z
      .array(
        z
          .object({
            timeLocal: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
            enabled: z.boolean(),
            wipeEnabled: z.boolean(),
          })
          .strict(),
      )
      .max(24)
      .optional(),
    wipeSaveWorldFirst: z.boolean(),
    restartWarnings: maintenanceJobWarningsSchema,
    updateWarnings: maintenanceJobWarningsSchema,
  })
  .strict();

export const restoreBackupOptionsSchema = z
  .object({
    restoreProfilesTribes: z.boolean().optional(),
  })
  .strict();

export const crashRecoveryPolicyWriteSchema = z
  .object({
    enabled: z.boolean(),
    maxAttempts: z.number().int().min(1).max(10),
    backoffSeconds: z.number().int().min(5).max(3600),
    stabilitySeconds: z.number().int().min(60).max(86400),
    paused: z.boolean(),
  })
  .strict();

export const backupDiskAlertSettingsSchema = z
  .object({
    warnUsedPercent: z.number().int().min(50).max(99),
    criticalUsedPercent: z.number().int().min(51).max(100),
    warnFreeBytes: z
      .number()
      .int()
      .min(1024 ** 3)
      .max(1024 * 1024 ** 3),
  })
  .strict()
  .refine((settings) => settings.criticalUsedPercent >= settings.warnUsedPercent + 1, {
    message: "Critical used percent must be greater than warn used percent",
    path: ["criticalUsedPercent"],
  });

export const serverIniPayloadSchema = z
  .object({
    gameUserSettings: z.string().max(MAX_INI_FILE_CHARS),
    game: z.string().max(MAX_INI_FILE_CHARS),
  })
  .strict();

/** Baseline hashes from `ini:read` required by `ini:save` (#665). */
export const iniFileFingerprintsSchema = z
  .object({
    gameUserSettings: z.string().min(1).max(64),
    game: z.string().min(1).max(64),
  })
  .strict();

const MAX_INI_SEMANTIC_OPS = 2_000;
const MAX_INI_SEMANTIC_VALUE_CHARS = 100_000;
/** Aggregate cap across all op strings in one `ini:save-semantic` request (#667). */
const MAX_INI_SEMANTIC_OPS_TOTAL_CHARS = MAX_INI_FILE_CHARS * 2;

const iniSemanticKeyValuesSchema = z.array(z.string().max(MAX_INI_SEMANTIC_VALUE_CHARS)).max(10_000).optional();

/** Visual Set/Unset ops for `ini:save-semantic` (#667). A check only verifies the reviewed disk value. */
export const iniSemanticOpsSchema = z
  .array(
    z.discriminatedUnion("kind", [
      z
        .object({
          kind: z.literal("set"),
          fileKey: iniFileKeySchema,
          section: z.string().min(1).max(MAX_STRING_PARAM_LENGTH),
          key: z.string().min(1).max(MAX_STRING_PARAM_LENGTH),
          occurrence: z.number().int().min(0).max(10_000),
          expectedPreviousValue: z.string().max(MAX_INI_SEMANTIC_VALUE_CHARS).nullable(),
          nextValue: z.string().max(MAX_INI_SEMANTIC_VALUE_CHARS),
          expectedKeyValues: iniSemanticKeyValuesSchema,
        })
        .strict(),
      z
        .object({
          kind: z.literal("unset"),
          fileKey: iniFileKeySchema,
          section: z.string().min(1).max(MAX_STRING_PARAM_LENGTH),
          key: z.string().min(1).max(MAX_STRING_PARAM_LENGTH),
          occurrence: z.number().int().min(0).max(10_000),
          expectedPreviousValue: z.string().max(MAX_INI_SEMANTIC_VALUE_CHARS),
          expectedKeyValues: iniSemanticKeyValuesSchema,
        })
        .strict(),
      z
        .object({
          kind: z.literal("check"),
          fileKey: iniFileKeySchema,
          section: z.string().min(1).max(MAX_STRING_PARAM_LENGTH),
          key: z.string().min(1).max(MAX_STRING_PARAM_LENGTH),
          occurrence: z.number().int().min(0).max(10_000),
          expectedPreviousValue: z.string().max(MAX_INI_SEMANTIC_VALUE_CHARS).nullable(),
          expectedKeyValues: iniSemanticKeyValuesSchema,
        })
        .strict(),
    ]),
  )
  .max(MAX_INI_SEMANTIC_OPS)
  .superRefine((ops, ctx) => {
    let chars = 0;
    for (const op of ops) {
      chars += op.section.length + op.key.length + (op.expectedPreviousValue?.length ?? 0);
      if (op.kind === "set") {
        chars += op.nextValue.length;
      }
      for (const value of op.expectedKeyValues ?? []) chars += value.length;
      if (chars > MAX_INI_SEMANTIC_OPS_TOTAL_CHARS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `INI semantic ops exceed ${MAX_INI_SEMANTIC_OPS_TOTAL_CHARS} total characters`,
        });
        return;
      }
    }
  });

const NAMED_ENGRAM_CLASS_RE = /^[^\s"\\\r\n,()=;#]+$/;
const NAMED_ENGRAM_INTEGER_RE = /^(?:0|[1-9]\d{0,6})$/;

/** Named engram line edits sent with `ini:save-semantic` (PINI-012 / #684). */
export const namedEngramEditsSchema = z
  .array(
    z.discriminatedUnion("kind", [
      z
        .object({
          kind: z.literal("replace"),
          section: z.string().min(1).max(MAX_STRING_PARAM_LENGTH),
          occurrence: z.number().int().min(0).max(10_000),
          expectedRaw: z.string().min(2).max(MAX_INI_SEMANTIC_VALUE_CHARS),
          expectedKeyRaws: z.array(z.string().max(MAX_INI_SEMANTIC_VALUE_CHARS)).max(10_000).optional(),
          className: z.string().min(1).max(300).regex(NAMED_ENGRAM_CLASS_RE),
          hidden: z.boolean().nullable(),
          points: z.string().regex(NAMED_ENGRAM_INTEGER_RE).nullable(),
          level: z.string().regex(NAMED_ENGRAM_INTEGER_RE).nullable(),
          removePrereq: z.boolean().nullable(),
        })
        .strict(),
      z
        .object({
          kind: z.literal("delete"),
          section: z.string().min(1).max(MAX_STRING_PARAM_LENGTH),
          occurrence: z.number().int().min(0).max(10_000),
          expectedRaw: z.string().min(2).max(MAX_INI_SEMANTIC_VALUE_CHARS),
          expectedKeyRaws: z.array(z.string().max(MAX_INI_SEMANTIC_VALUE_CHARS)).max(10_000).optional(),
          className: z.string().min(1).max(300).regex(NAMED_ENGRAM_CLASS_RE),
        })
        .strict(),
      z
        .object({
          kind: z.literal("append"),
          className: z.string().min(1).max(300).regex(NAMED_ENGRAM_CLASS_RE),
          hidden: z.boolean().nullable(),
          points: z.string().regex(NAMED_ENGRAM_INTEGER_RE).nullable(),
          level: z.string().regex(NAMED_ENGRAM_INTEGER_RE).nullable(),
          removePrereq: z.boolean().nullable(),
        })
        .strict(),
    ]),
  )
  .max(500)
  .superRefine((edits, ctx) => {
    let chars = 0;
    for (const edit of edits) {
      chars += edit.className.length;
      if (edit.kind !== "append") {
        chars += edit.section.length + edit.expectedRaw.length;
        for (const raw of edit.expectedKeyRaws ?? []) chars += raw.length;
      }
      if (chars > MAX_INI_SEMANTIC_OPS_TOTAL_CHARS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Named engram edits exceed ${MAX_INI_SEMANTIC_OPS_TOTAL_CHARS} total characters`,
        });
        return;
      }
    }
  });

const SUPPLY_CRATE_NUMBER_RE = /^(?:|(?:\d+\.\d+|\d+|\.\d+))$/;
const supplyCrateNumberSchema = z.string().regex(SUPPLY_CRATE_NUMBER_RE);
const supplyCrateEntrySchema = z
  .object({
    weight: supplyCrateNumberSchema,
    classes: z.array(z.string().min(1).max(300).regex(NAMED_ENGRAM_CLASS_RE)),
    classWeights: z.array(supplyCrateNumberSchema),
    minQuantity: supplyCrateNumberSchema,
    maxQuantity: supplyCrateNumberSchema,
    minQuality: supplyCrateNumberSchema,
    maxQuality: supplyCrateNumberSchema,
    forceBlueprint: z.boolean().nullable(),
    blueprintChance: supplyCrateNumberSchema,
  })
  .strict()
  .superRefine((entry, ctx) => {
    if (entry.classes.length === entry.classWeights.length) return;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Each item class needs one class weight.",
      path: ["classWeights"],
    });
  });
const supplyCrateSetSchema = z
  .object({
    name: z.string().max(200),
    minItems: supplyCrateNumberSchema,
    maxItems: supplyCrateNumberSchema,
    numItemsPower: supplyCrateNumberSchema.nullable(),
    weight: supplyCrateNumberSchema,
    itemsWithoutReplacement: z.boolean().nullable(),
    entries: z.array(supplyCrateEntrySchema),
  })
  .strict();
const supplyCrateBodySchema = z
  .object({
    className: z.string().min(1).max(300).regex(NAMED_ENGRAM_CLASS_RE),
    minSets: supplyCrateNumberSchema,
    maxSets: supplyCrateNumberSchema,
    numItemSetsPower: supplyCrateNumberSchema.nullable(),
    setsWithoutReplacement: z.boolean().nullable(),
    append: z.boolean().nullable(),
    sets: z.array(supplyCrateSetSchema),
  })
  .strict();

/**
 * Supply-crate line edits sent with `ini:save-semantic` (PINI-013 / #686).
 * Set, item, and class counts follow the file. ARK does not cap them here.
 */
export const supplyCrateEditsSchema = z
  .array(
    z.discriminatedUnion("kind", [
      z
        .object({
          kind: z.literal("replace"),
          section: z.string().min(1).max(MAX_STRING_PARAM_LENGTH),
          occurrence: z.number().int().min(0).max(10_000),
          expectedRaw: z.string().min(2).max(MAX_INI_SEMANTIC_VALUE_CHARS),
          expectedKeyRaws: z.array(z.string().max(MAX_INI_SEMANTIC_VALUE_CHARS)).max(10_000).optional(),
          body: supplyCrateBodySchema,
        })
        .strict(),
      z
        .object({
          kind: z.literal("delete"),
          section: z.string().min(1).max(MAX_STRING_PARAM_LENGTH),
          occurrence: z.number().int().min(0).max(10_000),
          expectedRaw: z.string().min(2).max(MAX_INI_SEMANTIC_VALUE_CHARS),
          expectedKeyRaws: z.array(z.string().max(MAX_INI_SEMANTIC_VALUE_CHARS)).max(10_000).optional(),
          className: z.string().min(1).max(300).regex(NAMED_ENGRAM_CLASS_RE),
        })
        .strict(),
      z
        .object({
          kind: z.literal("append"),
          body: supplyCrateBodySchema,
        })
        .strict(),
    ]),
  )
  .max(200)
  .superRefine((edits, ctx) => {
    let chars = 0;
    for (const edit of edits) {
      chars += JSON.stringify(edit).length;
      if (chars > MAX_INI_SEMANTIC_OPS_TOTAL_CHARS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Supply crate edits exceed ${MAX_INI_SEMANTIC_OPS_TOTAL_CHARS} total characters`,
        });
        return;
      }
    }
  });

export const clusterIniFileSelectionSchema = z
  .object({
    gameUserSettings: z.boolean(),
    game: z.boolean(),
  })
  .strict()
  .refine((files) => files.gameUserSettings || files.game, {
    message: "Select at least one INI file (Game.ini or GameUserSettings.ini)",
  });

export const logRetentionSettingsSchema = z
  .object({
    eventsRetainDays: z.number().int().min(MIN_LOG_RETENTION_DAYS).max(MAX_LOG_RETENTION_DAYS),
    eventsFailureRetainDays: z.number().int().min(MIN_LOG_RETENTION_DAYS).max(MAX_LOG_RETENTION_DAYS),
    updateLogsRetainCount: z.number().int().min(1).max(200),
    updateLogsFailureRetainDays: z.number().int().min(MIN_LOG_RETENTION_DAYS).max(MAX_LOG_RETENTION_DAYS),
    autoCleanupEnabled: z.boolean(),
  })
  .strict()
  .refine((settings) => settings.eventsFailureRetainDays >= settings.eventsRetainDays, {
    message: "Failure event retention must be >= routine event retention",
    path: ["eventsFailureRetainDays"],
  });

export const logCleanupOptionsSchema = z
  .object({
    serverIds: z.array(serverIdSchema).max(500).nullable().optional(),
    categories: z
      .array(z.enum(["events", "updateLogs"]))
      .max(8)
      .nullable()
      .optional(),
    confirmedTargets: z
      .array(
        z
          .object({
            category: z.enum(["events", "updateLogs"]),
            serverId: z.string().max(MAX_SERVER_ID_LENGTH),
            targetKey: nonEmptyStringSchema("Target key", MAX_BACKUP_ID_LENGTH),
          })
          .strict(),
      )
      .max(5_000)
      .nullable()
      .optional(),
  })
  .strict();

export const modsSearchOptionsSchema = z
  .object({
    index: z.number().int().nonnegative().max(10_000).optional(),
    pageSize: z.number().int().positive().max(50).optional(),
    classId: z.number().int().positive().optional(),
    categoryId: z.number().int().positive().optional(),
    sortField: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(6)]).optional(),
    sortOrder: z.enum(["asc", "desc"]).optional(),
  })
  .strict()
  .refine((options) => (options.index ?? 0) + (options.pageSize ?? 50) <= 10_000, {
    message: "index + pageSize must be <= 10000",
  });

export function formatZodError(error: z.ZodError): string {
  const first = error.errors[0];
  if (first === undefined) {
    return "Invalid IPC arguments";
  }
  const path = first.path.length > 0 ? first.path.join(".") : "args";
  return `Invalid IPC arguments (${path}): ${first.message}`;
}
