import { spawnSync } from "node:child_process";

const CHECK = "import sys; sys.exit(0 if sys.version_info[0] == 3 else 1)";

function runs(command: string, args: string[]): boolean {
  const result = spawnSync(command, [...args, "-c", CHECK], { timeout: 15_000, windowsHide: true });
  return result.error === undefined && result.status === 0;
}

/**
 * True when a Python 3 interpreter is reachable the same way the CI-script
 * tests call it (`py -3` on Windows, `python3`, or `python`). Suites that run
 * `scripts/ci/*.py` skip instead of failing on hosts without Python.
 */
export const hasPython3: boolean =
  (process.platform === "win32" ? runs("py", ["-3"]) : runs("python3", [])) || runs("python", []);
