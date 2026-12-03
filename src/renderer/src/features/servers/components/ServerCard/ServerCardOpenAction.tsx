import type { ReactElement } from "react";
import { Button, Tooltip } from "@mantine/core";
import { ArrowSquareOut } from "@phosphor-icons/react";
import { useNewGenVisualPreferences } from "@app/NewGenVisualPreferences";
import classes from "./ServerCard.module.css";

export function ServerCardOpenAction({ onOpen }: { onOpen: () => void }): ReactElement {
  const { text } = useNewGenVisualPreferences();
  const label = text("Open", "Megnyitás");
  return (
    <Tooltip label={label} withArrow>
      <span className={classes.tooltipTarget}>
        <Button
          size="sm"
          variant="default"
          fullWidth
          leftSection={<ArrowSquareOut size={18} />}
          aria-label={label}
          onClick={onOpen}
          className={classes.iconAction}
          data-monolith-open
        >
          {label}
        </Button>
      </span>
    </Tooltip>
  );
}
