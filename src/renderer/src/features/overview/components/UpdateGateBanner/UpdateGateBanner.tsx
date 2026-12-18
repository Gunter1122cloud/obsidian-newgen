import type { ReactElement } from "react";
import { useCallback, useEffect, useState } from "react";
import { Button, Group, Text } from "@mantine/core";
import { useNewGenLabel } from "@app/newGenLabels";
import { AppAlert } from "@ui/AppAlert/AppAlert";
import type { UpdateGateStatus } from "@shared/maintenance/update-gate";
import { updateGateView } from "./updateGateModel";

const POLL_MS = 60_000;

/** Canary update gate (#11) state; renders nothing when the gate is not set up. */
export function UpdateGateBanner(): ReactElement | null {
  const tr = useNewGenLabel();
  const [status, setStatus] = useState<UpdateGateStatus | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await window.api.updateGateStatus();
      if (result.ok) setStatus(result.data);
    } catch {
      // No gate data this round (bridge not ready); the next poll tries again.
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  if (status === null) return null;
  const view = updateGateView(status);

  const release = async () => {
    if (status.build === null) return;
    setReleasing(true);
    setError(null);
    const result = await window.api.releaseUpdateGate(status.build);
    setReleasing(false);
    setConfirming(false);
    if (result.ok) setStatus(result.data);
    else setError(result.error ?? "Could not release the update gate");
  };

  return (
    <AppAlert color={view.color} title={tr("Update gate")} data-update-gate>
      <Group justify="space-between" align="center" wrap="wrap" gap="sm">
        <div>
          <Text size="sm">{tr(view.headline).replace("{canary}", view.canary).replace("{build}", view.build)}</Text>
          {status.lastError !== null && (
            <Text size="xs" c="dimmed">
              {status.lastError}
            </Text>
          )}
          {error !== null && (
            <Text size="xs" c="red">
              {error}
            </Text>
          )}
        </div>
        {view.canRelease && (
          <Button
            size="xs"
            variant={confirming ? "filled" : "default"}
            color={confirming ? "red" : undefined}
            loading={releasing}
            onClick={() => (confirming ? void release() : setConfirming(true))}
          >
            {confirming ? tr("Click again to let every map update") : tr("Release update by hand")}
          </Button>
        )}
      </Group>
    </AppAlert>
  );
}
