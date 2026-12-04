import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { Badge, Button, Radio, Stack, Text } from "@mantine/core";
import type { DeleteServerOptions, InstallationHealthStatus } from "@shared/types";
import { EMPTY_WIPE_STALE_MESSAGE } from "@shared/types";
import { AppAlert } from "@ui/AppAlert/AppAlert";
import { ReadonlyPath } from "@ui/ReadonlyPath/ReadonlyPath";
import { AppPanelModal } from "@ui/AppPanelModal/AppPanelModal";
import { runWithFinally } from "@renderer/shared/async/runWithFinally";
import classes from "./DeleteServerModal.module.css";

type DeleteServerMode = "profileOnly" | "wipe";

type DeleteServerConfirmResult = { ok: true } | { ok: false; emptyWipeStale?: boolean };

/**
 * Empty install folders have nothing worth keeping, and Import (#254) rejects
 * them — skip the mode picker and always wipe (backend revalidates emptiness).
 */
function isForcedWipeInstallHealth(health: InstallationHealthStatus | null | undefined): boolean {
  return health === "empty";
}

interface Props {
  opened: boolean;
  /** Profile id for the open target; used to ignore stale in-flight completions. */
  serverId: string;
  serverName: string;
  installDir: string;
  /** Latest install-health classification for this server (may be stale). */
  installHealth?: InstallationHealthStatus | null;
  onClose: () => void;
  /** Returns ok when delete succeeded; modal closes only then. */
  onConfirm: (options: DeleteServerOptions) => Promise<DeleteServerConfirmResult>;
}

/**
 * Parent should remount this modal when `serverId` changes (e.g. `key={serverId}`)
 * so form state resets without an adjust-on-prop-change effect.
 */
export function DeleteServerModal(props: Props): ReactElement {
  const cachedEmpty = isForcedWipeInstallHealth(props.installHealth);
  /** Drop forced-empty shortcut after backend says the folder is no longer empty. */
  const [emptyShortcutAllowed, setEmptyShortcutAllowed] = useState(true);
  const [mode, setMode] = useState<DeleteServerMode>(() =>
    isForcedWipeInstallHealth(props.installHealth) ? "wipe" : "profileOnly",
  );
  const [loading, setLoading] = useState(false);
  const [staleEmptyNotice, setStaleEmptyNotice] = useState(false);
  const activeServerIdRef = useRef(props.serverId);

  useEffect(() => {
    activeServerIdRef.current = props.serverId;
  }, [props.serverId]);

  const forcedWipe = cachedEmpty && emptyShortcutAllowed;
  const wipe = forcedWipe || mode === "wipe";

  const handleConfirm = async (): Promise<void> => {
    const requestServerId = props.serverId;
    setLoading(true);
    await runWithFinally(
      async () => {
        const result = await props.onConfirm(
          forcedWipe ? { deleteInstallFiles: true, requireEmptyInstall: true } : { deleteInstallFiles: wipe },
        );
        if (activeServerIdRef.current !== requestServerId) return;
        if (result.ok) {
          props.onClose();
          return;
        }
        if (result.emptyWipeStale === true) {
          setEmptyShortcutAllowed(false);
          setStaleEmptyNotice(true);
          setMode("profileOnly");
        }
      },
      () => {
        if (activeServerIdRef.current === requestServerId) {
          setLoading(false);
        }
      },
    );
  };

  return (
    <AppPanelModal
      opened={props.opened}
      onClose={() => {
        if (!loading) props.onClose();
      }}
      title={`Remove server "${props.serverName}"`}
      size="md"
      footerAlign="between"
      closeOnClickOutside={!loading}
      closeOnEscape={!loading}
      withCloseButton={!loading}
      footer={
        <>
          <Button variant="default" onClick={props.onClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            color={wipe ? "red" : undefined}
            variant={wipe ? "filled" : undefined}
            loading={loading}
            onClick={() => {
              void handleConfirm();
            }}
          >
            {wipe ? "Delete everything" : "Remove from NewGen"}
          </Button>
        </>
      }
    >
      <Stack gap="sm">
        {forcedWipe ? (
          <AppAlert title="Empty install folder" variant="light" className={classes.dangerAlert} color="gray">
            This profile never received ASA files (empty folder). NewGen will remove the server and delete the empty
            install path. Import cannot adopt an empty folder later. The folder is rechecked before wipe.
          </AppAlert>
        ) : (
          <>
            {staleEmptyNotice ? (
              <AppAlert color="attention" title="Folder is no longer empty" variant="light">
                {EMPTY_WIPE_STALE_MESSAGE}
              </AppAlert>
            ) : null}

            <Radio.Group
              value={mode}
              onChange={(value) => {
                if (value === "profileOnly" || value === "wipe") {
                  setMode(value);
                }
              }}
              name="delete-server-mode"
              aria-label="Removal mode"
            >
              <div className={classes.options}>
                <Radio.Card className={classes.card} value="profileOnly" radius="md" withBorder={false}>
                  <div className={classes.cardInner}>
                    <div className={classes.titleRow}>
                      <Radio.Indicator className={classes.indicator} />
                      <div className={classes.titleText}>
                        <Text size="sm" fw={600} lh={1.35}>
                          Remove from NewGen only
                        </Text>
                      </div>
                    </div>
                    <Text size="xs" c="dimmed" lh={1.45} className={classes.description}>
                      Delete the managed profile. Keep world, configs, mods, and binaries on disk.
                    </Text>
                  </div>
                </Radio.Card>

                <Radio.Card className={classes.card} value="wipe" radius="md" withBorder={false} mod={{ danger: true }}>
                  <div className={classes.cardInner}>
                    <div className={classes.titleRow}>
                      <Radio.Indicator className={classes.indicator} />
                      <div className={classes.titleText}>
                        <Text size="sm" fw={600} lh={1.35} className={wipe ? classes.dangerTitle : undefined}>
                          Delete everything
                        </Text>
                        <Badge variant="light" color="red">
                          Danger
                        </Badge>
                      </div>
                    </div>
                    <Text size="xs" c="dimmed" lh={1.45} className={classes.description}>
                      Remove the profile and permanently wipe the install folder.
                    </Text>
                  </div>
                </Radio.Card>
              </div>
            </Radio.Group>

            {wipe ? (
              <AppAlert title="Everything will be deleted" variant="light" className={classes.dangerAlert} color="gray">
                This server in NewGen and all on-disk content (world, configs, mods, and binaries) will be deleted. This
                cannot be undone.
              </AppAlert>
            ) : (
              <AppAlert color="blue" title="Install folder will be kept" variant="light">
                NewGen stops managing this server. The ASA folder stays on disk for manual launch or a later Import
                (ready trees, or incomplete with opt-in).
              </AppAlert>
            )}
          </>
        )}

        <div>
          <Text size="xs" c="dimmed" mb={4}>
            {wipe ? "Folder that will be deleted:" : "Folder that will be kept:"}
          </Text>
          <ReadonlyPath value={props.installDir} compact />
        </div>
      </Stack>
    </AppPanelModal>
  );
}
