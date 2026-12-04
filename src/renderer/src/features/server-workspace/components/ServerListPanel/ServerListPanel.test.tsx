import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@app/AppProviders";
import type { ServerProfile, ServerRuntimeInfo } from "@shared/types";
import { SERVER_LIST_SORT_STORAGE_KEY, SERVER_LIST_VIEW_STORAGE_KEY } from "../../../servers/serverListModel";
import { ServerListPanel } from "./ServerListPanel";

function profile(overrides: Partial<ServerProfile> = {}): ServerProfile {
  return {
    id: "srv-1",
    name: "The Island",
    map: "TheIsland_WP",
    installDir: "C:\\ARK\\TheIsland",
    enabled: true,
    autoStart: false,
    useAsaApi: false,
    useAsaApiLoader: false,
    sessionName: "NewGen",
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
    createdAt: "2026-07-27T00:00:00.000Z",
    updatedAt: "2026-07-27T00:00:00.000Z",
    ...overrides,
  };
}

describe("ServerListPanel", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.removeItem(SERVER_LIST_VIEW_STORAGE_KEY);
    window.localStorage.removeItem(SERVER_LIST_SORT_STORAGE_KEY);
  });

  it("shows map art thumbs for official and custom maps (#193)", () => {
    const statuses = new Map<string, ServerRuntimeInfo>();
    const { container } = render(
      <AppProviders>
        <ServerListPanel
          servers={[
            profile(),
            profile({
              id: "srv-2",
              name: "Svart",
              map: "Svartalfheim_WP",
              mapModId: "962796",
              modMetadataCache: {
                "962796": {
                  id: "962796",
                  name: "Svartalfheim Premium",
                  summary: "",
                  thumbnailUrl: "https://cdn.example/svart.png",
                  authors: [],
                  downloadCount: 0,
                  dateModified: "2026-01-01T00:00:00.000Z",
                  curseforgeUrl: "https://example.com",
                  slug: "svartalfheim-premium",
                  categories: ["Maps"],
                },
              },
            }),
          ]}
          selectedServerId="srv-1"
          statuses={statuses}
          onSelectServer={() => undefined}
        />
      </AppProviders>,
    );

    expect(screen.getByText("All servers")).toBeInTheDocument();
    const images = Array.from(container.querySelectorAll("img"));
    expect(images).toHaveLength(2);
    expect(images.some((img) => img.getAttribute("src") === "https://cdn.example/svart.png")).toBe(true);
    expect(
      images.some((img) => {
        const src = img.getAttribute("src") ?? "";
        return /TheIsland_WP|theIsland|maps/i.test(src);
      }),
    ).toBe(true);
  });

  it("groups by cluster and uses status dots instead of badges (#107)", () => {
    render(
      <AppProviders>
        <ServerListPanel
          servers={[
            profile({ id: "a", name: "Island", clusterId: "Alpha" }),
            profile({ id: "b", name: "Scorched", clusterId: "Alpha", map: "ScorchedEarth_WP" }),
            profile({ id: "c", name: "Solo", clusterId: null }),
          ]}
          selectedServerId="a"
          statuses={new Map([["a", { status: "running" } as ServerRuntimeInfo]])}
          onSelectServer={() => undefined}
        />
      </AppProviders>,
    );

    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Unclustered")).toBeInTheDocument();
    expect(screen.queryByText("Running")).not.toBeInTheDocument();
    expect(screen.getByText("Island")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Island · The Island · Running/i })).toBeInTheDocument();
  });

  it("omits Add server and Import from the server list (#397)", () => {
    render(
      <AppProviders>
        <ServerListPanel
          servers={[profile()]}
          selectedServerId="srv-1"
          statuses={new Map()}
          onSelectServer={() => undefined}
        />
      </AppProviders>,
    );

    expect(screen.queryByRole("button", { name: "Add server" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More add-server options" })).not.toBeInTheDocument();
  });

  it("hides labels and exposes rail tooltips in icon mode (#107)", () => {
    render(
      <AppProviders>
        <ServerListPanel
          servers={[profile()]}
          selectedServerId="srv-1"
          statuses={new Map()}
          iconMode
          onSelectServer={() => undefined}
        />
      </AppProviders>,
    );

    expect(screen.queryByText("All servers")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Search servers")).not.toBeInTheDocument();
    expect(screen.queryByText("The Island")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /The Island · The Island · Stopped/i })).toBeInTheDocument();
  });

  it("calls onToggleRail from the header control (#107)", async () => {
    const user = userEvent.setup();
    const onToggleRail = vi.fn();
    render(
      <AppProviders>
        <ServerListPanel
          servers={[profile()]}
          selectedServerId="srv-1"
          statuses={new Map()}
          onToggleRail={onToggleRail}
          onSelectServer={() => undefined}
        />
      </AppProviders>,
    );

    await user.click(screen.getByRole("button", { name: "Collapse server list" }));
    expect(onToggleRail).toHaveBeenCalledTimes(1);
  });

  it("separates icon-rail clusters with dividers (#107)", () => {
    render(
      <AppProviders>
        <ServerListPanel
          servers={[
            profile({ id: "a", name: "Island", clusterId: "Alpha" }),
            profile({ id: "b", name: "Solo", clusterId: null }),
          ]}
          selectedServerId="a"
          statuses={new Map()}
          iconMode
          onSelectServer={() => undefined}
        />
      </AppProviders>,
    );

    expect(screen.getByRole("group", { name: "Alpha" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Unclustered" })).toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "Unclustered cluster" })).toBeInTheDocument();
  });

  it("keeps the selected server visible when its cluster would collapse (#107)", () => {
    render(
      <AppProviders>
        <ServerListPanel
          servers={[
            profile({ id: "a", name: "Island", clusterId: "Alpha" }),
            profile({ id: "b", name: "Scorched", clusterId: "Alpha", map: "ScorchedEarth_WP" }),
            profile({ id: "c", name: "Solo", clusterId: null }),
          ]}
          selectedServerId="a"
          statuses={new Map()}
          onSelectServer={() => undefined}
        />
      </AppProviders>,
    );

    const alphaHeader = screen.getByRole("button", { name: /^Alpha\s*2$/i });
    alphaHeader.click();
    expect(screen.getByText("Island")).toBeInTheDocument();
  });

  it("omits disabled profiles from the list, search, and cluster count (#526)", async () => {
    const user = userEvent.setup();
    const disabled = profile({
      id: "srv-off",
      name: "Frozen",
      map: "Ragnarok_WP",
      enabled: false,
      clusterId: "Alpha",
    });
    render(
      <AppProviders>
        <ServerListPanel
          servers={[profile({ id: "a", name: "Island", clusterId: "Alpha" }), disabled]}
          selectedServerId="a"
          statuses={new Map()}
          onSelectServer={() => undefined}
        />
      </AppProviders>,
    );

    expect(screen.getByText("Island")).toBeInTheDocument();
    expect(screen.queryByText("Frozen")).not.toBeInTheDocument();
    expect(screen.queryByText("Inactive")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /show disabled/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Alpha\s*1$/i })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Frozen · Ragnarok_WP · Stopped · Inactive/i }),
    ).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Search servers"), "Frozen");
    expect(screen.queryByText("Frozen")).not.toBeInTheDocument();
    expect(screen.queryByText("Island")).not.toBeInTheDocument();
  });

  it("omits a disabled selected profile from the icon rail (#526)", () => {
    render(
      <AppProviders>
        <ServerListPanel
          servers={[
            profile(),
            profile({
              id: "srv-off",
              name: "Frozen",
              map: "Ragnarok_WP",
              enabled: false,
            }),
          ]}
          selectedServerId="srv-off"
          statuses={new Map()}
          iconMode
          onSelectServer={() => undefined}
        />
      </AppProviders>,
    );

    expect(screen.getByRole("button", { name: /The Island · The Island · Stopped/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Frozen · Ragnarok_WP/i })).not.toBeInTheDocument();
  });

  it("shows sort and view controls with shared prefs (#351)", () => {
    render(
      <AppProviders>
        <ServerListPanel
          servers={[profile()]}
          selectedServerId="srv-1"
          statuses={new Map()}
          onSelectServer={() => undefined}
        />
      </AppProviders>,
    );

    expect(screen.getByRole("button", { name: "Sort servers" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Server list layout" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sort servers" })).toHaveTextContent("Order");
  });

  it("renders a flat list when view is ungrouped (#351)", () => {
    window.localStorage.setItem(SERVER_LIST_VIEW_STORAGE_KEY, "ungrouped");
    render(
      <AppProviders>
        <ServerListPanel
          servers={[
            profile({ id: "a", name: "Island", clusterId: "Alpha" }),
            profile({ id: "b", name: "Solo", clusterId: null }),
          ]}
          selectedServerId="a"
          statuses={new Map()}
          onSelectServer={() => undefined}
        />
      </AppProviders>,
    );

    expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
    expect(screen.queryByText("Unclustered")).not.toBeInTheDocument();
    expect(screen.getByText("Island")).toBeInTheDocument();
    expect(screen.getByText("Solo")).toBeInTheDocument();
  });
});
