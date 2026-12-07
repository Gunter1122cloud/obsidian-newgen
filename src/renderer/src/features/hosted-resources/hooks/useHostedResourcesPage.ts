import { useCallback, useEffect, useState } from "react";
import type {
  HostedResourceDto,
  HostedResourceRevisionDto,
  HostedResourcesDiagnosticsDto,
  HostedResourcesOverviewDto,
  IpcResult,
} from "@shared/ipc";
import {
  DEFAULT_HOSTED_RESOURCES_PORT,
  type HostedResourceFormat,
  type HostedResourceKind,
} from "@shared/settings/hosted-resources";
import { runWithFinally } from "@renderer/shared/async/runWithFinally";
import { showOperatorError, showOperatorToast } from "@ui/operatorToast";
import { parsePortDraft, parseTagsText } from "../model/hostedResourcesPageModel";
import { openDangerConfirmModal, dangerConfirmBody } from "@ui/DangerConfirmModal/openDangerConfirmModal";
import {
  getCachedHostedResourcesDiagnostics,
  HOSTED_RESOURCES_DIAGNOSTICS_LOADED_EVENT,
  setCachedHostedResourcesDiagnostics,
} from "./useHostedResourcesHealth";

/**
 * A missing / crashed IPC handler rejects instead of returning `IpcResult`, and an unwired
 * one can resolve `undefined` despite the type. Both are normalized to a failed result here
 * so callers can trust `result.ok` instead of re-checking for `undefined` at every call.
 */
async function attempt<T>(run: () => Promise<IpcResult<T>>): Promise<IpcResult<T>> {
  try {
    const result: IpcResult<T> | undefined = await run();
    return result ?? { ok: false, error: "The request failed." };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "The request failed.",
    };
  }
}

export interface HostedResourceEditorDraft {
  mode: "create" | "publish";
  resourceId: string | null;
  displayName: string;
  format: HostedResourceFormat;
  kind: HostedResourceKind | null;
  content: string;
  notes: string;
  tagsText: string;
  /** Published revision the publish editor loaded; guards against overwriting a newer publish. */
  baseRevisionId?: string | null;
}

export interface HostedResourcesController {
  overview: HostedResourcesOverviewDto | null;
  loading: boolean;
  loadError: string | null;
  busy: string | null;
  portDraft: number | string;
  editor: HostedResourceEditorDraft | null;
  revisionsFor: string | null;
  revisions: HostedResourceRevisionDto[];
  diagnostics: HostedResourcesDiagnosticsDto | null;
  diagnosticsBusy: boolean;
  reload: (opts?: { quiet?: boolean }) => Promise<void>;
  toggleEnabled: (enabled: boolean) => Promise<void>;
  setPortDraft: (value: number | string) => void;
  applyPort: () => Promise<void>;
  openCreate: () => void;
  openEdit: (resource: HostedResourceDto) => Promise<void>;
  closeEditor: () => void;
  updateEditor: (patch: Partial<HostedResourceEditorDraft>) => void;
  submitEditor: () => Promise<void>;
  openRevisions: (resource: HostedResourceDto) => Promise<void>;
  closeRevisions: () => void;
  publishRevision: (revisionId: string) => Promise<void>;
  toggleResourceEnabled: (resource: HostedResourceDto, enabled: boolean) => void;
  confirmDelete: (resource: HostedResourceDto) => void;
  runDiagnostics: () => Promise<void>;
}

export function useHostedResourcesPage(): HostedResourcesController {
  const [overview, setOverview] = useState<HostedResourcesOverviewDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [portDraft, setPortDraft] = useState<number | string>(DEFAULT_HOSTED_RESOURCES_PORT);
  const [editor, setEditor] = useState<HostedResourceEditorDraft | null>(null);
  const [revisionsFor, setRevisionsFor] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<HostedResourceRevisionDto[]>([]);
  const [diagnostics, setDiagnostics] = useState<HostedResourcesDiagnosticsDto | null>(() =>
    getCachedHostedResourcesDiagnostics(),
  );
  const [diagnosticsBusy, setDiagnosticsBusy] = useState(false);

  const reload = useCallback(async (opts?: { quiet?: boolean }) => {
    const quiet = opts?.quiet === true;
    if (!quiet) {
      setLoading(true);
    }
    await runWithFinally(
      async () => {
        const result = await attempt(() => window.api.getHostedResourcesOverview());
        if (!result.ok) {
          setLoadError(result.error);
          showOperatorError(result.error, "Could not load hosted resources");
          return;
        }
        setLoadError(null);
        setOverview(result.data);
        setPortDraft(result.data.state.port);
      },
      () => {
        if (!quiet) {
          setLoading(false);
        }
      },
    );
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const syncCachedDiagnostics = () => {
      const cached = getCachedHostedResourcesDiagnostics();
      if (cached !== null) setDiagnostics(cached);
    };
    window.addEventListener(HOSTED_RESOURCES_DIAGNOSTICS_LOADED_EVENT, syncCachedDiagnostics);
    syncCachedDiagnostics();
    return () => window.removeEventListener(HOSTED_RESOURCES_DIAGNOSTICS_LOADED_EVENT, syncCachedDiagnostics);
  }, []);

  const applyState = useCallback(
    async (action: string, run: () => Promise<IpcResult<unknown>>, onSuccess?: () => void) => {
      setBusy(action);
      await runWithFinally(
        async () => {
          const result = await attempt(run);
          if (!result.ok) {
            showOperatorError(result.error ?? "The change was rejected.");
            return;
          }
          await reload({ quiet: true });
          onSuccess?.();
        },
        () => {
          setBusy(null);
        },
      );
    },
    [reload],
  );

  const runDiagnostics = useCallback(async () => {
    setDiagnosticsBusy(true);
    await runWithFinally(
      async () => {
        const result = await attempt(() => window.api.getHostedResourcesDiagnostics());
        if (!result.ok) {
          showOperatorError(result.error, "Diagnostics failed");
          return;
        }
        // One fan-out point: publish to the shared cache, whose LOADED event updates
        // every consumer (sidebar, this page, open selectors) without re-probing.
        setDiagnostics(result.data);
        setCachedHostedResourcesDiagnostics(result.data);
      },
      () => {
        setDiagnosticsBusy(false);
      },
    );
  }, []);

  /** Invalidate the snapshot and re-probe: every state change that can alter what is served. */
  const refreshDiagnostics = useCallback(() => {
    setDiagnostics(null);
    void runDiagnostics();
  }, [runDiagnostics]);

  const toggleEnabled = useCallback(
    async (enabled: boolean) => {
      await applyState("toggle", () => window.api.setHostedResourcesEnabled(enabled), refreshDiagnostics);
    },
    [applyState, refreshDiagnostics],
  );

  const applyPort = useCallback(async () => {
    const port = parsePortDraft(portDraft);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      showOperatorError("Port must be between 1024 and 65535.");
      return;
    }
    const previousPort = overview?.state.port;
    await applyState(
      "port",
      () => window.api.setHostedResourcesPort(port),
      () => {
        // The port is stored even when it did not change, so always re-probe: a cleared
        // snapshot must not outlive the change, and the toast is a separate concern.
        refreshDiagnostics();
        if (previousPort !== undefined && previousPort !== port) {
          showOperatorToast({
            title: "Serving port changed",
            message: `Resources now use port ${port}. Update any server settings that still use port ${previousPort}.`,
          });
        }
      },
    );
  }, [applyState, overview?.state.port, portDraft, refreshDiagnostics]);

  const openCreate = useCallback(() => {
    setEditor({
      mode: "create",
      resourceId: null,
      displayName: "",
      format: "text",
      kind: null,
      content: "",
      notes: "",
      tagsText: "",
    });
  }, []);

  const openEdit = useCallback(async (resource: HostedResourceDto) => {
    // Read the live revision id before the body: the card list is not refreshed when the
    // Survivors admin star publishes, and a stale id would only cause a spurious conflict.
    // Reading it first means a publish in between can only make the guard stricter.
    const fresh = await attempt(() => window.api.getHostedResourcesOverview());
    const baseRevisionId = fresh.ok
      ? (fresh.data.resources.find((row) => row.id === resource.id)?.publishedRevisionId ??
        resource.publishedRevisionId)
      : resource.publishedRevisionId;
    const result = await attempt(() => window.api.getHostedResourceContent(resource.id));
    if (!result.ok) {
      showOperatorError(result.error, "Could not load the published content");
      return;
    }
    setEditor({
      mode: "publish",
      resourceId: resource.id,
      displayName: resource.displayName,
      format: resource.format,
      kind: resource.kind,
      content: result.data,
      notes: resource.notes,
      tagsText: resource.tags.join(", "),
      baseRevisionId,
    });
  }, []);

  const closeEditor = useCallback(() => {
    setEditor(null);
  }, []);

  const updateEditor = useCallback((patch: Partial<HostedResourceEditorDraft>) => {
    setEditor((previous) => (previous === null ? previous : { ...previous, ...patch }));
  }, []);

  const submitEditor = useCallback(async () => {
    if (editor === null) {
      return;
    }
    const displayName = editor.displayName.trim();
    if (displayName.length === 0) {
      showOperatorError("Display name is required.");
      return;
    }
    if (editor.content.trim().length === 0) {
      showOperatorError("Add the new content before saving.");
      return;
    }
    const tags = parseTagsText(editor.tagsText);
    setBusy("editor");
    await runWithFinally(
      async () => {
        const result = await attempt(() =>
          editor.mode === "create"
            ? window.api.createHostedResource({
                displayName,
                format: editor.format,
                content: editor.content,
                notes: editor.notes,
                tags,
                kind: editor.kind,
              })
            : window.api.publishHostedResourceContent(editor.resourceId ?? "", editor.content, {
                displayName,
                notes: editor.notes,
                tags,
                kind: editor.kind,
                ...(editor.baseRevisionId !== undefined ? { expectedPublishedRevisionId: editor.baseRevisionId } : {}),
              }),
        );
        if (!result.ok) {
          showOperatorError(result.error, "Could not publish the resource");
          // A conflict means the list is stale too; refresh so reopening loads the live revision.
          if (editor.mode === "publish") void reload({ quiet: true });
          return;
        }
        showOperatorToast({
          title: editor.mode === "create" ? "Resource published" : "Revision published",
          message: "The URL now serves the new bytes.",
        });
        setEditor(null);
        await reload({ quiet: true });
        // A publish is only verifiable while the host is up; probe loopback so the card
        // can show the resource-specific result instead of "not checked".
        if (overview?.state.enabled === true) {
          void runDiagnostics();
        }
      },
      () => {
        setBusy(null);
      },
    );
  }, [editor, overview, reload, runDiagnostics]);

  const openRevisions = useCallback(async (resource: HostedResourceDto) => {
    setRevisionsFor(resource.id);
    setRevisions([]);
    const result = await attempt(() => window.api.listHostedResourceRevisions(resource.id));
    if (!result.ok) {
      showOperatorError(result.error, "Could not load revisions");
      return;
    }
    setRevisions(result.data);
  }, []);

  const closeRevisions = useCallback(() => {
    setRevisionsFor(null);
    setRevisions([]);
  }, []);

  const publishRevision = useCallback(
    async (revisionId: string) => {
      if (revisionsFor === null) {
        return;
      }
      setBusy("revision");
      await runWithFinally(
        async () => {
          const result = await attempt(() => window.api.publishHostedResourceRevision(revisionsFor, revisionId));
          if (!result.ok) {
            showOperatorError(result.error, "Could not publish that revision");
            return;
          }
          showOperatorToast({
            title: "Revision restored",
            message: "The URL now serves the selected revision.",
          });
          await reload({ quiet: true });
          const refreshed = await attempt(() => window.api.listHostedResourceRevisions(revisionsFor));
          if (refreshed.ok) {
            setRevisions(refreshed.data);
          }
        },
        () => {
          setBusy(null);
        },
      );
    },
    [reload, revisionsFor],
  );

  const toggleResourceEnabled = useCallback(
    (resource: HostedResourceDto, enabled: boolean) => {
      if (enabled) {
        void applyState("enable", () => window.api.setHostedResourceEnabled(resource.id, true), refreshDiagnostics);
        return;
      }
      openDangerConfirmModal({
        title: "Disable resource?",
        confirmLabel: "Disable",
        children: dangerConfirmBody(
          `"${resource.displayName}" stops serving immediately, including after a restart. Revisions stay listed and you can re-enable it anytime.`,
        ),
        onConfirm: () => {
          void applyState("disable", () => window.api.setHostedResourceEnabled(resource.id, false), refreshDiagnostics);
        },
      });
    },
    [applyState, refreshDiagnostics],
  );

  const confirmDelete = useCallback(
    (resource: HostedResourceDto) => {
      openDangerConfirmModal({
        title: "Delete resource?",
        confirmLabel: "Delete",
        children: dangerConfirmBody(
          `"${resource.displayName}" and all of its revisions are removed. Any server INI pointing at its URL will fail to load.`,
        ),
        onConfirm: () => {
          void applyState("delete", () => window.api.deleteHostedResource(resource.id));
        },
      });
    },
    [applyState],
  );

  return {
    overview,
    loading,
    loadError,
    busy,
    portDraft,
    editor,
    revisionsFor,
    revisions,
    diagnostics,
    diagnosticsBusy,
    reload,
    toggleEnabled,
    setPortDraft,
    applyPort,
    openCreate,
    openEdit,
    closeEditor,
    updateEditor,
    submitEditor,
    openRevisions,
    closeRevisions,
    publishRevision,
    toggleResourceEnabled,
    confirmDelete,
    runDiagnostics,
  };
}
