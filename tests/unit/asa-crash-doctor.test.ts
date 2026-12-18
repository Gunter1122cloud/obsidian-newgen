import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { diagnoseCrashContext, parseCrashContext } from "@shared/asa/asa-crash-doctor";
import { diagnoseLatestAsaCrash } from "@backend/infra/process/asa-crash-report";

const PLUGIN_ROOT = "C:\\Servers\\Map\\ShooterGame\\Binaries\\Win64\\ArkApi\\Plugins";

function crashXml(callStack: string[], plugins: string[]): string {
  const modules = [
    "C:\\Servers\\Map\\ShooterGame\\Binaries\\Win64\\ArkAscendedServer.exe",
    "C:\\Servers\\Map\\ShooterGame\\Binaries\\Win64\\ArkApi\\AsaApi.dll",
    ...plugins.map((name) => `${PLUGIN_ROOT}\\${name}\\${name}.dll`),
  ];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<FGenericCrashContext><RuntimeProperties>",
    "<CrashType>Crash</CrashType>",
    "<ErrorMessage>Unhandled Exception: EXCEPTION_ACCESS_VIOLATION reading address 0x0000000000000010</ErrorMessage>",
    `<CallStack>${callStack.join("\n")}</CallStack>`,
    `<Modules>${modules.join("\n")}</Modules>`,
    "</RuntimeProperties></FGenericCrashContext>",
  ].join("\n");
}

let root: string | null = null;
afterEach(() => {
  if (root !== null) rmSync(root, { recursive: true, force: true });
  root = null;
});

describe("Crash Doctor", () => {
  it("lists plugins in a hook chain without blaming them when the engine crashed", () => {
    const parsed = parseCrashContext(
      crashXml(
        [
          "ArkAscendedServer",
          "ArkAscendedServer",
          "ArkAscendedServer",
          "ArkAscendedServer",
          "ShinyGifts",
          "BattlePass",
          "ArkAscendedServer",
          "AsaApi!AsaApi::Hook_RCONClientConnection_ProcessRCONPacket() [HooksImpl.cpp:192]",
          "kernel32",
          "ntdll",
        ],
        ["ShinyGifts", "BattlePass", "ArkShop"],
      ),
    );

    const diagnosis = diagnoseCrashContext(parsed);

    expect(diagnosis?.confidence).toBe("low");
    expect(diagnosis?.suspectPlugin).toBeNull();
    expect(diagnosis?.pluginsInStack).toEqual(["ShinyGifts", "BattlePass"]);
    expect(diagnosis?.hook).toBe("RCONClientConnection_ProcessRCONPacket");
    expect(diagnosis?.summary).toBe("Crash Doctor: crash in ASA engine code while an RCON command was being handled.");
    expect(diagnosis?.cause).toContain("not proof");
  });

  it("blames a plugin only when it is the top frame", () => {
    const diagnosis = diagnoseCrashContext(
      parseCrashContext(crashXml(["ArkShop", "ArkAscendedServer", "ntdll"], ["ArkShop"])),
    );
    expect(diagnosis?.confidence).toBe("high");
    expect(diagnosis?.suspectPlugin).toBe("ArkShop");
  });

  it("marks a plugin near the top as likely, not certain", () => {
    const diagnosis = diagnoseCrashContext(
      parseCrashContext(crashXml(["ArkAscendedServer", "ArkShop", "ArkAscendedServer"], ["ArkShop"])),
    );
    expect(diagnosis?.confidence).toBe("medium");
    expect(diagnosis?.summary).toContain("likely ArkShop");
  });

  it("reads only this session's crash report", () => {
    root = mkdtempSync(join(tmpdir(), "newgen-crash-"));
    const crashes = join(root, "ShooterGame", "Saved", "Crashes");
    const old = join(crashes, "UECC-Windows-OLD_0000");
    const fresh = join(crashes, "UECC-Windows-NEW_0000");
    mkdirSync(old, { recursive: true });
    mkdirSync(fresh, { recursive: true });
    writeFileSync(join(old, "CrashContext.runtime-xml"), crashXml(["OldPlugin"], ["OldPlugin"]));
    writeFileSync(join(fresh, "CrashContext.runtime-xml"), crashXml(["ArkAscendedServer"], []));
    const now = Date.now();
    utimesSync(join(old, "CrashContext.runtime-xml"), new Date(now - 3_600_000), new Date(now - 3_600_000));

    const diagnosis = diagnoseLatestAsaCrash(root, now - 600_000, now);

    expect(diagnosis?.confidence).toBe("none");
    expect(diagnosis?.reportPath).toContain("UECC-Windows-NEW_0000");
    expect(diagnoseLatestAsaCrash(root, now + 1_000, now)).toBeNull();
  });
});
