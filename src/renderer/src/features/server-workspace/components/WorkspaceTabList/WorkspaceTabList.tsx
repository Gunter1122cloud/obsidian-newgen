import {
  Clock,
  SquaresFour,
  Database,
  FileText,
  GearSix,
  HardDrives,
  PuzzlePiece,
  Terminal,
  Wrench,
  RocketLaunch,
} from "@phosphor-icons/react";
import { useNewGenVisualPreferences } from "@app/NewGenVisualPreferences";
import { newGenLabel } from "@app/newGenLabels";
import type { ReactElement } from "react";
import { Tabs } from "@mantine/core";
import { WORKSPACE_TAB_GROUPS } from "../../model/workspaceTabGroups";
import classes from "../../ServerWorkspacePage.module.css";

const TAB_ICONS = {
  overview: SquaresFour,
  server: HardDrives,
  mods: PuzzlePiece,
  launch: RocketLaunch,
  iniFiles: GearSix,
  backups: Database,
  logs: FileText,
  rcon: Terminal,
  maintenance: Clock,
  asaApi: Wrench,
};

export function WorkspaceTabList(): ReactElement {
  const { language } = useNewGenVisualPreferences();
  return (
    <div className={classes.tabChrome}>
      <Tabs.List className={classes.tabList} aria-label={newGenLabel("Workspace tabs", language)}>
        {WORKSPACE_TAB_GROUPS.map((group) => (
          <div className={classes.tabGroup} key={group.id} role="presentation">
            <span className={classes.tabGroupLabel} aria-hidden="true">
              {newGenLabel(group.label, language)}
            </span>
            <div className={classes.tabGroupItems} role="presentation">
              {group.tabs.map((tab) => {
                const Icon = TAB_ICONS[tab.value];
                return (
                  <Tabs.Tab key={tab.value} value={tab.value} leftSection={<Icon size={16} aria-hidden />}>
                    {newGenLabel(tab.label, language)}
                  </Tabs.Tab>
                );
              })}
            </div>
          </div>
        ))}
      </Tabs.List>
    </div>
  );
}
