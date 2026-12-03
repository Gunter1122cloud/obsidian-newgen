import type { ReactElement } from "react";
import { Group, Text, UnstyledButton } from "@mantine/core";
import { CaretRight } from "@phosphor-icons/react";
import { formatMapDisplayName } from "@shared/asa/map-identity";
import type { ServerProfile } from "@shared/types";
import { MapArtThumb } from "@ui/MapArtThumb/MapArtThumb";
import { resolveNewGenCover } from "@ui/MapArtThumb/newGenCover";
import classes from "./ServerCard.module.css";

interface Props {
  server: ServerProfile;
  compact: boolean;
  overview?: boolean;
  openLabel: string;
  onOpenWorkspace: () => void;
}

export function ServerCardIdentity(props: Props): ReactElement {
  const { server, compact, openLabel, onOpenWorkspace } = props;
  const cover = resolveNewGenCover(server.map);

  if (props.overview) {
    return (
      <UnstyledButton
        className={classes.commandHero}
        onClick={onOpenWorkspace}
        aria-label={openLabel}
        data-open-settings
        data-newgen-cover={cover !== null || undefined}
      >
        {cover !== null ? (
          <img className={classes.commandCover} src={cover} alt="" draggable={false} />
        ) : (
          <MapArtThumb
            mapId={server.map}
            mapModId={server.mapModId}
            modThumbnailUrl={server.mapModId ? server.modMetadataCache?.[server.mapModId]?.thumbnailUrl : null}
            size="lg"
            className={classes.commandFallback}
          />
        )}
        <div className={classes.commandIdentity}>
          <div className={classes.identityText}>
            <Text className={classes.commandMap} title={server.map} lineClamp={1}>
              {formatMapDisplayName(server.map)}
            </Text>
            <Text className={classes.commandName} lineClamp={1}>
              {server.name}
            </Text>
            <Text className={classes.commandSession} lineClamp={1}>
              {server.sessionName}
            </Text>
          </div>
          <CaretRight size={20} weight="bold" aria-hidden />
        </div>
      </UnstyledButton>
    );
  }

  return (
    <UnstyledButton
      className={classes.identityOpen}
      onClick={onOpenWorkspace}
      aria-label={openLabel}
      data-open-settings
      data-newgen-cover={cover !== null || undefined}
    >
      {cover !== null && (
        <>
          <img className={classes.cover} src={cover} alt="" draggable={false} />
          <span className={classes.coverVeil} aria-hidden="true" />
        </>
      )}
      <Group gap={compact ? "xs" : "sm"} align="center" wrap="nowrap" className={classes.identity}>
        <MapArtThumb
          mapId={server.map}
          mapModId={server.mapModId}
          modThumbnailUrl={server.mapModId ? server.modMetadataCache?.[server.mapModId]?.thumbnailUrl : null}
          size={compact ? "md" : "lg"}
          shape="rounded"
          className={classes.thumb}
        />
        <div className={classes.identityText}>
          <Text className={classes.title} lineClamp={1}>
            {server.name}
          </Text>
          <Text className={classes.subtitle} c="dimmed" lineClamp={1}>
            {server.sessionName}
          </Text>
        </div>
        <CaretRight className={classes.openChevron} size={compact ? 16 : 18} aria-hidden />
      </Group>
    </UnstyledButton>
  );
}
