import { useNewGenLabel } from "@app/newGenLabels";
import type { ReactElement } from "react";
import { Checkbox, Group, Select } from "@mantine/core";
import { useUiDensity } from "@app/AppProviders";
import { SearchField } from "@ui/SearchField/SearchField";
import classes from "./ServerModsPanel.module.css";

interface Props {
  query: string;
  searching: boolean;
  categoryValue: string;
  categoryOptions: Array<{ value: string; label: string }>;
  /** When checked, configured catalog rows are hidden without a re-query (#639). */
  hideAlreadyAdded: boolean;
  onQueryChange: (value: string) => void;
  onSearch: () => void;
  onCategoryChange: (value: string) => void;
  onHideAlreadyAddedChange: (value: boolean) => void;
}

/**
 * Discover toolbar: submit SearchField + category (#297) + hide-already-added (#639).
 * Catalog sort is column headers on the table (CurseForge-wide).
 */
export function ServerModsDiscoverToolbar(props: Props): ReactElement {
  const tr = useNewGenLabel();
  const density = useUiDensity();
  const size = density === "compact" ? "xs" : "sm";

  return (
    <Group align="flex-end" wrap="wrap" gap="sm">
      <SearchField
        fieldLabel={tr("Search")}
        placeholder={tr("spyglass, structures, creatures…")}
        value={props.query}
        size={size}
        className={classes.discoverSearch}
        onChange={props.onQueryChange}
        onSubmit={props.onSearch}
        submitting={props.searching}
        submitLabel={tr("Search mods")}
      />
      {/*
        Category Select lists classes and leaf categories (`class:` / `category:`).
        ModSearchOptions.classId is forwarded for IPC/Worker parity; #297 does not
        add a separate class-only picker – class rows use the same Select.
      */}
      <Select
        label={tr("Category")}
        size={size}
        w={200}
        value={props.categoryValue}
        data={props.categoryOptions}
        allowDeselect={false}
        searchable={props.categoryOptions.length > 8}
        nothingFoundMessage={tr("No categories")}
        onChange={(value) => {
          if (value !== null) props.onCategoryChange(value);
        }}
      />
      <Checkbox
        label={tr("Hide already added")}
        size={size}
        checked={props.hideAlreadyAdded}
        disabled={props.searching}
        mb={4}
        onChange={(event) => props.onHideAlreadyAddedChange(event.currentTarget.checked)}
      />
    </Group>
  );
}
