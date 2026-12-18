import { describe, expect, it } from "vitest";
import { eventsToCsv, isAuditEvent, planOperatorActionEvent } from "../../src/shared/audit/operator-action";
import type { AppEvent } from "../../src/shared/types";

function event(partial: Partial<AppEvent>): AppEvent {
  return {
    id: 1,
    serverId: "s1",
    type: "operator_action",
    severity: "info",
    message: "msg",
    createdAt: "2026-12-18T10:00:00.000Z",
    ...partial,
  } as AppEvent;
}

describe("planOperatorActionEvent", () => {
  it("records a Discord action with the actor id", () => {
    const planned = planOperatorActionEvent({
      source: "discord",
      action: "restart",
      serverName: "Aberration",
      actor: "123",
    });
    expect(planned.type).toBe("operator_action");
    expect(planned.severity).toBe("info");
    expect(planned.message).toBe('Restart "Aberration" by Discord user 123');
    expect(planned.details.context).toEqual({ source: "discord", action: "restart", actor: "123" });
  });

  it("records an app action without an actor", () => {
    const planned = planOperatorActionEvent({ source: "ui", action: "kill", serverName: "Ragnarok" });
    expect(planned.message).toBe('Force close "Ragnarok" by NewGen app');
    expect(planned.details.context).toEqual({ source: "ui", action: "kill", actor: null });
  });

  it("appends the scheduled result and keeps the given severity", () => {
    const planned = planOperatorActionEvent({
      source: "schedule",
      action: "scheduled-restart",
      serverName: "Dragontopia",
      result: "restart failed",
      severity: "warning",
    });
    expect(planned.message).toBe('Scheduled restart "Dragontopia" by Schedule — restart failed');
    expect(planned.severity).toBe("warning");
  });
});

describe("isAuditEvent", () => {
  it("keeps who-did-what events and drops routine ones", () => {
    expect(isAuditEvent({ type: "operator_action" })).toBe(true);
    expect(isAuditEvent({ type: "plugin_deployed" })).toBe(true);
    expect(isAuditEvent({ type: "server_crashed" })).toBe(false);
  });
});

describe("eventsToCsv", () => {
  it("writes a BOM, a header and CRLF rows", () => {
    const csv = eventsToCsv([event({ details: { context: { source: "discord", actor: "42" } } })], () => "Aberration");
    expect(csv.startsWith("\uFEFFtime_utc,server,type,severity,message,source,actor\r\n")).toBe(true);
    expect(csv).toContain("2026-12-18T10:00:00.000Z,Aberration,operator_action,info,msg,discord,42\r\n");
  });

  it("quotes commas and quotes and defuses formula-looking cells", () => {
    const csv = eventsToCsv([event({ message: '=HYPERLINK("x"), bad' })], () => "A");
    expect(csv).toContain(`"'=HYPERLINK(""x""), bad"`);
  });
});
