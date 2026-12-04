import { Group, Stack, Tabs, Title } from "@mantine/core";
import type { ServerInstallationInfo, ServerProfile, ServerRuntimeInfo } from "@shared/types";
import { AppAlert } from "@ui/AppAlert/AppAlert";
import { AppSurfaceCard } from "@ui/AppSurfaceCard/AppSurfaceCard";
import { DismissibleHint } from "@ui/DismissibleHint/DismissibleHint";
import type { ReactElement } from "react";
import { BackupHistoryTable } from "./BackupHistoryTable";
import { BackupRestoreModal } from "./BackupRestoreModal";
import classes from "./BackupsPage.module.css";
import { BackupKindSettings } from "./components/BackupKindSettings/BackupKindSettings";
import { BackupListToolbar } from "./components/BackupListToolbar/BackupListToolbar";
import { BackupProtectionModal } from "./components/BackupProtectionModal/BackupProtectionModal";
import { ServerBackupDestination } from "./components/ServerBackupDestination/ServerBackupDestination";
import { ServerBackupHeader } from "./components/ServerBackupHeader/ServerBackupHeader";
import { formatSize, KIND_TABS, BACKUPS_KINDS_HINT_STORAGE_KEY } from "./model/serverBackupPanelModel";
import { useServerBackupPanel } from "./hooks/useServerBackupPanel";

interface Props {
  server: ServerProfile;
  runtime: ServerRuntimeInfo | null;
  installation?: ServerInstallationInfo | null;
  embedded?: boolean;
  opsLocked?: boolean;
  opsLockReason?: string;
  createLocked?: boolean;
  createLockReason?: string;
}

export function ServerBackupPanel(props: Props): ReactElement {
  const panel = useServerBackupPanel(props);
  const embedded = props.embedded === true;
  const showManualCreate = panel.activeKind !== "players";
  const createTooltip = panel.createBlocked
    ? panel.createBlockReason
    : panel.activeKind === "world"
      ? "Create a manual world save backup now"
      : "Create a manual backup of Game.ini and GameUserSettings.ini";
  const deleteTooltip =
    panel.actionableSelectedIds.length === 0
      ? "Select backups to delete"
      : `Permanently delete ${panel.actionableSelectedIds.length} selected backup${panel.actionableSelectedIds.length === 1 ? "" : "s"}`;

  const sections = (
    <>
      {panel.draftPolicy !== null && (
        <ServerBackupDestination
          draftPolicy={panel.draftPolicy}
          defaultBackupHint={panel.defaultBackupHint}
          resolvedRoot={panel.resolvedRoot}
          busy={panel.busy}
          browsingDir={panel.browsingDir}
          onDraftPolicyChange={panel.setDraftPolicy}
          onBrowseBackupDir={() => void panel.browseBackupDir()}
          onOpenDestination={() => void panel.openDestination()}
        />
      )}

      {!panel.installReady && (
        <AppAlert color="attention" variant="light" title="Install files required" data-backup-install-lock>
          {panel.installLockReason} You can still browse, export, import, and delete archived backups.
        </AppAlert>
      )}

      {panel.policy?.schedulePaused === true && (
        <AppAlert color="red" variant="light" title="World schedule paused" data-backup-schedule-paused>
          Scheduled world backups are paused for this NewGen session after repeated failures. Policy stays enabled;
          restart NewGen to resume after fixing the cause (destination, map folder, or disk space).
        </AppAlert>
      )}

      {panel.showMissingOnDiskAlert && (
        <AppAlert
          color="attention"
          variant="light"
          title="Backup file missing"
          data-backup-missing-on-disk
          withCloseButton
          onClose={panel.dismissMissingOnDiskAlert}
        >
          {panel.missingOnDisk.missingCount === 1
            ? "1 backup is missing on disk"
            : `${panel.missingOnDisk.missingCount} backups are missing on disk`}
          {panel.missingOnDisk.protectedCount > 0 ? ` (${panel.missingOnDisk.protectedCount} protected)` : ""}. Those
          rows are highlighted in the list. Restore and export stay blocked until the file returns or you remove the row
          from history.
        </AppAlert>
      )}

      <AppSurfaceCard className={classes.listPanel} radius={0}>
        <Tabs
          value={panel.activeKind}
          onChange={(value) => {
            if (value === "world" || value === "players" || value === "ini") {
              panel.selectKind(value);
            }
          }}
          className={classes.kindTabs}
        >
          <Tabs.List className={classes.kindTabList}>
            {KIND_TABS.map((tab) => (
              <Tabs.Tab key={tab.kind} value={tab.kind}>
                {tab.label}
              </Tabs.Tab>
            ))}
          </Tabs.List>

          <Stack gap="sm" className={classes.listStack}>
            {panel.draftPolicy !== null && (
              <BackupKindSettings
                draftPolicy={panel.draftPolicy}
                activeKind={panel.activeKind}
                settingsOpen={panel.settingsOpen}
                onSettingsOpenChange={panel.setSettingsOpen}
                settingsTitle={panel.settingsTitle}
                settingsSummary={panel.settingsSummary}
                busy={panel.busy}
                installReady={panel.installReady}
                onDraftPolicyChange={panel.setDraftPolicy}
              />
            )}

            <BackupListToolbar
              activeKind={panel.activeKind}
              activeKindLabel={panel.activeKindLabel}
              serverMap={props.server.map}
              kindBackups={panel.kindBackups}
              currentMapOnly={panel.currentMapOnly}
              onCurrentMapOnlyChange={panel.setCurrentMapOnly}
              playerSearch={panel.playerSearch}
              onPlayerSearchChange={panel.setPlayerSearch}
              opsLocked={panel.opsLocked}
              installReady={panel.installReady}
              opsLockReason={panel.opsLockReason}
              createLocked={props.createLocked}
              refreshing={panel.refreshing}
              loading={panel.loading}
              busy={panel.busy}
              busyOp={panel.busyOp}
              showImport={showManualCreate}
              showManualCreate={showManualCreate}
              createBlocked={panel.createBlocked}
              createTooltip={createTooltip}
              createLabel="Backup now"
              deleteTooltip={deleteTooltip}
              actionableSelectedCount={panel.actionableSelectedIds.length}
              onRefresh={() => void panel.forceRefresh()}
              onImport={() => void panel.importBackup()}
              onCreate={() => void panel.createBackup()}
              onDeleteSelected={panel.confirmDeleteSelected}
              onClearFailed={panel.confirmClearFailed}
            />

            <div className={classes.listScroll} data-backup-list>
              <BackupHistoryTable
                key={panel.activeKind}
                kind={panel.activeKind}
                records={panel.displayedBackups}
                selectedIds={panel.selectedIds}
                busy={panel.busy}
                opsLocked={panel.opsLocked}
                fetching={panel.loading && panel.kindBackups.length === 0}
                emptyHint={panel.emptyHint}
                onSelectedIdsChange={panel.setSelectedIds}
                onCopyDetails={(row) => void panel.copyBackupDetails(row)}
                onOpenFolder={(id) => void panel.openBackupFolder(id)}
                onExport={(row) => void panel.exportBackup(row)}
                onRestore={panel.confirmRestore}
                onDelete={panel.confirmDeleteOne}
                onProtect={panel.openProtectModal}
                onSaveProtection={panel.saveBackupProtection}
                formatSize={formatSize}
              />
            </div>
          </Stack>
        </Tabs>
      </AppSurfaceCard>

      <BackupRestoreModal
        backup={panel.restoreTarget}
        serverName={props.server.name}
        serverMap={props.server.map}
        restoreProfilesTribes={panel.restoreProfilesTribes}
        busy={panel.busyOp === "other"}
        onRestoreProfilesTribesChange={panel.setRestoreProfilesTribes}
        onClose={panel.closeRestoreModal}
        onConfirm={() => void panel.runRestore()}
      />

      <BackupProtectionModal
        key={panel.protectTarget?.id ?? "protect-closed"}
        backup={panel.protectTarget}
        saving={panel.busyOp === "other"}
        onClose={panel.closeProtectModal}
        onSave={panel.saveBackupProtection}
      />
    </>
  );

  if (!embedded) {
    return (
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap" gap="sm" align="flex-end">
          <div>
            <Title order={3}>Backups for {props.server.name}</Title>
            <DismissibleHint storageKey={BACKUPS_KINDS_HINT_STORAGE_KEY} title="World vs players vs INI">
              World schedule is separate from player join/leave and INI-on-save backups.
            </DismissibleHint>
          </div>
        </Group>
        {sections}
      </Stack>
    );
  }

  return (
    <AppSurfaceCard tone="flat" fill padding={0} radius={0} className={classes.embeddedShell} data-server-backup-panel>
      <ServerBackupHeader subtitle="World saves, player profiles, and INI archives. Each kind keeps its own schedule." />
      <Stack gap="md" className={classes.embedded}>
        {sections}
      </Stack>
    </AppSurfaceCard>
  );
}
