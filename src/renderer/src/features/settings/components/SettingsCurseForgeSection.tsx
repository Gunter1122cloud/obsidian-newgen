import { useNewGenLabel } from "@app/newGenLabels";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { Alert, Button, Group, Stack, Text, TextInput, Title } from "@mantine/core";
import classes from "../SettingsPage.module.css";

export const CURSEFORGE_KEY_CHANGED = "newgen:curseforge-key-changed";

export function SettingsCurseForgeSection(): ReactElement {
  const tr = useNewGenLabel();
  const keyInput = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState<boolean | null>(null);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const result = await window.api.getCurseForgeKeyStatus();
        if (!alive) return;
        if (result.ok) {
          setActive(result.data);
          setEditing(!result.data);
        } else {
          setError(result.error);
          setEditing(true);
        }
      } catch {
        if (alive) {
          setError("Could not read CurseForge key status.");
          setEditing(true);
        }
      } finally {
        if (alive) setLoading(false);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, []);

  const change = async (remove: boolean) => {
    setBusy(true);
    setError(null);
    const input = keyInput.current;
    try {
      const key = input?.value ?? "";
      if (input) input.value = "";
      const result = remove ? await window.api.removeCurseForgeKey() : await window.api.saveCurseForgeKey(key);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setActive(result.data);
      setEditing(!result.data);
      window.dispatchEvent(new Event(CURSEFORGE_KEY_CHANGED));
    } catch {
      setError("Could not update the local CurseForge credential.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={classes.section} aria-label="CurseForge">
      <Title order={3} size="h4">
        CurseForge
      </Title>
      <Stack gap="sm">
        <Text size="sm">
          {tr("Your personal API key is stored for this Windows user only and retained across NewGen updates.")}
        </Text>
        <Text size="sm" fw={600} c={active === true ? "teal" : "dimmed"}>
          {tr(
            loading
              ? "Checking CurseForge key status..."
              : active === true
                ? "Personal CurseForge API active"
                : active === false
                  ? "No personal CurseForge API key saved"
                  : "CurseForge key status unavailable",
          )}
        </Text>
        {active === false && (
          <Text size="xs" c="dimmed">
            {tr("An existing authorized proxy can still be used until you save your own key.")}
          </Text>
        )}
        {editing && (
          <TextInput
            ref={keyInput}
            type="password"
            label={tr("CurseForge API key")}
            autoComplete="off"
            spellCheck={false}
            maxLength={1024}
            disabled={busy || loading}
          />
        )}
        <Group>
          {editing ? (
            <Button disabled={busy || loading} onClick={() => void change(false)}>
              {tr("Verify and save")}
            </Button>
          ) : active === true ? (
            <Button disabled={busy || loading} onClick={() => setEditing(true)}>
              {tr("Replace key")}
            </Button>
          ) : null}
          {active !== false && !loading && (
            <Button color="red" variant="subtle" disabled={busy} onClick={() => void change(true)}>
              {tr("Remove key")}
            </Button>
          )}
          {active === true && editing && (
            <Button
              variant="default"
              disabled={busy}
              onClick={() => {
                if (keyInput.current) keyInput.current.value = "";
                setEditing(false);
              }}
            >
              {tr("Cancel")}
            </Button>
          )}
        </Group>
        {error !== null && <Alert color="red">{tr(error)}</Alert>}
      </Stack>
    </section>
  );
}
