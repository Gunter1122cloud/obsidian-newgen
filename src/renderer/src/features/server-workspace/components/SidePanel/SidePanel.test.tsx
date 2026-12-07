import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "@app/AppProviders";
import type { ServerProfile, ServerRuntimeInfo } from "@shared/types";
import { setupUser } from "@renderer/test/setupUser";
import { SidePanel } from "./SidePanel";

function profile(overrides: Partial<ServerProfile> = {}): ServerProfile {
  return {
    id: "srv-a",
    name: "The Island",
    map: "TheIsland_WP",
    installDir: "C:/ARK/TheIsland",
    sessionName: "Island",
    maxPlayers: 70,
    gamePort: 7777,
    queryPort: 27015,
    rconPort: 27020,
    serverPassword: null,
    adminPassword: "admin",
    clusterId: null,
    clusterDir: null,
    extraArgs: [],
    mods: [],
    enabled: true,
    autoStart: false,
    useAsaApi: false,
    useAsaApiLoader: false,
    createdAt: "2026-07-23T00:00:00.000Z",
    updatedAt: "2026-07-23T00:00:00.000Z",
    ...overrides,
  };
}

const stopped: ServerRuntimeInfo = {
  serverId: "srv-a",
  status: "stopped",
  processLive: false,
  pid: null,
  startedAt: null,
  lastError: null,
};

function renderPanel(extra: Partial<Parameters<typeof SidePanel>[0]> = {}): {
  onUpdateNow: ReturnType<typeof vi.fn>;
  onToggleEnabled: ReturnType<typeof vi.fn>;
} {
  const onUpdateNow = vi.fn();
  const onToggleEnabled = vi.fn();
  render(
    <AppProviders>
      <SidePanel
        server={profile()}
        runtime={stopped}
        installation={null}
        onOpenFolder={vi.fn()}
        onInstallFiles={vi.fn()}
        onUpdateNow={onUpdateNow}
        onVerifyFiles={vi.fn()}
        onSaveWorld={vi.fn()}
        onCopyConfiguration={vi.fn()}
        onKill={vi.fn()}
        onToggleEnabled={onToggleEnabled}
        {...extra}
      />
    </AppProviders>,
  );
  return { onUpdateNow, onToggleEnabled };
}

describe("SidePanel", () => {
  it("enables Force update when the server is stopped", async () => {
    const user = setupUser();
    const { onUpdateNow } = renderPanel();

    const forceUpdate = screen.getByRole("button", { name: "Force update" });
    expect(forceUpdate).toBeEnabled();
    await user.click(forceUpdate);
    expect(onUpdateNow).toHaveBeenCalledTimes(1);
  });

  it("blocks enable and disable while a SteamCMD job owns the lock", () => {
    renderPanel({
      opsLocked: true,
      opsLockReason: "Updating server files",
    });

    const toggle = screen.getByRole("button", { name: "Disable server" });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute("title", "Updating server files");
  });

  it("lets Force update replace a queued Verify without unlocking Disable", async () => {
    const user = setupUser();
    const { onUpdateNow } = renderPanel({
      opsLocked: true,
      opsLockReason: "Queued · Verifying integrity",
      filesJobOperation: "verify-files",
      filesJobQueueKind: "queued",
    });

    expect(screen.getByRole("button", { name: "Disable server" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Verify integrity" })).toBeDisabled();
    const update = screen.getByRole("button", { name: "Force update" });
    expect(update).toBeEnabled();
    await user.click(update);
    expect(onUpdateNow).toHaveBeenCalledTimes(1);
  });

  it("shows survivors and uptime for a running server (#301)", () => {
    renderPanel({
      runtime: {
        serverId: "srv-a",
        status: "running",
        processLive: true,
        pid: 42,
        startedAt: new Date(Date.now() - 90 * 60_000).toISOString(),
        lastError: null,
      },
      playerList: {
        players: [{ key: "steam:1", name: "Survivor" }],
        error: null,
        loading: false,
      },
    });

    expect(screen.getByText("Survivors")).toBeInTheDocument();
    expect(screen.getByText("1/70")).toBeInTheDocument();
    expect(screen.getByText("Uptime")).toBeInTheDocument();
    expect(screen.getByText("1h 30m")).toBeInTheDocument();
    expect(screen.queryByText("Install checked")).not.toBeInTheDocument();
  });

  it("shows RAM and CPU from process metrics (#302)", () => {
    renderPanel({
      runtime: {
        serverId: "srv-a",
        status: "running",
        processLive: true,
        pid: 42,
        startedAt: new Date().toISOString(),
        lastError: null,
      },
      processMetrics: {
        serverId: "srv-a",
        pid: 42,
        workingSetBytes: 5.79 * 1024 ** 3,
        cpuPercent: 53,
        sampledAt: "2026-08-24T00:00:00.000Z",
        error: null,
      },
    });

    expect(screen.getByText("RAM")).toBeInTheDocument();
    expect(screen.getByText("5.79 GB")).toBeInTheDocument();
    expect(screen.getByText("CPU")).toBeInTheDocument();
    expect(screen.getByText("53%")).toBeInTheDocument();
  });

  it("shows em dash for RAM / CPU when stopped (#302)", () => {
    renderPanel({
      processMetrics: {
        serverId: "srv-a",
        pid: 42,
        workingSetBytes: 5.79 * 1024 ** 3,
        cpuPercent: 53,
        sampledAt: "2026-08-24T00:00:00.000Z",
        error: null,
      },
    });

    const ramLabel = screen.getByText("RAM");
    expect(ramLabel.parentElement).toHaveTextContent("–");
    const cpuLabel = screen.getByText("CPU");
    expect(cpuLabel.parentElement).toHaveTextContent("–");
  });

  it("offers Delete server from Quick actions when the server is stopped", async () => {
    const user = setupUser();
    const onDelete = vi.fn();
    renderPanel({ onDelete });

    const deleteButton = screen.getByRole("button", { name: "Delete server" });
    expect(deleteButton).toBeEnabled();
    expect(deleteButton).toHaveAttribute("data-variant", "light");
    expect(screen.getByRole("group", { name: "Danger zone" })).toContainElement(deleteButton);
    await user.click(deleteButton);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("blocks Delete server while the server is active", () => {
    renderPanel({
      onDelete: vi.fn(),
      runtime: {
        ...stopped,
        status: "running",
        processLive: true,
        pid: 42,
      },
    });

    expect(screen.getByRole("button", { name: "Delete server" })).toBeDisabled();
  });
});
