import { useCallback, useEffect, useState } from "react";
import {
  ASA_API_PLUGIN_RELOAD_GAP_MS,
  asaApiPluginLiveRconCommands,
  interpretAsaApiPluginLiveRconReply,
  type AsaApiPluginLiveAction,
} from "@shared/asa-api/asa-api-plugin-rcon";
import type {
  AsaApiInstallProgress,
  AsaApiPluginInfo,
  AsaApiStatus,
  ServerProfile,
  ServerRuntimeInfo,
} from "@shared/types";
import { showOperatorError, showOperatorToast } from "@ui/operatorToast";
import type { SendRconResult } from "../../serverWorkspaceTypes";
import {
  asaApiPluginIsLiveLoaded,
  asaApiPluginLiveActionBlockedReason,
  asaApiPluginLiveActionLabel,
  asaApiPluginLiveBlockedReason,
  type AsaApiBusyKind,
  type AsaApiConfirm,
  type AsaApiPluginLiveBusy,
} from "./asaApiPanelModel";

export function useServerAsaApiPanel(
  server: ServerProfile,
  onServerUpdated: () => void,
  options: {
    runtime: ServerRuntimeInfo | null;
    onSendRcon: (serverId: string, command: string) => Promise<SendRconResult>;
  },
): {
  status: AsaApiStatus | null;
  loading: boolean;
  busy: AsaApiBusyKind | null;
  confirm: AsaApiConfirm | null;
  error: string | null;
  versionHint: string | null;
  installProgress: AsaApiInstallProgress | null;
  locked: boolean;
  serverRunning: boolean;
  rconConnected: boolean;
  liveBusy: AsaApiPluginLiveBusy | null;
  isPluginLiveLoaded: (pluginName: string) => boolean;
  isBusy: (kind: AsaApiBusyKind) => boolean;
  persistAsaApiFlags: (next: { useAsaApi: boolean; useAsaApiLoader: boolean }) => Promise<void>;
  onInstall: () => Promise<void>;
  onUninstall: () => void;
  onClearCache: () => void;
  onPluginEnabled: (plugin: AsaApiPluginInfo, enabled: boolean) => Promise<void>;
  onPluginLiveAction: (plugin: AsaApiPluginInfo, action: AsaApiPluginLiveAction) => Promise<void>;
  onDeletePlugin: (plugin: AsaApiPluginInfo) => void;
  closeConfirm: () => void;
  runConfirm: () => void;
  onAddPluginZip: () => Promise<void>;
  refresh: () => Promise<void>;
} {
  const { runtime, onSendRcon } = options;
  const [status, setStatus] = useState<AsaApiStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<AsaApiBusyKind | null>(null);
  const [confirm, setConfirm] = useState<AsaApiConfirm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [versionHint, setVersionHint] = useState<string | null>(null);
  const [installProgress, setInstallProgress] = useState<AsaApiInstallProgress | null>(null);
  const [rconConnected, setRconConnected] = useState(false);
  const [liveBusy, setLiveBusy] = useState<AsaApiPluginLiveBusy | null>(null);
  const [unloadedNames, setUnloadedNames] = useState<ReadonlySet<string>>(() => new Set());

  const locked = busy !== null;
  const serverRunning = runtime?.status === "running";
  const isBusy = (kind: AsaApiBusyKind): boolean => busy === kind;
  const isPluginLiveLoaded = (pluginName: string): boolean =>
    serverRunning && asaApiPluginIsLiveLoaded(pluginName, unloadedNames);

  // AsaApi has no plugins.list — clear optimistic live state on server/session changes.
  useEffect(() => {
    setUnloadedNames(new Set());
    setLiveBusy(null);
  }, [server.id, serverRunning]);

  // Do not inherit the previous server's RCON connected flag across profile switches.
  useEffect(() => {
    setRconConnected(false);
  }, [server.id]);

  useEffect(() => {
    if (typeof window.api?.getRconStatus !== "function") return;
    let cancelled = false;
    let pushSeen = false;
    const unsubscribe = window.api.onRconStatusChanged((payload) => {
      if (payload.serverId !== server.id) return;
      pushSeen = true;
      setRconConnected(payload.status === "connected");
    });
    void window.api.getRconStatus(server.id).then((result) => {
      // Ignore a slow fetch that would overwrite a fresher push event.
      if (cancelled || !result.ok || pushSeen) return;
      setRconConnected(result.data.status === "connected");
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [server.id]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await window.api.getAsaApiStatus(server.id);
    if (!result.ok) {
      setError(result.error);
      setStatus(null);
      setLoading(false);
      return;
    }
    setStatus(result.data);
    if (result.data.installedVersionLabel) {
      setVersionHint(result.data.installedVersionLabel);
    }
    setLoading(false);
  }, [server.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    return window.api.onAsaApiInstallProgress((payload) => {
      if (payload.serverId !== server.id) return;
      setInstallProgress(payload.active ? payload : null);
    });
  }, [server.id]);

  const persistAsaApiFlags = async (next: { useAsaApi: boolean; useAsaApiLoader: boolean }): Promise<void> => {
    setBusy("flags");
    setError(null);
    const result = await window.api.updateServerPatch(server.id, {
      group: "asaApi",
      useAsaApi: next.useAsaApi,
      useAsaApiLoader: next.useAsaApiLoader,
    });
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onServerUpdated();
    await refresh();
  };

  const onInstall = async (): Promise<void> => {
    setBusy("install");
    setError(null);
    setInstallProgress({
      serverId: server.id,
      active: true,
      phase: "resolving",
      label: "Starting download…",
      percent: 1,
      bytesDownloaded: null,
      bytesTotal: null,
      assetLabel: null,
      error: null,
    });
    const result = await window.api.installAsaApi(server.id);
    setBusy(null);
    setInstallProgress(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setStatus(result.data);
    setVersionHint(result.data.installedVersionLabel);
  };

  const onUninstall = (): void => {
    setConfirm({ kind: "uninstall" });
  };

  const onClearCache = (): void => {
    setConfirm({ kind: "clearCache" });
  };

  const onPluginEnabled = async (plugin: AsaApiPluginInfo, enabled: boolean): Promise<void> => {
    setBusy("pluginToggle");
    setError(null);
    const result = await window.api.setAsaApiPluginEnabled(server.id, plugin.name, enabled);
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setStatus(result.data);
  };

  const onPluginLiveAction = async (plugin: AsaApiPluginInfo, action: AsaApiPluginLiveAction): Promise<void> => {
    const latest = status?.plugins.find((entry) => entry.name === plugin.name) ?? plugin;
    const gateBlocked = asaApiPluginLiveBlockedReason({
      serverRunning,
      rconConnected,
      plugin: latest,
    });
    if (gateBlocked !== null) {
      showOperatorError(gateBlocked, "Ark Server API");
      return;
    }
    const liveLoaded = asaApiPluginIsLiveLoaded(plugin.name, unloadedNames);
    const actionBlocked = asaApiPluginLiveActionBlockedReason(action, liveLoaded);
    if (actionBlocked !== null) {
      showOperatorError(actionBlocked, "Ark Server API");
      return;
    }
    const commands = asaApiPluginLiveRconCommands(action, plugin.name);
    if (commands === null) {
      showOperatorError("Invalid plugin name for live Load/Unload.");
      return;
    }
    setLiveBusy({ pluginName: plugin.name, action });
    setError(null);
    let lastOkMessage: string | null = null;
    let ok = true;
    try {
      for (let index = 0; index < commands.length; index += 1) {
        if (index > 0) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, ASA_API_PLUGIN_RELOAD_GAP_MS);
          });
        }
        const command = commands[index]!;
        const sent = await onSendRcon(server.id, command);
        if (!sent.ok) {
          ok = false;
          if (sent.error) {
            showOperatorError(sent.error, "Ark Server API");
          }
          break;
        }
        const interpreted = interpretAsaApiPluginLiveRconReply(command, sent.response);
        if (!interpreted.ok) {
          ok = false;
          showOperatorError(interpreted.message, "Ark Server API");
          break;
        }
        lastOkMessage = interpreted.message;
        // Update after each successful command so a failed reload load leaves Unload reflected.
        const normalized = command.trim().toLowerCase();
        setUnloadedNames((prev) => {
          const next = new Set(prev);
          if (normalized.startsWith("plugins.unload ")) {
            next.add(plugin.name);
          } else if (normalized.startsWith("plugins.load ")) {
            next.delete(plugin.name);
          }
          return next;
        });
      }
    } catch (error) {
      ok = false;
      showOperatorError(error instanceof Error ? error.message : "Live plugin action failed.", "Ark Server API");
    } finally {
      setLiveBusy(null);
    }
    if (!ok) return;
    const label = asaApiPluginLiveActionLabel(action);
    showOperatorToast({
      title: "Ark Server API",
      message: `${label} confirmed for ${plugin.name}${lastOkMessage ? ` — ${lastOkMessage}` : ""}.`,
    });
  };

  const onDeletePlugin = (plugin: AsaApiPluginInfo): void => {
    setConfirm({ kind: "deletePlugin", plugin });
  };

  const closeConfirm = (): void => {
    if (locked) return;
    setConfirm(null);
  };

  const runConfirm = (): void => {
    if (confirm === null) return;
    const pending = confirm;
    void (async () => {
      setError(null);
      if (pending.kind === "uninstall") {
        setBusy("uninstall");
        const result = await window.api.uninstallAsaApi(server.id);
        setBusy(null);
        setConfirm(null);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setStatus(result.data);
        setVersionHint(null);
        onServerUpdated();
        return;
      }
      if (pending.kind === "clearCache") {
        setBusy("clearCache");
        const result = await window.api.clearAsaApiCache();
        setBusy(null);
        setConfirm(null);
        if (!result.ok) {
          setError(result.error);
        }
        return;
      }
      setBusy("deletePlugin");
      const result = await window.api.deleteAsaApiPlugin(server.id, pending.plugin.name);
      setBusy(null);
      setConfirm(null);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setStatus(result.data);
    })();
  };

  const onAddPluginZip = async (): Promise<void> => {
    const previouslyEnabled = new Set(
      (status?.plugins ?? []).filter((plugin) => plugin.enabled).map((plugin) => plugin.name),
    );
    setBusy("addPlugin");
    setError(null);
    const result = await window.api.addAsaApiPluginZip(server.id);
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.data === null) return;
    setStatus(result.data);
    // Disk install does not load into a live process — AsaApi needs plugins.load.
    if (serverRunning) {
      const newlyOnDisk = result.data.plugins
        .filter((plugin) => plugin.enabled && !previouslyEnabled.has(plugin.name))
        .map((plugin) => plugin.name);
      if (newlyOnDisk.length > 0) {
        setUnloadedNames((prev) => {
          const next = new Set(prev);
          for (const name of newlyOnDisk) next.add(name);
          return next;
        });
        const names = newlyOnDisk.join(", ");
        showOperatorToast({
          title: "Ark Server API",
          message: rconConnected
            ? `${names} is on disk. Use Load to bring it into the running server.`
            : `${names} is on disk. When RCON connects, use Load to bring it into the running server.`,
        });
      }
    }
  };

  return {
    status,
    loading,
    busy,
    confirm,
    error,
    versionHint,
    installProgress,
    locked,
    serverRunning,
    rconConnected,
    liveBusy,
    isPluginLiveLoaded,
    isBusy,
    persistAsaApiFlags,
    onInstall,
    onUninstall,
    onClearCache,
    onPluginEnabled,
    onPluginLiveAction,
    onDeletePlugin,
    closeConfirm,
    runConfirm,
    onAddPluginZip,
    refresh,
  };
}
