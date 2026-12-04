import type { ReactElement } from "react";
import { Button, Group, Text, Title } from "@mantine/core";
import { NEWGEN_DISCORD_INVITE_URL, NEWGEN_GITHUB_URL } from "@shared/newgen-community";
import { DiscordMarkIcon, GithubMarkIcon } from "@ui/BrandMarkIcons/BrandMarkIcons";
import classes from "../SettingsPage.module.css";

export function SettingsAboutCommunitySection(): ReactElement {
  return (
    <section className={classes.section} aria-labelledby="settings-community" data-settings-community>
      <Title order={3} size="h4" id="settings-community">
        Community
      </Title>
      <Text size="sm" c="dimmed">
        NewGen source and issues, plus the Untamed Kingdom server community.
      </Text>
      <Group gap="sm" align="center" mt="xs">
        <Button
          component="a"
          href={NEWGEN_GITHUB_URL}
          target="_blank"
          rel="noreferrer"
          size="sm"
          variant="default"
          color="gray"
          leftSection={<GithubMarkIcon size={16} />}
          data-settings-community-github
        >
          GitHub
        </Button>
        <Button
          component="a"
          href={NEWGEN_DISCORD_INVITE_URL}
          target="_blank"
          rel="noreferrer"
          size="sm"
          variant="default"
          color="gray"
          leftSection={<DiscordMarkIcon size={16} />}
          data-settings-community-discord
        >
          Discord
        </Button>
      </Group>
    </section>
  );
}
