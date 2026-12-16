/**
 * Reads the ASA dedicated server public buildid straight from Steam with
 * `steamcmd +app_info_print`. Used next to the steamcmd.net probe, which can
 * lag Steam by many hours after a release (2026-12-16: v102.5 was live on
 * Steam at 01:24 while steamcmd.net still served the previous build, so the
 * manager reported every server as up to date).
 *
 * The probe runs from its own SteamCMD home (a copy of the configured
 * steamcmd.exe), so it never contends for the lock of a running update job.
 */

import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { ASA_APP_ID } from "../../../shared/asa/asa-steam";
import { STEAMCMD_ENGLISH_ARGS, steamCmdSpawnEnv } from "./steamcmd-content-cache";

/** First run bootstraps SteamCMD in the probe home, so allow a generous window. */
const DEFAULT_PROBE_TIMEOUT_MS = 180_000;
const MAX_CAPTURED_OUTPUT = 4 * 1024 * 1024;

export const STEAMCMD_APP_INFO_ARGS = [
  ...STEAMCMD_ENGLISH_ARGS,
  "+login",
  "anonymous",
  "+app_info_update",
  "1",
  "+app_info_print",
  ASA_APP_ID,
  "+quit",
] as const;

/**
 * Extracts the `public` branch buildid from `app_info_print` output.
 * Returns `build <id>` (same label as the steamcmd.net probe) or null.
 */
export function parseSteamCmdAppInfoPublicBuild(output: string): string | null {
  const branches = output.search(/"branches"\s*\{/i);
  if (branches < 0) {
    return null;
  }
  const afterBranches = output.slice(branches);
  const publicMatch = afterBranches.match(/"public"\s*\{([^{}]*)\}/i);
  const block = publicMatch?.[1];
  if (block === undefined) {
    return null;
  }
  const buildId = block.match(/"buildid"\s+"(\d+)"/i)?.[1];
  return buildId === undefined ? null : `build ${buildId}`;
}

type SpawnFn = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

export interface SteamCmdBuildProbeDeps {
  /** Private SteamCMD home for the probe (e.g. `<userData>/steamcmd-build-probe`). */
  probeHome: string;
  /** Configured steamcmd.exe, or null when SteamCMD is not set up yet. */
  findSteamCmdExecutable: () => string | null;
  timeoutMs?: number;
  spawnFn?: SpawnFn;
  log?: (line: string) => void;
}

export class SteamCmdBuildProbe {
  private inFlight: Promise<string | null> | null = null;

  constructor(private readonly deps: SteamCmdBuildProbeDeps) {}

  /** Concurrent callers share one SteamCMD run. Never throws. */
  readPublicBuild(): Promise<string | null> {
    if (this.inFlight !== null) {
      return this.inFlight;
    }
    this.inFlight = this.run()
      .catch((error: unknown) => {
        this.deps.log?.(`SteamCMD build probe failed: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      })
      .finally(() => {
        this.inFlight = null;
      });
    return this.inFlight;
  }

  private async run(): Promise<string | null> {
    const sourceExe = this.deps.findSteamCmdExecutable();
    if (sourceExe === null || !existsSync(sourceExe)) {
      return null;
    }
    await mkdir(this.deps.probeHome, { recursive: true });
    const probeExe = join(this.deps.probeHome, "steamcmd.exe");
    if (!existsSync(probeExe)) {
      await copyFile(sourceExe, probeExe);
    }
    const output = await this.spawnAppInfo(probeExe);
    const build = parseSteamCmdAppInfoPublicBuild(output);
    this.deps.log?.(`SteamCMD build probe: ${build ?? "no public buildid in output"}`);
    return build;
  }

  private spawnAppInfo(probeExe: string): Promise<string> {
    const spawnFn: SpawnFn = this.deps.spawnFn ?? spawn;
    const timeoutMs = this.deps.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
    return new Promise<string>((resolve) => {
      let output = "";
      let finished = false;
      const child = spawnFn(probeExe, STEAMCMD_APP_INFO_ARGS, {
        cwd: this.deps.probeHome,
        windowsHide: true,
        shell: false,
        env: steamCmdSpawnEnv(),
      });
      const finish = (): void => {
        if (finished) {
          return;
        }
        finished = true;
        clearTimeout(timer);
        resolve(output);
      };
      const timer = setTimeout(() => {
        this.deps.log?.("SteamCMD build probe timed out");
        child.kill();
        finish();
      }, timeoutMs);
      const capture = (chunk: unknown): void => {
        if (output.length < MAX_CAPTURED_OUTPUT) {
          output += String(chunk);
        }
      };
      child.stdout?.on("data", capture);
      child.stderr?.on("data", capture);
      child.once("error", finish);
      child.once("close", finish);
    });
  }
}
