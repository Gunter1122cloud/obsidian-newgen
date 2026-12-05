import {
  curseForgeAsaSlugFromUrl,
  getCurseForgeAsaModUrlError,
  isCurseForgeAsaModSlug,
} from "@shared/mods/curseforge-url";
import { BUILD_CURSEFORGE_PROXY_URL } from "@shared/mods/curseforge-proxy-build-url";
import { YARK_CLIENT_ID } from "@shared/mods/curseforge-proxy-headers";
import { MetadataServiceNotConfiguredError, normalizeCurseforgeProxyUrl } from "@shared/mods/curseforge-proxy-url";
import { normalizeModScreenshotUrls } from "@shared/mods/mod-screenshot-urls";
import { APP_VERSION } from "@shared/app-version";
import type {
  ModCategory,
  ModMetadata,
  ModSearchOptions,
  ModSearchPage,
  ModsSearchSortField,
  ServerProfileInput,
} from "@shared/types";
import { MOCK_MOD_CATALOG, MOCK_MOD_CATEGORIES, buildPlaceholderMetadata } from "./mock-mod-catalog";
import { fetchDirectCurseForge } from "./curseforge-direct";

export interface ModsServiceOptions {
  /**
   * Explicit base URL for tests / DI.
   * Precedence: env → explicit → build → none.
   */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /**
   * Offline / unit tests: serve `MOCK_MOD_CATALOG` instead of the Worker.
   * Production main process leaves this false.
   */
  useMockCatalog?: boolean;
  /** Override build-injected official URL (tests). */
  buildDefaultUrl?: string;
  /** Local credential provider, main process only; never passed to the renderer. */
  directApiKey?: () => Promise<string | null>;
}

interface WorkerErrorBody {
  ok: false;
  error: { code: string; message: string };
}

interface WorkerSuccessBody<T> {
  ok: true;
  data: T;
}

type WorkerEnvelope<T> = WorkerSuccessBody<T> | WorkerErrorBody;

/**
 * Resolves ASA mod metadata via an authorized proxy or a local direct API credential.
 */
export class ModsService {
  private readonly explicitBaseUrl: string | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly useMockCatalog: boolean;
  private readonly buildDefaultUrl: string;
  private readonly directApiKey: (() => Promise<string | null>) | undefined;

  constructor(options: ModsServiceOptions = {}) {
    this.explicitBaseUrl = options.baseUrl?.trim() || undefined;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.useMockCatalog = options.useMockCatalog === true;
    this.directApiKey = options.directApiKey;
    this.buildDefaultUrl =
      options.buildDefaultUrl !== undefined ? options.buildDefaultUrl.trim() : BUILD_CURSEFORGE_PROXY_URL;
  }

  /**
   * Effective base URL, or null when no endpoint is configured (#151).
   * Never falls back to a committed project-owned Worker URL.
   * Non-empty but malformed env/build values throw (no silent fallback).
   */
  getBaseUrl(): string | null {
    const envRaw = process.env.YARK_CURSEFORGE_PROXY_URL?.trim() ?? "";
    if (envRaw.length > 0) {
      return normalizeCurseforgeProxyUrl(envRaw);
    }
    if (this.explicitBaseUrl) {
      const explicit = this.explicitBaseUrl.trim();
      if (explicit.length > 0) {
        return normalizeCurseforgeProxyUrl(explicit);
      }
    }
    const buildRaw = this.buildDefaultUrl.trim();
    if (buildRaw.length === 0) return null;
    return normalizeCurseforgeProxyUrl(buildRaw);
  }

  async getMod(modId: string, _options?: { forceRefresh?: boolean }): Promise<ModMetadata> {
    const id = normalizeModId(modId);
    if (this.useMockCatalog) {
      return MOCK_MOD_CATALOG[id] ?? buildPlaceholderMetadata(id);
    }
    return this.fetchJson<ModMetadata>(`/v1/mods/${id}`);
  }

  /**
   * Batch-resolve metadata. Returns only successfully resolved items (request
   * order). Skipped / missing IDs are omitted — callers that require every ID
   * must check the result length themselves.
   */
  async getMods(modIds: string[], options?: { forceRefresh?: boolean }): Promise<ModMetadata[]> {
    const unique = [...new Set(modIds.map(normalizeModId))];
    if (unique.length === 0) return [];
    if (this.useMockCatalog) {
      const result: ModMetadata[] = [];
      for (const id of unique) {
        result.push(await this.getMod(id, options));
      }
      return result;
    }

    const data = await this.fetchJson<{
      items: ModMetadata[];
      skipped: Array<{ id: string; reason: string }>;
    }>("/v1/mods", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ modIds: unique }),
    });

    const byId = new Map(
      data.items.map((item) => {
        const normalized = normalizeMetadata(item);
        return [normalized.id, normalized] as const;
      }),
    );
    return unique.flatMap((id) => {
      const item = byId.get(id);
      return item === undefined ? [] : [item];
    });
  }

  async search(query: string, options?: ModSearchOptions): Promise<ModSearchPage> {
    const searchFilter = query.trim();
    if (this.useMockCatalog) {
      return searchMockCatalog(searchFilter, options);
    }

    const params = new URLSearchParams();
    if (searchFilter.length > 0) params.set("searchFilter", searchFilter);
    if (options?.index !== undefined) params.set("index", String(options.index));
    if (options?.pageSize !== undefined) {
      params.set("pageSize", String(options.pageSize));
    }
    if (options?.classId !== undefined) {
      params.set("classId", String(options.classId));
    }
    if (options?.categoryId !== undefined) {
      params.set("categoryId", String(options.categoryId));
    }
    if (options?.sortField !== undefined) {
      params.set("sortField", String(options.sortField));
    }
    if (options?.sortOrder !== undefined) {
      params.set("sortOrder", options.sortOrder);
    }
    const qs = params.toString();
    const data = await this.fetchJson<ModSearchPage>(`/v1/mods/search${qs.length > 0 ? `?${qs}` : ""}`);
    return {
      items: data.items.map(normalizeMetadata),
      pagination: data.pagination,
    };
  }

  /**
   * ASA CurseForge classes/categories via Worker `GET /v1/categories` (#297).
   * IDs are CurseForge-owned — UI must not invent them.
   */
  async listCategories(): Promise<ModCategory[]> {
    if (this.useMockCatalog) {
      return [...MOCK_MOD_CATEGORIES];
    }
    const data = await this.fetchJson<{ categories: ModCategory[] }>("/v1/categories");
    return data.categories.map(normalizeCategory);
  }

  /**
   * Resolve metadata by Project ID, ASA CurseForge URL, or slug.
   */
  async getByReference(ref: string): Promise<ModMetadata> {
    const token = ref.trim();
    if (token.length === 0) {
      throw new Error("Enter a CurseForge Project ID or ASA mod URL.");
    }
    if (/^\d+$/.test(token)) {
      return this.getMod(token);
    }

    let slug: string;
    if (/^https?:\/\//i.test(token) || /curseforge\.com/i.test(token)) {
      const urlError = getCurseForgeAsaModUrlError(token);
      if (urlError !== null) throw new Error(urlError);
      slug = curseForgeAsaSlugFromUrl(token);
    } else if (isCurseForgeAsaModSlug(token)) {
      slug = token.toLowerCase();
    } else {
      throw new Error("Not a numeric CurseForge Project ID or ASA mod URL.");
    }

    if (this.useMockCatalog) {
      const match = Object.values(MOCK_MOD_CATALOG).find((item) => item.slug === slug);
      if (match === undefined) {
        throw new Error(`No mock catalog entry for slug "${slug}"`);
      }
      return match;
    }

    const params = new URLSearchParams({ slug });
    const data = await this.fetchJson<ModSearchPage>(`/v1/mods/search?${params}`);
    const match = data.items.find((item) => item.slug.toLowerCase() === slug);
    if (match === undefined) {
      throw new Error(`No ASA CurseForge mod found for slug "${slug}"`);
    }
    return normalizeMetadata(match);
  }

  /**
   * Ensures newly configured mod IDs have Worker-verified ASA metadata in cache.
   * Existing profile IDs are preserved without re-fetch (legacy / offline edits).
   * Client-supplied cache for new IDs is not trusted — always re-fetch from Worker.
   *
   * Pass operator-confirmed IDs in `allowUnverifiedModIds` (#698) so a dedicated
   * Add Project ID write can stage them without metadata. Ordinary patches omit
   * that list and still reject unresolved new IDs.
   */
  async enrichNewServerMods(
    input: ServerProfileInput,
    existing: {
      mods: string[];
      disabledMods?: string[];
      passiveMods?: string[];
      modMetadataCache?: Record<string, ModMetadata>;
    },
    options: { allowUnverifiedModIds?: readonly string[] } = {},
  ): Promise<ServerProfileInput> {
    const existingIds = new Set(existing.mods.map((id) => normalizeModId(id)));
    const allowUnverified = new Set((options.allowUnverifiedModIds ?? []).map((id) => normalizeModId(id)));
    const cache: Record<string, ModMetadata> = {
      ...(existing.modMetadataCache ?? {}),
    };
    // Never trust client-invented metadata for operator-confirmed unverified adds.
    for (const id of allowUnverified) {
      if (!existingIds.has(id)) {
        delete cache[id];
      }
    }
    const toVerify: string[] = [];

    for (const id of input.mods) {
      if (!/^\d+$/.test(id.trim())) {
        throw new Error(`Invalid CurseForge Project ID: "${id}".`);
      }
      const normalized = normalizeModId(id);
      if (existingIds.has(normalized)) continue;
      if (allowUnverified.has(normalized)) continue;
      toVerify.push(normalized);
    }

    if (toVerify.length > 0) {
      const fetched = await this.getMods(toVerify);
      const byId = new Map(fetched.map((item) => [item.id, item]));
      for (const id of toVerify) {
        const item = byId.get(id);
        if (item === undefined) {
          throw new Error(`Project ID ${id} was not added: metadata could not be resolved via CurseForge`);
        }
        const detailError = getCachedMetadataError(item, id);
        if (detailError !== null) {
          throw new Error(`Project ID ${id} was not added: ${detailError}`);
        }
        cache[id] = item;
      }
    }

    for (const [id, detail] of Object.entries(input.modMetadataCache ?? {})) {
      // Existing IDs only — new IDs use Worker fetch (or stay empty when
      // allowUnverifiedModIds skipped verification).
      if (existingIds.has(id)) {
        cache[id] = detail;
      }
    }

    const configured = new Set(input.mods.map((id) => normalizeModId(id)));
    for (const id of Object.keys(cache)) {
      if (!configured.has(id)) delete cache[id];
    }

    const retainConfigured = (ids: readonly string[]): string[] => [
      ...new Set(ids.map((id) => id.trim()).filter((id) => configured.has(id))),
    ];
    const disabledMods = retainConfigured(input.disabledMods ?? existing.disabledMods ?? []);
    const disabledSet = new Set(disabledMods);
    const passiveMods = retainConfigured(input.passiveMods ?? existing.passiveMods ?? []).filter(
      (id) => !disabledSet.has(id),
    );

    return {
      ...input,
      mods: input.mods.map((id) => normalizeModId(id)),
      disabledMods,
      passiveMods,
      modMetadataCache: cache,
    };
  }

  private async fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
    const key = await this.directApiKey?.();
    // A saved personal key never falls back to the proxy (0.32.0 design);
    // transient 429/5xx get one short in-line retry inside fetchDirectCurseForge.
    if (key) return (await fetchDirectCurseForge(this.fetchImpl, key, path, init)) as T;
    const base = this.getBaseUrl();
    if (base === null) throw new MetadataServiceNotConfiguredError();
    const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        ...init,
        headers: {
          Accept: "application/json",
          "X-Yark-Client": YARK_CLIENT_ID,
          "X-Yark-Version": APP_VERSION,
          ...(init?.headers ?? {}),
        },
      });
    } catch (cause) {
      throw new Error(
        `Could not reach CurseForge proxy at ${base}: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }

    let body: WorkerEnvelope<T>;
    try {
      body = (await response.json()) as WorkerEnvelope<T>;
    } catch {
      throw new Error(`CurseForge proxy returned a non-JSON response (HTTP ${response.status})`);
    }

    if (!body.ok) {
      throw new Error(body.error?.message ?? `CurseForge proxy error (HTTP ${response.status})`);
    }
    if (!response.ok) {
      throw new Error(`CurseForge proxy HTTP ${response.status}`);
    }
    return body.data;
  }
}

export function normalizeModId(raw: string): string {
  const id = raw.trim();
  if (!/^\d+$/.test(id)) {
    throw new Error(`Invalid mod ID: "${raw}". Use the numeric CurseForge Project ID.`);
  }
  if (/^0\d/.test(id)) {
    throw new Error(`Invalid mod ID: "${raw}". CurseForge Project IDs must not have leading zeros.`);
  }
  if (!Number.isSafeInteger(Number(id))) {
    throw new Error(`Invalid mod ID: "${raw}". Project ID is out of range.`);
  }
  return id;
}

function normalizeMetadata(item: ModMetadata): ModMetadata {
  return {
    id: String(item.id),
    name: item.name,
    summary: item.summary,
    description: item.description ?? null,
    thumbnailUrl: item.thumbnailUrl,
    screenshots: normalizeModScreenshotUrls(item.screenshots),
    authors: [...item.authors],
    downloadCount: item.downloadCount,
    dateModified: item.dateModified,
    curseforgeUrl: item.curseforgeUrl,
    slug: item.slug,
    categories: item.categories ?? [],
  };
}

function normalizeCategory(item: ModCategory): ModCategory {
  return {
    id: item.id,
    name: item.name,
    slug: item.slug,
    isClass: item.isClass === true,
    classId: item.classId ?? null,
    parentCategoryId: item.parentCategoryId ?? null,
    displayIndex: item.displayIndex ?? null,
  };
}

function searchMockCatalog(searchFilter: string, options?: ModSearchOptions): ModSearchPage {
  const needle = searchFilter.toLowerCase();
  let items = Object.values(MOCK_MOD_CATALOG).filter((item) => {
    if (needle.length === 0) return true;
    const haystack = `${item.name} ${item.summary} ${item.slug}`.toLowerCase();
    return haystack.includes(needle);
  });

  if (options?.categoryId !== undefined) {
    const category = MOCK_MOD_CATEGORIES.find((entry) => entry.id === options.categoryId && !entry.isClass);
    if (category !== undefined) {
      items = items.filter((item) =>
        (item.categories ?? []).some((name) => name.toLowerCase() === category.name.toLowerCase()),
      );
    }
  }
  // classId is accepted on ModSearchOptions for Worker parity; the mock only
  // filters by leaf categoryId (name match). Callers that pass classId alone
  // get the unfiltered catalog — enough for current Discover UI (#297).

  const sortField: ModsSearchSortField = options?.sortField ?? 2;
  const sortOrder = options?.sortOrder ?? (sortField === 4 ? "asc" : "desc");
  const direction = sortOrder === "asc" ? 1 : -1;
  items = [...items].sort((left, right) => {
    let cmp = 0;
    if (sortField === 4) {
      cmp = left.name.localeCompare(right.name);
    } else if (sortField === 3) {
      cmp = left.dateModified.localeCompare(right.dateModified);
    } else {
      cmp = left.downloadCount - right.downloadCount;
    }
    return cmp * direction;
  });

  const pageSize = options?.pageSize ?? 20;
  const index = options?.index ?? 0;
  const page = items.slice(index, index + pageSize);
  return {
    items: page,
    pagination: {
      index,
      pageSize,
      resultCount: page.length,
      totalCount: items.length,
    },
  };
}

function getCachedMetadataError(detail: ModMetadata, expectedId: string): string | null {
  if (detail.id !== expectedId) {
    return `CurseForge returned Project ID ${detail.id} instead`;
  }
  const urlError = getCurseForgeAsaModUrlError(detail.curseforgeUrl);
  return urlError === null ? null : `CurseForge returned a non-ASA project: ${urlError}`;
}
