import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { notifications } from "@mantine/notifications";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@app/AppProviders";
import type { RendererApi } from "@shared/ipc";
import type { ModMetadata, ServerProfile } from "@shared/types";
import { ServerModsPanel } from "./ServerModsPanel";
import { resetModAddedToastQueue } from "./notifyModsAddedDisabled";

const awesomeDetail: ModMetadata = {
  id: "947033",
  name: "Awesome Spyglass!",
  summary: "Awesomer.",
  thumbnailUrl: null,
  authors: ["ChrisMods"],
  downloadCount: 9_449_769,
  dateModified: "2025-09-01T00:00:00.000Z",
  curseforgeUrl: "https://www.curseforge.com/ark-survival-ascended/mods/awesomespyglass",
  slug: "awesomespyglass",
  categories: ["Visuals and Sounds"],
};

const superDetail: ModMetadata = {
  ...awesomeDetail,
  id: "929420",
  name: "Super Spyglass Plus",
  summary: "Advanced information.",
  thumbnailUrl: "https://83374.media.forgecdn.net/avatars/super-spyglass.png",
  authors: ["kavan87"],
  downloadCount: 13_500_000,
  dateModified: "2026-05-28T00:00:00.000Z",
  curseforgeUrl: "https://www.curseforge.com/ark-survival-ascended/mods/super-spyglass-plus",
  slug: "super-spyglass-plus",
  categories: ["General"],
};

const mapModDetail: ModMetadata = {
  ...awesomeDetail,
  id: "962796",
  name: "Svartalfheim Premium",
  summary: "Map Name: Svartalfheim_WP",
  thumbnailUrl: null,
  authors: ["Author"],
  downloadCount: 1000,
  dateModified: "2026-06-01T00:00:00.000Z",
  curseforgeUrl: "https://www.curseforge.com/ark-survival-ascended/mods/svartalfheim-premium",
  slug: "svartalfheim-premium",
  categories: ["Maps"],
};

const server: ServerProfile = {
  id: "server-1",
  name: "The Island",
  map: "TheIsland_WP",
  installDir: "C:\\ARK\\TheIsland",
  enabled: true,
  autoStart: false,
  useAsaApi: false,
  useAsaApiLoader: false,
  sessionName: "YARK",
  maxPlayers: 70,
  gamePort: 7777,
  queryPort: 27015,
  rconPort: 27020,
  serverPassword: null,
  adminPassword: "admin",
  clusterId: null,
  clusterDir: null,
  extraArgs: [],
  mods: ["947033"],
  disabledMods: [],
  modMetadataCache: { "947033": awesomeDetail },
  createdAt: "2026-07-27T00:00:00.000Z",
  updatedAt: "2026-07-27T00:00:00.000Z",
};

function installApi(): RendererApi {
  const api = {
    getModsMetadata: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    searchMods: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        items: [superDetail],
        pagination: {
          index: 0,
          pageSize: 50,
          resultCount: 1,
          totalCount: 1,
        },
      },
    }),
    listModCategories: vi.fn().mockResolvedValue({
      ok: true,
      data: [
        {
          id: 900_001,
          name: "Mods",
          slug: "mods",
          isClass: true,
          classId: null,
          parentCategoryId: null,
          displayIndex: 0,
        },
      ],
    }),
    getModByReference: vi.fn().mockImplementation(async (ref: string) => {
      const known = [awesomeDetail, superDetail, mapModDetail];
      const match = known.find((item) => item.id === ref || item.slug === ref || item.curseforgeUrl === ref);
      return { ok: true, data: match ?? superDetail };
    }),
    openCurseForgeMod: vi.fn().mockResolvedValue({ ok: true, data: undefined }),
    redownloadLocalModFiles: vi.fn().mockResolvedValue({
      ok: true,
      data: { deletedPaths: [], message: "No local files for this mod. ARK will download them on the next start." },
    }),
    openLocalModFolder: vi.fn().mockResolvedValue({ ok: true, data: { openedPaths: [], message: null } }),
    listLocalModPresence: vi.fn().mockResolvedValue({ ok: true, data: {} }),
    updateServerPatch: vi.fn().mockResolvedValue({ ok: true, data: server }),
  } as unknown as RendererApi;
  Object.defineProperty(window, "api", { configurable: true, value: api });
  return api;
}

function renderPanel(): void {
  render(
    <AppProviders>
      <ServerModsPanel server={server} onServerUpdated={vi.fn()} />
    </AppProviders>,
  );
}

/** Compact toolbar label when the server already has mods; empty inventory uses the long label. */
const addFieldName = /^Add( CurseForge Project ID or mod URL)?$/;

/** Avoid per-keystroke typing of long CurseForge URLs (flaky under CI 5s timeout). */
function fillAddField(value: string): void {
  fireEvent.change(screen.getByRole("textbox", { name: addFieldName }), { target: { value } });
}

describe("ServerModsPanel", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    resetModAddedToastQueue();
  });

  it("toasts when enabling a Maps mod without changing map (#192)", async () => {
    const api = installApi();
    const notifySpy = vi.spyOn(notifications, "show").mockImplementation(() => "id");
    vi.mocked(api.getModByReference).mockResolvedValue({
      ok: true,
      data: {
        ...mapModDetail,
        description: "Map Name: Svartalfheim_WP\nMod ID: 962796",
      },
    });
    const user = userEvent.setup();
    const mapServer: ServerProfile = {
      ...server,
      mods: ["962796"],
      disabledMods: ["962796"],
      modMetadataCache: { "962796": mapModDetail },
    };
    render(
      <AppProviders>
        <ServerModsPanel server={mapServer} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    expect(screen.getByText("0 active · 1 disabled")).toBeInTheDocument();
    expect(document.querySelector('[data-mod-enabled="false"]')).not.toBeNull();

    await user.click(screen.getByRole("switch", { name: "Enable Svartalfheim Premium" }));
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["962796"],
          disabledMods: [],
        }),
      );
    });
    expect(screen.queryByRole("dialog", { name: /use as server map/i })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(notifySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Map mod available",
          message: expect.stringContaining("Search Maps"),
        }),
      );
    });
  });

  it("toasts Custom… guidance when a Maps mod has no detectable token", async () => {
    const api = installApi();
    const notifySpy = vi.spyOn(notifications, "show").mockImplementation(() => "id");
    const mapModWithoutToken: ModMetadata = {
      ...mapModDetail,
      summary: "A custom map pack.",
    };
    vi.mocked(api.getModByReference).mockResolvedValue({
      ok: true,
      data: mapModWithoutToken,
    });
    const user = userEvent.setup();
    render(
      <AppProviders>
        <ServerModsPanel
          server={{
            ...server,
            mods: ["962796"],
            disabledMods: ["962796"],
            modMetadataCache: { "962796": mapModWithoutToken },
          }}
          onServerUpdated={vi.fn()}
        />
      </AppProviders>,
    );

    await user.click(screen.getByRole("switch", { name: "Enable Svartalfheim Premium" }));
    await waitFor(() => {
      expect(notifySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Map mod available",
          message: expect.stringContaining("Search Maps"),
        }),
      );
    });
  });

  it("does not revert a concurrent toggle while refreshing map-mod metadata", async () => {
    const api = installApi();
    vi.spyOn(notifications, "show").mockImplementation(() => "id");
    let releaseDetail!: () => void;
    const detailGate = new Promise<void>((resolve) => {
      releaseDetail = resolve;
    });
    const mapModWithoutToken: ModMetadata = {
      ...mapModDetail,
      summary: "A custom map pack.",
    };
    vi.mocked(api.getModByReference).mockImplementation(async () => {
      await detailGate;
      return {
        ok: true,
        data: {
          ...mapModWithoutToken,
          description: "Map Name: Svartalfheim_WP\nMod ID: 962796",
        },
      };
    });
    const user = userEvent.setup();
    const mapServer: ServerProfile = {
      ...server,
      mods: ["962796", "947033"],
      disabledMods: ["962796"],
      modMetadataCache: {
        "962796": mapModWithoutToken,
        "947033": awesomeDetail,
      },
    };
    render(
      <AppProviders>
        <ServerModsPanel server={mapServer} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    await user.click(screen.getByRole("switch", { name: "Enable Svartalfheim Premium" }));
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["962796", "947033"],
          disabledMods: [],
        }),
      );
    });

    await user.click(screen.getByRole("switch", { name: /^Disable Awesome Spyglass!$/ }));
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["962796", "947033"],
          disabledMods: ["947033"],
        }),
      );
    });

    const callsBeforeRelease = vi.mocked(api.updateServerPatch).mock.calls.length;
    releaseDetail();
    await waitFor(() => {
      expect(vi.mocked(api.updateServerPatch).mock.calls.length).toBeGreaterThan(callsBeforeRelease);
    });
    const lastCall = vi.mocked(api.updateServerPatch).mock.calls.at(-1)?.[1];
    expect(lastCall).toEqual(
      expect.objectContaining({
        group: "mods",
        mods: ["962796", "947033"],
        disabledMods: ["947033"],
        modMetadataCache: expect.objectContaining({
          "962796": expect.objectContaining({
            description: "Map Name: Svartalfheim_WP\nMod ID: 962796",
          }),
        }),
      }),
    );
  });

  it("uses cached metadata and refreshes detail on inspect (#342)", async () => {
    const api = installApi();
    const user = userEvent.setup();
    renderPanel();

    expect(await screen.findByText("Awesome Spyglass!")).toBeInTheDocument();
    expect(document.querySelector('[data-mod-enabled="true"]')).not.toBeNull();
    expect(api.getModsMetadata).not.toHaveBeenCalled();
    expect(screen.getByText(awesomeDetail.downloadCount.toLocaleString("en-US"))).toBeInTheDocument();
    expect(screen.getByText("Visuals and Sounds")).toBeInTheDocument();
    await user.click(screen.getByText("Awesome Spyglass!"));
    expect(await screen.findByText("Mod details")).toBeInTheDocument();
    expect(screen.getAllByText("Visuals and Sounds").length).toBeGreaterThan(1);
    await waitFor(() => {
      expect(api.getModByReference).toHaveBeenCalledWith("947033");
    });

    await user.click(screen.getByRole("switch", { name: /^Disable Awesome Spyglass!$/ }));
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["947033"],
          disabledMods: ["947033"],
          modMetadataCache: { "947033": awesomeDetail },
        }),
      );
    });
  });

  it("enables and removes from the detail drawer (#227)", async () => {
    const api = installApi();
    const user = userEvent.setup();
    renderPanel();

    await user.click(await screen.findByText("Awesome Spyglass!"));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("switch", {
        name: "Disable Awesome Spyglass! from details",
      }),
    );
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["947033"],
          disabledMods: ["947033"],
        }),
      );
    });

    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    await user.click(await screen.findByRole("button", { name: "Remove mod" }));
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: [],
          disabledMods: [],
        }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("adds a Discover result from the detail drawer (#227)", async () => {
    const api = installApi();
    const notifySpy = vi.spyOn(notifications, "show").mockImplementation(() => "id");
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole("radio", { name: "Discover mods" }));
    await user.click(screen.getByRole("button", { name: "Search mods" }));
    await user.click(await screen.findByText("Super Spyglass Plus"));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", {
        name: "Add Super Spyglass Plus from details",
      }),
    );

    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["947033", "929420"],
          disabledMods: ["929420"],
        }),
      );
    });
    expect(notifySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Mod Added",
        color: "attention",
      }),
    );
    expect(
      within(dialog).getByRole("switch", {
        name: "Enable Super Spyglass Plus from details",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("shows a Maps launch token in the drawer without changing map (#227)", async () => {
    const api = installApi();
    const user = userEvent.setup();
    const mapServer: ServerProfile = {
      ...server,
      mods: ["962796"],
      disabledMods: ["962796"],
      modMetadataCache: { "962796": mapModDetail },
    };
    render(
      <AppProviders>
        <ServerModsPanel server={mapServer} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    await user.click(await screen.findByText("Svartalfheim Premium"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Map mod")).toBeInTheDocument();
    expect(within(dialog).getByText("Svartalfheim_WP")).toBeInTheDocument();
    expect(within(dialog).getByText(/keeps its current map/i)).toBeInTheDocument();
    expect(api.updateServerPatch).not.toHaveBeenCalled();
  });

  it("resolves a CurseForge URL and persists the new mod metadata", async () => {
    const api = installApi();
    const notifySpy = vi.spyOn(notifications, "show").mockImplementation(() => "id");
    const user = userEvent.setup();
    renderPanel();
    const url = superDetail.curseforgeUrl;

    fillAddField(url);
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(api.getModByReference).toHaveBeenCalledWith(url);
    expect(screen.queryByText("Mod details")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["947033", "929420"],
          disabledMods: ["929420"],
          modMetadataCache: {
            "947033": awesomeDetail,
            "929420": superDetail,
          },
        }),
      );
    });
    expect(notifySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Mod Added",
        color: "attention",
      }),
    );
    expect(notifySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("will not load until you enable it"),
      }),
    );
  });

  it("shows import progress while resolving multiple refs", async () => {
    const api = installApi();
    let releaseFirst!: () => void;
    const first = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;
    vi.mocked(api.getModByReference).mockImplementation(async (ref) => {
      calls += 1;
      if (calls === 1) await first;
      return {
        ok: true,
        data: {
          ...superDetail,
          id: String(900000 + calls),
          curseforgeUrl: String(ref),
          slug: `mod-${calls}`,
        },
      };
    });
    const user = userEvent.setup();
    renderPanel();
    const urls = [
      "https://www.curseforge.com/ark-survival-ascended/mods/one",
      "https://www.curseforge.com/ark-survival-ascended/mods/two",
    ].join(",");

    fillAddField(urls);
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText(/Importing mods 0\/2/)).toBeInTheDocument();
    releaseFirst();
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(screen.queryByText(/Importing mods/)).not.toBeInTheDocument();
    });
  });

  it("accepts Project IDs via the Worker", async () => {
    const api = installApi();
    const user = userEvent.setup();
    renderPanel();

    await user.type(screen.getByRole("textbox", { name: addFieldName }), "929420");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(api.getModByReference).toHaveBeenCalledWith("929420");
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["947033", "929420"],
          disabledMods: ["929420"],
        }),
      );
    });
  });

  it("rejects input with only invalid tokens before updating", async () => {
    const api = installApi();
    const user = userEvent.setup();
    renderPanel();

    await user.type(screen.getByRole("textbox", { name: addFieldName }), "not-a-url");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText(/No valid mods to add/)).toBeInTheDocument();
    expect(api.getModByReference).not.toHaveBeenCalled();
    expect(api.updateServerPatch).not.toHaveBeenCalled();
  });

  it("offers Add Project ID when CurseForge cannot verify a numeric ID (#698)", async () => {
    const api = installApi();
    vi.mocked(api.getModByReference).mockResolvedValue({ ok: false, error: "not found" });
    const user = userEvent.setup();
    renderPanel();

    await user.type(screen.getByRole("textbox", { name: addFieldName }), "932759");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("No CurseForge page for 932759")).toBeInTheDocument();
    expect(api.updateServerPatch).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Add Project ID" }));

    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["947033", "932759"],
          disabledMods: ["932759"],
          allowUnverifiedModIds: ["932759"],
        }),
      );
    });
    const patch = vi.mocked(api.updateServerPatch).mock.calls.at(-1)?.[1] as {
      modMetadataCache?: Record<string, unknown>;
    };
    expect(patch.modMetadataCache?.["932759"]).toBeUndefined();
  });

  it("removes a configured mod and its cached metadata after confirmation", async () => {
    const api = installApi();
    const user = userEvent.setup();
    renderPanel();

    await user.click(
      await screen.findByRole("button", {
        name: "Remove Awesome Spyglass!",
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Remove mod" }));

    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: [],
          disabledMods: [],
          modMetadataCache: {},
        }),
      );
    });
  });

  it("confirms before removing from the row context menu", async () => {
    const api = installApi();
    const user = userEvent.setup();
    renderPanel();

    const row = document.querySelector("[data-mod-row]");
    expect(row).not.toBeNull();
    fireEvent.contextMenu(row!);

    await user.click(await screen.findByRole("menuitem", { name: /Remove Awesome Spyglass/i }));
    expect(api.updateServerPatch).not.toHaveBeenCalled();

    await user.click(await screen.findByRole("button", { name: "Remove mod" }));
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: [],
          modMetadataCache: {},
        }),
      );
    });
  });

  it("marks an enabled mod passive and persists passiveMods (#509)", async () => {
    const api = installApi();
    const user = userEvent.setup();
    renderPanel();

    await user.click(await screen.findByRole("button", { name: "Mark passive Awesome Spyglass!" }));

    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["947033"],
          disabledMods: [],
          passiveMods: ["947033"],
        }),
      );
    });
    expect(document.querySelector('[data-mod-passive="true"]')).not.toBeNull();
  });

  it("keeps the passive badge visible for configured mods in Discover", async () => {
    const api = installApi();
    vi.mocked(api.searchMods).mockResolvedValue({
      ok: true,
      data: {
        items: [awesomeDetail],
        pagination: { index: 0, pageSize: 50, resultCount: 1, totalCount: 1 },
      },
    });
    const user = userEvent.setup();
    render(
      <AppProviders>
        <ServerModsPanel server={{ ...server, passiveMods: ["947033"] }} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    await user.click(screen.getByRole("radio", { name: "Discover mods" }));
    await user.click(screen.getByRole("button", { name: "Search mods" }));
    await screen.findByText("Awesome Spyglass!");

    expect(document.querySelector('[data-mod-passive="true"]')).not.toBeNull();
  });

  it("does not offer passive on a disabled mod (#509)", async () => {
    installApi();
    render(
      <AppProviders>
        <ServerModsPanel server={{ ...server, disabledMods: ["947033"], mods: ["947033"] }} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    const button = await screen.findByRole("button", { name: "Mark passive Awesome Spyglass!" });
    expect(button).toBeDisabled();
  });

  it("opens CurseForge links through the operating system", async () => {
    const api = installApi();
    const user = userEvent.setup();
    renderPanel();

    await user.click(await screen.findByRole("button", { name: "More actions Awesome Spyglass!" }));
    await user.click(await screen.findByRole("menuitem", { name: "Open CurseForge" }));
    expect(api.openCurseForgeMod).toHaveBeenCalledWith(awesomeDetail.curseforgeUrl);
  });

  it("retries Discover search when submitting the same query again (#297)", async () => {
    const api = installApi();
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole("radio", { name: "Discover mods" }));
    await waitFor(() => {
      expect(api.searchMods).toHaveBeenCalled();
    });

    const search = screen.getByRole("textbox", { name: "Search" });
    await user.clear(search);
    await user.type(search, "spyglass");
    await user.click(screen.getByRole("button", { name: "Search mods" }));
    await waitFor(() => {
      expect(api.searchMods).toHaveBeenCalledWith("spyglass", expect.any(Object));
    });
    const afterFirstSubmit = vi.mocked(api.searchMods).mock.calls.length;

    await user.click(screen.getByRole("button", { name: "Search mods" }));
    await waitFor(() => {
      expect(vi.mocked(api.searchMods).mock.calls.length).toBe(afterFirstSubmit + 1);
    });
    expect(api.searchMods).toHaveBeenLastCalledWith("spyglass", expect.any(Object));
  });

  it("keeps discovery results separate and adds a result", async () => {
    const api = installApi();
    const notifySpy = vi.spyOn(notifications, "show").mockImplementation(() => "id");
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole("radio", { name: "Discover mods" }));
    expect(screen.getByRole("textbox", { name: "Search" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Search mods" }));
    expect(await screen.findByText("Super Spyglass Plus")).toBeInTheDocument();
    expect(screen.queryByText("Awesome Spyglass!")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add Super Spyglass Plus" }));

    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["947033", "929420"],
          disabledMods: ["929420"],
        }),
      );
    });
    expect(notifySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Mod Added",
        color: "attention",
      }),
    );
  });

  it("shows row loading while uncached metadata is fetched", async () => {
    const api = installApi();
    vi.mocked(api.getModByReference).mockImplementation(() => new Promise(() => undefined));
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole("radio", { name: "Discover mods" }));
    await user.click(screen.getByRole("button", { name: "Search mods" }));
    await user.click(await screen.findByText("Super Spyglass Plus"));

    expect(await screen.findByText("Loading…")).toBeInTheDocument();
  });

  it("writes one patch per selected enable/disable/remove (#635)", async () => {
    const api = installApi();
    const user = userEvent.setup();
    render(
      <AppProviders>
        <ServerModsPanel
          server={{
            ...server,
            mods: ["947033", "962796"],
            disabledMods: ["947033", "962796"],
            modMetadataCache: { "947033": awesomeDetail, "962796": mapModDetail },
          }}
          onServerUpdated={vi.fn()}
        />
      </AppProviders>,
    );

    expect(await screen.findByText("0 active · 2 disabled")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Select mod Awesome Spyglass!" }));
    expect(await screen.findByText("1 selected")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enable all" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Disable all" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove all disabled" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy selected Project IDs" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "IDs" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enable" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear selection" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Enable" }));
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledTimes(1);
      expect(api.updateServerPatch).toHaveBeenLastCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["947033", "962796"],
          disabledMods: ["962796"],
        }),
      );
    });

    await user.click(screen.getByRole("button", { name: "Disable" }));
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledTimes(2);
      expect(api.updateServerPatch).toHaveBeenLastCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["947033", "962796"],
          disabledMods: ["962796", "947033"],
        }),
      );
    });

    await user.click(screen.getByRole("button", { name: "Remove" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove selected" }));
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledTimes(3);
      expect(api.updateServerPatch).toHaveBeenLastCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["962796"],
          disabledMods: ["962796"],
        }),
      );
    });
    expect(screen.queryByText("1 selected")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enable all" })).toBeInTheDocument();
  });

  it("writes one patch per bulk enable/disable/remove-all (#637)", async () => {
    const api = installApi();
    const user = userEvent.setup();
    render(
      <AppProviders>
        <ServerModsPanel server={{ ...server, disabledMods: ["947033"] }} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    expect(await screen.findByText("0 active · 1 disabled")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Enable all" }));
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledTimes(1);
      expect(api.updateServerPatch).toHaveBeenLastCalledWith(
        "server-1",
        expect.objectContaining({ group: "mods", mods: ["947033"], disabledMods: [] }),
      );
    });

    await user.click(screen.getByRole("button", { name: "Disable all" }));
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledTimes(2);
      expect(api.updateServerPatch).toHaveBeenLastCalledWith(
        "server-1",
        expect.objectContaining({ group: "mods", mods: ["947033"], disabledMods: ["947033"] }),
      );
    });

    await user.click(screen.getByRole("button", { name: "Remove all disabled" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove all disabled" }));
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledTimes(3);
      expect(api.updateServerPatch).toHaveBeenLastCalledWith(
        "server-1",
        expect.objectContaining({ group: "mods", mods: [], disabledMods: [], modMetadataCache: {} }),
      );
    });
  });

  it("disables the bulk actions when there are no mods (#637)", async () => {
    installApi();
    const emptyServer: ServerProfile = { ...server, mods: [], disabledMods: [], modMetadataCache: {} };
    render(
      <AppProviders>
        <ServerModsPanel server={emptyServer} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    expect(await screen.findByRole("button", { name: "Enable all" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Disable all" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove all disabled" })).toBeDisabled();
  });

  it("applies column sort as load order in one patch (#638)", async () => {
    const api = installApi();
    const user = userEvent.setup();
    render(
      <AppProviders>
        <ServerModsPanel
          server={{
            ...server,
            mods: ["947033", "962796"],
            disabledMods: [],
            modMetadataCache: { "947033": awesomeDetail, "962796": mapModDetail },
          }}
          onServerUpdated={vi.fn()}
        />
      </AppProviders>,
    );

    expect(await screen.findByText("Awesome Spyglass!")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply sort as load order" })).not.toBeInTheDocument();

    // Downloads asc puts the lower-count Maps mod first — different from profile load order.
    await user.click(screen.getByRole("button", { name: /Downloads/i }));
    expect(await screen.findByRole("button", { name: "Apply sort as load order" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Apply sort as load order" }));
    await waitFor(() => {
      expect(api.updateServerPatch).toHaveBeenCalledWith(
        "server-1",
        expect.objectContaining({
          group: "mods",
          mods: ["962796", "947033"],
        }),
      );
    });
    expect(screen.queryByRole("button", { name: "Apply sort as load order" })).not.toBeInTheDocument();
  });

  it("filters the inventory by name without changing header counts (#636)", async () => {
    installApi();
    const user = userEvent.setup();
    render(
      <AppProviders>
        <ServerModsPanel
          server={{
            ...server,
            mods: ["947033", "962796"],
            disabledMods: ["962796"],
            modMetadataCache: { "947033": awesomeDetail, "962796": mapModDetail },
          }}
          onServerUpdated={vi.fn()}
        />
      </AppProviders>,
    );

    expect(await screen.findByText("Awesome Spyglass!")).toBeInTheDocument();
    expect(screen.getByText("Svartalfheim Premium")).toBeInTheDocument();
    expect(screen.getByText("1 active · 1 disabled")).toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: /Find on this server/i }), "svart");
    expect(screen.queryByText("Awesome Spyglass!")).not.toBeInTheDocument();
    expect(screen.getByText("Svartalfheim Premium")).toBeInTheDocument();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    expect(screen.getByText("1 active · 1 disabled")).toBeInTheDocument();
    // Toolbar Clear only — no extra “Clear filter to reorder” bar above the table.
    expect(screen.getByRole("button", { name: "Clear" })).toBeInTheDocument();
    expect(screen.queryByText(/Clear filter to reorder/i)).not.toBeInTheDocument();
    // Drag column stays reserved while filtered (handle disabled, not removed).
    expect(screen.getByLabelText(/Reorder unavailable for Svartalfheim Premium/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByText("Awesome Spyglass!")).toBeInTheDocument();
  });

  it("offers Copy all / enabled / disabled in the IDs menu (#634)", async () => {
    installApi();
    const user = userEvent.setup();
    render(
      <AppProviders>
        <ServerModsPanel
          server={{
            ...server,
            mods: ["947033", "962796"],
            disabledMods: ["962796"],
            modMetadataCache: { "947033": awesomeDetail, "962796": mapModDetail },
          }}
          onServerUpdated={vi.fn()}
        />
      </AppProviders>,
    );

    await user.click(await screen.findByRole("button", { name: "IDs" }));
    expect(await screen.findByRole("menuitem", { name: /Copy all/i })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Copy enabled/i })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Copy disabled/i })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Copy selected/i })).toBeDisabled();
    expect(screen.queryByRole("menuitem", { name: /Import IDs/i })).not.toBeInTheDocument();
  });

  it("copies selected Project IDs in load order from the IDs menu (#635)", async () => {
    installApi();
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(
      <AppProviders>
        <ServerModsPanel
          server={{
            ...server,
            mods: ["947033", "962796"],
            disabledMods: ["962796"],
            modMetadataCache: { "947033": awesomeDetail, "962796": mapModDetail },
          }}
          onServerUpdated={vi.fn()}
        />
      </AppProviders>,
    );

    await user.click(screen.getByRole("checkbox", { name: "Select mod Svartalfheim Premium" }));
    await user.click(screen.getByRole("checkbox", { name: "Select mod Awesome Spyglass!" }));
    await user.click(await screen.findByRole("button", { name: "IDs" }));
    const copySelected = await screen.findByRole("menuitem", { name: /Copy selected/i });
    expect(copySelected).toBeEnabled();
    await user.click(copySelected);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("947033,962796");
    });
  });

  it("refreshes existing inventory names and images after saving a key without switching views", async () => {
    const api = installApi();
    const ids = ["929420", "962796", "947033"];
    const profile = { ...server, mods: ids, modMetadataCache: { "947033": awesomeDetail } };
    vi.mocked(api.getModsMetadata)
      .mockResolvedValueOnce({ ok: false, error: "No credentials" })
      .mockResolvedValueOnce({ ok: true, data: [superDetail] })
      .mockResolvedValueOnce({ ok: false, error: "CurseForge API returned HTTP 429." });
    api.getCurseForgeKeyStatus = vi.fn().mockResolvedValue({ ok: true, data: false });
    api.saveCurseForgeKey = vi.fn().mockResolvedValue({ ok: true, data: true });
    const user = userEvent.setup();
    render(
      <AppProviders>
        <ServerModsPanel server={profile} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );
    expect(await screen.findByText("No credentials")).toBeInTheDocument();
    expect(screen.getByText("Project 929420")).toBeInTheDocument();
    expect(screen.getByText("Project 962796")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "CurseForge settings" }));
    const input = await screen.findByLabelText("CurseForge API key");
    await user.type(input, "test-only-key");
    await user.click(screen.getByRole("button", { name: "Verify and save" }));
    expect(await screen.findByText("Personal CurseForge API active")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Replace key" }));
    await user.type(screen.getByLabelText("CurseForge API key"), "replacement-test-key");
    await user.click(screen.getByRole("button", { name: "Verify and save" }));
    expect(await screen.findByText("CurseForge API returned HTTP 429.")).toBeInTheDocument();
    const resolved = screen.getByText("Super Spyglass Plus").closest("tr");
    expect(resolved?.querySelector("img")).toHaveAttribute("src", superDetail.thumbnailUrl);
    const missing = screen.getByText("Project 962796").closest("tr");
    const cached = screen.getByText("Awesome Spyglass!").closest("tr");
    const rows = [...document.querySelectorAll("tr")];
    expect(rows.indexOf(resolved!)).toBeLessThan(rows.indexOf(missing!));
    expect(rows.indexOf(missing!)).toBeLessThan(rows.indexOf(cached!));
    expect(api.getModsMetadata).toHaveBeenLastCalledWith(ids, true);
    expect(api.updateServerPatch).not.toHaveBeenCalled();
    expect(profile.mods).toEqual(["929420", "962796", "947033"]);
  });

  it("hides already-added Discover rows without a re-query (#639)", async () => {
    const api = installApi();
    vi.mocked(api.searchMods).mockResolvedValue({
      ok: true,
      data: {
        items: [awesomeDetail, superDetail],
        pagination: { index: 0, pageSize: 50, resultCount: 2, totalCount: 2 },
      },
    });
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole("radio", { name: "Discover mods" }));
    await screen.findByText("Awesome Spyglass!");
    expect(screen.getByText("Super Spyglass Plus")).toBeInTheDocument();
    const searchCalls = vi.mocked(api.searchMods).mock.calls.length;

    await user.click(screen.getByRole("checkbox", { name: "Hide already added" }));
    expect(screen.queryByText("Awesome Spyglass!")).not.toBeInTheDocument();
    expect(screen.getByText("Super Spyglass Plus")).toBeInTheDocument();
    expect(screen.getByText(/already added hidden on this page · catalog pages unchanged/i)).toBeInTheDocument();
    expect(vi.mocked(api.searchMods).mock.calls.length).toBe(searchCalls);
  });

  it("keeps Discover search when switching back from Server mods (#639)", async () => {
    installApi();
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole("radio", { name: "Discover mods" }));
    const search = screen.getByRole("textbox", { name: "Search" });
    await user.clear(search);
    await user.type(search, "structures");
    await user.click(screen.getByRole("radio", { name: /Server mods/i }));
    expect(screen.getByText("Awesome Spyglass!")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Discover mods" }));
    expect(screen.getByRole("textbox", { name: "Search" })).toHaveValue("structures");
  });
});
