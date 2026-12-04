import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { CURSEFORGE_KEY_CHANGED } from "@features/settings/components/SettingsCurseForgeSection";
import { isMetadataServiceNotConfiguredMessage } from "@shared/mods/curseforge-proxy-url";
import type { ModMetadata } from "@shared/types";
import { mergeConfirmedMetadataFetch, mergeMetadata } from "./serverModsModel";

interface Options {
  configuredIds: string[];
  serverId: string;
  metadata: Map<string, ModMetadata>;
  setMetadata: Dispatch<SetStateAction<Map<string, ModMetadata>>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setWarning: Dispatch<SetStateAction<string | null>>;
}

/** Refresh metadata only; never mutate configured IDs or load order. */
export function useCurseForgeInventoryRefresh(options: Options): number {
  const { configuredIds, serverId, metadata, setMetadata, setError, setWarning } = options;
  const [keyRevision, setKeyRevision] = useState(0);
  useEffect(() => {
    const changed = () => setKeyRevision((value) => value + 1);
    window.addEventListener(CURSEFORGE_KEY_CHANGED, changed);
    return () => window.removeEventListener(CURSEFORGE_KEY_CHANGED, changed);
  }, []);

  useEffect(() => {
    const missingIds = keyRevision > 0 ? configuredIds : configuredIds.filter((id) => !metadata.has(id));
    if (missingIds.length === 0) return;
    let alive = true;
    const request =
      keyRevision > 0 ? window.api.getModsMetadata(missingIds, true) : window.api.getModsMetadata(missingIds);
    void request.then((result) => {
      if (!alive) return;
      if (!result.ok) {
        if (isMetadataServiceNotConfiguredMessage(result.error)) setError(null);
        setWarning(result.error);
        return;
      }
      if (keyRevision > 0) setWarning(null);
      setMetadata((previous) => {
        if (keyRevision === 0) return mergeConfirmedMetadataFetch(previous, missingIds, result.data);
        const requested = new Set(missingIds);
        const fresh = Object.fromEntries(
          result.data.filter((item) => requested.has(item.id)).map((item) => [item.id, item]),
        );
        return mergeMetadata(previous, fresh);
      });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- metadata is read at execution time, not as a reactive trigger
  }, [configuredIds, serverId, keyRevision]);

  return keyRevision;
}
