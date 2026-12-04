import type { MouseEvent as ReactMouseEvent, ReactElement, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Center, TableTd, Tooltip } from "@mantine/core";
import { DragDropContext, Draggable, type DropResult } from "@hello-pangea/dnd";
import { DotsSixVertical } from "@phosphor-icons/react";
import type { DataTableSortStatus } from "mantine-datatable";
import { DataTableDraggableRow } from "mantine-datatable";
import { useRowActionMenuApi } from "@ui/RowActionMenu/RowActionMenuProvider";
import { NewGenDataTable } from "@ui/NewGenDataTable/NewGenDataTable";
import { confirmRemoveServerMod } from "./confirmRemoveServerMod";
import { buildServerModsTableColumns, isModRowBusy } from "./serverModsTableColumns";
import { buildServerModsRowActions } from "./serverModsRowActions";
import { dragReorderTooltip, LOAD_ORDER_SORT, ServerModsTableWrapper } from "./serverModsTableDrag";
import { ServerModsViewSortBar } from "./ServerModsViewSortBar";
import { useServerModsTableLoadOrder } from "./useServerModsTableLoadOrder";
import { sortModRows, type ModRow, type ModRowSortAccessor, type ModRowSortStatus } from "./serverModsModel";
import classes from "./ServerModsPanel.module.css";

export { LOAD_ORDER_SORT };

const CONTEXT_SOURCE_ID = "server-mods-table";

interface Props {
  rows: ModRow[];
  mode: "server" | "discover";
  busyKey: string | null;
  onInspect: (row: ModRow) => void;
  onAdd: (row: ModRow) => void;
  onToggle: (id: string, enabled: boolean) => void;
  onRemove: (id: string) => void;
  onOpenExternal: (url: string) => void;
  /** Server mode action: toggle passive load (`-passivemods=`). */
  onSetPassive?: (row: ModRow) => void;
  /** Persist load-order change (server mode only). */
  onReorder?: (orderedIds: string[]) => void;
  /**
   * Full profile `mods` order (not the filtered view). Powers Move actions,
   * Alt+↑/↓, and Apply sort as load order (#638).
   */
  loadOrderIds?: readonly string[];
  /** Server inventory search/status filter active — drag would corrupt load order (#636). */
  filterActive?: boolean;
  /** Empty body when search/status filter hides every row (keep headers). */
  filterEmptyState?: ReactNode;
  onCopyProjectId?: (row: ModRow) => void;
  onCopyCurseForgeUrl?: (row: ModRow) => void;
  /** True while this server is active — disables Clear downloaded files (#702). */
  serverActive?: boolean;
  /** Project ID → local ASA folders present (#702). */
  localFilesById?: Record<string, boolean>;
  onOpenLocalFolder?: (row: ModRow) => void;
  onClearDownloadedFiles?: (row: ModRow) => void;
  /**
   * Discover: controlled CurseForge catalog sort. Clear sort resets to Popularity.
   * Server: omit for internal view-sort vs load-order.
   */
  sortStatus?: DataTableSortStatus<ModRow>;
  onSortStatusChange?: (status: DataTableSortStatus<ModRow>) => void;
  /** Discover: rows are already ordered by CurseForge — do not re-sort the page. */
  remoteSorted?: boolean;
  /** Server inventory multi-select (#635). Omit on Discover. */
  selectedRecords?: ModRow[];
  onSelectedRecordsChange?: (rows: ModRow[]) => void;
  /** When true, selection checkboxes stay visible but cannot change (bulk write). */
  selectionDisabled?: boolean;
}

function toSortStatus(status: DataTableSortStatus<ModRow>): ModRowSortStatus | null {
  const accessor = String(status.columnAccessor);
  if (accessor !== "name" && accessor !== "downloadCount" && accessor !== "updatedAt") {
    return null;
  }
  return {
    columnAccessor: accessor as ModRowSortAccessor,
    direction: status.direction,
  };
}

/**
 * Mods inventory as NewGenDataTable (#94): thumbs, actions, column sort.
 * Server: view-sort vs load-order drag + Move / Alt+↑↓ / Apply sort (#638).
 * Discover: column sort drives CurseForge catalog order (remoteSorted).
 */
export function ServerModsTable(props: Props): ReactElement {
  const { openAt } = useRowActionMenuApi();
  const [internalSortStatus, setInternalSortStatus] = useState<DataTableSortStatus<ModRow>>(LOAD_ORDER_SORT);
  const controlled = props.onSortStatusChange !== undefined;
  const sortStatus = controlled ? (props.sortStatus ?? LOAD_ORDER_SORT) : internalSortStatus;
  const setSortStatus = controlled ? props.onSortStatusChange! : setInternalSortStatus;

  const viewSorted = String(sortStatus.columnAccessor) !== "loadIndex";
  const filterActive = props.filterActive === true;
  const useDnD = props.mode === "server" && props.onReorder !== undefined;
  // Block drag while sorted, filtered, bulk/reorder persist, or selection write is in flight.
  const dragEnabled = useDnD && !viewSorted && !filterActive && props.busyKey === null;
  const selectionEnabled = props.mode === "server" && props.onSelectedRecordsChange !== undefined;
  const selectionDisabled = props.selectionDisabled === true;

  const records = useMemo(() => {
    if (props.remoteSorted) return props.rows;
    return sortModRows(props.rows, toSortStatus(sortStatus));
  }, [props.remoteSorted, props.rows, sortStatus]);

  const loadOrderIds = useMemo(() => props.loadOrderIds ?? [], [props.loadOrderIds]);
  const tableRootRef = useRef<HTMLDivElement | null>(null);
  const { persistLoadOrderMove, onTableKeyDown } = useServerModsTableLoadOrder({
    mode: props.mode,
    busyKey: props.busyKey,
    loadOrderIds,
    records,
    onReorder: props.onReorder,
    tableRootRef,
    rowsDependency: props.rows,
  });

  // Stable handler identities so column defs (and cell Menus) are not rebuilt on
  // every parent render from App status pushes.
  const handlersRef = useRef({
    onInspect: props.onInspect,
    onAdd: props.onAdd,
    onToggle: props.onToggle,
    onRemove: props.onRemove,
    onOpenExternal: props.onOpenExternal,
    onSetPassive: props.onSetPassive,
    onReorder: props.onReorder,
    onCopyProjectId: props.onCopyProjectId,
    onCopyCurseForgeUrl: props.onCopyCurseForgeUrl,
    onOpenLocalFolder: props.onOpenLocalFolder,
    onClearDownloadedFiles: props.onClearDownloadedFiles,
  });
  useEffect(() => {
    handlersRef.current = {
      onInspect: props.onInspect,
      onAdd: props.onAdd,
      onToggle: props.onToggle,
      onRemove: props.onRemove,
      onOpenExternal: props.onOpenExternal,
      onSetPassive: props.onSetPassive,
      onReorder: props.onReorder,
      onCopyProjectId: props.onCopyProjectId,
      onCopyCurseForgeUrl: props.onCopyCurseForgeUrl,
      onOpenLocalFolder: props.onOpenLocalFolder,
      onClearDownloadedFiles: props.onClearDownloadedFiles,
    };
  });

  const columns = useMemo(
    () =>
      buildServerModsTableColumns({
        mode: props.mode,
        busyKey: props.busyKey,
        dragColumn: props.mode === "server",
        serverActive: props.serverActive,
        hasLocalFiles: (projectId) => props.localFilesById?.[projectId] === true,
        loadOrderIds,
        onInspect: (row) => handlersRef.current.onInspect(row),
        onAdd: (row) => handlersRef.current.onAdd(row),
        onToggle: (id, enabled) => handlersRef.current.onToggle(id, enabled),
        onRemove: (id) => handlersRef.current.onRemove(id),
        onOpenExternal: (url) => handlersRef.current.onOpenExternal(url),
        onSetPassive: (row) => handlersRef.current.onSetPassive?.(row),
        onCopyProjectId: (row) => handlersRef.current.onCopyProjectId?.(row),
        onCopyCurseForgeUrl: (row) => handlersRef.current.onCopyCurseForgeUrl?.(row),
        onOpenLocalFolder: (row) => handlersRef.current.onOpenLocalFolder?.(row),
        onClearDownloadedFiles: (row) => handlersRef.current.onClearDownloadedFiles?.(row),
        onMoveLoadOrder:
          props.onReorder !== undefined
            ? (row, move) => {
                persistLoadOrderMove(row, move);
              }
            : undefined,
      }),
    [
      props.mode,
      props.busyKey,
      props.serverActive,
      props.localFilesById,
      props.onReorder,
      loadOrderIds,
      persistLoadOrderMove,
    ],
  );

  const handleDragEnd = useCallback(
    (result: DropResult) => {
      if (!dragEnabled || !result.destination) return;
      if (result.source.index === result.destination.index) return;
      const orderedIds = records.map((row) => row.id).filter((id): id is string => id !== null);
      const next = [...orderedIds];
      const [moved] = next.splice(result.source.index, 1);
      if (moved === undefined) return;
      next.splice(result.destination.index, 0, moved);
      handlersRef.current.onReorder?.(next);
    },
    [dragEnabled, records],
  );

  const customRowAttributes = useCallback(
    (row: ModRow) => ({
      "data-mod-row": true,
      "data-mod-key": row.key,
      "data-mod-enabled": row.enabled ? "true" : "false",
      "data-mod-passive": row.passive ? "true" : "false",
      // Focusable so Alt+↑/↓ can move load order without a pointer (#638).
      tabIndex: props.mode === "server" && props.onReorder !== undefined ? 0 : undefined,
    }),
    [props.mode, props.onReorder],
  );

  const rowClassName = useCallback(
    (row: ModRow) =>
      [classes.clickableRow, props.mode === "server" && !row.enabled ? classes.disabledRow : undefined]
        .filter(Boolean)
        .join(" "),
    [props.mode],
  );

  const onRowClick = useCallback(({ record }: { record: ModRow }) => {
    handlersRef.current.onInspect(record);
  }, []);

  const onRowContextMenu = useCallback(
    ({ record, event }: { record: ModRow; event: ReactMouseEvent }) => {
      const busy = isModRowBusy(props.busyKey, record);
      const entries = buildServerModsRowActions({
        row: record,
        mode: props.mode,
        busy,
        serverActive: props.serverActive,
        hasLocalFiles: record.id !== null ? props.localFilesById?.[record.id] === true : false,
        onInspect: (row) => handlersRef.current.onInspect(row),
        onAdd: (row) => handlersRef.current.onAdd(row),
        onRemove: (target: ModRow) => {
          confirmRemoveServerMod(target, (id) => {
            handlersRef.current.onRemove(id);
          });
        },
        onOpenExternal: (url) => handlersRef.current.onOpenExternal(url),
        onSetPassive: (row) => handlersRef.current.onSetPassive?.(row),
        onCopyProjectId: (row) => handlersRef.current.onCopyProjectId?.(row),
        onCopyCurseForgeUrl: (row) => handlersRef.current.onCopyCurseForgeUrl?.(row),
        onOpenLocalFolder: (row) => handlersRef.current.onOpenLocalFolder?.(row),
        onClearDownloadedFiles: (row) => handlersRef.current.onClearDownloadedFiles?.(row),
        loadOrderIds,
        onMoveLoadOrder:
          props.onReorder !== undefined
            ? (row, move) => {
                persistLoadOrderMove(row, move);
              }
            : undefined,
      });
      event.preventDefault();
      event.stopPropagation();
      openAt(CONTEXT_SOURCE_ID, entries, event.clientX, event.clientY);
    },
    [
      openAt,
      props.busyKey,
      props.mode,
      props.serverActive,
      props.localFilesById,
      props.onReorder,
      loadOrderIds,
      persistLoadOrderMove,
    ],
  );

  const applySortAsLoadOrder = useCallback(() => {
    if (!viewSorted || filterActive || props.busyKey !== null || props.onReorder === undefined) return;
    // Full visible table order when unfiltered — records are the whole inventory sorted.
    const orderedIds = records.map((row) => row.id).filter((id): id is string => id !== null);
    if (orderedIds.length !== loadOrderIds.length) return;
    handlersRef.current.onReorder?.(orderedIds);
    setSortStatus(LOAD_ORDER_SORT);
  }, [viewSorted, filterActive, props.busyKey, props.onReorder, records, loadOrderIds, setSortStatus]);

  const table = (
    <NewGenDataTable
      className={`${classes.modsTable} ${props.mode === "server" ? classes.serverTable : classes.discoveryTable}`}
      idAccessor="key"
      records={records}
      columns={columns}
      emptyState={props.filterEmptyState}
      /* Auto-height: viewport scrolls natively; hide DataTable ScrollArea chrome. */
      height="auto"
      minHeight={160}
      withTableBorder={false}
      borderRadius={0}
      scrollAreaProps={{ type: "never" }}
      sortStatus={sortStatus}
      onSortStatusChange={setSortStatus}
      customRowAttributes={customRowAttributes}
      rowClassName={rowClassName}
      highlightOnHover={false}
      onRowClick={onRowClick}
      onRowContextMenu={onRowContextMenu}
      selectedRecords={selectionEnabled ? (props.selectedRecords ?? []) : undefined}
      onSelectedRecordsChange={selectionEnabled ? props.onSelectedRecordsChange : undefined}
      isRecordSelectable={selectionEnabled ? () => !selectionDisabled : undefined}
      selectionCheckboxProps={selectionEnabled ? { size: "xs" } : undefined}
      getRecordSelectionCheckboxProps={
        selectionEnabled
          ? (record) => ({
              "aria-label": `Select mod ${record.name}`,
              disabled: selectionDisabled,
            })
          : undefined
      }
      allRecordsSelectionCheckboxProps={
        selectionEnabled
          ? {
              "aria-label": "Select all mods",
              disabled: selectionDisabled || records.length === 0,
            }
          : undefined
      }
      tableWrapper={useDnD ? ServerModsTableWrapper : undefined}
      rowFactory={
        useDnD
          ? ({ record, index, rowProps, children }) => (
              <Draggable key={record.key} draggableId={record.key} index={index} isDragDisabled={!dragEnabled}>
                {(provided, snapshot) => (
                  <DataTableDraggableRow
                    ref={provided.innerRef}
                    isDragging={snapshot.isDragging}
                    {...rowProps}
                    {...provided.draggableProps}
                    className={[rowProps.className, classes.clickableRow].filter(Boolean).join(" ")}
                  >
                    <TableTd>
                      <Tooltip label={dragReorderTooltip({ dragEnabled, filterActive, viewSorted })} withArrow>
                        <Center
                          {...(dragEnabled ? provided.dragHandleProps : {})}
                          role="button"
                          tabIndex={dragEnabled ? 0 : -1}
                          aria-disabled={!dragEnabled}
                          className={dragEnabled ? classes.dragHandle : classes.dragHandleDisabled}
                          aria-label={dragEnabled ? `Reorder ${record.name}` : `Reorder unavailable for ${record.name}`}
                        >
                          <DotsSixVertical size={16} />
                        </Center>
                      </Tooltip>
                    </TableTd>
                    {children}
                  </DataTableDraggableRow>
                )}
              </Draggable>
            )
          : undefined
      }
    />
  );

  return (
    <div className={classes.tableStack} ref={tableRootRef} onKeyDown={onTableKeyDown}>
      {viewSorted ? (
        <ServerModsViewSortBar
          showApplySortAsLoadOrder={props.mode === "server" && props.onReorder !== undefined}
          applyDisabled={filterActive || props.busyKey !== null}
          applyDisabledReason={
            filterActive
              ? "Clear filter before applying sort as load order"
              : "Write the current column order into the server load order"
          }
          onClearSort={() => setSortStatus(LOAD_ORDER_SORT)}
          onApplySortAsLoadOrder={applySortAsLoadOrder}
        />
      ) : null}
      <div className={classes.tableViewport}>
        {useDnD ? <DragDropContext onDragEnd={handleDragEnd}>{table}</DragDropContext> : table}
      </div>
    </div>
  );
}
