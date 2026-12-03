import { AppShell } from "@mantine/core";
import { CloseButton, Group, Stack } from "@mantine/core";
import { useShellScene } from "@app/AppProviders";
import { useNewGenVisualPreferences } from "./NewGenVisualPreferences";
import { useSidebarRail } from "@layout/useSidebarRail";
import { ChromeRailEdgeToggle } from "@ui/ChromeRailEdgeToggle/ChromeRailEdgeToggle";
import { Sidebar, type Route } from "@layout/Sidebar/Sidebar";
import { AppBusyOverlay, type AppBusyOverlayContent } from "@ui/AppBusyOverlay/AppBusyOverlay";
import { AppAlert } from "@ui/AppAlert/AppAlert";
import type { OfficialNetworkStatus } from "@shared/types";
import type { HostedResourcesHealth } from "@features/hosted-resources/model/hostedResourcesHealth";
import type { PropsWithChildren, ReactElement, ReactNode } from "react";
import classes from "./AppShellLayout.module.css";
import { NewGenAtmosphere } from "./NewGenAtmosphere";

interface Props extends PropsWithChildren {
  route: Route;
  onNavigate: (route: Route) => void;
  steamCmdDetected: boolean;
  steamCmdRunning: boolean;
  officialVersion: string | null;
  officialNetworkStatus: OfficialNetworkStatus;
  appVersion: string;
  yarkUpdateAvailableVersion?: string | null;
  onWhatsNewClick?: () => void;
  onYarkUpdateClick?: () => void;
  /** Rare app-wide hard failure only — prefer operator toasts for action results. */
  error?: string | null;
  onDismissError?: () => void;
  /** Blocks shell chrome while stop/save/backup (or similar) runs. */
  busyOverlay?: AppBusyOverlayContent | null;
  workspaceFooter?: ReactNode;
  downloadCount?: number;
  hostedResourcesHealth?: HostedResourcesHealth;
}

export function AppShellLayout({ children, ...props }: Props): ReactElement {
  const {
    error = null,
    onDismissError,
    busyOverlay = null,
    workspaceFooter,
    downloadCount,
    hostedResourcesHealth,
    ...shellProps
  } = props;
  const shellScene = useShellScene();
  const { text } = useNewGenVisualPreferences();
  const sidebarRail = useSidebarRail(212);

  return (
    <AppShell
      header={{ height: 94 }}
      padding={0}
      className={classes.shell}
      classNames={{
        header: classes.topHeader,
        main: classes.main,
      }}
    >
      {shellScene ? (
        <div className={classes.scene} data-shell-scene="">
          <div className={classes.sceneBlur} aria-hidden="true" />
          <div className={classes.sceneGrid} aria-hidden="true" />
          <div className={classes.sceneVeil} aria-hidden="true" />
        </div>
      ) : null}
      <NewGenAtmosphere enabled={true} />
      <AppShell.Header>
        <Sidebar
          {...shellProps}
          horizontal
          iconMode={sidebarRail.iconMode}
          downloadCount={downloadCount}
          hostedResourcesHealth={hostedResourcesHealth}
        />
        <ChromeRailEdgeToggle
          className={classes.topNavToggle}
          iconMode={sidebarRail.iconMode}
          onToggle={sidebarRail.toggleRail}
          expandLabel={text("Expand navigation", "Navigáció kibontása")}
          collapseLabel={text("Collapse navigation", "Navigáció összecsukása")}
        />
      </AppShell.Header>
      <AppShell.Main>
        <Stack gap={0} className={classes.content}>
          {error !== null && (
            <AppAlert color="red" radius={0} variant="light" title="Error" role="alert" withCloseButton={false}>
              <Group justify="space-between" align="center" wrap="nowrap" gap="sm">
                <span>{error}</span>
                {onDismissError !== undefined && <CloseButton aria-label="Dismiss error" onClick={onDismissError} />}
              </Group>
            </AppAlert>
          )}
          <div className={classes.mainBody}>{children}</div>
          {workspaceFooter}
        </Stack>
      </AppShell.Main>
      {busyOverlay !== null && <AppBusyOverlay content={busyOverlay} />}
    </AppShell>
  );
}
