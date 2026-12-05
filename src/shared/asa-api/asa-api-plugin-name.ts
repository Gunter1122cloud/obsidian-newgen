/**
 * AsaApi plugin folder / DLL basename.
 * Allowlist safe for RCON (`plugins.load <Name>`) and disk paths: letters, digits,
 * underscore, hyphen, and `.` (legacy names like `My.Plugin`). Rejects whitespace,
 * traversal (`..`), and command delimiters.
 */
const ASA_API_PLUGIN_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function isAsaApiPluginName(name: string): boolean {
  const trimmed = name.trim();
  // Require exact match so padded folder names cannot diverge from RCON trim.
  if (name !== trimmed || trimmed.length === 0) return false;
  if (trimmed.includes("..")) return false;
  return ASA_API_PLUGIN_NAME_PATTERN.test(trimmed);
}
