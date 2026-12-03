import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "./AppProviders";
import { AppShellLayout } from "./AppShellLayout";

describe("AppShellLayout", () => {
  it("renders the sidebar and page content", () => {
    render(
      <AppProviders density="compact">
        <AppShellLayout
          route="overview"
          onNavigate={vi.fn()}
          steamCmdDetected={false}
          steamCmdRunning={false}
          officialVersion={null}
          officialNetworkStatus="unknown"
          appVersion="0.1.0"
        >
          <div>page-body</div>
        </AppShellLayout>
      </AppProviders>,
    );

    // Vite/Vitest resolves `*.png` imports to a URL string (see env.d.ts); no fileMock needed.
    const brand = screen.getByAltText("Obsidian Command NewGen");
    expect(brand).toBeInTheDocument();
    expect(brand).toHaveAttribute("src", expect.stringMatching(/\S/));
    expect(screen.getByText("page-body")).toBeInTheDocument();
    const serversNav = screen.getByRole("button", { name: "Servers" });
    expect(serversNav).toHaveAttribute("data-active");
  });

  it("still supports an optional global error banner for rare app-wide failures", async () => {
    const onDismissError = vi.fn();

    render(
      <AppProviders>
        <AppShellLayout
          route="overview"
          onNavigate={vi.fn()}
          steamCmdDetected={false}
          steamCmdRunning={false}
          officialVersion={null}
          officialNetworkStatus="unknown"
          appVersion="0.1.0"
          error="Boom"
          onDismissError={onDismissError}
        >
          <div>page-body</div>
        </AppShellLayout>
      </AppProviders>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Boom");
    screen.getByRole("button", { name: /dismiss error/i }).click();
    expect(onDismissError).toHaveBeenCalledTimes(1);
  });

  it("renders a blocking busy overlay over the shell", () => {
    render(
      <AppProviders density="compact">
        <AppShellLayout
          route="overview"
          onNavigate={vi.fn()}
          steamCmdDetected={false}
          steamCmdRunning={false}
          officialVersion={null}
          officialNetworkStatus="unknown"
          appVersion="0.1.0"
          busyOverlay={{
            title: "Stopping server",
            message: "Island: Saving world…",
            percent: 10,
          }}
        >
          <button type="button">should-be-blocked</button>
        </AppShellLayout>
      </AppProviders>,
    );

    expect(screen.getByRole("alertdialog")).toHaveAttribute("data-app-busy-overlay");
    expect(screen.getByText("Stopping server")).toBeInTheDocument();
    expect(screen.getByText("Island: Saving world…")).toBeInTheDocument();
  });

  it("renders a Docker-style sidebar rail edge toggle (#107)", async () => {
    const user = userEvent.setup();

    render(
      <AppProviders density="compact">
        <AppShellLayout
          route="overview"
          onNavigate={vi.fn()}
          steamCmdDetected={false}
          steamCmdRunning={false}
          officialVersion={null}
          officialNetworkStatus="unknown"
          appVersion="0.1.0"
        >
          <div>page-body</div>
        </AppShellLayout>
      </AppProviders>,
    );

    const toggle = screen.getByRole("button", { name: "Collapse navigation" });
    expect(toggle).toBeInTheDocument();
    await user.click(toggle);
    expect(screen.getByRole("button", { name: "Expand navigation" })).toBeInTheDocument();
  });

  it("keeps a single shared scene across shell routes and honors the existing background preference", () => {
    const { container, rerender } = render(
      <AppProviders density="compact">
        <AppShellLayout
          route="overview"
          onNavigate={vi.fn()}
          steamCmdDetected={false}
          steamCmdRunning={false}
          officialVersion={null}
          officialNetworkStatus="unknown"
          appVersion="0.1.0"
        >
          <div>page-body</div>
        </AppShellLayout>
      </AppProviders>,
    );
    const scene = container.querySelector("[data-shell-scene]");
    expect(scene).not.toBeNull();

    rerender(
      <AppProviders density="compact" themeSelection={{ family: "glassy", scheme: "dark" }} sceneBackground>
        <AppShellLayout
          route="overview"
          onNavigate={vi.fn()}
          steamCmdDetected={false}
          steamCmdRunning={false}
          officialVersion={null}
          officialNetworkStatus="unknown"
          appVersion="0.1.0"
        >
          <div>page-body</div>
        </AppShellLayout>
      </AppProviders>,
    );
    expect(container.querySelector("[data-shell-scene]")).toBe(scene);
    expect(container.querySelectorAll("[data-shell-scene]")).toHaveLength(1);

    rerender(
      <AppProviders density="compact" themeSelection={{ family: "glassy", scheme: "dark" }} sceneBackground={false}>
        <AppShellLayout
          route="overview"
          onNavigate={vi.fn()}
          steamCmdDetected={false}
          steamCmdRunning={false}
          officialVersion={null}
          officialNetworkStatus="unknown"
          appVersion="0.1.0"
        >
          <div>page-body</div>
        </AppShellLayout>
      </AppProviders>,
    );
    expect(container.querySelector("[data-shell-scene]")).toBeNull();
  });
});
