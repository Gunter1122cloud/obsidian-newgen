import { describe, expect, it } from "vitest";
import {
  isAsaIgnoredIniMaxPlayers,
  isNewGenOwnedIniKey,
  stripNewGenOwnedFromPayload,
  stripNewGenOwnedIniKeys,
  NEWGEN_OWNED_INI_KEYS,
} from "@shared/asa/newgen-owned-ini-keys";

describe("newgen-owned-ini-keys", () => {
  it("lists profile-synced and ASE-legacy GameUserSettings keys", () => {
    const keys = NEWGEN_OWNED_INI_KEYS.map((entry) => entry.key).sort();
    expect(keys).toEqual(
      [
        "ActiveMapMod",
        "ActiveMods",
        "ActiveTotalConversion",
        "Port",
        "QueryPort",
        "RCONEnabled",
        "RCONPort",
        "ServerAdminPassword",
        "ServerPassword",
        "SessionName",
      ].sort(),
    );
    expect(NEWGEN_OWNED_INI_KEYS.filter((entry) => entry.reason === "aseLegacy").map((entry) => entry.key)).toEqual(
      expect.arrayContaining(["ActiveMods", "ActiveMapMod", "ActiveTotalConversion"]),
    );
  });

  it("matches owned keys case-insensitively", () => {
    expect(isNewGenOwnedIniKey("SessionSettings", "SessionName")).toBe(true);
    expect(isNewGenOwnedIniKey("sessionsettings", "sessionname")).toBe(true);
    expect(isNewGenOwnedIniKey("ServerSettings", "ActiveMods")).toBe(true);
    expect(isNewGenOwnedIniKey("ServerSettings", "ServerAdminPassword")).toBe(true);
    expect(isNewGenOwnedIniKey("ServerSettings", "MaxPlayers")).toBe(false);
    expect(isNewGenOwnedIniKey("SessionSettings", "MaxPlayers")).toBe(false);
    expect(isNewGenOwnedIniKey("/Script/Engine.GameSession", "MaxPlayers")).toBe(false);
    expect(isAsaIgnoredIniMaxPlayers("MaxPlayers")).toBe(true);
    expect(isAsaIgnoredIniMaxPlayers("XPMultiplier")).toBe(false);
  });

  it("strips owned keys while preserving other settings and comments", () => {
    const input = `[ServerSettings]
; keep me
MaxPlayers=40
ActiveMods=111,222
ActiveMapMod=333
RCONPort=27020
ServerAdminPassword=secret
DifficultyOffset=0.5

[SessionSettings]
SessionName=My Map
Port=7777
QueryPort=27015

[/Script/Engine.GameSession]
MaxPlayers=70
`;
    const stripped = stripNewGenOwnedIniKeys(input);
    expect(stripped).not.toMatch(/MaxPlayers=/i);
    expect(stripped).toContain("DifficultyOffset=0.5");
    expect(stripped).toContain("; keep me");
    expect(stripped).not.toMatch(/\[\/Script\/Engine\.GameSession\]/i);
    expect(stripped).not.toMatch(/ActiveMods=/i);
    expect(stripped).not.toMatch(/ActiveMapMod=/i);
    expect(stripped).not.toMatch(/RCONPort=/i);
    expect(stripped).not.toMatch(/ServerAdminPassword=/i);
    expect(stripped).not.toMatch(/SessionName=/i);
    expect(stripped).not.toMatch(/^Port=/im);
    expect(stripped).not.toMatch(/QueryPort=/i);
    // SessionSettings becomes empty after strip → section dropped
    expect(stripped).not.toMatch(/\[SessionSettings\]/i);
  });

  it("strips only GameUserSettings in a payload", () => {
    const result = stripNewGenOwnedFromPayload({
      gameUserSettings: `[ServerSettings]\nActiveMods=1\n[SessionSettings]\nSessionName=X\nPort=1\n`,
      game: `[/Script/ShooterGame.ShooterGameMode]\nHarvestAmountMultiplier=2\n`,
    });
    expect(result.gameUserSettings.trim()).toBe("");
    expect(result.game).toContain("HarvestAmountMultiplier=2");
  });
});
