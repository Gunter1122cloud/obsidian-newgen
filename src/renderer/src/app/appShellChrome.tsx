import { APP_VERSION } from "@shared/app-version";
import type { OfficialNetworkStatus } from "@shared/types";
import type { ReactElement, ReactNode } from "react";
import { AppShellLayout } from "@app/AppShellLayout";
import type { Route } from "@layout/Sidebar/Sidebar";
import type { HostedResourceReferenceDto } from "@shared/ipc";
import type { HostedResourcesHealth } from "@features/hosted-resources/model/hostedResourcesHealth";
import type { AppBusyOverlayContent } from "@ui/AppBusyOverlay/AppBusyOverlay";

export interface AppShellChromeProps {
  navigate: (next: Route) => void;
  steamCmdDetected: boolean;
  steamCmdRunning: boolean;
  officialVersion: string | null;
  officialNetworkStatus: OfficialNetworkStatus;
  newGenUpdateAvailableVersion: string | null;
  onWhatsNewClick: () => void;
  onNewGenUpdateClick: () => void;
  busyOverlay: AppBusyOverlayContent | null;
  downloadCount: number;
  workspaceFooter: ReactNode;
  hostedResourcesHealth?: HostedResourcesHealth;
  hostedResourceReferencesByServerId?: Map<string, HostedResourceReferenceDto[]>;
}

export function AppShellWithChrome(props: { shell: AppShellChromeProps; children: ReactNode }): ReactElement {
  const { shell, children } = props;
  return (
    <AppShellLayout
      route="overview"
      onNavigate={shell.navigate}
      steamCmdDetected={shell.steamCmdDetected}
      steamCmdRunning={shell.steamCmdRunning}
      officialVersion={shell.officialVersion}
      officialNetworkStatus={shell.officialNetworkStatus}
      appVersion={APP_VERSION}
      newGenUpdateAvailableVersion={shell.newGenUpdateAvailableVersion}
      onWhatsNewClick={shell.onWhatsNewClick}
      onNewGenUpdateClick={shell.onNewGenUpdateClick}
      busyOverlay={shell.busyOverlay}
      downloadCount={shell.downloadCount}
      workspaceFooter={shell.workspaceFooter}
      hostedResourcesHealth={shell.hostedResourcesHealth}
    >
      {children}
    </AppShellLayout>
  );
}
