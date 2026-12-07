import type { ReactElement } from "react";
import {
  ArrowCircleUp,
  Broadcast,
  Circle,
  DownloadSimple,
  FileText,
  GearSix,
  HardDrives,
  Info,
  ShareNetwork,
  SignOut,
  SquaresFour,
} from "@phosphor-icons/react";
import {
  ActionIcon,
  Badge,
  Button,
  Divider,
  Group,
  NavLink,
  Popover,
  Stack as MantineStack,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { useUiDensity } from "@app/AppProviders";
import { useNewGenVisualPreferences } from "@app/NewGenVisualPreferences";
import type { OfficialNetworkStatus } from "@shared/types";
import type { HostedResourcesHealth } from "@features/hosted-resources/model/hostedResourcesHealth";
import { Fragment } from "react";
import obsidianLogo from "../../assets/brand/obsidian-logo.svg";
import monolithMark from "../../assets/brand/monolith-mark.svg";
import classes from "./Sidebar.module.css";

export type Route = "overview" | "downloads" | "clusters" | "backups" | "logs" | "hostedResources" | "settings";

interface NavItem {
  id: Route;
  label: string;
  icon: typeof HardDrives;
  /** Renders an Experimental chip (default-off experiment). */
  experimental?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: "overview", label: "Servers", icon: SquaresFour },
  { id: "clusters", label: "Clusters", icon: ShareNetwork },
  { id: "downloads", label: "Downloads", icon: DownloadSimple },
  { id: "backups", label: "Backups", icon: HardDrives },
  { id: "logs", label: "Logs", icon: FileText },
  {
    id: "hostedResources",
    label: "Hosted Resources",
    icon: Broadcast,
    experimental: true,
  },
  { id: "settings", label: "Settings", icon: GearSix },
];

/** Operator-facing hover copy for sidebar Quit (#532). */
export const QUIT_YARK_TOOLTIP = "Close Obsidian and choose whether to leave servers running.";

interface Props {
  route: Route;
  onNavigate: (route: Route) => void;
  steamCmdDetected: boolean;
  steamCmdRunning: boolean;
  officialVersion: string | null;
  officialNetworkStatus: OfficialNetworkStatus;
  appVersion: string;
  /** When set, show the update icon next to the version label. */
  yarkUpdateAvailableVersion?: string | null;
  /** Opens What's new — wired only to the `vX.Y.Z` text, not the full row. */
  onWhatsNewClick?: () => void;
  /** Opens Settings → About — wired only to the update icon. */
  onYarkUpdateClick?: () => void;
  /** Icon-only chrome rail (#107 recipe). */
  iconMode?: boolean;
  horizontal?: boolean;
  downloadCount?: number;
  hostedResourcesHealth?: HostedResourcesHealth;
}

function officialVersionTooltip(version: string | null, networkStatus: OfficialNetworkStatus): string {
  if (networkStatus === "deploying" && version !== null) {
    return `Wildcard is deploying version ${version}.`;
  }
  if (networkStatus === "offline" && version !== null) {
    return `Official network reports Offline (v${version}).`;
  }
  if (networkStatus === "offline") {
    return "Official network reports Offline.";
  }
  return "ARK Official Server Network";
}

function SidebarStatusContent({ props, steamCmdLabel }: { props: Props; steamCmdLabel: string }): ReactElement {
  const { text } = useNewGenVisualPreferences();
  const compact = useUiDensity() === "compact";
  const iconMode = props.iconMode === true;
  // Keep secondary sidebar copy readable in Compact without enlarging Comfortable.
  const metadataTextSize = compact ? "sm" : "xs";
  const versionTextSize = compact ? "md" : "sm";
  const deploying = props.officialNetworkStatus === "deploying";
  const offline = props.officialNetworkStatus === "offline";
  const versionToneClass = deploying
    ? classes.versionValueDeploying
    : offline
      ? classes.versionValueOffline
      : classes.versionValue;
  const statusDotClass = deploying ? classes.deployingDot : offline ? classes.badDot : classes.okDot;

  /** Hardcoded lg/md → compact md|sm, else lg|md (#233). */
  const steamCmdIconSize = compact ? "md" : "lg";
  const steamCmdButtonSize = compact ? "sm" : "md";

  const versionTooltip = officialVersionTooltip(props.officialVersion, props.officialNetworkStatus);
  const updateAvailable = props.yarkUpdateAvailableVersion != null && props.yarkUpdateAvailableVersion !== "";
  const versionLabel = (
    <Text
      size={metadataTextSize}
      c={updateAvailable ? undefined : "dimmed"}
      className={updateAvailable ? classes.appVersionUpdateText : undefined}
      component="span"
    >
      v{props.appVersion}
    </Text>
  );

  return (
    <>
      {iconMode ? (
        <Tooltip label={steamCmdLabel} position="right" withArrow>
          <ActionIcon
            variant="subtle"
            size={steamCmdIconSize}
            aria-label={steamCmdLabel}
            className={classes.steamCmdIcon}
            onClick={() => props.onNavigate("settings")}
          >
            <Circle
              size={compact ? 10 : 12}
              weight="fill"
              className={props.steamCmdDetected ? classes.okDot : classes.badDot}
            />
          </ActionIcon>
        </Tooltip>
      ) : (
        <Button
          size={steamCmdButtonSize}
          variant="subtle"
          justify="center"
          leftSection={
            <Circle
              size={compact ? 10 : 12}
              weight="fill"
              className={props.steamCmdDetected ? classes.okDot : classes.badDot}
            />
          }
          className={classes.steamCmdButton}
          onClick={() => props.onNavigate("settings")}
        >
          {steamCmdLabel}
        </Button>
      )}

      {!iconMode && (
        <div className={classes.versionChip}>
          <Tooltip label={text("ARK Official Server Network", "Hivatalos ARK szerverhálózat")} position="right">
            <Text size={metadataTextSize} fw={600} ta="center" className={classes.versionLabel}>
              {text("ARK official version", "Hivatalos ARK-verzió")}
            </Text>
          </Tooltip>
          <div className={classes.versionRow}>
            <Tooltip
              label={versionTooltip}
              multiline={deploying || offline}
              w={deploying || offline ? 260 : undefined}
              position="right"
            >
              <Group gap={6} wrap="nowrap" justify="center">
                {(deploying || offline) && (
                  <Circle
                    size={compact ? 8 : 9}
                    weight="fill"
                    className={statusDotClass}
                    aria-label={deploying ? "Official network deploying" : "Official network offline"}
                  />
                )}
                <Text size={versionTextSize} ta="center" className={versionToneClass}>
                  {props.officialVersion ?? "Not detected"}
                </Text>
              </Group>
            </Tooltip>
          </div>
        </div>
      )}

      <div className={classes.sidebarFooter}>
        {iconMode ? (
          <Group gap={4} wrap="nowrap" justify="center" className={classes.appVersionRow}>
            {updateAvailable && props.onYarkUpdateClick !== undefined && (
              <Tooltip
                label={`Update ${props.yarkUpdateAvailableVersion} available – open Settings`}
                position="right"
                withArrow
              >
                <UnstyledButton
                  className={classes.appVersionUpdateIconBtn}
                  onClick={props.onYarkUpdateClick}
                  aria-label={`Obsidian update available, version ${props.yarkUpdateAvailableVersion}`}
                  data-yark-update-version
                >
                  <ArrowCircleUp
                    size={compact ? 12 : 14}
                    weight="bold"
                    className={classes.appVersionUpdateIcon}
                    aria-hidden
                  />
                </UnstyledButton>
              </Tooltip>
            )}
            {props.onWhatsNewClick !== undefined ? (
              <Tooltip label={`Obsidian v${props.appVersion} – What's new`} position="right" withArrow>
                <UnstyledButton
                  className={updateAvailable ? classes.appVersionLabelUpdate : classes.appVersionLabelRail}
                  onClick={props.onWhatsNewClick}
                  aria-label={`What's new in Obsidian v${props.appVersion}`}
                  data-yark-app-version
                >
                  {versionLabel}
                </UnstyledButton>
              </Tooltip>
            ) : (
              <Text size={metadataTextSize} c="dimmed" data-yark-app-version className={classes.appVersionLabelRail}>
                v{props.appVersion}
              </Text>
            )}
          </Group>
        ) : (
          <Group gap={5} wrap="nowrap" justify="center" className={classes.appVersionRow}>
            {updateAvailable && props.onYarkUpdateClick !== undefined && (
              <Tooltip
                label={`Obsidian update available (v${props.yarkUpdateAvailableVersion}) – open Settings to update`}
                multiline
                w={220}
                position="right"
              >
                <UnstyledButton
                  className={classes.appVersionUpdateIconBtn}
                  onClick={props.onYarkUpdateClick}
                  aria-label={`Obsidian update available, version ${props.yarkUpdateAvailableVersion}`}
                  data-yark-update-version
                >
                  <ArrowCircleUp
                    size={compact ? 13 : 15}
                    weight="bold"
                    className={classes.appVersionUpdateIcon}
                    aria-hidden
                  />
                </UnstyledButton>
              </Tooltip>
            )}
            {props.onWhatsNewClick !== undefined ? (
              <Tooltip label="What's new in this version" position="right">
                <UnstyledButton
                  className={updateAvailable ? classes.appVersionLabelUpdate : classes.appVersionLabel}
                  onClick={props.onWhatsNewClick}
                  aria-label={`What's new in Obsidian v${props.appVersion}`}
                  data-yark-app-version
                >
                  {versionLabel}
                </UnstyledButton>
              </Tooltip>
            ) : (
              <Text size={metadataTextSize} c="dimmed" data-yark-app-version className={classes.appVersionLabel}>
                v{props.appVersion}
              </Text>
            )}
          </Group>
        )}

        <div className={classes.quitControl}>
          <Tooltip label={QUIT_YARK_TOOLTIP} multiline w={260} position="right" withArrow openDelay={200}>
            {iconMode ? (
              <ActionIcon
                variant="subtle"
                size={steamCmdIconSize}
                aria-label={text("Quit Obsidian", "Kilépés a NewGenből")}
                className={classes.quitIcon}
                data-yark-quit
                onClick={() => {
                  void window.api.quitApp();
                }}
              >
                <SignOut size={compact ? 14 : 16} weight="regular" aria-hidden />
              </ActionIcon>
            ) : (
              <Button
                size={compact ? "xs" : "sm"}
                variant="subtle"
                justify="center"
                fullWidth
                leftSection={<SignOut size={compact ? 14 : 16} weight="regular" aria-hidden />}
                className={classes.quitButton}
                data-yark-quit
                onClick={() => {
                  void window.api.quitApp();
                }}
              >
                {text("Quit Obsidian", "Kilépés a NewGenből")}
              </Button>
            )}
          </Tooltip>
        </div>
      </div>
    </>
  );
}

export function Sidebar(props: Props): ReactElement {
  const density = useUiDensity();
  const { text } = useNewGenVisualPreferences();
  const labels: Record<Route, string> = {
    overview: "Szerverek",
    clusters: "Klaszterek",
    downloads: "Letöltések",
    backups: "Mentések",
    logs: "Naplók",
    hostedResources: "Erőforrások",
    settings: "Beállítások",
  };
  const compact = density === "compact";
  const iconMode = props.iconMode === true;
  const navIconSize = props.horizontal ? 30 : compact ? 19 : 21;
  const steamCmdLabel = !props.steamCmdDetected
    ? text("SteamCMD missing", "SteamCMD hiányzik")
    : props.steamCmdRunning
      ? text("SteamCMD busy", "SteamCMD foglalt")
      : text("SteamCMD ready", "SteamCMD kész");
  const hostedResourcesHealth = props.hostedResourcesHealth ?? "neutral";
  // Label only: the icon colour comes from `hostedResourcesIconColor` below, so keeping a
  // second colour map here would just invite the two to drift apart.
  const hostedResourcesHealthLabel = {
    neutral: "Hosted Resources health not checked",
    healthy: "Hosted Resources healthy",
    warning: "Hosted Resources need attention",
    error: "Hosted Resources unavailable",
  }[hostedResourcesHealth];
  const hostedResourcesIconColor = {
    neutral: undefined,
    healthy: "var(--app-color-ok)",
    warning: "var(--app-color-attention)",
    error: "var(--app-color-danger-bright)",
  }[hostedResourcesHealth];

  return (
    <MantineStack
      gap={compact ? "sm" : "md"}
      align={iconMode ? "center" : undefined}
      className={classes.sidebar}
      data-icon-mode={iconMode || undefined}
      data-monolith-topnav={props.horizontal || undefined}
    >
      <div className={classes.brandRow}>
        <Tooltip
          label={text("Quick jump · Ctrl+K", "Gyors navigáció · Ctrl+K")}
          position="right"
          withArrow
          openDelay={200}
        >
          <div className={classes.brand}>
            <img
              src={props.horizontal ? monolithMark : obsidianLogo}
              alt="Obsidian Command NewGen"
              className={classes.brandLockup}
              draggable={false}
            />
            {!iconMode && (
              <div className={classes.brandCopy}>
                <strong>{props.horizontal ? "OBSIDIAN" : "NewGen"}</strong>
                <span>{props.horizontal ? "NEWGEN" : text("Server management", "Szerverkezelés")}</span>
              </div>
            )}
            {props.horizontal && !iconMode && <span className={classes.edition}>MONOLITH V3</span>}
          </div>
        </Tooltip>
      </div>

      <MantineStack
        gap={compact ? "xxs" : "xs"}
        align={iconMode ? "center" : undefined}
        className={classes.nav}
        data-monolith-nav={props.horizontal || undefined}
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = item.id === props.route;
          const downloads = item.id === "downloads" ? (props.downloadCount ?? 0) : 0;
          /* Icon-only mode has no room for a right section: the Experimental badge pushed
           * the icon off-centre, and the tooltip already carries the label. */
          const rightSection = iconMode ? undefined : downloads > 0 ? (
            <Text component="span" size="xs" fw={600} c="blue" aria-label={`${downloads} downloads`}>
              {downloads}
            </Text>
          ) : item.experimental === true && !props.horizontal ? (
            <Badge variant="light" color="gray" radius="sm" title={text("Experimental", "Kísérleti")}>
              {text("Experimental", "Kísérleti")}
            </Badge>
          ) : undefined;
          const itemTooltip =
            item.id === "hostedResources"
              ? props.horizontal
                ? `${text("Experimental", "Kísérleti")} · ${hostedResourcesHealthLabel}`
                : hostedResourcesHealthLabel
              : text(item.label, labels[item.id]);
          const label =
            props.horizontal && item.id === "hostedResources"
              ? text("Resources", "Erőforrások")
              : text(item.label, labels[item.id]);
          const icon = (
            <Icon
              size={navIconSize}
              weight={active ? "duotone" : "regular"}
              color={item.id === "hostedResources" ? hostedResourcesIconColor : undefined}
            />
          );
          const link = (
            <NavLink
              component="button"
              type="button"
              active={active}
              label={iconMode ? undefined : label}
              aria-label={text(item.label, labels[item.id])}
              leftSection={
                // Icon rail wraps the whole link in a tooltip below; nesting another here
                // would stack two tooltips on the same hover. The horizontal bar prints the
                // label under the icon, so an icon tooltip there would cover that label.
                iconMode || props.horizontal ? (
                  icon
                ) : (
                  <Tooltip
                    label={itemTooltip}
                    position={props.horizontal ? "bottom" : "right"}
                    withArrow
                    openDelay={200}
                  >
                    {icon}
                  </Tooltip>
                )
              }
              rightSection={rightSection}
              className={classes.navLink}
              onClick={() => props.onNavigate(item.id)}
            />
          );
          if (props.horizontal && !iconMode) {
            // Only Resources has more to say than its visible label (experimental + health);
            // open it below the whole tab so it never covers the label.
            return item.id === "hostedResources" ? (
              <Tooltip key={item.id} label={itemTooltip} position="bottom" withArrow openDelay={300} offset={6}>
                {link}
              </Tooltip>
            ) : (
              <Fragment key={item.id}>{link}</Fragment>
            );
          }
          if (!iconMode) {
            return (
              <Fragment key={item.id}>
                {item.id === "overview" && <div className={classes.navGroupLabel}>{text("Manage", "Kezelés")}</div>}
                {item.id === "downloads" && (
                  <div className={classes.navGroupLabel}>{text("Operations", "Műveletek")}</div>
                )}
                {item.id === "settings" && <div className={classes.navGroupLabel}>{text("System", "Rendszer")}</div>}
                {link}
              </Fragment>
            );
          }
          return (
            <Tooltip key={item.id} label={itemTooltip} position="right" withArrow openDelay={200}>
              {link}
            </Tooltip>
          );
        })}
      </MantineStack>

      <Divider className={classes.rule} />

      {props.horizontal ? (
        <Popover position="bottom-end" shadow="lg" width={286} withinPortal>
          <Popover.Target>
            <ActionIcon
              className={classes.statusTrigger}
              variant="subtle"
              size="lg"
              aria-label={text("System status and app controls", "Rendszerállapot és alkalmazásvezérlés")}
              title={steamCmdLabel}
            >
              <Info size={23} />
              <span className={props.steamCmdDetected ? classes.okDot : classes.badDot}>●</span>
            </ActionIcon>
          </Popover.Target>
          <Popover.Dropdown className={classes.statusPopover}>
            <SidebarStatusContent props={props} steamCmdLabel={steamCmdLabel} />
          </Popover.Dropdown>
        </Popover>
      ) : (
        <SidebarStatusContent props={props} steamCmdLabel={steamCmdLabel} />
      )}
    </MantineStack>
  );
}
