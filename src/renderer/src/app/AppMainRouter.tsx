import type { ReactElement } from "react";
import type { HostedResourceReferenceDto } from "@shared/ipc";
import { AppFormOverlays } from "@app/AppFormOverlays";
import { AppRouterPages } from "@app/AppRouterPages";
import { AppWorkspaceOverlay } from "@app/AppWorkspaceOverlay";
import type { AppShellChromeProps } from "@app/appShellChrome";
import type {
  AppFleetSlice,
  AppLifecycleSlice,
  AppNavigationSlice,
  AppOverviewSlice,
  AppRconSlice,
  AppSettingsSlice,
  AppShellChromeInputs,
  AppSteamCmdSlice,
} from "@app/model/appMainRouterSlices";

/** Stable identity so a missing summary does not re-create the prop on every render. */
const EMPTY_HOSTED_RESOURCE_REFERENCES_BY_SERVER: Map<string, HostedResourceReferenceDto[]> = new Map();

export interface AppMainRouterProps {
  navigation: AppNavigationSlice;
  fleet: AppFleetSlice;
  lifecycle: AppLifecycleSlice;
  rcon: AppRconSlice;
  steamCmd: AppSteamCmdSlice;
  overview: AppOverviewSlice;
  settings: AppSettingsSlice;
  chrome: AppShellChromeInputs;
}

function buildShellChrome(
  navigation: AppNavigationSlice,
  steamCmd: AppSteamCmdSlice,
  chrome: AppShellChromeInputs,
): AppShellChromeProps {
  return {
    navigate: navigation.navigate,
    steamCmdDetected: steamCmd.steamCmdStatus?.detected === true,
    steamCmdRunning: steamCmd.steamCmdBusy,
    officialVersion: chrome.officialVersion,
    officialNetworkStatus: chrome.officialNetworkStatus,
    newGenUpdateAvailableVersion: chrome.newGenUpdateAvailableVersion,
    onWhatsNewClick: chrome.onWhatsNewClick,
    onNewGenUpdateClick: chrome.onNewGenUpdateClick,
    busyOverlay: chrome.stopBusyOverlay,
    downloadCount: chrome.downloadCount,
    workspaceFooter: chrome.downloadsWorkspaceFooter,
    hostedResourcesHealth: chrome.hostedResourcesHealth,
    hostedResourceReferencesByServerId: chrome.hostedResourceReferencesByServerId,
  };
}

export function AppMainRouter(props: AppMainRouterProps): ReactElement {
  const { navigation, fleet, lifecycle, rcon, steamCmd, overview, settings, chrome } = props;
  const shell = buildShellChrome(navigation, steamCmd, chrome);

  if (navigation.overlay?.kind === "workspace") {
    return (
      <AppWorkspaceOverlay
        shell={shell}
        overlay={navigation.overlay}
        setOverlay={navigation.setOverlay}
        fleet={fleet}
        lifecycle={lifecycle}
        rcon={rcon}
        steamCmd={steamCmd}
        registerOverlayLeaveGuard={navigation.registerOverlayLeaveGuard}
        onStatusPanelVisibleChange={navigation.onWorkspaceStatusPanelVisibleChange}
        hostedResourceReferencesByServerId={
          shell.hostedResourceReferencesByServerId ?? EMPTY_HOSTED_RESOURCE_REFERENCES_BY_SERVER
        }
      />
    );
  }

  if (navigation.overlay?.kind === "create" || navigation.overlay?.kind === "edit") {
    return (
      <AppFormOverlays
        shell={shell}
        overlay={navigation.overlay}
        setOverlay={navigation.setOverlay}
        navigate={navigation.navigate}
        fleet={fleet}
        settings={settings}
        registerOverlayLeaveGuard={navigation.registerOverlayLeaveGuard}
        runWithOverlayLeaveGuard={navigation.runWithOverlayLeaveGuard}
        consumePendingSetupCluster={navigation.consumePendingSetupCluster}
        clearOverviewSearch={() => overview.setSearch("")}
      />
    );
  }

  return (
    <AppRouterPages
      shell={shell}
      route={navigation.route}
      setOverlay={navigation.setOverlay}
      fleet={fleet}
      lifecycle={lifecycle}
      rcon={rcon}
      steamCmd={steamCmd}
      overview={overview}
      settings={settings}
    />
  );
}
