/**
 * Three-way merge for queued INI drafts (#530 follow-up, audit N-H4).
 *
 * A pending draft is a full-file snapshot taken while the server runs. Writing
 * that snapshot over the install at flush time erased every change made to the
 * files after the draft was queued (manual edits, other YARK writers, ASA's own
 * rewrite on shutdown). Instead, only the keys the draft actually changed
 * relative to its base (the disk content the draft started from) are applied
 * on top of the current disk text; everything else on disk is kept as is.
 */

import type { IniFileKey, ServerIniPayload } from "../types";
import { appendIniTextValue, parseIniTextRows, removeIniTextValue, setIniTextValue } from "./ini-text";

interface IniKeyGroup {
  section: string;
  key: string;
  values: string[];
}

export interface IniMergeConflict {
  fileKey: IniFileKey;
  section: string;
  key: string;
}

function groupId(section: string, key: string): string {
  return `${section.trim().toLowerCase()}\u001f${key.trim().toLowerCase()}`;
}

function groupRows(text: string): Map<string, IniKeyGroup> {
  const groups = new Map<string, IniKeyGroup>();
  for (const row of parseIniTextRows(text)) {
    const id = groupId(row.section, row.key);
    const existing = groups.get(id);
    if (existing === undefined) {
      groups.set(id, { section: row.section, key: row.key, values: [row.value] });
    } else {
      existing.values.push(row.value);
    }
  }
  return groups;
}

function sameValues(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** Rewrite one section+key so its live values become `next`, keeping layout. */
function setGroupValues(
  text: string,
  section: string,
  key: string,
  current: readonly string[],
  next: readonly string[],
): string {
  let out = text;
  const shared = Math.min(current.length, next.length);
  for (let index = 0; index < shared; index += 1) {
    if (current[index] !== next[index]) {
      out = setIniTextValue(out, section, key, next[index] ?? "", index);
    }
  }
  for (let index = current.length; index < next.length; index += 1) {
    out =
      index === 0
        ? setIniTextValue(out, section, key, next[index] ?? "", 0)
        : appendIniTextValue(out, section, key, next[index] ?? "");
  }
  for (let index = current.length - 1; index >= next.length; index -= 1) {
    out = removeIniTextValue(out, section, key, index);
  }
  return out;
}

/**
 * Apply the base→draft changes of one INI file onto `disk`.
 * A key the draft changed that was also changed on disk to something else is a
 * conflict: the draft (the operator's explicit YARK save) wins and the key is
 * reported so the caller can log it.
 */
export function threeWayMergeIniText(
  base: string,
  draft: string,
  disk: string,
  fileKey: IniFileKey,
): { text: string; conflicts: IniMergeConflict[] } {
  const baseGroups = groupRows(base);
  const draftGroups = groupRows(draft);
  const diskGroups = groupRows(disk);
  const conflicts: IniMergeConflict[] = [];
  let text = disk;

  const ids = new Set([...baseGroups.keys(), ...draftGroups.keys()]);
  for (const id of ids) {
    const baseGroup = baseGroups.get(id);
    const draftGroup = draftGroups.get(id);
    const baseValues = baseGroup?.values ?? [];
    const draftValues = draftGroup?.values ?? [];
    if (sameValues(baseValues, draftValues)) continue;

    const diskGroup = diskGroups.get(id);
    const diskValues = diskGroup?.values ?? [];
    if (sameValues(diskValues, draftValues)) continue;

    const named = draftGroup ?? baseGroup ?? diskGroup;
    if (named === undefined) continue;
    // Prefer the spelling already on disk so the section/key match its block.
    const section = diskGroup?.section ?? named.section;
    const key = diskGroup?.key ?? named.key;
    if (!sameValues(diskValues, baseValues)) {
      conflicts.push({ fileKey, section, key });
    }
    text = setGroupValues(text, section, key, diskValues, draftValues);
  }

  return { text, conflicts };
}

export function threeWayMergeIniPayload(
  base: ServerIniPayload,
  draft: ServerIniPayload,
  disk: ServerIniPayload,
): { payload: ServerIniPayload; conflicts: IniMergeConflict[] } {
  const gus = threeWayMergeIniText(
    base.gameUserSettings,
    draft.gameUserSettings,
    disk.gameUserSettings,
    "gameUserSettings",
  );
  const game = threeWayMergeIniText(base.game, draft.game, disk.game, "game");
  return {
    payload: { gameUserSettings: gus.text, game: game.text },
    conflicts: [...gus.conflicts, ...game.conflicts],
  };
}
