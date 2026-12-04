import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("independent release destinations", () => {
  it("uses the NewGen repository for the website's installer", () => {
    const site = readFileSync("website/src/data/site.ts", "utf8");
    expect(site).toContain("https://github.com/Gunter1122cloud/obsidian-newgen/releases/download/");
    expect(site).toContain("Obsidian-NewGen-Setup-");
  });

  it("no longer includes an automatic external download-count request", () => {
    const home = readFileSync("website/src/pages/index.astro", "utf8");
    expect(home).not.toContain("initReleaseDownloads");
    expect(home).not.toContain("data-release-downloads");
    expect(existsSync("workers/release-downloads")).toBe(false);
  });

  it("uses only the current release page in Discord release notifications", () => {
    const notify = readFileSync("scripts/ci/discord-release-notify.py", "utf8");
    expect(notify).toContain("https://github.com/Gunter1122cloud/obsidian-newgen");
    expect(notify).toContain("Download: <{html_url}>");
    expect(notify).not.toMatch(/getyark\.com|github\.com\/gabomarin\/yark/i);
  });
});
