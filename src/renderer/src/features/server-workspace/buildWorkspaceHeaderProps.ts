import type { ComponentProps } from "react";
import type { ServerInstallationInfo, ServerProfile, ServerRuntimeInfo } from "@shared/types";
import type { WorkspaceHeader } from "./components/WorkspaceHeader/WorkspaceHeader";
import type { ServerWorkspacePageProps } from "./serverWorkspacePageProps";

type HeaderProps = ComponentProps<typeof WorkspaceHeader>;
type HeaderPresentation = Pick<
  HeaderProps,
  | "filesJobActive"
  | "filesJobReason"
  | "onOpenServerSwitcher"
  | "onOpenServerActions"
  | "onOpenJoinInfo"
  | "joinCommand"
  | "onCopyJoinCommand"
  | "onCopySessionName"
  | "commandOverview"
>;

/** Bind existing page commands to the selected map. Presentation only. */
export function buildWorkspaceHeaderProps(
  props: ServerWorkspacePageProps,
  server: ServerProfile,
  runtime: ServerRuntimeInfo | null,
  installation: ServerInstallationInfo | null,
  presentation: HeaderPresentation,
): HeaderProps {
  return {
    ...presentation,
    server,
    runtime,
    installation,
    startBusy: props.startBusy === true,
    onStart: () => props.onStartServer(server.id),
    onStop: () => props.onStopServer(server.id),
    onRestart: () => props.onRestartServer(server.id),
    onRestartWithWarning:
      props.onRestartWithWarning === undefined ? undefined : () => props.onRestartWithWarning?.(server.id),
    onCancelRestartWarning:
      props.onCancelRestartWarning === undefined ? undefined : () => props.onCancelRestartWarning?.(server.id),
    onToggleEnabled: () => props.onToggleServerEnabled?.(server.id, !server.enabled),
    onSaveWorld: () => {
      void props.onSendRcon(server.id, "SaveWorld");
    },
    onWildWipe: () => {
      if (
        runtime?.status !== "running" ||
        props.rconHistory.some((entry) => entry.status === "pending" && entry.command === "DestroyWildDinos")
      ) {
        return;
      }
      void props.onSendRcon(server.id, "DestroyWildDinos");
    },
  };
}
