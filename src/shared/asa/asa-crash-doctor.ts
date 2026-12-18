/**
 * Crash Doctor (NewGen #14): reads the Unreal crash report ASA writes to
 * `ShooterGame\Saved\Crashes\UECC-Windows-*\CrashContext.runtime-xml` and says
 * where the crash happened.
 *
 * Rule: a plugin is named as the cause only when its DLL is the top frame of
 * the crashing call stack. A plugin that only appears further down (a hook in
 * the call chain) is listed as "in the call path", which is not proof: several
 * plugins hook the same engine functions, so they show up in many unrelated
 * crashes.
 */

export type CrashDoctorConfidence = "high" | "medium" | "low" | "none";

export interface CrashContextFrame {
  module: string;
  /** Function text when the report has symbols (AsaApi frames usually do). */
  symbol: string | null;
}

export interface ParsedCrashContext {
  errorMessage: string | null;
  crashType: string | null;
  frames: CrashContextFrame[];
  /** Module base names loaded from `ArkApi\Plugins\` (AsaApi plugins). */
  pluginModules: string[];
}

export interface CrashDoctorDiagnosis {
  summary: string;
  cause: string;
  suggestion: string;
  confidence: CrashDoctorConfidence;
  /** Plugin blamed (top frame) or null. */
  suspectPlugin: string | null;
  /** Plugins seen anywhere in the stack, top first. */
  pluginsInStack: string[];
  /** AsaApi hook the crash passed through (`Hook_…`), when present. */
  hook: string | null;
  excerpt: string;
}

const ENGINE_MODULES = new Set([
  "arkascendedserver",
  "kernel32",
  "kernelbase",
  "ntdll",
  "ucrtbase",
  "vcruntime140",
  "msvcp140",
  "user32",
]);

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function tag(xml: string, name: string): string | null {
  const match = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  if (match === null || match[1] === undefined) return null;
  const value = decodeXml(match[1]).trim();
  return value.length > 0 ? value : null;
}

function baseName(path: string): string {
  const file = path.split(/[\\/]/).pop() ?? path;
  return file.replace(/\.(dll|exe)$/i, "");
}

/** Parse the fields Crash Doctor needs from a CrashContext.runtime-xml text. */
export function parseCrashContext(xml: string): ParsedCrashContext {
  const callStack = tag(xml, "CallStack") ?? "";
  const frames: CrashContextFrame[] = [];
  for (const raw of callStack.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.length === 0) continue;
    const bang = line.indexOf("!");
    if (bang > 0) {
      frames.push({ module: line.slice(0, bang).trim(), symbol: line.slice(bang + 1).trim() });
    } else {
      frames.push({ module: line.split(/\s+/)[0] ?? line, symbol: null });
    }
  }
  const pluginModules: string[] = [];
  for (const raw of (tag(xml, "Modules") ?? "").split(/\r?\n/)) {
    const path = raw.trim();
    if (/[\\/]ArkApi[\\/]Plugins[\\/]/i.test(path)) {
      const name = baseName(path);
      if (!pluginModules.includes(name)) pluginModules.push(name);
    }
  }
  return {
    errorMessage: tag(xml, "ErrorMessage"),
    crashType: tag(xml, "CrashType"),
    frames,
    pluginModules,
  };
}

function hookName(frames: readonly CrashContextFrame[]): string | null {
  for (const frame of frames) {
    if (frame.module.toLowerCase() !== "asaapi" || frame.symbol === null) continue;
    const match = /Hook_([A-Za-z0-9_]+)/.exec(frame.symbol);
    if (match?.[1] !== undefined) return match[1];
  }
  return null;
}

function describeHook(hook: string): string {
  if (/RCON/i.test(hook)) return "while an RCON command was being handled";
  if (/Chat/i.test(hook)) return "while a chat message was being handled";
  if (/Login|PostLogin|Logout/i.test(hook)) return "while a player was joining or leaving";
  if (/Tick/i.test(hook)) return "during a server tick";
  return `in AsaApi hook ${hook}`;
}

function stackExcerpt(parsed: ParsedCrashContext): string {
  const lines = parsed.frames
    .slice(0, 12)
    .map((frame) => (frame.symbol ? `${frame.module}!${frame.symbol}` : frame.module));
  const head = parsed.errorMessage ?? "Crash";
  return [head, ...lines].join("\n");
}

/** Turn a parsed crash report into an operator-facing diagnosis. */
export function diagnoseCrashContext(parsed: ParsedCrashContext): CrashDoctorDiagnosis | null {
  if (parsed.frames.length === 0 && parsed.errorMessage === null) return null;
  const pluginSet = new Map(parsed.pluginModules.map((name) => [name.toLowerCase(), name]));
  const isPlugin = (module: string): boolean => pluginSet.has(module.toLowerCase());
  const pluginsInStack: string[] = [];
  for (const frame of parsed.frames) {
    const name = pluginSet.get(frame.module.toLowerCase());
    if (name !== undefined && !pluginsInStack.includes(name)) pluginsInStack.push(name);
  }
  const hook = hookName(parsed.frames);
  const where = hook === null ? "" : ` ${describeHook(hook)}`;
  const error = parsed.errorMessage ?? "Unreal crash";
  const excerpt = stackExcerpt(parsed);
  const top = parsed.frames[0]?.module ?? null;

  if (top !== null && isPlugin(top)) {
    const plugin = pluginSet.get(top.toLowerCase()) ?? top;
    return {
      summary: `Crash Doctor: ${plugin} crashed the server${where}.`,
      cause: `${error}. The top frame of the crashing call stack is inside ${plugin}.dll.`,
      suggestion: `Unload or disable ${plugin} (AsaApi tab), or roll it back with Plugin fleet, and report the crash to its author with the UEMinidump.dmp.`,
      confidence: "high",
      suspectPlugin: plugin,
      pluginsInStack,
      hook,
      excerpt,
    };
  }

  const nearTop = parsed.frames.slice(0, 3).find((frame) => isPlugin(frame.module));
  if (nearTop !== undefined) {
    const plugin = pluginSet.get(nearTop.module.toLowerCase()) ?? nearTop.module;
    return {
      summary: `Crash Doctor: likely ${plugin}${where} (engine code called from it).`,
      cause: `${error}. ${plugin}.dll called into ASA code that crashed, within the top three frames.`,
      suggestion: `Check ${plugin}: it may pass bad data to the game. If the crash repeats, disable it for a test.`,
      confidence: "medium",
      suspectPlugin: plugin,
      pluginsInStack,
      hook,
      excerpt,
    };
  }

  const engineTop = top === null || ENGINE_MODULES.has(top.toLowerCase());
  const chain =
    pluginsInStack.length > 0 ? ` Plugins in the call path (hook chain, not proof): ${pluginsInStack.join(", ")}.` : "";
  return {
    summary: `Crash Doctor: crash in ${engineTop ? "ASA engine code" : (top ?? "unknown code")}${where}.`,
    cause: `${error}.${chain}`,
    suggestion:
      pluginsInStack.length > 0
        ? "No plugin is at the crash site. If the same plugins show up in repeated crashes at the same place, test without them one at a time."
        : "Most likely an ASA bug. If it repeats, note the time and what players were doing; keep the UEMinidump.dmp.",
    confidence: pluginsInStack.length > 0 ? "low" : "none",
    suspectPlugin: null,
    pluginsInStack,
    hook,
    excerpt,
  };
}
