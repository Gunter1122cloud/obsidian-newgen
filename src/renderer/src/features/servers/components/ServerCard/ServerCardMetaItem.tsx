import { useNewGenVisualPreferences } from "@app/NewGenVisualPreferences";
import { newGenLabel } from "@app/newGenLabels";
import type { ReactElement, ReactNode } from "react";
import { WarningCircle } from "@phosphor-icons/react";
import { Text, Tooltip, type MantineColor } from "@mantine/core";
import classes from "./ServerCard.module.css";

type ServerCardMetaTone = "default" | "muted" | "ok" | "attention" | "busy" | "warn";

interface Props {
  label: string;
  icon?: ReactNode;
  value: string;
  tone?: ServerCardMetaTone;
  /** Optional non-intrusive tooltip (e.g. stale Version label explainer). */
  hint?: string | null;
  /** Hover text without the warning icon (e.g. map launch token). */
  tooltip?: string | null;
}

/** Map status tones → Mantine `c` shades (theme.colors + index). */
function toneToTextColor(tone: Exclude<ServerCardMetaTone, "warn">): MantineColor | undefined {
  switch (tone) {
    case "ok":
      return "ok.5";
    case "attention":
      return "attention.5";
    case "busy":
      return "blue.5";
    case "muted":
      return "dimmed";
    case "default":
      return undefined;
  }
}

function toneToFontWeight(tone: Exclude<ServerCardMetaTone, "warn">): number {
  switch (tone) {
    case "attention":
      return 700;
    case "ok":
    case "busy":
      return 600;
    case "default":
      return 500;
    case "muted":
      return 400;
  }
}

export function ServerCardMetaItem({
  label,
  icon,
  value,
  tone = "default",
  hint = null,
  tooltip = null,
}: Props): ReactElement {
  const { language } = useNewGenVisualPreferences();
  const valueTone = tone === "warn" ? "attention" : tone;
  const hasHint = hint != null && hint.length > 0;
  const valueText = (
    <Text
      className={classes.metaValue}
      c={toneToTextColor(valueTone)}
      fw={toneToFontWeight(valueTone)}
      display="block"
      lineClamp={1}
      fz="xs"
    >
      {value}
    </Text>
  );

  const valueRow = hasHint ? (
    <span className={classes.metaValueHint}>
      {valueText}
      <WarningCircle className={classes.metaHintIcon} size={12} weight="fill" aria-hidden />
    </span>
  ) : (
    valueText
  );

  return (
    <div
      className={classes.metaItem}
      data-meta-item
      data-meta-label={label}
      data-meta-tone={valueTone}
      data-meta-hint={hasHint ? "true" : undefined}
    >
      <Text c="dimmed" display="block" fz="xs" className={icon ? classes.telemetryLabel : undefined}>
        {icon && <span aria-hidden="true">{icon}</span>}
        {newGenLabel(label, language)}
      </Text>
      {hasHint ? (
        <Tooltip label={hint} multiline maw={260} withArrow events={{ hover: true, focus: false, touch: true }}>
          {valueRow}
        </Tooltip>
      ) : tooltip != null && tooltip.length > 0 ? (
        <Tooltip label={tooltip} withArrow>
          {valueRow}
        </Tooltip>
      ) : (
        valueRow
      )}
    </div>
  );
}
