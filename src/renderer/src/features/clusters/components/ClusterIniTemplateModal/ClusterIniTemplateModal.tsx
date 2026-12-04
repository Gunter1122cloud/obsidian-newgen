import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { Badge, Group, Text, Title } from "@mantine/core";
import type { IniFileKey, IniPreview, ServerIniPayload } from "@shared/types";
import { stripNewGenOwnedFromPayload } from "@shared/asa/newgen-owned-ini-keys";
import { sanitizeServerIniPayload } from "@features/server-workspace/iniModel";
import { runWithFinally } from "@renderer/shared/async/runWithFinally";
import { dangerConfirmBody, openDangerConfirmModal } from "@ui/DangerConfirmModal/openDangerConfirmModal";
import { openUnsavedLeaveModal } from "@features/server-workspace/openUnsavedLeaveModal";
import { AppAlert } from "@ui/AppAlert/AppAlert";
import { AppPanelModal } from "@ui/AppPanelModal/AppPanelModal";
import { IniEditorNav } from "@ui/IniEditorNav/IniEditorNav";
import { ClusterIniTemplateVisualPanel } from "./ClusterIniTemplateVisualPanel";
import { ClusterIniTemplateModalFooter } from "./ClusterIniTemplateModalFooter";
import classes from "./ClusterIniTemplateModal.module.css";

interface Props {
  opened: boolean;
  clusterId: string;
  onClose: () => void;
  /** Fired after save or delete so the detail panel can refresh template status. */
  onChanged: () => void;
}

function payloadsEqual(a: ServerIniPayload, b: ServerIniPayload): boolean {
  return a.gameUserSettings === b.gameUserSettings && a.game === b.game;
}

export function ClusterIniTemplateModal(props: Props): ReactElement {
  const [exists, setExists] = useState(false);
  const [payload, setPayload] = useState<ServerIniPayload | null>(null);
  const [baseline, setBaseline] = useState<ServerIniPayload | null>(null);
  const [iniFile, setIniFile] = useState<IniFileKey>("gameUserSettings");
  const [mode, setMode] = useState<"visual" | "raw">("visual");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<IniPreview | null>(null);

  const dirty = payload !== null && baseline !== null && !payloadsEqual(payload, baseline);

  const applyLoadedTemplate = (
    stored: Awaited<ReturnType<typeof window.api.getClusterIniTemplate>>,
    draft: Awaited<ReturnType<typeof window.api.getClusterIniTemplateOrDraft>>,
  ): void => {
    if (!stored.ok) {
      setError(stored.error ?? "Could not load cluster INI template");
      return;
    }
    if (!draft.ok) {
      setError(draft.error ?? "Could not load cluster INI template draft");
      return;
    }
    setExists(stored.data !== null);
    const next = stripNewGenOwnedFromPayload(sanitizeServerIniPayload(draft.data.payload));
    setPayload(next);
    setBaseline(next);
  };

  const reloadTemplate = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    setPreview(null);
    await runWithFinally(
      async () => {
        const [stored, draft] = await Promise.all([
          window.api.getClusterIniTemplate(props.clusterId),
          window.api.getClusterIniTemplateOrDraft(props.clusterId),
        ]);
        applyLoadedTemplate(stored, draft);
      },
      () => {
        setLoading(false);
      },
    );
  };

  useEffect(() => {
    let cancelled = false;
    const clusterId = props.clusterId;

    setLoading(true);
    setError(null);
    setPreview(null);

    void runWithFinally(
      async () => {
        const [stored, draft] = await Promise.all([
          window.api.getClusterIniTemplate(clusterId),
          window.api.getClusterIniTemplateOrDraft(clusterId),
        ]);
        if (cancelled) return;
        applyLoadedTemplate(stored, draft);
      },
      () => {
        if (!cancelled) {
          setLoading(false);
        }
      },
    );

    return () => {
      cancelled = true;
    };
  }, [props.clusterId]);

  const handleSave = async (): Promise<void> => {
    if (payload === null) return;
    setSaving(true);
    setError(null);
    await runWithFinally(
      async () => {
        const result = await window.api.saveClusterIniTemplate(props.clusterId, payload);
        if (!result.ok) {
          setError(result.error ?? "Could not save cluster INI template");
          return;
        }
        const saved = stripNewGenOwnedFromPayload(sanitizeServerIniPayload(result.data.template.payload));
        setPayload(saved);
        setBaseline(saved);
        setExists(true);
        setPreview(result.data.preview);
        props.onChanged();
      },
      () => {
        setSaving(false);
      },
    );
  };

  const handleDelete = (): void => {
    openDangerConfirmModal({
      title: "Delete INI template?",
      children: dangerConfirmBody(
        <>Removes the saved template for “{props.clusterId}”. Member server INI files on disk are not deleted.</>,
      ),
      confirmLabel: "Delete template",
      onConfirm: () => {
        setSaving(true);
        setError(null);
        void runWithFinally(
          async () => {
            const result = await window.api.deleteClusterIniTemplate(props.clusterId);
            if (!result.ok) {
              setError(result.error ?? "Could not delete template");
              return;
            }
            props.onChanged();
            props.onClose();
          },
          () => {
            setSaving(false);
          },
        );
      },
    });
  };

  const requestClose = (): void => {
    if (dirty) {
      openUnsavedLeaveModal({
        copy: {
          kind: "confirm",
          title: "Discard changes?",
          alertTitle: "Unsaved edits",
          message: "Unsaved template edits will be lost.",
        },
        onDiscard: () => props.onClose(),
      });
      return;
    }
    props.onClose();
  };

  return (
    <AppPanelModal
      opened={props.opened}
      onClose={() => {
        if (!saving) requestClose();
      }}
      title={
        <Group gap="xs" wrap="wrap">
          <Title order={4}>Cluster INI template</Title>
          <Badge variant="light">{props.clusterId}</Badge>
          {exists ? (
            <Badge variant="light" color="ok">
              Saved
            </Badge>
          ) : (
            <Badge variant="light" color="gray">
              None
            </Badge>
          )}
          {dirty && (
            <Badge variant="light" color="attention">
              Unsaved
            </Badge>
          )}
        </Group>
      }
      size="90%"
      closeOnClickOutside={!saving && !dirty}
      closeOnEscape={!saving}
      withCloseButton={!saving}
      height="96vh"
    >
      <div className={classes.shell} data-cluster-ini-shell>
        <div className={classes.top}>
          <Text size="sm" c="dimmed">
            Shared Game.ini / GameUserSettings.ini for this cluster ID. Session name, ports, and passwords stay
            per-server.
          </Text>

          {error !== null && (
            <AppAlert color="red" variant="light">
              {error}
            </AppAlert>
          )}

          {preview !== null && preview.changedCount > 0 && (
            <Text size="sm" c="dimmed">
              Last save: {preview.changedCount} change
              {preview.changedCount === 1 ? "" : "s"}.
            </Text>
          )}

          <div className={classes.navRow}>
            <IniEditorNav
              file={iniFile}
              onFileChange={setIniFile}
              mode={mode}
              onModeChange={(value) => setMode(value === "raw" ? "raw" : "visual")}
              modeOptions={[
                { label: "Visual", value: "visual" },
                { label: "Text", value: "raw" },
              ]}
              disabled={loading || saving}
            />
          </div>
        </div>

        <div className={classes.editorRegion} data-cluster-ini-editor>
          {loading || payload === null ? (
            <Text size="sm" c="dimmed">
              Loading…
            </Text>
          ) : (
            <ClusterIniTemplateVisualPanel
              key={`${iniFile}:${mode}`}
              payload={payload}
              baseline={baseline}
              iniFile={iniFile}
              mode={mode}
              onPayloadChange={setPayload}
            />
          )}
        </div>

        <ClusterIniTemplateModalFooter
          exists={exists}
          dirty={dirty}
          loading={loading}
          saving={saving}
          payloadReady={payload !== null}
          onClose={requestClose}
          onDelete={handleDelete}
          onReload={() => void reloadTemplate()}
          onSave={() => void handleSave()}
        />
      </div>
    </AppPanelModal>
  );
}
