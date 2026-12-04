import { useEffect, useMemo, useState, type ReactElement } from "react";
import { Button, Loader, Modal, Pagination, Text } from "@mantine/core";
import { useNewGenLabel } from "@app/newGenLabels";
import { SettingsCurseForgeSection } from "@features/settings/components/SettingsCurseForgeSection";
import { MagnifyingGlass } from "@phosphor-icons/react";
import type {
  ModCategory,
  ModSearchOptions,
  ModSearchPage,
  ModsSearchSortField,
  ModsSearchSortOrder,
} from "@shared/types";
import type { DataTableSortStatus } from "mantine-datatable";
import { EmptyState } from "@ui/EmptyState/EmptyState";
import { runWithFinally } from "@renderer/shared/async/runWithFinally";
import { ServerModsDiscoverToolbar } from "./ServerModsDiscoverToolbar";
import { LOAD_ORDER_SORT, ServerModsTable } from "./ServerModsTable";
import {
  DISCOVER_DEFAULT_SORT_FIELD,
  DISCOVER_DEFAULT_SORT_ORDER,
  DISCOVER_PAGE_SIZE,
  discoverColumnSort,
  discoverSortFromColumn,
  isDiscoverDefaultSort,
} from "./modsDiscoverConstants";
import { buildDiscoveryRows, type ModRow } from "./serverModsModel";
import classes from "./ServerModsPanel.module.css";

interface Props {
  configuredIds: string[];
  disabledIds: string[];
  passiveIds: string[];
  metadata: Map<string, import("@shared/types").ModMetadata>;
  busyKey: string | null;
  onError: (message: string | null) => void;
  onInspect: (row: ModRow) => void;
  onAdd: (row: ModRow) => void;
  onOpenExternal: (url: string) => void;
  /** Called with the latest catalog page so the parent can resolve add-by-slug. */
  onCatalogChange: (catalog: ModSearchPage | null) => void;
}

export function ServerModsDiscoverSection(props: Props): ReactElement {
  const tr = useNewGenLabel();
  const [keySettingsOpen, setKeySettingsOpen] = useState(false);
  const [keyRevision, setKeyRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [committedQuery, setCommittedQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [catalog, setCatalog] = useState<ModSearchPage | null>(null);
  const [categories, setCategories] = useState<ModCategory[]>([]);
  const [categoryValue, setCategoryValue] = useState("all");
  const [sortField, setSortField] = useState<ModsSearchSortField>(DISCOVER_DEFAULT_SORT_FIELD);
  const [sortOrder, setSortOrder] = useState<ModsSearchSortOrder>(DISCOVER_DEFAULT_SORT_ORDER);
  const [page, setPage] = useState(1);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  /** Bumps on every Search submit so the same query can be retried after errors. */
  const [searchRequestId, setSearchRequestId] = useState(0);
  /** Client-side filter only — does not re-query CurseForge (#639). */
  const [hideAlreadyAdded, setHideAlreadyAdded] = useState(false);

  const tableSortStatus = useMemo((): DataTableSortStatus<ModRow> => {
    // Popularity (default) has no Mod/Downloads/Updated column — use the
    // load-order sentinel so Clear sort stays hidden until a column is active.
    if (isDiscoverDefaultSort(sortField, sortOrder)) return LOAD_ORDER_SORT;
    const mapped = discoverColumnSort(sortField, sortOrder);
    if (mapped === null) return LOAD_ORDER_SORT;
    return {
      columnAccessor: mapped.columnAccessor,
      direction: mapped.direction,
    };
  }, [sortField, sortOrder]);

  const disabledSet = useMemo(() => new Set(props.disabledIds), [props.disabledIds]);
  const passiveSet = useMemo(() => new Set(props.passiveIds), [props.passiveIds]);
  const catalogRows = useMemo(
    () => buildDiscoveryRows(props.configuredIds, disabledSet, props.metadata, catalog, passiveSet),
    [catalog, props.configuredIds, disabledSet, props.metadata, passiveSet],
  );
  const rows = useMemo(
    () => (hideAlreadyAdded ? catalogRows.filter((row) => !row.configured) : catalogRows),
    [catalogRows, hideAlreadyAdded],
  );

  const categoryOptions = useMemo(() => {
    const classEntries = categories.filter((entry) => entry.isClass).sort(byDisplayIndex);
    const leaves = categories.filter((entry) => !entry.isClass).sort(byDisplayIndex);
    return [
      { value: "all", label: "All categories" },
      ...classEntries.map((entry) => ({
        value: `class:${entry.id}`,
        label: entry.name,
      })),
      ...leaves.map((entry) => ({
        value: `category:${entry.id}`,
        label: entry.name,
      })),
    ];
  }, [categories]);

  useEffect(() => {
    let alive = true;
    void window.api.listModCategories().then((result) => {
      if (!alive) return;
      // Categories are optional chrome: an older Worker without GET /v1/categories
      // must not paint "Unknown route" over a successful browse (#297).
      if (!result.ok) {
        return;
      }
      setCategories(result.data);
    });
    return () => {
      alive = false;
    };
  }, [keyRevision]);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      setSearching(true);
      props.onError(null);
      await runWithFinally(
        async () => {
          const options = buildSearchOptions(categoryValue, sortField, sortOrder, page);
          const result = await window.api.searchMods(committedQuery, options);
          if (!alive) return;
          if (!result.ok) {
            props.onError(result.error);
            return;
          }
          setCatalog(result.data);
          props.onCatalogChange(result.data);
          setHasLoadedOnce(true);
        },
        () => {
          if (alive) setSearching(false);
        },
      );
    };
    void run();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional search triggers
  }, [committedQuery, categoryValue, sortField, sortOrder, page, searchRequestId, keyRevision]);

  const totalCount = catalog?.pagination.totalCount ?? 0;
  const pageCount = Math.max(1, Math.ceil(totalCount / DISCOVER_PAGE_SIZE));
  const showPagination = hasLoadedOnce && totalCount > DISCOVER_PAGE_SIZE;
  const hiddenConfiguredCount = hideAlreadyAdded ? catalogRows.length - rows.length : 0;
  // Hide already added is client-side on the current CurseForge page only —
  // pagination still walks the full catalog (#639).
  const resultSummary =
    hasLoadedOnce && totalCount > 0
      ? [
          `${totalCount.toLocaleString()} mods${committedQuery.length > 0 ? ` matching “${committedQuery}”` : ""}`,
          hideAlreadyAdded
            ? `${hiddenConfiguredCount} already added hidden on this page · catalog pages unchanged`
            : null,
        ]
          .filter((part): part is string => part !== null)
          .join(" · ")
      : null;
  const emptyCopy = discoverEmptyCopy({
    hasLoadedOnce,
    hideAlreadyAdded,
    catalogRowCount: catalogRows.length,
  });

  return (
    <div className={classes.sectionLayout}>
      <div className={classes.sectionTop}>
        <Button size="xs" variant="default" onClick={() => setKeySettingsOpen(true)}>
          {tr("CurseForge settings")}
        </Button>
        <Modal opened={keySettingsOpen} onClose={() => setKeySettingsOpen(false)} title={tr("CurseForge settings")}>
          {keySettingsOpen && <SettingsCurseForgeSection onChanged={() => setKeyRevision((value) => value + 1)} />}
        </Modal>
        <ServerModsDiscoverToolbar
          query={query}
          searching={searching}
          categoryValue={categoryValue}
          categoryOptions={categoryOptions}
          hideAlreadyAdded={hideAlreadyAdded}
          onQueryChange={setQuery}
          onSearch={() => {
            setPage(1);
            setCommittedQuery(query.trim());
            setSearchRequestId((current) => current + 1);
          }}
          onCategoryChange={(value) => {
            setCategoryValue(value);
            setPage(1);
          }}
          onHideAlreadyAddedChange={setHideAlreadyAdded}
        />
        {resultSummary !== null ? (
          <Text size="sm" c="dimmed">
            {resultSummary}
          </Text>
        ) : null}
      </div>
      <div className={classes.sectionMain}>
        {searching && rows.length === 0 ? (
          <Loader size="sm" />
        ) : rows.length === 0 ? (
          <EmptyState
            layout="stacked"
            icon={<MagnifyingGlass size={24} />}
            title={emptyCopy.title}
            description={emptyCopy.description}
          />
        ) : (
          <ServerModsTable
            rows={rows}
            mode="discover"
            busyKey={props.busyKey}
            sortStatus={tableSortStatus}
            onSortStatusChange={(status) => {
              const accessor = String(status.columnAccessor);
              if (accessor === "loadIndex") {
                setSortField(DISCOVER_DEFAULT_SORT_FIELD);
                setSortOrder(DISCOVER_DEFAULT_SORT_ORDER);
                setPage(1);
                return;
              }
              const mapped = discoverSortFromColumn(accessor, status.direction);
              if (mapped === null) return;
              setSortField(mapped.sortField);
              setSortOrder(mapped.sortOrder);
              setPage(1);
            }}
            remoteSorted
            onInspect={props.onInspect}
            onAdd={props.onAdd}
            onToggle={() => undefined}
            onRemove={() => undefined}
            onOpenExternal={props.onOpenExternal}
          />
        )}
      </div>
      {showPagination ? (
        <div className={classes.paginationFooter}>
          <Pagination value={page} total={pageCount} onChange={setPage} size="sm" />
        </div>
      ) : null}
    </div>
  );
}

function discoverEmptyCopy(input: { hasLoadedOnce: boolean; hideAlreadyAdded: boolean; catalogRowCount: number }): {
  title: string;
  description: string;
} {
  if (input.hasLoadedOnce && input.hideAlreadyAdded && input.catalogRowCount > 0) {
    return {
      title: "Every mod on this page is already added",
      description: "Turn off Hide already added, or go to another catalog page.",
    };
  }
  if (input.hasLoadedOnce) {
    return {
      title: "No mods match these filters",
      description: "Try another search or category.",
    };
  }
  return {
    title: "Browse the CurseForge catalog",
    description: "Popular ASA mods load here. Use the search icon or Enter for a text query.",
  };
}

function byDisplayIndex(left: ModCategory, right: ModCategory): number {
  const leftIndex = left.displayIndex ?? Number.MAX_SAFE_INTEGER;
  const rightIndex = right.displayIndex ?? Number.MAX_SAFE_INTEGER;
  if (leftIndex !== rightIndex) return leftIndex - rightIndex;
  return left.name.localeCompare(right.name);
}

function buildSearchOptions(
  categoryValue: string,
  sortField: ModsSearchSortField,
  sortOrder: ModsSearchSortOrder,
  page: number,
): ModSearchOptions {
  const options: ModSearchOptions = {
    index: (page - 1) * DISCOVER_PAGE_SIZE,
    pageSize: DISCOVER_PAGE_SIZE,
    sortField,
    sortOrder,
  };
  if (categoryValue.startsWith("class:")) {
    const id = Number(categoryValue.slice("class:".length));
    if (Number.isInteger(id) && id > 0) options.classId = id;
  } else if (categoryValue.startsWith("category:")) {
    const id = Number(categoryValue.slice("category:".length));
    if (Number.isInteger(id) && id > 0) options.categoryId = id;
  }
  return options;
}
