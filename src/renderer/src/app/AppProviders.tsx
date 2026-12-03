import type { ReactElement } from "react";
import { ModalsProvider } from "@mantine/modals";
import { Notifications } from "@mantine/notifications";
import { MantineProvider } from "@mantine/core";
import { DatesProvider } from "@mantine/dates";
import { createContext, useContext, useLayoutEffect, useMemo, type PropsWithChildren } from "react";
import { createAppCssVariablesResolverForAppearance, createAppThemeForAppearance } from "@theme/theme";
import { resolveThemeSelection, withoutSceneBackground } from "@theme/themes";
import type { UiDensity } from "@theme/tokens";
import {
  DEFAULT_WORKSPACE_PANELS_OPTION,
  resolveWorkspacePanelsOption,
  type WorkspacePanelsOption,
} from "@shared/workspace/workspacePanels";
import type { ThemeSelection, WorkspacePanelsId } from "@shared/settings/appearance";
import { RowActionMenuProvider } from "@ui/RowActionMenu/RowActionMenuProvider";
import { isRendererTest } from "@renderer/shared/isRendererTest";
import { NewGenVisualPreferences, useNewGenVisualPreferences } from "./NewGenVisualPreferences";
import { NewGenAudio } from "./NewGenAudio";
import { NewGenAtmosphere } from "./NewGenAtmosphere";

const UiDensityContext = createContext<UiDensity>("compact");
const ShellSceneContext = createContext(false);

export function useUiDensity(): UiDensity {
  return useContext(UiDensityContext);
}

/** True when the shared window scene is enabled. */
export function useShellScene(): boolean {
  return useContext(ShellSceneContext);
}

const WorkspacePanelsContext = createContext<WorkspacePanelsOption>(DEFAULT_WORKSPACE_PANELS_OPTION);

/** How the server workspace arranges its panels (Settings → Appearance). */
export function useWorkspacePanels(): WorkspacePanelsOption {
  return useContext(WorkspacePanelsContext);
}

interface Props extends PropsWithChildren {
  /** Compact (default) or Comfortable. */
  density?: UiDensity;
  /** Appearance family + scheme. Unknown selections fall back to the shipped family/scheme. */
  themeSelection?: ThemeSelection | null;
  /** Glassy night scene. Off clears the photo, grid, and veil. */
  sceneBackground?: boolean;
  /** Server-workspace panels option. Unknown ids fall back to Auto. */
  workspacePanels?: WorkspacePanelsId | string | null;
}

export function AppProviders({
  children,
  density = "compact",
  themeSelection = null,
  sceneBackground = true,
  workspacePanels = null,
}: Props): ReactElement {
  const themeFamily = themeSelection?.family;
  const themeScheme = themeSelection?.scheme;
  const appearance = useMemo(() => {
    const selected = resolveThemeSelection(
      themeFamily === undefined || themeScheme === undefined ? null : { family: themeFamily, scheme: themeScheme },
    );
    return sceneBackground ? selected : withoutSceneBackground(selected);
  }, [themeFamily, themeScheme, sceneBackground]);
  const panels = useMemo(() => resolveWorkspacePanelsOption(workspacePanels), [workspacePanels]);
  const shellScene = sceneBackground;
  const theme = useMemo(() => {
    const base = createAppThemeForAppearance(appearance, density);
    if (!isRendererTest()) {
      return base;
    }
    // jsdom + Floating UI: keep Menu/Select dropdowns mounted inline and
    // skip enter/exit transitions so Testing Library can see options/items.
    return {
      ...base,
      components: {
        ...base.components,
        Transition: {
          defaultProps: { duration: 0, exitDuration: 0 },
        },
        Modal: {
          defaultProps: { transitionProps: { duration: 0 } },
        },
        // AppPanelModal uses Modal.Root, which does not read Modal defaultProps.
        ModalRoot: {
          defaultProps: { transitionProps: { duration: 0 } },
        },
        Drawer: {
          defaultProps: { transitionProps: { duration: 0 } },
        },
        Tooltip: {
          // Mantine 9.7+: hideDetached defaults on; jsdom zero-size rects hide every
          // tooltip in Vitest unless env="test" or hideDetached={false}.
          defaultProps: { transitionProps: { duration: 0 }, hideDetached: false },
        },
        Select: {
          defaultProps: {
            comboboxProps: {
              withinPortal: false,
              transitionProps: { duration: 0 },
            },
          },
        },
        Menu: {
          defaultProps: {
            withinPortal: false,
            transitionProps: { duration: 0 },
          },
        },
        Popover: {
          defaultProps: {
            withinPortal: false,
            transitionProps: { duration: 0 },
            hideDetached: false,
          },
        },
        TimePicker: {
          defaultProps: {
            popoverProps: {
              withinPortal: false,
              transitionProps: { duration: 0 },
            },
          },
        },
      },
    };
  }, [appearance, density]);
  const cssVariablesResolver = useMemo(
    () => createAppCssVariablesResolverForAppearance(appearance, density),
    [appearance, density],
  );

  // On <html> so Mantine portals (Modal/Drawer under document.body) inherit
  // compact input height/padding from globals.css.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.uiDensity = density;
    root.dataset.newgenBackground = sceneBackground ? "on" : "off";
    return () => {
      delete root.dataset.uiDensity;
      delete root.dataset.newgenBackground;
    };
  }, [density, sceneBackground]);

  const notificationsAutoClose = isRendererTest() ? false : 5000;

  return (
    <UiDensityContext.Provider value={density}>
      <ShellSceneContext.Provider value={shellScene}>
        <WorkspacePanelsContext.Provider value={panels}>
          {/*
          `forceColorScheme`, not `defaultColorScheme`: the latter only seeds the
          first mount, so a theme whose scheme differs from the mounted one would
          swap the palette and keep the old scheme (and a stale Mantine-stored
          scheme could override the stored preference). If a later slice lets the
          operator follow the OS scheme, this moves to the scheme manager.
        */}
          <MantineProvider
            theme={theme}
            cssVariablesResolver={cssVariablesResolver}
            forceColorScheme={appearance.colorScheme}
            {...(isRendererTest() ? { env: "test" as const } : {})}
          >
            <DatesProvider settings={{ consistentWeeks: true }}>
              <NewGenVisualPreferences>
                <LocalizedModals>
                  <RowActionMenuProvider>
                    <NewGenAtmosphere enabled={shellScene} />
                    <NewGenAudio />
                    <Notifications position="bottom-right" autoClose={notificationsAutoClose} />
                    {children}
                  </RowActionMenuProvider>
                </LocalizedModals>
              </NewGenVisualPreferences>
            </DatesProvider>
          </MantineProvider>
        </WorkspacePanelsContext.Provider>
      </ShellSceneContext.Provider>
    </UiDensityContext.Provider>
  );
}

function LocalizedModals({ children }: PropsWithChildren): ReactElement {
  const { text } = useNewGenVisualPreferences();
  return (
    <ModalsProvider
      modalProps={{
        centered: true,
        ...(isRendererTest() ? { transitionProps: { duration: 0 } } : {}),
      }}
      labels={{ confirm: text("Confirm", "Megerősítés"), cancel: text("Cancel", "Mégse") }}
    >
      {children}
    </ModalsProvider>
  );
}
