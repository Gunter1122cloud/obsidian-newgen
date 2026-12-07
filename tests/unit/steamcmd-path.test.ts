import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  STEAMCMD_MISSING_MESSAGE,
  buildSteamCmdCandidatePaths,
  buildSteamCmdInstallPowerShell,
  isSteamCmdVerifyExitAcceptable,
  normalizeSteamCmdExecutablePath,
  resolveSteamCmdExecutableCached,
  updateJobNeedsSteamCmdExecutable,
} from "@backend/domains/updates/steamcmd-path";

describe("buildSteamCmdCandidatePaths", () => {
  it("prefers configured, env, then managed dir", () => {
    expect(
      buildSteamCmdCandidatePaths({
        configured: "C:\\tools\\steamcmd.exe",
        envPath: "D:\\env\\steamcmd.exe",
        steamcmdDir: "E:\\managed",
        isolated: true,
      }),
    ).toEqual(["C:\\tools\\steamcmd.exe", "D:\\env\\steamcmd.exe", join("E:\\managed", "steamcmd.exe")]);
  });

  it("skips host defaults when isolated", () => {
    const paths = buildSteamCmdCandidatePaths({
      steamcmdDir: "E:\\managed",
      isolated: true,
      programFiles: "C:\\Program Files",
      localAppData: "C:\\Users\\x\\AppData\\Local",
    });
    expect(paths.some((path) => path.includes("C:\\steamcmd"))).toBe(false);
    expect(paths).toEqual([join("E:\\managed", "steamcmd.exe")]);
  });

  it("includes host defaults when not isolated", () => {
    const paths = buildSteamCmdCandidatePaths({
      steamcmdDir: "E:\\managed",
      isolated: false,
      programFilesX86: "C:\\Program Files (x86)",
      programFiles: "C:\\Program Files",
      localAppData: "C:\\Users\\x\\AppData\\Local",
    });
    expect(paths).toContain("C:\\steamcmd\\steamcmd.exe");
    expect(paths).toContain(join("C:\\Program Files", "SteamCMD", "steamcmd.exe"));
    expect(paths).toContain(join("C:\\Users\\x\\AppData\\Local", "Programs", "steamcmd", "steamcmd.exe"));
  });
});

describe("resolveSteamCmdExecutableCached", () => {
  it("returns null when confirmed missing (#145)", () => {
    expect(
      resolveSteamCmdExecutableCached({
        confirmedMissing: true,
        lastKnownPath: "C:\\steamcmd\\steamcmd.exe",
        configured: "C:\\cfg\\steamcmd.exe",
        envPath: "C:\\env\\steamcmd.exe",
      }),
    ).toBeNull();
  });

  it("prefers lastKnown, then configured, then env", () => {
    expect(
      resolveSteamCmdExecutableCached({
        confirmedMissing: false,
        lastKnownPath: "C:\\last\\steamcmd.exe",
        configured: "C:\\cfg\\steamcmd.exe",
        envPath: "C:\\env\\steamcmd.exe",
      }),
    ).toBe("C:\\last\\steamcmd.exe");
    expect(
      resolveSteamCmdExecutableCached({
        confirmedMissing: false,
        lastKnownPath: null,
        configured: "  C:\\cfg\\steamcmd.exe  ",
        envPath: "C:\\env\\steamcmd.exe",
      }),
    ).toBe("C:\\cfg\\steamcmd.exe");
    expect(
      resolveSteamCmdExecutableCached({
        confirmedMissing: false,
        lastKnownPath: null,
        configured: null,
        envPath: " C:\\env\\steamcmd.exe ",
      }),
    ).toBe("C:\\env\\steamcmd.exe");
  });
});

describe("normalizeSteamCmdExecutablePath", () => {
  it("trims and rejects empty paths", () => {
    expect(normalizeSteamCmdExecutablePath("  C:\\steamcmd.exe  ")).toBe("C:\\steamcmd.exe");
    expect(() => normalizeSteamCmdExecutablePath("   ")).toThrow(/SteamCMD path is empty/);
  });
});

describe("buildSteamCmdInstallPowerShell", () => {
  it("embeds escaped dir and zip install steps", () => {
    const script = buildSteamCmdInstallPowerShell("C:\\Steam's\\cmd");
    expect(script).toContain("C:\\Steam''s\\cmd");
    expect(script).toContain("steamcmd.zip");
    expect(script).toContain("Expand-Archive");
    expect(script).toContain("steamcmd.exe.bak");
    expect(STEAMCMD_MISSING_MESSAGE).toMatch(/SteamCMD is not installed/);
  });

  it("doubles typographic single quotes that PowerShell also treats as delimiters", () => {
    const script = buildSteamCmdInstallPowerShell("C:\\Users\\O\u2019Brien\u2018x\\steamcmd");
    expect(script).toContain("O\u2019\u2019Brien\u2018\u2018x");
    expect(script).not.toMatch(/O\u2019Brien/);
  });

  it("copies the extracted payload with -LiteralPath so [ ] in paths are not wildcards", () => {
    const script = buildSteamCmdInstallPowerShell("C:\\Tools [x64]\\steamcmd");
    expect(script).not.toContain("Copy-Item -Path");
    expect(script).toContain("Get-ChildItem -LiteralPath $extract");
    expect(script).toContain("Copy-Item -LiteralPath $_.FullName");
  });

  it("puts the old steamcmd.exe back when the copy fails", () => {
    const script = buildSteamCmdInstallPowerShell("C:\\steamcmd");
    const copyAt = script.indexOf("Copy-Item -LiteralPath $_.FullName");
    const restoreAt = script.indexOf("Rename-Item -LiteralPath $restoreExe -NewName 'steamcmd.exe'");
    expect(script.lastIndexOf("try {", copyAt)).toBeGreaterThan(-1);
    expect(restoreAt).toBeGreaterThan(copyAt);
    expect(script.indexOf("throw", restoreAt)).toBeGreaterThan(restoreAt);
  });
});

describe("isSteamCmdVerifyExitAcceptable", () => {
  it("accepts zero exit or any stdout/stderr", () => {
    expect(isSteamCmdVerifyExitAcceptable(0, false)).toBe(true);
    expect(isSteamCmdVerifyExitAcceptable(1, true)).toBe(true);
    expect(isSteamCmdVerifyExitAcceptable(1, false)).toBe(false);
    expect(isSteamCmdVerifyExitAcceptable(null, false)).toBe(false);
  });
});

describe("updateJobNeedsSteamCmdExecutable", () => {
  it("skips post-SteamCMD recovery phases", () => {
    expect(updateJobNeedsSteamCmdExecutable({ type: "update", phase: "files-applied" })).toBe(false);
    expect(
      updateJobNeedsSteamCmdExecutable({
        type: "update",
        phase: "rollback-restoring-backups",
      }),
    ).toBe(false);
    expect(updateJobNeedsSteamCmdExecutable({ type: "update", phase: "applying-files" })).toBe(true);
    expect(updateJobNeedsSteamCmdExecutable({ type: "verify-files", phase: "queued" })).toBe(true);
  });
});
