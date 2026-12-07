import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join, normalize, parse, resolve, basename } from "node:path";
import { removeIniTextValue, setIniTextValue } from "@shared/ini/ini-text";
import { isBlankOrNaUrl, readIniServerSetting } from "./ban-list";
import { serverBinaryPath } from "./launch-args";
import { gameUserSettingsIniPath } from "./sync-profile-ini";

/** Wiki default for UpdateAllowedCheatersInterval (seconds). */
export const DEFAULT_UPDATE_ALLOWED_CHEATERS_INTERVAL = 600;

/** Dedicated clamps any value below this to 3.0. */
const MIN_UPDATE_ALLOWED_CHEATERS_INTERVAL = 3;

const ADMIN_LIST_FETCH_TIMEOUT_MS = 15_000;

/** Cap when scrubbing duplicate AdminListURL keys from GUS. */
const MAX_ADMINLISTURL_OCCURRENCES = 32;

export type AdminListMode = "local" | "loopback" | "remote" | "misconfigured";

interface AdminListEntry {
  id: string;
  /** YARK-only display name from sidecar / learned Online hints (ASA does not store names). */
  name: string | null;
}

export interface AdminListState {
  mode: AdminListMode;
  /** Unwrapped URL (empty when local / blank). */
  adminListUrl: string;
  updateAllowedCheatersInterval: number;
  entries: AdminListEntry[];
  /** Read/fetch error for the id list (config may still be valid). */
  listError: string | null;
  /** Absolute path to AllowedCheaterAccountIDs.txt. */
  filePath: string;
  /** Whether the wiki local file exists on disk. */
  fileExists: boolean;
  /** Byte length of the wiki local file (0 if missing). */
  fileByteLength: number;
}

export interface AdminListConfigInput {
  adminListUrl: string;
  updateAllowedCheatersInterval: number;
}

export interface AdminListValidateResult {
  count: number;
  ids: string[];
}

/** Local membership edit on a hosted AdminList resource (#565). */
export type AdminListEditAction = "add" | "remove";

/**
 * Minimal surface a hosted AdminList resource must provide so the admin-linked
 * handle in this file can read and republish its content without knowing Hosted
 * Resources internals. `HostedResourcesService` satisfies it directly.
 */
export interface AdminListResourceHost {
  /** Resource id serving the loopback AdminListURL, or null when no resource does. */
  resolveResourceIdByUrl(adminListUrl: string): string | null;
  /** Published body currently served, for parsing the current admin ids. */
  getPublishedContent(resourceId: string): string;
  /** Publish a new revision with the given body. */
  publishContent(resourceId: string, content: string): void;
}

/**
 * Pure add/remove on parsed ids, deduped case-insensitively. Idempotent:
 * adding an existing id / removing an absent one is a `changed: false` no-op.
 */
export function applyAdminListEdit(
  ids: string[],
  id: string,
  action: AdminListEditAction,
): { ids: string[]; changed: boolean } {
  const key = id.trim().toLowerCase();
  if (action === "add") {
    if (ids.some((entry) => entry.toLowerCase() === key)) return { ids, changed: false };
    return { ids: [...ids, id.trim()], changed: true };
  }
  const kept = ids.filter((entry) => entry.toLowerCase() !== key);
  return { ids: kept, changed: kept.length !== ids.length };
}

/** Wiki path: ShooterGame/Saved/AllowedCheaterAccountIDs.txt */
export function adminListPath(installDir: string): string {
  return join(installDir, "ShooterGame", "Saved", "AllowedCheaterAccountIDs.txt");
}

/**
 * YARK-only name sidecar (ASA never reads this).
 * Same folder as the wiki file: AllowedCheaterAccountIDs.names.json
 */
export function adminListNamesPath(installDir: string): string {
  return join(installDir, "ShooterGame", "Saved", "AllowedCheaterAccountIDs.names.json");
}

/** Legacy YARK spike path — never treat as source of truth. */
export function legacyAdminListPath(installDir: string): string {
  return join(dirname(serverBinaryPath(installDir)), "AdminList.txt");
}

/** Strip surrounding double quotes from an INI URL value. */
export function unwrapIniUrl(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  let trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * True for YARK loopback admin-list HTTP (treated as Local mode in the UI).
 * ASA fetches these the same way as a remote gist.
 */
function isLoopbackAdminListUrl(value: string | null | undefined): boolean {
  const url = unwrapIniUrl(value);
  if (!/^https?:\/\//i.test(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "[::1]";
  } catch {
    return false;
  }
}

/**
 * Classifies AdminListURL for ASA / YARK:
 * - blank / N/A → local (legacy; YARK rewrites to file:// on save)
 * - file:// → local
 * - http(s) on loopback → loopback (served by the YARK local host, kept verbatim)
 * - other http(s) → remote
 * - anything else → misconfigured
 */
export function classifyAdminListUrl(value: string | null | undefined): AdminListMode {
  const url = unwrapIniUrl(value);
  if (isBlankOrNaUrl(url)) return "local";
  if (/^file:\/\//i.test(url)) return "local";
  if (isLoopbackAdminListUrl(url)) return "loopback";
  if (/^https?:\/\//i.test(url)) return "remote";
  return "misconfigured";
}

/** Stable 16-hex hash for an install dir (mirror filename stem). */
function adminListInstallHash(installDir: string): string {
  return createHash("sha256")
    .update(normalize(resolve(installDir)).toLowerCase())
    .digest("hex")
    .slice(0, 16);
}

/**
 * Absolute path ASA should load via AdminListURL file:// (fallback).
 * Wiki Saved path when it has no whitespace; otherwise a mirror under
 * `asaMirrorRoot` (YARK userData `admin-lists/`). Falls back to
 * `<drive>:\yark-admin-lists` only if no mirror root is configured.
 */
export function adminListAsaPointerPath(installDir: string, asaMirrorRoot?: string | null): string {
  const wiki = adminListPath(installDir);
  if (!/\s/.test(wiki)) return wiki;

  const hash = adminListInstallHash(installDir);
  const configured = asaMirrorRoot?.trim() ?? "";
  if (configured.length > 0) {
    return join(resolve(configured), `${hash}.txt`);
  }
  return join(parse(resolve(installDir)).root, "yark-admin-lists", `${hash}.txt`);
}

/** UserData (or configured) mirror path used for loopback HTTP + space-free file://. */
function adminListMirrorFilePath(installDir: string, asaMirrorRoot?: string | null): string | null {
  const configured = asaMirrorRoot?.trim() ?? "";
  if (configured.length === 0) return null;
  return join(resolve(configured), `${adminListInstallHash(installDir)}.txt`);
}

export interface LocalAdminListUrlOptions {
  asaMirrorRoot?: string | null;
  /** Optional loopback base (`http://127.0.0.1:<port>`); preferred over file://. */
  loopbackBaseUrl?: string | null;
}

/**
 * ASA-facing local AdminListURL.
 * Prefer loopback http (same fetch path as a gist). Fallback: `file:///C:/…`
 * with forward slashes (community-confirmed form).
 */
export function formatLocalAdminListFileUrlForIni(
  installDir: string,
  asaMirrorRootOrOptions?: string | null | LocalAdminListUrlOptions,
): string {
  const options: LocalAdminListUrlOptions =
    asaMirrorRootOrOptions != null &&
    typeof asaMirrorRootOrOptions === "object" &&
    !Array.isArray(asaMirrorRootOrOptions)
      ? asaMirrorRootOrOptions
      : { asaMirrorRoot: asaMirrorRootOrOptions as string | null | undefined };

  const mirror = adminListMirrorFilePath(installDir, options.asaMirrorRoot);
  const base = options.loopbackBaseUrl?.trim().replace(/\/$/, "") ?? "";
  if (base.length > 0 && mirror) {
    return `"${base}/${basename(mirror)}"`;
  }

  const absolute = adminListAsaPointerPath(installDir, options.asaMirrorRoot);
  const asUriPath = absolute.replace(/\\/g, "/");
  return `"file:///${asUriPath}"`;
}

/** UTF-8 body, no BOM, LF line endings only (ASA-safe plain text). */
function formatAdminListIdsBody(ids: string[]): string {
  return ids.length === 0 ? "" : `${ids.join("\n")}\n`;
}

/** Write whitelist body as raw UTF-8 bytes (never injects a UTF-8 BOM). */
async function writeAdminListBodyFile(filePath: string, ids: string[]): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  const body = formatAdminListIdsBody(ids);
  await writeFile(filePath, Buffer.from(body, "utf8"));
}

/**
 * Parse wiki body to unique ids and rewrite the file when whitespace / blank
 * lines / comments would leave junk for ASA (or for the space-free mirror).
 */
async function sanitizeAdminListWikiFile(installDir: string): Promise<string[]> {
  await ensureAdminListFile(installDir);
  const wiki = adminListPath(installDir);
  const raw = existsSync(wiki) ? await readFile(wiki, "utf8") : "";
  const ids = parseAdminListIds(raw);
  const body = formatAdminListIdsBody(ids);
  const normalizedRaw = raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  if (normalizedRaw !== body) {
    await writeAdminListBodyFile(wiki, ids);
  }
  return ids;
}

/**
 * Sanitize wiki AllowedCheaterAccountIDs.txt, refresh userData mirror (HTTP),
 * and copy cleaned ids → ASA file:// pointer when that path differs.
 */
export async function syncAdminListAsaPointer(installDir: string, asaMirrorRoot?: string | null): Promise<string> {
  const ids = await sanitizeAdminListWikiFile(installDir);
  const wiki = adminListPath(installDir);
  const pointer = adminListAsaPointerPath(installDir, asaMirrorRoot);
  const mirror = adminListMirrorFilePath(installDir, asaMirrorRoot);
  const targets = new Set<string>();
  if (mirror) targets.add(normalize(mirror));
  if (normalize(pointer).toLowerCase() !== normalize(wiki).toLowerCase()) {
    targets.add(normalize(pointer));
  }
  for (const target of targets) {
    await writeAdminListBodyFile(target, ids);
  }
  return mirror ?? pointer;
}

/**
 * Before dedicated spawn: re-read local whitelist + refresh mirror / AdminListURL
 * so out-of-band edits to AllowedCheaterAccountIDs.txt are not stale.
 * Best-effort — never blocks start.
 */
export async function refreshAdminListBeforeStart(
  installDir: string,
  asaMirrorRoot?: string | null,
  loopbackBaseUrl?: string | null,
): Promise<void> {
  try {
    await ensureLocalAdminListFileUrlPointer(installDir, asaMirrorRoot, loopbackBaseUrl);
  } catch {
    // Start must not fail on whitelist hygiene.
  }
}

/** Clamp interval per wiki (values below 3 → 3). Non-finite → default 600. */
export function clampUpdateAllowedCheatersInterval(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_UPDATE_ALLOWED_CHEATERS_INTERVAL;
  }
  return Math.max(MIN_UPDATE_ALLOWED_CHEATERS_INTERVAL, value);
}

/** Parse one-EOS-id-per-line list (skip blanks and `#` comments). */
export function parseAdminListIds(raw: string): string[] {
  const byKey = new Map<string, string>();
  // Same newline normalization as sanitizeAdminListWikiFile: treat CR-only and
  // CRLF as line breaks. Stripping `\r` alone would glue CR-only ids together.
  const text = raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    // Comma-separated fields are each an id (CSV paste / Discord). Within a
    // field, take the first whitespace token only so trailing junk is ignored.
    for (const field of trimmed.split(",")) {
      const id = field.trim().split(/\s+/)[0]?.trim() ?? "";
      if (id.length === 0 || id.startsWith("#")) continue;
      const key = id.toLowerCase();
      if (!byKey.has(key)) {
        byKey.set(key, id);
      }
    }
  }
  return [...byKey.values()];
}

/** Parse YARK names sidecar JSON (`{ [eosId]: name }`). */
function parseAdminListNamesJson(raw: string): Map<string, string> {
  const byKey = new Map<string, string>();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return byKey;
    }
    for (const [id, name] of Object.entries(parsed as Record<string, unknown>)) {
      const key = id.trim().toLowerCase();
      const label = typeof name === "string" ? name.trim() : "";
      if (key.length === 0 || label.length === 0) continue;
      byKey.set(key, label);
    }
  } catch {
    return byKey;
  }
  return byKey;
}

function formatAdminListNamesJson(names: Map<string, string>): string {
  const obj: Record<string, string> = {};
  const sorted = [...names.entries()].sort(([a], [b]) => a.localeCompare(b));
  for (const [key, name] of sorted) {
    obj[key] = name;
  }
  return `${JSON.stringify(obj, null, 2)}\n`;
}

async function readAdminListNames(installDir: string): Promise<Map<string, string>> {
  const path = adminListNamesPath(installDir);
  if (!existsSync(path)) return new Map();
  try {
    return parseAdminListNamesJson(await readFile(path, "utf8"));
  } catch {
    return new Map();
  }
}

/**
 * Merge learned EOS id → display name into the YARK sidecar.
 * Returns how many entries were newly written or updated.
 */
export async function learnAdminListNames(
  installDir: string,
  hints: Array<{ id: string; name: string }>,
): Promise<{ updated: number; namesPath: string }> {
  const names = await readAdminListNames(installDir);
  let updated = 0;
  for (const hint of hints) {
    const id = hint.id.trim();
    const name = hint.name.trim();
    if (id.length === 0 || name.length === 0) continue;
    const key = id.toLowerCase();
    if (names.get(key) === name) continue;
    names.set(key, name);
    updated += 1;
  }
  const namesPath = adminListNamesPath(installDir);
  if (updated > 0) {
    await mkdir(dirname(namesPath), { recursive: true });
    await writeFile(namesPath, formatAdminListNamesJson(names), "utf8");
  }
  return { updated, namesPath };
}

function entriesWithNames(ids: string[], names: Map<string, string>): AdminListEntry[] {
  return ids.map((id) => ({
    id,
    name: names.get(id.toLowerCase()) ?? null,
  }));
}

/** Format URL for GameUserSettings: quoted http(s); empty means local pointer. */
export function formatAdminListUrlForIni(url: string): string {
  const unwrapped = unwrapIniUrl(url);
  if (isBlankOrNaUrl(unwrapped)) return "";
  if (/^https?:\/\//i.test(unwrapped)) {
    return `"${unwrapped}"`;
  }
  if (/^file:\/\//i.test(unwrapped)) {
    const absolute = windowsPathFromAdminListFileUrl(unwrapped);
    const asUriPath = absolute.replace(/\\/g, "/");
    return `"file:///${asUriPath}"`;
  }
  return unwrapped;
}

function parseUpdateAllowedCheatersInterval(raw: string | null | undefined): number {
  if (raw === null || raw === undefined) {
    return DEFAULT_UPDATE_ALLOWED_CHEATERS_INTERVAL;
  }
  const n = Number.parseFloat(raw.trim());
  return clampUpdateAllowedCheatersInterval(n);
}

/** Ensures the wiki file exists (empty OK) and clears legacy Win64 AdminList.txt. */
export async function ensureAdminListFile(installDir: string): Promise<string> {
  const path = adminListPath(installDir);
  await mkdir(dirname(path), { recursive: true });
  if (!existsSync(path)) {
    await writeFile(path, "", "utf8");
  }
  await clearLegacyAdminListFile(installDir);
  return path;
}

async function clearLegacyAdminListFile(installDir: string): Promise<void> {
  const legacy = legacyAdminListPath(installDir);
  if (!existsSync(legacy)) return;
  try {
    await unlink(legacy);
  } catch {
    // Best-effort; wiki file remains authoritative.
  }
}

async function readAdminListIdsFromFile(installDir: string): Promise<string[]> {
  const path = adminListPath(installDir);
  if (!existsSync(path)) return [];
  return parseAdminListIds(await readFile(path, "utf8"));
}

function localFileStats(installDir: string): {
  filePath: string;
  fileExists: boolean;
  fileByteLength: number;
} {
  const filePath = adminListPath(installDir);
  if (!existsSync(filePath)) {
    return { filePath, fileExists: false, fileByteLength: 0 };
  }
  try {
    return {
      filePath,
      fileExists: true,
      fileByteLength: statSync(filePath).size,
    };
  } catch {
    return { filePath, fileExists: true, fileByteLength: 0 };
  }
}

/** Write one-id-per-line wiki file (creates parent dirs). */
async function writeAdminListIdsFile(
  installDir: string,
  ids: string[],
  asaMirrorRoot?: string | null,
): Promise<string> {
  const path = adminListPath(installDir);
  const unique = parseAdminListIds(ids.join("\n"));
  await writeAdminListBodyFile(path, unique);
  await clearLegacyAdminListFile(installDir);
  await syncAdminListAsaPointer(installDir, asaMirrorRoot);
  return path;
}

/** Remove every AdminListURL assignment under [ServerSettings]. */
function clearAllAdminListUrlKeys(text: string): string {
  let next = text;
  for (let i = 0; i < MAX_ADMINLISTURL_OCCURRENCES; i += 1) {
    if (readIniServerSetting(next, "AdminListURL") === null) break;
    next = removeIniTextValue(next, "ServerSettings", "AdminListURL", 0);
  }
  return next;
}

/**
 * Fetch remote admin list text; throws on non-OK HTTP or network failure.
 * Operator-supplied URL from a trusted local renderer — see docs/rcon.md.
 */
async function fetchAdminListUrlText(url: string): Promise<string> {
  const unwrapped = unwrapIniUrl(url);
  if (!/^https?:\/\//i.test(unwrapped)) {
    throw new Error("Admin list URL must be http or https");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ADMIN_LIST_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(unwrapped, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: { Accept: "text/plain,*/*" },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} fetching admin list`);
    }
    return await response.text();
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Timed out fetching admin list URL");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function validateAdminListUrl(url: string): Promise<AdminListValidateResult> {
  const text = await fetchAdminListUrlText(url);
  const ids = parseAdminListIds(text);
  return { count: ids.length, ids };
}

async function readGusIntervalAndUrl(installDir: string): Promise<{
  adminListUrl: string;
  updateAllowedCheatersInterval: number;
  mode: AdminListMode;
}> {
  const gusPath = gameUserSettingsIniPath(installDir);
  let rawUrl: string | null = null;
  let rawInterval: string | null = null;
  if (existsSync(gusPath)) {
    const text = await readFile(gusPath, "utf8");
    rawUrl = readIniServerSetting(text, "AdminListURL");
    rawInterval = readIniServerSetting(text, "UpdateAllowedCheatersInterval");
  }
  const mode = classifyAdminListUrl(rawUrl);
  const unwrapped = unwrapIniUrl(rawUrl);
  return {
    // UI shows http(s) for remote/loopback; `local` (blank / file://) has no URL to show.
    adminListUrl: (mode === "remote" || mode === "loopback") && !isBlankOrNaUrl(unwrapped) ? unwrapped : "",
    updateAllowedCheatersInterval: parseUpdateAllowedCheatersInterval(rawInterval),
    mode,
  };
}

/** Strip file:// and INI-doubled backslashes to a Windows path. */
export function windowsPathFromAdminListFileUrl(fileUrl: string): string {
  let body = unwrapIniUrl(fileUrl).replace(/^file:\/\//i, "");
  // file:///C:\… → leading slash after stripping file://
  if (/^\/[A-Za-z]:/.test(body)) {
    body = body.slice(1);
  }
  // INI stores doubled backslashes (C:\\foo); one global pass collapses pairs.
  body = body.replace(/\\\\/g, "\\");
  return normalize(body);
}

/**
 * Legacy blank/N/A, file://, or stale loopback port → rewrite Local AdminListURL.
 * Syncs wiki → mirror, then points at loopback http when available.
 */
async function ensureLocalAdminListFileUrlPointer(
  installDir: string,
  asaMirrorRoot?: string | null,
  loopbackBaseUrl?: string | null,
): Promise<void> {
  const gusPath = gameUserSettingsIniPath(installDir);
  if (!existsSync(gusPath)) return;
  let text = await readFile(gusPath, "utf8");
  const rawUrl = readIniServerSetting(text, "AdminListURL");
  if (classifyAdminListUrl(rawUrl) !== "local") return;

  await syncAdminListAsaPointer(installDir, asaMirrorRoot);
  const expected = formatLocalAdminListFileUrlForIni(installDir, {
    asaMirrorRoot,
    loopbackBaseUrl,
  });
  const currentNorm = unwrapIniUrl(rawUrl).replace(/\\/g, "/").toLowerCase();
  const expectedNorm = unwrapIniUrl(expected).replace(/\\/g, "/").toLowerCase();
  if (currentNorm === expectedNorm) {
    return;
  }

  text = clearAllAdminListUrlKeys(text);
  text = setIniTextValue(text, "ServerSettings", "AdminListURL", expected);
  await writeFile(gusPath, text.endsWith("\n") ? text : `${text}\n`, "utf8");
}

/** When the wiki list is empty, seed ids from the YARK names sidecar keys. */
async function seedLocalIdsFromNamesSidecar(installDir: string, asaMirrorRoot?: string | null): Promise<boolean> {
  const existing = await readAdminListIdsFromFile(installDir);
  if (existing.length > 0) return false;
  const names = await readAdminListNames(installDir);
  if (names.size === 0) return false;
  await writeAdminListIdsFile(installDir, [...names.keys()], asaMirrorRoot);
  return true;
}

/** Snapshot of admin whitelist config + current id list for the UI. */
export async function getAdminListState(
  installDir: string,
  _asaMirrorRoot?: string | null,
  _loopbackBaseUrl?: string | null,
): Promise<AdminListState> {
  // Do not rewrite GUS or the wiki file on read — product UI is remote-URL-only.
  // Seeding from the names sidecar belongs only on explicit local-mode writes.

  const { adminListUrl, updateAllowedCheatersInterval, mode } = await readGusIntervalAndUrl(installDir);
  const names = await readAdminListNames(installDir);

  let ids: string[] = [];
  let listError: string | null = null;

  if (mode === "remote" || mode === "loopback") {
    // Loopback resolves to the YARK local host, which serves the same text body
    // a browseable URL would, so it is fetched exactly like a remote list.
    try {
      const text = await fetchAdminListUrlText(adminListUrl);
      ids = parseAdminListIds(text);
    } catch (error) {
      listError = error instanceof Error ? error.message : "Could not fetch admin list";
    }
  } else if (mode === "local") {
    try {
      ids = await readAdminListIdsFromFile(installDir);
      // Empty local file is fine when AdminListURL is blank (no remote list).
      if (ids.length === 0 && adminListUrl.length > 0 && /^file:\/\//i.test(adminListUrl)) {
        listError = "Whitelist file is empty – add at least one EOS id, then restart.";
      }
    } catch (error) {
      listError = error instanceof Error ? error.message : "Could not read admin list";
    }
  } else {
    listError = "AdminListURL must be blank/file:// for local mode or an http(s) URL for remote.";
  }

  return {
    mode,
    adminListUrl,
    updateAllowedCheatersInterval,
    entries: entriesWithNames(ids, names),
    listError,
    ...localFileStats(installDir),
  };
}

/**
 * Local add/remove of an id on the hosted AdminList resource behind the active
 * loopback AdminListURL (#565). Republishes the parsed id list as a new revision
 * and returns the fresh whitelist state. Stubbornly refuses anything that is not
 * a loopback URL served by a current YARK resource: third-party remote lists are
 * read-only here. GUS is never rewritten – a URL change still needs a restart,
 * but content edits re-fetch within `UpdateAllowedCheatersInterval`.
 */
export async function editAdminListMember(
  installDir: string,
  host: AdminListResourceHost,
  input: { id: string; action: AdminListEditAction; name?: string },
): Promise<AdminListState> {
  const id = input.id.trim();
  if (id.length === 0) {
    throw new Error("Enter an EOS admin id first.");
  }
  const { adminListUrl, mode } = await readGusIntervalAndUrl(installDir);
  if (mode !== "loopback" || adminListUrl.length === 0) {
    throw new Error("Admins can only be added or removed here when AdminListURL is a YARK Hosted Resource.");
  }
  const resourceId = host.resolveResourceIdByUrl(adminListUrl);
  if (resourceId === null) {
    throw new Error("AdminListURL does not point at a current YARK Hosted Resource, so it cannot be edited here.");
  }

  const ids = parseAdminListIds(host.getPublishedContent(resourceId));
  const { ids: nextIds, changed } = applyAdminListEdit(ids, id, input.action);
  if (changed) {
    host.publishContent(resourceId, formatAdminListIdsBody(nextIds));
  }

  const learnedName = input.name?.trim();
  if (input.action === "add" && learnedName !== undefined && learnedName.length > 0) {
    await learnAdminListNames(installDir, [{ id, name: learnedName }]);
  }

  return getAdminListState(installDir);
}

/**
 * Writes AdminListURL + UpdateAllowedCheatersInterval to GUS.
 * Remote → quoted http(s). Blank → clears AdminListURL (optional; no local
 * file:// product path). Explicit file:// / loopback still supported for
 * Hosted Resources experiments.
 */
export async function setAdminListConfig(
  installDir: string,
  input: AdminListConfigInput,
  asaMirrorRoot?: string | null,
  loopbackBaseUrl?: string | null,
  /**
   * Route the GUS rewrite through IniService (lock + pending draft while the
   * server runs — audit N-M6). Without it the file is written directly, which
   * is only safe for a stopped server.
   */
  writeGameUserSettings?: (transform: (text: string) => string) => Promise<unknown>,
): Promise<AdminListState> {
  const mode = classifyAdminListUrl(input.adminListUrl);
  if (mode === "misconfigured") {
    throw new Error("AdminListURL must be empty (local file) or an http(s) URL.");
  }

  const previous = await readGusIntervalAndUrl(installDir);
  const interval = clampUpdateAllowedCheatersInterval(input.updateAllowedCheatersInterval);

  let urlValue: string | null = null;
  if (mode === "local") {
    const unwrapped = unwrapIniUrl(input.adminListUrl);
    if (isBlankOrNaUrl(unwrapped)) {
      // Cleared — leave AdminListURL absent (optional; server runs without it).
    } else if (/^file:\/\//i.test(unwrapped)) {
      // Legacy file:// pointer — normalize to the canonical space-free form.
      await syncAdminListAsaPointer(installDir, asaMirrorRoot);
      urlValue = formatLocalAdminListFileUrlForIni(installDir, { asaMirrorRoot, loopbackBaseUrl });
    }
  } else {
    // remote + loopback: keep the operator's http(s) URL verbatim.
    urlValue = formatAdminListUrlForIni(input.adminListUrl);
  }

  const transform = (source: string): string => {
    let text = source.trim().length === 0 ? "[ServerSettings]\n" : source;
    // Drop every AdminListURL row so a leftover duplicate cannot keep remote mode.
    text = clearAllAdminListUrlKeys(text);
    if (urlValue !== null) {
      text = setIniTextValue(text, "ServerSettings", "AdminListURL", urlValue);
    }
    text = setIniTextValue(text, "ServerSettings", "UpdateAllowedCheatersInterval", String(interval));
    return text.endsWith("\n") ? text : `${text}\n`;
  };

  if (writeGameUserSettings !== undefined) {
    await writeGameUserSettings(transform);
  } else {
    const gusPath = gameUserSettingsIniPath(installDir);
    await mkdir(dirname(gusPath), { recursive: true });
    const text = existsSync(gusPath) ? await readFile(gusPath, "utf8") : "";
    await writeFile(gusPath, transform(text), "utf8");
  }

  if (
    mode === "local" &&
    !isBlankOrNaUrl(unwrapIniUrl(input.adminListUrl)) &&
    /^file:\/\//i.test(unwrapIniUrl(input.adminListUrl))
  ) {
    let existing = await readAdminListIdsFromFile(installDir);
    if (existing.length === 0 && previous.mode === "remote" && previous.adminListUrl.length > 0) {
      try {
        const remoteText = await fetchAdminListUrlText(previous.adminListUrl);
        const remoteIds = parseAdminListIds(remoteText);
        if (remoteIds.length > 0) {
          await writeAdminListIdsFile(installDir, remoteIds, asaMirrorRoot);
          existing = remoteIds;
        }
      } catch {
        // Seeding is best-effort; operator can still edit the local file.
      }
    }
    if (existing.length === 0) {
      await seedLocalIdsFromNamesSidecar(installDir, asaMirrorRoot);
    }
    await syncAdminListAsaPointer(installDir, asaMirrorRoot);
  }

  return getAdminListState(installDir, asaMirrorRoot, loopbackBaseUrl);
}
