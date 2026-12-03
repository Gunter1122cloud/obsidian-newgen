import { useNewGenLabel } from "@app/newGenLabels";
import type { ReactElement } from "react";
import { useMemo, useState } from "react";
import { Button, Stack, Text, Textarea } from "@mantine/core";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { validateMapIdentity } from "@shared/asa/map-identity";
import type { ServerProfile } from "@shared/types";
import {
  buildStructuredLaunchToken,
  isStructuredDependencyMet,
  isStructuredOptionEffectivelyEnabled,
} from "@shared/asa/structured-launch-options";
import { useUiDensity } from "@app/AppProviders";
import { LaunchOptionsCatalogModal } from "@features/servers/components/LaunchOptionsCatalogModal/LaunchOptionsCatalogModal";
import { AppAlert } from "@ui/AppAlert/AppAlert";
import { AppSurfaceCard } from "@ui/AppSurfaceCard/AppSurfaceCard";
import { EmptyState } from "@ui/EmptyState/EmptyState";
import { SearchField } from "@ui/SearchField/SearchField";
import { WorkspaceSectionHeader } from "@ui/WorkspaceSectionHeader/WorkspaceSectionHeader";
import { ServerLaunchOptionRow } from "./ServerLaunchOptionRow";
import { ServerLaunchPreview } from "./ServerLaunchPreview";
import {
  buildLaunchPreviewParts,
  filterGroupedStructuredOptions,
  findLaunchArgConflicts,
  groupStructuredOptions,
  STRUCTURED_LAUNCH_GROUP_ORDER,
  structuredLaunchGroupLabel,
} from "./serverLaunchModel";
import { useServerLaunchPersist } from "./useServerLaunchPersist";
import classes from "./ServerLaunchPanel.module.css";

interface Props {
  server: ServerProfile;
  onServerUpdated: () => void;
}

export function ServerLaunchPanel(props: Props): ReactElement {
  const tr = useNewGenLabel();
  const density = useUiDensity();
  const inputSize: "xs" | "sm" = density === "compact" ? "xs" : "sm";
  const [previewOpen, setPreviewOpen] = useState(true);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const { structured, rawText, setRawText, extraArgs, error, setEnabled, setValue, persistExtraArgsFromRaw } =
    useServerLaunchPersist(props.server, props.onServerUpdated);

  const mapIdentityWarnings = useMemo(
    () =>
      validateMapIdentity({
        map: props.server.map,
        mapModId: props.server.mapModId,
        mods: props.server.mods,
        disabledMods: props.server.disabledMods,
        passiveMods: props.server.passiveMods,
      }).filter((issue) => issue.severity === "warning"),
    [props.server.disabledMods, props.server.map, props.server.mapModId, props.server.mods, props.server.passiveMods],
  );
  const conflicts = useMemo(() => findLaunchArgConflicts({ structured, extraArgs }), [structured, extraArgs]);
  const grouped = useMemo(() => groupStructuredOptions(), []);
  const filteredGrouped = useMemo(() => filterGroupedStructuredOptions(grouped, searchQuery), [grouped, searchQuery]);
  const hasSearchQuery = searchQuery.trim().length > 0;
  const hasSearchMatches = filteredGrouped.size > 0;
  // Preview cautions stay fleet-wide: filtering hides rows but argv still emits every enabled flag.
  const activeWarnings = useMemo(() => {
    return [...grouped.values()]
      .flat()
      .filter((o) => o.curation.operatorWarning && isStructuredOptionEffectivelyEnabled(o.curation.id, structured));
  }, [grouped, structured]);
  const cautionTokens = useMemo(() => {
    const set = new Set<string>();
    for (const o of activeWarnings) {
      const token = buildStructuredLaunchToken(o.entry, structured[o.curation.id]?.value);
      if (token !== null) set.add(token);
    }
    return set;
  }, [activeWarnings, structured]);
  const preview = useMemo(
    () =>
      buildLaunchPreviewParts({
        server: props.server,
        structured,
        extraArgs,
      }),
    [props.server, structured, extraArgs],
  );

  return (
    <AppSurfaceCard tone="flat" fill padding={0} radius={0} className={classes.panel} data-testid="server-launch-panel">
      <WorkspaceSectionHeader
        title="Launch options"
        subtitle="Hover a flag for its description. NewGen manages map, port, and cluster. Platform defaults to ALL unless set here."
        actions={
          <Button size={inputSize} variant="default" onClick={() => setCatalogOpen(true)}>
            {tr("Browse ASA catalog")}
          </Button>
        }
      />
      <div className={classes.launchWorkspace}>
        <div className={classes.scroll}>
          <Stack gap="sm">
            <SearchField
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder={tr("Filter flags by name, description, or group")}
              label={tr("Filter launch flags")}
              size={inputSize}
            />

            {mapIdentityWarnings.length > 0 ? (
              <AppAlert color="attention" title={tr("Custom map mod inconsistent")}>
                <Stack gap={4}>
                  {mapIdentityWarnings.map((issue) => (
                    <Text key={`${issue.field}:${issue.message}`} size="sm">
                      {issue.message}
                    </Text>
                  ))}
                  <Text size="xs" c="dimmed">
                    {tr("Fix Map / Mods before Start. NewGen blocks launch until the map mod is linked and enabled.")}
                  </Text>
                </Stack>
              </AppAlert>
            ) : null}

            <div className={classes.groups}>
              {hasSearchQuery && !hasSearchMatches ? (
                <EmptyState
                  layout="stacked"
                  icon={<MagnifyingGlass size={20} />}
                  title="No flags match your search"
                  description="Try another token or group name, or clear the filter to see every curated option."
                />
              ) : null}
              {STRUCTURED_LAUNCH_GROUP_ORDER.map((groupId) => {
                const options = filteredGrouped.get(groupId) ?? [];
                if (options.length === 0) return null;
                const allInGroup = grouped.get(groupId) ?? [];
                const onCount = allInGroup.filter((o) =>
                  isStructuredOptionEffectivelyEnabled(o.curation.id, structured),
                ).length;
                return (
                  <section key={groupId} className={classes.groupSection}>
                    <div className={classes.groupHeader}>
                      <span className={classes.groupTitle}>{tr(structuredLaunchGroupLabel(groupId))}</span>
                      <Text size="xs" c="dimmed">
                        {onCount}/{allInGroup.length}
                      </Text>
                    </div>
                    <div className={classes.optionGrid}>
                      {options.map((option) => {
                        const dependencyMet = isStructuredDependencyMet(option.curation.id, structured);
                        return (
                          <ServerLaunchOptionRow
                            key={option.curation.id}
                            option={option}
                            selection={structured[option.curation.id]}
                            inputSize={inputSize}
                            dependencyMet={dependencyMet}
                            onEnabledChange={(enabled) =>
                              void setEnabled(option.curation.id, enabled, option.curation.defaultValue)
                            }
                            onValueChange={(value) => setValue(option.curation.id, value)}
                          />
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </Stack>
        </div>

        {/*
         * Extra arguments and the effective command sit outside the scroller: they are what the
         * operator checks *while* toggling flags, so they stay on screen and only the option
         * grid scrolls.
         */}
        <Stack gap="sm" className={classes.footer}>
          {/*
           * Persist failures belong next to the controls that caused them: the option grid
           * above is the scroller, so an error rendered up there would scroll out of sight
           * and a failed toggle would look like a silent snap-back.
           */}
          {error !== null ? <AppAlert color="red">{error}</AppAlert> : null}
          <AppSurfaceCard tone="flat" radius={0}>
            <Stack gap="xs">
              <Textarea
                label={tr("Extra arguments")}
                description='Example: -CustomNotificationURL="http://example.com/notice.html"'
                value={rawText}
                onChange={(e) => setRawText(e.currentTarget.value)}
                onBlur={() => {
                  void persistExtraArgsFromRaw();
                }}
                minRows={3}
                maxRows={6}
                autosize
                size={inputSize}
              />
              {conflicts.length > 0 ? (
                <AppAlert color="red" title={tr("Conflicts")}>
                  <Stack gap={4}>
                    {conflicts.map((c) => (
                      <Text key={c.message} size="sm">
                        {c.message}
                      </Text>
                    ))}
                  </Stack>
                </AppAlert>
              ) : null}
            </Stack>
          </AppSurfaceCard>

          <ServerLaunchPreview
            installDir={props.server.installDir}
            useAsaApi={props.server.useAsaApi === true}
            useAsaApiLoader={props.server.useAsaApiLoader === true}
            inputSize={inputSize}
            open={previewOpen}
            onToggle={() => setPreviewOpen((v) => !v)}
            yark={preview.yark}
            structured={preview.structured}
            raw={preview.raw}
            cautionTokens={cautionTokens}
          />
        </Stack>
      </div>

      <LaunchOptionsCatalogModal opened={catalogOpen} onClose={() => setCatalogOpen(false)} />
    </AppSurfaceCard>
  );
}
