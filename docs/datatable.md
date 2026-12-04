# DataTable adoption (#94)

Selective use of `mantine-datatable` via the shared `NewGenDataTable` wrapper
(`src/renderer/src/shared/ui/NewGenDataTable/`). Import styles once from
`src/renderer/src/main.tsx` (`mantine-datatable/styles.layer.css`).
Mantine packages use `styles.layer.css` so app CSS modules sit above the
`@layer mantine` cascade ([styles order](https://help.mantine.dev/q/styles-order)).

## Contract

| Concern         | Expectation                                                 |
| --------------- | ----------------------------------------------------------- |
| Density         | Compact / comfortable via `useUiDensity` (spacing + `fz`)   |
| Empty / loading | `emptyState` slot (prefer `EmptyState`) + `fetching`        |
| Selection       | Library selection column when multi-select matters          |
| Row actions     | Keep feature `RowActionEntry` / kebab / context menu models |
| Surfaces        | Align with cool/chrome tokens; avoid one-off row gradients  |
| Out of scope    | Cards, short lists, narrative accordions “for consistency”  |

## Candidate decisions

| Surface                   | Decision                                       | Notes                                                                                                                                                                                                                                                        |
| ------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Backup history**        | **Adopt** (shipped first)                      | Multi-select; File title carries status color + map/type; Status/Type header filters; Date/Size/File sort + resize; row action icons + context menu                                                                                                          |
| **INI visual grid**       | Conditional / keep custom for now              | Needs sticky UI-category headers + in-cell editors                                                                                                                                                                                                           |
| **Fleet / server events** | **Keep** Accordion                             | Narrative expand (#102); poor table fit                                                                                                                                                                                                                      |
| **Updates job history**   | Keep `SelectableListRow` master–detail for now | Optional later                                                                                                                                                                                                                                               |
| **Mods inventory**        | **Adopt**                                      | Dual order (load order vs view sort); drag only when unsorted; More-actions kebab + Move / Alt+↑↓ / Apply sort as load order (#638); row multi-select + selection bulk (#635); status filter is toolbar combobox; thumbs + primary icons (context menu kept) |

## Follow-ups

- Revisit INI only if a DataTable API preserves grouping and live editors cleanly.
