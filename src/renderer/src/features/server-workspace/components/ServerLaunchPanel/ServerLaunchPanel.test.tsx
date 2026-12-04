import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@app/AppProviders";
import type { ServerProfile } from "@shared/types";
import { buildLaunchPreviewParts } from "./serverLaunchModel";
import { ServerLaunchPanel } from "./ServerLaunchPanel";

function profile(partial: Partial<ServerProfile> = {}): ServerProfile {
  return {
    id: "srv-a",
    name: "Island",
    map: "TheIsland_WP",
    installDir: "C:\\ark\\a",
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
    structuredLaunchArgs: {},
    mods: [],
    disabledMods: [],
    modMetadataCache: {},

    autoStart: false,

    useAsaApi: false,
    useAsaApiLoader: false,
    enabled: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

describe("ServerLaunchPanel", () => {
  beforeEach(() => {
    window.api = {
      ...(window.api ?? {}),
      updateServerPatch: vi.fn(async () => ({ ok: true as const, data: profile() })),
    } as typeof window.api;
  });

  it("shows normalized passive IDs in both effective launch lists", () => {
    const preview = buildLaunchPreviewParts({
      server: profile({ mods: ["123", "456"] }),
      structured: {},
      extraArgs: ["-passivemods=123 456"],
    });

    expect(preview.yark).toContain("-mods=123,456");
    expect(preview.yark).toContain("-passivemods=123,456");
    expect(preview.raw).not.toContain("-passivemods=123 456");
  });

  it("renders common structured options and opens the catalog (#93)", async () => {
    const user = userEvent.setup();

    render(
      <AppProviders>
        <ServerLaunchPanel server={profile()} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    expect(screen.getByTestId("server-launch-panel")).toBeInTheDocument();
    expect(screen.getByText(/world & gameplay/i)).toBeInTheDocument();
    expect(screen.queryByText(/cluster edge/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^extra arguments$/i)).toBeInTheDocument();
    expect(screen.getByText(/ForceAllowCaveFlyers/i)).toBeInTheDocument();
    // -passivemods= moved to the Mods tab (#509).
    expect(screen.queryByText(/passivemods/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /browse asa catalog/i }));
    expect(await screen.findByRole("dialog", { name: /asa launch-options catalog/i })).toBeInTheDocument();
  });

  it("shows managed-in copy for NewGen-managed catalog rows (#381)", async () => {
    const user = userEvent.setup();

    render(
      <AppProviders>
        <ServerLaunchPanel server={profile()} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    await user.click(screen.getByRole("button", { name: /browse asa catalog/i }));
    await screen.findByRole("dialog", { name: /asa launch-options catalog/i });
    await user.click(screen.getByRole("button", { name: /NewGen-managed filter/i }));

    expect(
      await screen.findAllByText(
        /NewGen already manages this from Server settings\. Do not add it in Extra arguments\./,
      ),
    ).not.toHaveLength(0);
    expect(
      screen.getByText(/NewGen already manages this from Mods\. Do not add it in Extra arguments\./),
    ).toBeInTheDocument();
    expect(screen.queryByText(/extraArgs:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/lifecycle\/profile argument/i)).not.toBeInTheDocument();
    expect(screen.getByText(/^Where to change it$/i)).toBeInTheDocument();
  });

  it("keeps tribe-log dependents disabled until parents are on (#93)", () => {
    render(
      <AppProviders>
        <ServerLaunchPanel server={profile()} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    expect(screen.getByLabelText(/enable -servergamelogincludetribelogs/i)).toBeDisabled();
    expect(screen.getByLabelText(/enable -serverrconoutputtribelogs/i)).toBeDisabled();
  });

  it("warns when custom map mod is disabled (#194)", () => {
    render(
      <AppProviders>
        <ServerLaunchPanel
          server={profile({
            map: "Svartalfheim_WP",
            mapModId: "962796",
            mods: ["962796"],
            disabledMods: ["962796"],
          })}
          onServerUpdated={vi.fn()}
        />
      </AppProviders>,
    );

    expect(screen.getByText(/custom map mod inconsistent/i)).toBeInTheDocument();
    expect(screen.getByText(/disabled and will be omitted from -mods=/i)).toBeInTheDocument();
  });

  it("shows inline caution on ForceRespawnDinos when enabled (#93)", () => {
    render(
      <AppProviders>
        <ServerLaunchPanel
          server={profile({
            structuredLaunchArgs: {
              forcerespawndinos: { enabled: true },
            },
          })}
          onServerUpdated={vi.fn()}
        />
      </AppProviders>,
    );

    expect(screen.queryByText(/sticky launch flags enabled/i)).not.toBeInTheDocument();
    expect(screen.getByText(/wipes wild dinos on every start/i)).toBeInTheDocument();
  });

  it("exposes option descriptions on a keyboard-focusable label (#93)", () => {
    render(
      <AppProviders>
        <ServerLaunchPanel server={profile()} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    const label = screen.getByText("-NoBattlEye");
    expect(label.tabIndex).toBe(0);
    expect(screen.getByText("Run server without BattleEye")).toBeInTheDocument();
  });

  it("filters curated flags by token, description, or group (#352)", async () => {
    const user = userEvent.setup();

    render(
      <AppProviders>
        <ServerLaunchPanel server={profile()} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    expect(screen.getByText(/ForceAllowCaveFlyers/i)).toBeInTheDocument();
    expect(screen.queryByText(/passivemods/i)).not.toBeInTheDocument();

    const search = screen.getByLabelText(/filter launch flags/i);
    await user.type(search, "battleye");

    expect(screen.getByText(/-NoBattlEye/i)).toBeInTheDocument();
    expect(screen.queryByText(/ForceAllowCaveFlyers/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^extra arguments$/i)).toBeInTheDocument();
  });

  it("shows an empty state when search has no matches (#352)", async () => {
    const user = userEvent.setup();

    render(
      <AppProviders>
        <ServerLaunchPanel server={profile()} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    await user.type(screen.getByLabelText(/filter launch flags/i), "zzznomatch");

    expect(screen.getByText(/no flags match your search/i)).toBeInTheDocument();
    expect(screen.queryByText(/ForceAllowCaveFlyers/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^extra arguments$/i)).toBeInTheDocument();
  });

  it("restores the full grouped list when search is cleared (#352)", async () => {
    const user = userEvent.setup();

    render(
      <AppProviders>
        <ServerLaunchPanel server={profile()} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    const search = screen.getByLabelText(/filter launch flags/i);
    await user.type(search, "battleye");
    expect(screen.queryByText(/ForceAllowCaveFlyers/i)).not.toBeInTheDocument();

    await user.clear(search);
    expect(screen.getByText(/ForceAllowCaveFlyers/i)).toBeInTheDocument();
    expect(screen.getByText(/world & gameplay/i)).toBeInTheDocument();
  });

  it("keeps group on-counts stable while filtering (#352)", async () => {
    const user = userEvent.setup();

    render(
      <AppProviders>
        <ServerLaunchPanel server={profile()} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    const securitySection = screen.getByText(/security & integrity/i).closest("section");
    expect(securitySection).not.toBeNull();
    const countBefore = securitySection!.textContent?.match(/\d+\/\d+/)?.[0];
    expect(countBefore).toBeTruthy();

    await user.type(screen.getByLabelText(/filter launch flags/i), "battleye");

    const securitySectionAfter = screen.getByText(/security & integrity/i).closest("section");
    expect(securitySectionAfter).not.toBeNull();
    const countAfter = securitySectionAfter!.textContent?.match(/\d+\/\d+/)?.[0];
    expect(countAfter).toBe(countBefore);
  });

  it("colors preview legend terms to match token classes (#510)", () => {
    render(
      <AppProviders>
        <ServerLaunchPanel server={profile()} onServerUpdated={vi.fn()} />
      </AppProviders>,
    );

    const legend = screen.getByTestId("launch-preview-legend");
    expect(within(legend).getByText("NewGen-managed").className).toMatch(/previewNewGen/);
    expect(within(legend).getByText("Structured").className).toMatch(/previewStructured/);
    expect(within(legend).getByText("Caution").className).toMatch(/previewCaution/);
    expect(within(legend).getByText("Raw").className).toMatch(/previewRaw/);
    expect(legend).not.toHaveTextContent(/secrets redacted/i);
  });
});
