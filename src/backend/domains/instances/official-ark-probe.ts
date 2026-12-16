import { get } from "node:https";
import type { OfficialNetworkStatus } from "@shared/types";
import { ASA_APP_ID, asaSteamCmdInfoUrl } from "@shared/asa/asa-steam";

const OFFICIAL_VERSION_TTL_MS = 15 * 60 * 1000;
const OFFICIAL_SERVER_STATUS_URL = "https://cdn2.arkdedicated.com/asa/officialserverstatus.ini";

export interface OfficialArkVersionProbe {
  version: string | null;
  networkStatus: OfficialNetworkStatus;
}

const officialVersionCache: {
  value: string | null;
  networkStatus: OfficialNetworkStatus;
  checkedAt: number;
  inFlight: Promise<OfficialArkVersionProbe> | null;
} = {
  value: null,
  networkStatus: "unknown",
  checkedAt: 0,
  inFlight: null,
};

const officialBuildCache: {
  value: string | null;
  checkedAt: number;
  inFlight: Promise<string | null> | null;
} = {
  value: null,
  checkedAt: 0,
  inFlight: null,
};

function readPathValue(source: unknown, path: string[]): unknown {
  let current: unknown = source;
  for (const segment of path) {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function normalizeBuildId(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return `${Math.trunc(value)}`;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function extractOfficialBuildFromPayload(payload: unknown): string | null {
  const appNode =
    readPathValue(payload, ["data", ASA_APP_ID]) ??
    readPathValue(payload, [ASA_APP_ID]) ??
    readPathValue(payload, ["response", ASA_APP_ID]);

  const candidates = [
    readPathValue(appNode, ["depots", "branches", "public", "buildid"]),
    readPathValue(appNode, ["depots", "branches", "public", "BuildID"]),
    readPathValue(appNode, ["common", "buildid"]),
    readPathValue(appNode, ["buildid"]),
  ];

  for (const candidate of candidates) {
    const buildId = normalizeBuildId(candidate);
    if (buildId !== null) {
      return `build ${buildId}`;
    }
  }

  return null;
}

function fetchOfficialArkBuild(): Promise<string | null> {
  return new Promise((resolve) => {
    const req = get(asaSteamCmdInfoUrl(), (res) => {
      if ((res.statusCode ?? 500) >= 400) {
        resolve(null);
        res.resume();
        return;
      }

      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => {
        try {
          const parsed = JSON.parse(body) as unknown;
          resolve(extractOfficialBuildFromPayload(parsed));
        } catch {
          resolve(null);
        }
      });
    });

    req.setTimeout(3_500, () => {
      req.destroy();
      resolve(null);
    });

    req.on("error", () => {
      resolve(null);
    });
  });
}

export function extractOfficialVersionFromStatusText(content: string): string | null {
  return parseOfficialServerStatus(content).version;
}

export function parseOfficialServerStatus(content: string): OfficialArkVersionProbe {
  const versionMatch = content.match(/\(\s*v(\d+(?:\.\d+)+)\s*\)/i);
  const version = versionMatch?.[1] ?? null;

  const statusMatch =
    content.match(/>\s*(Online|Deploying|Offline|Healthy)\b/i) ??
    content.match(/\b(Online|Deploying|Offline|Healthy)\b/i);
  const rawStatus = statusMatch?.[1]?.toLowerCase() ?? "";

  let networkStatus: OfficialNetworkStatus = "unknown";
  if (rawStatus === "online" || rawStatus === "healthy") {
    networkStatus = "online";
  } else if (rawStatus === "deploying") {
    networkStatus = "deploying";
  } else if (rawStatus === "offline") {
    networkStatus = "offline";
  }

  return { version, networkStatus };
}

function fetchOfficialArkVersion(): Promise<OfficialArkVersionProbe> {
  return new Promise((resolve) => {
    const req = get(
      OFFICIAL_SERVER_STATUS_URL,
      {
        headers: {
          accept: "text/plain, */*",
          "user-agent": "yark-server-manager/1.0",
        },
      },
      (res) => {
        if ((res.statusCode ?? 500) >= 400) {
          resolve({ version: null, networkStatus: "unknown" });
          res.resume();
          return;
        }

        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          resolve(parseOfficialServerStatus(body));
        });
      },
    );

    req.setTimeout(3_500, () => {
      req.destroy();
      resolve({ version: null, networkStatus: "unknown" });
    });

    req.on("error", () => {
      resolve({ version: null, networkStatus: "unknown" });
    });
  });
}

/**
 * Cached Wildcard official-network probe (`officialserverstatus.ini`).
 * - Success: cached for `OFFICIAL_VERSION_TTL_MS` (~15m) unless `force`.
 * - Concurrent callers share one in-flight request.
 * - Failed probe: keep last success when available; otherwise shorten TTL (~30s)
 *   so the next poll can retry without waiting the full window.
 */
export async function readOfficialArkVersionCached(force = false): Promise<OfficialArkVersionProbe> {
  const now = Date.now();
  if (!force && now - officialVersionCache.checkedAt < OFFICIAL_VERSION_TTL_MS) {
    return {
      version: officialVersionCache.value,
      networkStatus: officialVersionCache.networkStatus,
    };
  }

  if (officialVersionCache.inFlight !== null) {
    return officialVersionCache.inFlight;
  }

  officialVersionCache.inFlight = fetchOfficialArkVersion()
    .then((probe) => {
      if (probe.version !== null) {
        officialVersionCache.value = probe.version;
        officialVersionCache.networkStatus = probe.networkStatus;
        officialVersionCache.checkedAt = Date.now();
        return probe;
      }
      // Do not lock a failed probe for the full TTL — retry soon, keep last success.
      if (officialVersionCache.value === null) {
        officialVersionCache.checkedAt = Date.now() - OFFICIAL_VERSION_TTL_MS + 30_000;
        officialVersionCache.networkStatus = probe.networkStatus;
      }
      return {
        version: officialVersionCache.value,
        networkStatus: officialVersionCache.value !== null ? officialVersionCache.networkStatus : probe.networkStatus,
      };
    })
    .finally(() => {
      officialVersionCache.inFlight = null;
    });

  return officialVersionCache.inFlight;
}

/** SteamCMD is heavy (spawns a process), so the direct Steam probe refreshes less often. */
const SECONDARY_BUILD_TTL_MS = 30 * 60 * 1000;
/** A forced check waits this long for SteamCMD before answering with what it has. */
const SECONDARY_BUILD_FORCE_WAIT_MS = 45_000;

type BuildSource = () => Promise<string | null>;

const secondaryBuildCache: {
  source: BuildSource | null;
  value: string | null;
  checkedAt: number;
  inFlight: Promise<string | null> | null;
} = {
  source: null,
  value: null,
  checkedAt: 0,
  inFlight: null,
};

/**
 * Registers a second public-build source that asks Steam directly (SteamCMD
 * `app_info_print`). steamcmd.net can lag a release by hours; the newer of the
 * two buildids wins, so a stale mirror can no longer hide an update.
 */
export function setSecondaryOfficialBuildSource(source: BuildSource | null): void {
  secondaryBuildCache.source = source;
  secondaryBuildCache.value = null;
  secondaryBuildCache.checkedAt = 0;
  secondaryBuildCache.inFlight = null;
}

function buildNumber(label: string | null): number | null {
  const match = label?.match(/(\d+)\s*$/);
  if (match?.[1] === undefined) {
    return null;
  }
  const id = Number(match[1]);
  return Number.isFinite(id) ? id : null;
}

/** Newer of two `build <id>` labels; a missing side never hides the other. */
export function newerOfficialBuild(a: string | null, b: string | null): string | null {
  const aId = buildNumber(a);
  const bId = buildNumber(b);
  if (aId === null) {
    return bId === null ? (a ?? b) : b;
  }
  if (bId === null) {
    return a;
  }
  return bId > aId ? b : a;
}

function refreshSecondaryBuild(): Promise<string | null> {
  const source = secondaryBuildCache.source;
  if (source === null) {
    return Promise.resolve(null);
  }
  if (secondaryBuildCache.inFlight !== null) {
    return secondaryBuildCache.inFlight;
  }
  secondaryBuildCache.inFlight = source()
    .catch(() => null)
    .then((value) => {
      if (value !== null) {
        secondaryBuildCache.value = value;
        secondaryBuildCache.checkedAt = Date.now();
      } else {
        // Failed run: retry after ~5 minutes instead of the full window.
        secondaryBuildCache.checkedAt = Date.now() - SECONDARY_BUILD_TTL_MS + 5 * 60 * 1000;
      }
      return secondaryBuildCache.value;
    })
    .finally(() => {
      secondaryBuildCache.inFlight = null;
    });
  return secondaryBuildCache.inFlight;
}

/**
 * Last known direct-Steam build. Stale values refresh in the background so a
 * normal poll never waits on SteamCMD; a forced check waits a bounded time.
 */
async function readSecondaryBuild(force: boolean): Promise<string | null> {
  if (secondaryBuildCache.source === null) {
    return null;
  }
  const stale = Date.now() - secondaryBuildCache.checkedAt >= SECONDARY_BUILD_TTL_MS;
  if (!force && !stale) {
    return secondaryBuildCache.value;
  }
  const refresh = refreshSecondaryBuild();
  if (!force) {
    return secondaryBuildCache.value;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<string | null>((resolve) => {
    timer = setTimeout(() => resolve(secondaryBuildCache.value), SECONDARY_BUILD_FORCE_WAIT_MS);
  });
  try {
    return await Promise.race([refresh, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Public ASA buildid: the newer of steamcmd.net and (when registered) a direct
 * SteamCMD `app_info_print` probe.
 */
export async function readOfficialArkBuildCached(force = false): Promise<string | null> {
  const [primary, secondary] = await Promise.all([readPrimaryOfficialArkBuild(force), readSecondaryBuild(force)]);
  return newerOfficialBuild(primary, secondary);
}

async function readPrimaryOfficialArkBuild(force: boolean): Promise<string | null> {
  const now = Date.now();
  if (!force && now - officialBuildCache.checkedAt < OFFICIAL_VERSION_TTL_MS) {
    return officialBuildCache.value;
  }

  if (!force && officialBuildCache.inFlight !== null) {
    return officialBuildCache.inFlight;
  }

  if (force && officialBuildCache.inFlight !== null) {
    await officialBuildCache.inFlight.catch(() => null);
  }

  officialBuildCache.inFlight = fetchOfficialArkBuild()
    .then((value) => {
      if (value !== null) {
        officialBuildCache.value = value;
        officialBuildCache.checkedAt = Date.now();
        return value;
      }
      // Keep last success; shorten TTL so the next poll can retry (#490).
      officialBuildCache.checkedAt = Date.now() - OFFICIAL_VERSION_TTL_MS + 30_000;
      return officialBuildCache.value;
    })
    .finally(() => {
      officialBuildCache.inFlight = null;
    });

  return officialBuildCache.inFlight;
}
