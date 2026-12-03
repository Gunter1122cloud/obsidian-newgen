import { describe, expect, it } from "vitest";
import { allWorkspaceTabs, WORKSPACE_TAB_GROUPS } from "./workspaceTabGroups";

describe("workspaceTabGroups", () => {
  it("keeps all workspace tabs, including the overview, in one list", () => {
    expect(allWorkspaceTabs().map((tab) => tab.value)).toEqual([
      "overview",
      "server",
      "iniFiles",
      "mods",
      "launch",
      "backups",
      "logs",
      "rcon",
      "maintenance",
      "asaApi",
    ]);
    expect(WORKSPACE_TAB_GROUPS).toHaveLength(3);
  });
});
