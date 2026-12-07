import { Button, Group, List, Text } from "@mantine/core";
import type { ServerProfile } from "@shared/types";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { importChoiceIdentity, planAdoptExternalIni, serverToProfileInput } from "@shared/ini/ini-import-adopt";
import {
  buildIniImportCompatibilityReport,
  formatIniImportKeptSummary,
  formatIniImportReplacement,
  type IniImportCompatibilityReport,
} from "@shared/ini/ini-import-compatibility";
import { AppAlert } from "@ui/AppAlert/AppAlert";

/**
 * Asks whether to keep values that look edited outside the existing profile, or discard them.
 * Adopting the INI checks port clashes with other servers. Does not block Start (#682).
 */
export function ImportCompatibilityReport(props: {
  server: ServerProfile;
  servers: ServerProfile[];
  profileDirty?: boolean;
  /** This profile identity was just chosen. A form remount must not read the file again. */
  choiceSettled?: boolean;
  onChoiceSettled?: (identity: string) => void;
  onUpdated?: () => void;
}): ReactElement | null {
  const { server, servers, profileDirty = false, choiceSettled = false, onChoiceSettled, onUpdated } = props;
  const [report, setReport] = useState<IniImportCompatibilityReport | null>(null);
  const [pending, setPending] = useState<"file" | "profile" | null>(null);
  const pendingRef = useRef<"file" | "profile" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  /** Hide after a choice. Profile save writes the INI without waiting, so a re-read can still see the old file. */
  const [resolved, setResolved] = useState(choiceSettled);
  /** Bumps when live GUS is healed after ready so the banner re-reads disk. */
  const [iniEpoch, setIniEpoch] = useState(0);

  useEffect(() => {
    return window.api.onServerIniChanged((event) => {
      if (event.serverId !== server.id) return;
      setIniEpoch((value) => value + 1);
    });
  }, [server.id]);

  useEffect(() => {
    if (choiceSettled) {
      setResolved(true);
      return;
    }
    let cancelled = false;
    setReport(null);
    setActionError(null);
    setResolved(false);
    void window.api
      .readServerIni(server.id)
      .then((result) => {
        if (cancelled || !result.ok) return;
        setReport(
          buildIniImportCompatibilityReport(
            {
              sessionName: server.sessionName,
              gamePort: server.gamePort,
              queryPort: server.queryPort,
              rconPort: server.rconPort,
              adminPassword: server.adminPassword,
              serverPassword: server.serverPassword,
            },
            result.data.payload,
          ),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    server.id,
    server.sessionName,
    server.gamePort,
    server.queryPort,
    server.rconPort,
    server.adminPassword,
    server.serverPassword,
    choiceSettled,
    iniEpoch,
  ]);

  if (resolved || report === null || report.replacements.length === 0) return null;
  const kept = formatIniImportKeptSummary(report);

  const apply = async (input: ReturnType<typeof serverToProfileInput>, which: "file" | "profile"): Promise<void> => {
    if (pendingRef.current !== null) return;
    pendingRef.current = which;
    setPending(which);
    setActionError(null);
    try {
      // Identity-only patch: the rest of the profile may have changed since
      // this snapshot (launch autosave, mods), so it is not rewritten (N-L11).
      const result = await window.api.updateServerPatch(server.id, {
        group: "identity",
        sessionName: input.sessionName,
        gamePort: input.gamePort,
        queryPort: input.queryPort,
        rconPort: input.rconPort,
        adminPassword: input.adminPassword,
        serverPassword: input.serverPassword,
      });
      if (!result.ok) {
        setActionError(result.error ?? "Could not update the server");
        return;
      }
      onChoiceSettled?.(importChoiceIdentity(server.id, input));
      setResolved(true);
      onUpdated?.();
    } catch {
      setActionError("Could not update the server");
    } finally {
      pendingRef.current = null;
      setPending(null);
    }
  };

  const updateFromFile = (): void => {
    if (profileDirty) {
      setActionError("Save or cancel the edits on this form first.");
      return;
    }
    const plan = planAdoptExternalIni(server, servers, report);
    if (!plan.ok) {
      setActionError(plan.reason);
      return;
    }
    void apply(plan.input, "file");
  };

  const discard = (): void => {
    if (profileDirty) {
      setActionError("Save or cancel the edits on this form first.");
      return;
    }
    void apply(serverToProfileInput(server), "profile");
  };

  return (
    <AppAlert color="blue" title="Choose which values to keep" data-import-compatibility-report>
      <Text size="sm">
        GameUserSettings.ini has values that differ from this server&apos;s saved profile. Choose which values to keep:
      </Text>
      <List size="sm" mt="xs">
        {report.replacements.map((field) => (
          <List.Item key={field.id}>
            {formatIniImportReplacement(field)
              .split("\n")
              .map((line, index) => (
                <Text key={`${field.id}-${index}`} size="sm">
                  {line}
                </Text>
              ))}
          </List.Item>
        ))}
      </List>
      {kept !== null ? (
        <Text size="sm" mt="xs">
          {kept}
        </Text>
      ) : null}
      {actionError !== null ? (
        <Text size="sm" c="red" mt="xs">
          {actionError}
        </Text>
      ) : null}
      <Group gap="xs" mt="sm">
        <Button
          size="xs"
          loading={pending === "file"}
          disabled={pending !== null || profileDirty}
          title={profileDirty ? "Save or cancel the edits on this form first." : undefined}
          onClick={updateFromFile}
        >
          Use file values
        </Button>
        <Button
          size="xs"
          variant="default"
          loading={pending === "profile"}
          disabled={pending !== null || profileDirty}
          title={profileDirty ? "Save or cancel the edits on this form first." : undefined}
          onClick={discard}
        >
          Keep profile values
        </Button>
      </Group>
    </AppAlert>
  );
}
