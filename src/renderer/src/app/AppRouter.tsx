import { PlaceholderPage } from "@ui/PlaceholderPage/PlaceholderPage";
import type { AppBusyOverlayContent } from "@ui/AppBusyOverlay/AppBusyOverlay";
import { AppShellLayout } from "./AppShellLayout";
import type { Route } from "@layout/Sidebar/Sidebar";
import type { OfficialNetworkStatus } from "@shared/types";
import type { HostedResourcesHealth } from "@features/hosted-resources/model/hostedResourcesHealth";
import type { ReactNode, ReactElement } from "react";

interface OverviewSlot {
  page: ReactNode;
}

interface LogsSlot {
  page: ReactNode;
}

interface BackupsSlot {
  page: ReactNode;
}

interface ClustersSlot {
  page: ReactNode;
}

interface SettingsSlot {
  page: ReactNode;
}

interface DownloadsSlot {
  page: ReactNode;
}

interface HostedResourcesSlot {
  page: ReactNode;
}

interface Props {
  route: Route;
  appVersion: string;
  officialVersion: string | null;
  officialNetworkStatus: OfficialNetworkStatus;
  steamCmdDetected: boolean;
  steamCmdRunning: boolean;
  onNavigate: (route: Route) => void;
  newGenUpdateAvailableVersion?: string | null;
  onWhatsNewClick?: () => void;
  onNewGenUpdateClick?: () => void;
  overview: OverviewSlot | null;
  downloads: DownloadsSlot | null;
  clusters: ClustersSlot | null;
  logs: LogsSlot | null;
  backups: BackupsSlot | null;
  settings: SettingsSlot | null;
  hostedResources: HostedResourcesSlot | null;
  error?: string | null;
  onDismissError?: () => void;
  busyOverlay?: AppBusyOverlayContent | null;
  workspaceFooter?: ReactNode;
  downloadCount?: number;
  hostedResourcesHealth?: HostedResourcesHealth;
}

export function AppRouter(props: Props): ReactElement {
  const content = (() => {
    switch (props.route) {
      case "overview":
        return props.overview?.page ?? <PlaceholderPage title="Servers" />;
      case "downloads":
        return props.downloads?.page ?? <PlaceholderPage title="Downloads" />;
      case "clusters":
        return props.clusters?.page ?? <PlaceholderPage title="Clusters" />;
      case "backups":
        return props.backups?.page ?? <PlaceholderPage title="Backups" />;
      case "logs":
        return props.logs?.page ?? <PlaceholderPage title="Logs" />;
      case "settings":
        return props.settings?.page ?? <PlaceholderPage title="Settings" />;
      case "hostedResources":
        return props.hostedResources?.page ?? <PlaceholderPage title="Hosted Resources" />;
      default:
        return null;
    }
  })();

  return (
    <AppShellLayout
      route={props.route}
      onNavigate={props.onNavigate}
      steamCmdDetected={props.steamCmdDetected}
      steamCmdRunning={props.steamCmdRunning}
      officialVersion={props.officialVersion}
      officialNetworkStatus={props.officialNetworkStatus}
      appVersion={props.appVersion}
      newGenUpdateAvailableVersion={props.newGenUpdateAvailableVersion}
      onWhatsNewClick={props.onWhatsNewClick}
      onNewGenUpdateClick={props.onNewGenUpdateClick}
      error={props.error}
      onDismissError={props.onDismissError}
      busyOverlay={props.busyOverlay}
      workspaceFooter={props.workspaceFooter}
      downloadCount={props.downloadCount}
      hostedResourcesHealth={props.hostedResourcesHealth}
    >
      {content}
    </AppShellLayout>
  );
}
