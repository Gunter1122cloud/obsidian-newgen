import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveExistingProfileDirectory } from "../../src/main/profile-directory-compat";

describe("profile directory compatibility after package rename", () => {
  const appData = join("example", "app-data");
  const current = join(appData, "Obsidian Command NewGen");
  const legacy = join(appData, "yark-server-manager");
  const db = "yark-server-manager.db";

  it("uses the active profile when both old directories contain data", () => {
    const files = new Set([join(current, db), join(legacy, db)]);
    expect(resolveExistingProfileDirectory(current, appData, (file) => files.has(file))).toBe(current);
  });

  it("preserves the previous package-name profile without copying it", () => {
    expect(resolveExistingProfileDirectory(current, appData, (file) => file === join(legacy, db))).toBe(legacy);
  });

  it("uses the normal directory for a fresh install", () => {
    expect(resolveExistingProfileDirectory(current, appData, () => false)).toBe(current);
  });
});
