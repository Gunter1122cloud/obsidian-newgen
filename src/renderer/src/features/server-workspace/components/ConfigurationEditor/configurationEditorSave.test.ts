import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyIniSemanticOps, buildIniSemanticOps } from "@shared/ini/ini-semantic-ops";
import type { IniFileFingerprints, ServerIniPayload } from "@shared/types";
import { configurationEditorSaveToastMessage, performConfigurationEditorSave } from "./configurationEditorSave";
import {
  iniSaveScope,
  iniSectionPending,
  iniViewDirty,
  restoreUnsavedVisualEdits,
  semanticOpInScope,
} from "./configurationEditorSaveScope";

function fingerprints(payload: ServerIniPayload): IniFileFingerprints {
  return {
    gameUserSettings: `gus:${payload.gameUserSettings.length}`.padEnd(24, "0").slice(0, 24),
    game: `game:${payload.game.length}`.padEnd(24, "0").slice(0, 24),
  };
}

describe("performConfigurationEditorSave", () => {
  beforeEach(() => {
    window.api = {
      ...window.api,
      saveServerIni: vi.fn(),
      saveServerIniSemantic: vi.fn(),
    } as typeof window.api;
  });

  it("visual mode sends semantic ops and adopts the merged payload", async () => {
    const baseline: ServerIniPayload = {
      gameUserSettings: "[ServerSettings]\nXPMultiplier=1\nTamingSpeedMultiplier=2\n",
      game: "",
    };
    const draft: ServerIniPayload = {
      gameUserSettings: "[ServerSettings]\nXPMultiplier=3\nTamingSpeedMultiplier=2\n",
      game: "",
    };
    // Disk gained a non-overlapping external edit; backend returns the merge.
    const merged = applyIniSemanticOps(
      {
        gameUserSettings: "[ServerSettings]\nXPMultiplier=1\nTamingSpeedMultiplier=9\n; external\n",
        game: "",
      },
      buildIniSemanticOps(baseline, draft),
    );
    vi.mocked(window.api.saveServerIniSemantic).mockResolvedValue({
      ok: true,
      data: {
        valid: true,
        issues: [],
        diff: [],
        changedCount: 1,
        pending: false,
        fingerprints: fingerprints(merged),
        payload: merged,
      },
    });

    const outcome = await performConfigurationEditorSave({
      serverId: "srv-1",
      mode: "visual",
      draft,
      baseline,
      expectedFingerprints: fingerprints(baseline),
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(window.api.saveServerIniSemantic).toHaveBeenCalledWith(
      "srv-1",
      expect.arrayContaining([
        expect.objectContaining({
          kind: "set",
          key: "XPMultiplier",
          expectedPreviousValue: "1",
          nextValue: "3",
        }),
      ]),
    );
    expect(window.api.saveServerIni).not.toHaveBeenCalled();
    expect(outcome.savedPayload.gameUserSettings).toContain("XPMultiplier=3");
    expect(outcome.savedPayload.gameUserSettings).toContain("TamingSpeedMultiplier=9");
  });

  it("visual mode surfaces expected-value conflicts", async () => {
    vi.mocked(window.api.saveServerIniSemantic).mockResolvedValue({
      ok: false,
      error: "XPMultiplier changed outside NewGen",
      code: "INI_SEMANTIC_CONFLICT",
    });

    const outcome = await performConfigurationEditorSave({
      serverId: "srv-1",
      mode: "visual",
      draft: { gameUserSettings: "[ServerSettings]\nXPMultiplier=3\n", game: "" },
      baseline: { gameUserSettings: "[ServerSettings]\nXPMultiplier=1\n", game: "" },
      expectedFingerprints: { gameUserSettings: "a", game: "b" },
    });

    expect(outcome).toEqual({
      ok: false,
      error: "XPMultiplier changed outside NewGen",
      conflict: true,
    });
  });

  it("text mode forwards fingerprints on full-buffer save", async () => {
    const draft: ServerIniPayload = {
      gameUserSettings: "[ServerSettings]\nXPMultiplier=3\n",
      game: "",
    };
    const fps = fingerprints(draft);
    vi.mocked(window.api.saveServerIni).mockResolvedValue({
      ok: true,
      data: {
        valid: true,
        issues: [],
        diff: [],
        changedCount: 1,
        pending: false,
        fingerprints: fps,
      },
    });

    const outcome = await performConfigurationEditorSave({
      serverId: "srv-1",
      mode: "text",
      draft,
      baseline: { gameUserSettings: "[ServerSettings]\nXPMultiplier=1\n", game: "" },
      expectedFingerprints: fps,
    });

    expect(window.api.saveServerIni).toHaveBeenCalledWith("srv-1", draft, fps);
    expect(window.api.saveServerIniSemantic).not.toHaveBeenCalled();
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.savedPayload).toEqual(draft);
  });

  it("sanitizes draft/baseline before building ops", async () => {
    vi.mocked(window.api.saveServerIniSemantic).mockResolvedValue({
      ok: true,
      data: {
        valid: true,
        issues: [],
        diff: [],
        changedCount: 0,
        pending: false,
        fingerprints: { gameUserSettings: "x", game: "y" },
        payload: { gameUserSettings: "[ServerSettings]\n", game: "" },
      },
    });

    await performConfigurationEditorSave({
      serverId: "srv-1",
      mode: "visual",
      draft: {
        gameUserSettings: "[ShooterGameUserSettings]\nResolutionSizeX=1920\n[ServerSettings]\nXPMultiplier=1\n",
        game: "",
      },
      baseline: {
        gameUserSettings: "[ShooterGameUserSettings]\nResolutionSizeX=1920\n[ServerSettings]\nXPMultiplier=1\n",
        game: "",
      },
      expectedFingerprints: { gameUserSettings: "a", game: "b" },
    });

    const ops = vi.mocked(window.api.saveServerIniSemantic).mock.calls[0]?.[1] ?? [];
    expect(ops).toEqual([]);
  });

  it("saves GameUserSettings.ini without the Game.ini edits or a blocked engram", async () => {
    const baseline: ServerIniPayload = {
      gameUserSettings: "[ServerSettings]\nXPMultiplier=1\n",
      game: "[/Script/ShooterGame.ShooterGameMode]\nDifficultyOffset=1\nOverridePlayerLevelEngramPoints=8\n",
    };
    const draft: ServerIniPayload = {
      gameUserSettings: "[ServerSettings]\nXPMultiplier=3\n",
      game: "[/Script/ShooterGame.ShooterGameMode]\nDifficultyOffset=2\nOverridePlayerLevelEngramPoints=10\n",
    };
    const saved: ServerIniPayload = {
      gameUserSettings: "[ServerSettings]\nXPMultiplier=3\n",
      game: baseline.game,
    };
    vi.mocked(window.api.saveServerIniSemantic).mockResolvedValue({
      ok: true,
      data: {
        valid: true,
        issues: [],
        diff: [],
        changedCount: 1,
        pending: false,
        fingerprints: fingerprints(saved),
        payload: saved,
      },
    });

    const outcome = await performConfigurationEditorSave({
      serverId: "srv-1",
      mode: "visual",
      draft,
      baseline,
      expectedFingerprints: fingerprints(baseline),
      scope: "gameUserSettings",
      lineEdits: {
        engrams: [
          {
            kind: "delete",
            section: "ShooterGameMode",
            occurrence: 0,
            expectedRaw: "x",
            className: "EngramEntry_Campfire_C",
          },
        ],
        crates: [
          {
            kind: "delete",
            section: "ShooterGame.ShooterGameMode",
            occurrence: 0,
            expectedRaw: '(SupplyCrateClassString="SupplyCrate_Level03_C")',
            className: "SupplyCrate_Level03_C",
          },
        ],
        lootBlocked: true,
      },
      engramBlocked: true,
    });

    const ops = vi.mocked(window.api.saveServerIniSemantic).mock.calls[0]?.[1] ?? [];
    expect(ops.map((op) => op.key)).toEqual(["XPMultiplier"]);
    expect(window.api.saveServerIniSemantic).toHaveBeenCalledWith("srv-1", ops);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.resetEngrams).toBe(false);
    expect(outcome.draftPayload.game).toContain("DifficultyOffset=2");
    expect(outcome.draftPayload.game).toContain("OverridePlayerLevelEngramPoints=10");
    expect(outcome.savedPayload.gameUserSettings).toContain("XPMultiplier=3");
  });

  it("saves points per level without the other Game.ini keys", async () => {
    const baseline: ServerIniPayload = {
      gameUserSettings: "",
      game: "[/Script/ShooterGame.ShooterGameMode]\nDifficultyOffset=1\nOverridePlayerLevelEngramPoints=8\n",
    };
    const draft: ServerIniPayload = {
      gameUserSettings: "",
      game: "[/Script/ShooterGame.ShooterGameMode]\nDifficultyOffset=2\nOverridePlayerLevelEngramPoints=10\n",
    };
    vi.mocked(window.api.saveServerIniSemantic).mockResolvedValue({
      ok: true,
      data: {
        valid: true,
        issues: [],
        diff: [],
        changedCount: 1,
        pending: false,
        fingerprints: fingerprints(draft),
        payload: {
          gameUserSettings: "",
          game: "[/Script/ShooterGame.ShooterGameMode]\nDifficultyOffset=1\nOverridePlayerLevelEngramPoints=10\n",
        },
      },
    });

    const outcome = await performConfigurationEditorSave({
      serverId: "srv-1",
      mode: "visual",
      draft,
      baseline,
      expectedFingerprints: fingerprints(baseline),
      scope: "engramPoints",
      engramBlocked: true,
    });

    const ops = vi.mocked(window.api.saveServerIniSemantic).mock.calls[0]?.[1] ?? [];
    expect(ops.map((op) => op.key)).toEqual(["OverridePlayerLevelEngramPoints"]);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.draftPayload.game).toContain("DifficultyOffset=2");
    expect(outcome.draftPayload.game).toContain("OverridePlayerLevelEngramPoints=10");
  });

  it("refuses Overrides Save while an engram line has no effect", async () => {
    const outcome = await performConfigurationEditorSave({
      serverId: "srv-1",
      mode: "visual",
      draft: { gameUserSettings: "", game: "" },
      baseline: { gameUserSettings: "", game: "" },
      expectedFingerprints: { gameUserSettings: "a", game: "b" },
      scope: "engramOverrides",
      engramBlocked: true,
    });

    expect(outcome).toEqual({
      ok: false,
      error: "Fix the engram line before saving.",
      conflict: false,
    });
    expect(window.api.saveServerIniSemantic).not.toHaveBeenCalled();
  });

  it("saves loot lines without engram edits or Settings keys", async () => {
    const baseline: ServerIniPayload = {
      gameUserSettings: "",
      game: "[/Script/ShooterGame.ShooterGameMode]\nDifficultyOffset=1\n",
    };
    const draft: ServerIniPayload = {
      gameUserSettings: "",
      game: "[/Script/ShooterGame.ShooterGameMode]\nDifficultyOffset=2\n",
    };
    vi.mocked(window.api.saveServerIniSemantic).mockResolvedValue({
      ok: true,
      data: {
        valid: true,
        issues: [],
        diff: [],
        changedCount: 1,
        pending: false,
        fingerprints: fingerprints(baseline),
        payload: baseline,
      },
    });
    const crate = {
      kind: "delete" as const,
      section: "ShooterGame.ShooterGameMode",
      occurrence: 0,
      expectedRaw: '(SupplyCrateClassString="SupplyCrate_Level03_C")',
      className: "SupplyCrate_Level03_C",
    };

    const outcome = await performConfigurationEditorSave({
      serverId: "srv-1",
      mode: "visual",
      draft,
      baseline,
      expectedFingerprints: fingerprints(baseline),
      scope: "loot",
      lineEdits: { engrams: [], crates: [crate], lootBlocked: false },
      engramBlocked: true,
    });

    expect(window.api.saveServerIniSemantic).toHaveBeenCalledWith("srv-1", [], [], [crate]);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.resetLoot).toBe(true);
    expect(outcome.resetEngrams).toBe(false);
    expect(outcome.draftPayload.game).toContain("DifficultyOffset=2");
  });

  it("refuses Loot Save while a crate line has no item", async () => {
    const outcome = await performConfigurationEditorSave({
      serverId: "srv-1",
      mode: "visual",
      draft: { gameUserSettings: "", game: "" },
      baseline: { gameUserSettings: "", game: "" },
      expectedFingerprints: { gameUserSettings: "a", game: "b" },
      scope: "loot",
      lineEdits: { engrams: [], crates: [], lootBlocked: true },
    });

    expect(outcome).toEqual({
      ok: false,
      error: "Fix the loot line before saving.",
      conflict: false,
    });
    expect(window.api.saveServerIniSemantic).not.toHaveBeenCalled();
  });
});

describe("iniSaveScope", () => {
  it("maps each open view to its file or section", () => {
    expect(iniSaveScope("gameUserSettings", "visual", "settings", "overrides")).toBe("gameUserSettings");
    expect(iniSaveScope("game", "visual", "settings", "overrides")).toBe("gameSettings");
    expect(iniSaveScope("game", "visual", "engrams", "points")).toBe("engramPoints");
    expect(iniSaveScope("game", "visual", "engrams", "overrides")).toBe("engramOverrides");
    expect(iniSaveScope("game", "visual", "loot", "overrides")).toBe("loot");
    expect(iniSaveScope("game", "text", "engrams", "overrides")).toBe("gameText");
  });

  it("treats only the open view as dirty", () => {
    const baseline = {
      gameUserSettings: "[ServerSettings]\nXPMultiplier=1\n",
      game: "[/Script/ShooterGame.ShooterGameMode]\nOverridePlayerLevelEngramPoints=8\n",
    };
    const draft = {
      gameUserSettings: "[ServerSettings]\nXPMultiplier=1\n",
      game: "[/Script/ShooterGame.ShooterGameMode]\nOverridePlayerLevelEngramPoints=10\n",
    };
    expect(iniViewDirty("engramPoints", baseline, draft, 0)).toBe(true);
    expect(iniViewDirty("gameSettings", baseline, draft, 0)).toBe(false);
    expect(iniViewDirty("gameUserSettings", baseline, draft, 0)).toBe(false);
    expect(iniViewDirty("engramOverrides", baseline, draft, 0)).toBe(false);
    expect(iniViewDirty("loot", baseline, draft, 0, 1)).toBe(true);
    expect(iniViewDirty("gameSettings", baseline, draft, 0, 1)).toBe(false);
  });

  it("marks points per level without marking Settings", () => {
    const baseline = {
      gameUserSettings: "[ServerSettings]\nXPMultiplier=1\n",
      game: "[/Script/ShooterGame.ShooterGameMode]\nDifficultyOffset=1\nOverridePlayerLevelEngramPoints=8\n",
    };
    const draft = {
      gameUserSettings: "[ServerSettings]\nXPMultiplier=1\n",
      game: "[/Script/ShooterGame.ShooterGameMode]\nDifficultyOffset=1\nOverridePlayerLevelEngramPoints=10\n",
    };
    expect(iniSectionPending(baseline, draft)).toEqual({
      gameUserSettings: false,
      gameSettings: false,
      engramPoints: true,
    });
  });

  it("keeps a GameUserSettings points key on that file", () => {
    const baseline = {
      gameUserSettings: "[ServerSettings]\nOverridePlayerLevelEngramPoints=8\n",
      game: "",
    };
    const draft = {
      gameUserSettings: "[ServerSettings]\nOverridePlayerLevelEngramPoints=10\n",
      game: "",
    };
    expect(iniSectionPending(baseline, draft)).toEqual({
      gameUserSettings: true,
      gameSettings: false,
      engramPoints: false,
    });
  });

  it("does not treat a named engram line as a Settings change", () => {
    const line = 'OverrideNamedEngramEntries=(EngramClassName="EngramEntry_Campfire_C",EngramPointsCost=3)';
    const next = 'OverrideNamedEngramEntries=(EngramClassName="EngramEntry_Campfire_C",EngramPointsCost=4)';
    const baseline = { gameUserSettings: "", game: `[/Script/ShooterGame.ShooterGameMode]\n${line}\n` };
    const draft = { gameUserSettings: "", game: `[/Script/ShooterGame.ShooterGameMode]\n${next}\n` };
    expect(iniSectionPending(baseline, draft)).toEqual({
      gameUserSettings: false,
      gameSettings: false,
      engramPoints: false,
    });
    const op = buildIniSemanticOps(baseline, draft)[0];
    expect(op).toBeDefined();
    if (op === undefined) return;
    expect(semanticOpInScope(op, "gameSettings")).toBe(false);
    expect(semanticOpInScope(op, "engramOverrides")).toBe(false);
  });

  it("keeps a text edit of a named line when Settings is saved", () => {
    const section = "[/Script/ShooterGame.ShooterGameMode]";
    const before = 'OverrideNamedEngramEntries=(EngramClassName="EngramEntry_Campfire_C",EngramPointsCost=3)';
    const after = 'OverrideNamedEngramEntries=(EngramClassName="EngramEntry_Campfire_C",EngramPointsCost=4)';
    const baseline = { gameUserSettings: "", game: `${section}\nDifficultyOffset=1\n${before}\n` };
    const draft = { gameUserSettings: "", game: `${section}\nDifficultyOffset=2\n${after}\n` };
    const saved = { gameUserSettings: "", game: `${section}\nDifficultyOffset=2\n${before}\n` };
    const restored = restoreUnsavedVisualEdits(saved, baseline, draft, "gameSettings");
    expect(restored.game).toContain(after);
    expect(restored.game).toContain("DifficultyOffset=2");
  });

  it("keeps a text edit of a supply crate line when Settings is saved", () => {
    const section = "[/Script/ShooterGame.ShooterGameMode]";
    const before =
      'ConfigOverrideSupplyCrateItems=(SupplyCrateClassString="SupplyCrate_Level03_C",MinItemSets=1,MaxItemSets=1)';
    const after =
      'ConfigOverrideSupplyCrateItems=(SupplyCrateClassString="SupplyCrate_Level03_C",MinItemSets=1,MaxItemSets=2)';
    const baseline = { gameUserSettings: "", game: `${section}\nDifficultyOffset=1\n${before}\n` };
    const draft = { gameUserSettings: "", game: `${section}\nDifficultyOffset=2\n${after}\n` };
    const saved = { gameUserSettings: "", game: `${section}\nDifficultyOffset=2\n${before}\n` };
    const restored = restoreUnsavedVisualEdits(saved, baseline, draft, "gameSettings");
    expect(restored.game).toContain(after);
    expect(restored.game).toContain("DifficultyOffset=2");
    const op = buildIniSemanticOps(baseline, draft).find((item) => item.key === "ConfigOverrideSupplyCrateItems");
    expect(op).toBeDefined();
    if (op === undefined) return;
    expect(semanticOpInScope(op, "gameSettings")).toBe(false);
    expect(semanticOpInScope(op, "loot")).toBe(false);
  });

  it("does not replay a text-deleted named engram after Overrides Save", () => {
    const section = "[/Script/ShooterGame.ShooterGameMode]";
    const campfire = 'OverrideNamedEngramEntries=(EngramClassName="EngramEntry_Campfire_C",EngramPointsCost=3)';
    const campfireSaved = 'OverrideNamedEngramEntries=(EngramClassName="EngramEntry_Campfire_C",EngramPointsCost=9)';
    const hatchet = 'OverrideNamedEngramEntries=(EngramClassName="EngramEntry_StoneHatchet_C",EngramPointsCost=5)';
    const baseline = { gameUserSettings: "", game: `${section}\nDifficultyOffset=1\n${campfire}\n` };
    // Text view deleted the named line; Settings Save left that Unset in the draft.
    const draft = { gameUserSettings: "", game: `${section}\nDifficultyOffset=2\n` };
    const savedReplace = {
      gameUserSettings: "",
      game: `${section}\nDifficultyOffset=1\n${campfireSaved}\n`,
    };
    // Replace path: replaying the Unset conflicts with the lineEdits write.
    expect(() => restoreUnsavedVisualEdits(savedReplace, baseline, draft, "engramOverrides")).not.toThrow();
    expect(restoreUnsavedVisualEdits(savedReplace, baseline, draft, "engramOverrides").game).toContain(campfireSaved);

    const savedAppend = {
      gameUserSettings: "",
      game: `${section}\nDifficultyOffset=1\n${campfire}\n${hatchet}\n`,
    };
    const restoredAppend = restoreUnsavedVisualEdits(savedAppend, baseline, draft, "engramOverrides");
    // Append path: draft must keep the live line still on disk so a later Text Save cannot wipe it.
    expect(restoredAppend.game).toContain(campfire);
    expect(restoredAppend.game).toContain(hatchet);
    // Unrelated Settings draft edits still restore across an Overrides Save.
    expect(restoredAppend.game).toContain("DifficultyOffset=2");
  });

  it("does not replay a text-deleted supply crate after Loot Save", () => {
    const section = "[/Script/ShooterGame.ShooterGameMode]";
    const before =
      'ConfigOverrideSupplyCrateItems=(SupplyCrateClassString="SupplyCrate_Level03_C",MinItemSets=1,MaxItemSets=1)';
    const after =
      'ConfigOverrideSupplyCrateItems=(SupplyCrateClassString="SupplyCrate_Level03_C",MinItemSets=1,MaxItemSets=2)';
    const baseline = { gameUserSettings: "", game: `${section}\nDifficultyOffset=1\n${before}\n` };
    const draft = { gameUserSettings: "", game: `${section}\nDifficultyOffset=2\n` };
    const saved = { gameUserSettings: "", game: `${section}\nDifficultyOffset=1\n${after}\n` };
    const restored = restoreUnsavedVisualEdits(saved, baseline, draft, "loot");
    expect(restored.game).toContain(after);
    expect(restored.game).toContain("DifficultyOffset=2");
  });
});

describe("configurationEditorSaveToastMessage", () => {
  it("formats pending and zero-change toasts", () => {
    expect(configurationEditorSaveToastMessage(true, 0)).toEqual({
      title: "INI queued",
      message: "Queued with no changes — applies when the server stops.",
    });
    expect(configurationEditorSaveToastMessage(true, 1).message).toContain("Queued 1 change");
    expect(configurationEditorSaveToastMessage(false, 0)).toEqual({
      title: "INI saved",
      message: "Saved with no changes.",
    });
    expect(configurationEditorSaveToastMessage(false, 2).message).toContain("Saved 2 changes");
  });
});
