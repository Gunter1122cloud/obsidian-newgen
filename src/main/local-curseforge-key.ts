import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { fetchDirectCurseForge } from "../backend/domains/mods/curseforge-direct";

const execFileAsync = promisify(execFile);

function defaultKeyFile(): string | null {
  if (process.platform !== "win32" || !process.env.LOCALAPPDATA) return null;
  return join(process.env.LOCALAPPDATA, "ObsidianCommandNewGen", "curseforge-key.dpapi");
}

function powershellPath(): string {
  const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
  return join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

/** The existing PowerShell SecureString format is Windows-user DPAPI, not Electron safeStorage. */
async function readLocalKey(file: string | null): Promise<string | null> {
  if (file === null) return null;
  try {
    await stat(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error("Could not read the local CurseForge credential. Replace it in CurseForge settings.");
  }
  // PowerShell requires catch/finally to follow their try without a statement separator.
  const command = [
    "$ErrorActionPreference = 'Stop'",
    "$secret = Get-Content -LiteralPath $env:OBSIDIAN_KEY_FILE -Raw | ConvertTo-SecureString",
    "$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)",
    "try { [Console]::Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)) }",
    "finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secret.Dispose() }",
  ].join("\n");
  try {
    const { stdout } = await execFileAsync(
      powershellPath(),
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(command, "utf16le").toString("base64"),
      ],
      {
        env: { ...process.env, OBSIDIAN_KEY_FILE: file },
        windowsHide: true,
        timeout: 10_000,
        maxBuffer: 4096,
      },
    );
    return stdout.trim() || null;
  } catch {
    throw new Error("Could not read the local CurseForge credential. Replace it in CurseForge settings.");
  }
}

function encryptKey(key: string): Promise<string> {
  const command = [
    "$ErrorActionPreference = 'Stop'",
    "try { $reader = [System.IO.StreamReader]::new([Console]::OpenStandardInput()); $key = $reader.ReadToEnd() } catch { exit 21 }",
    "if ([string]::IsNullOrEmpty($key)) { exit 21 }",
    "try { Add-Type -AssemblyName System.Security; $bytes = [Text.Encoding]::Unicode.GetBytes($key); $encrypted = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser) } catch { exit 22 }",
    "try { [Console]::Write([BitConverter]::ToString($encrypted).Replace('-', '').ToLowerInvariant()) } catch { exit 23 }",
    "finally { if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) } }",
  ].join("\n");
  return new Promise((resolve, reject) => {
    const child = spawn(
      powershellPath(),
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(command, "utf16le").toString("base64"),
      ],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"], timeout: 10_000 },
    );
    let stdout = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
      if (stdout.length > 16_384) child.kill();
    });
    child.on("error", () => reject(new Error("Could not encrypt the local CurseForge credential (process).")));
    child.on("close", (code) => {
      if (code !== 0 || !/^[0-9a-f]+$/i.test(stdout.trim())) {
        const reason = code === 21 ? "input" : code === 22 ? "DPAPI" : code === 23 ? "output" : "process/output";
        reject(new Error(`Could not encrypt the local CurseForge credential (${reason}).`));
      } else {
        resolve(stdout.trim());
      }
    });
    // The secret travels only through the private stdin pipe, never in arguments or environment.
    child.stdin.on("error", () => undefined);
    child.stdin.end(key);
  });
}

async function writeLocalKey(file: string, key: string): Promise<void> {
  const encrypted = await encryptKey(key);
  const temporary = file + "." + randomUUID() + ".tmp";
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(temporary, encrypted, { encoding: "ascii", flag: "wx", flush: true });
    await rename(temporary, file);
  } catch {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw new Error("Could not save the local CurseForge credential.");
  }
}

interface StoreOptions {
  /** Test-only override for isolated Windows DPAPI tests. */
  file?: string;
  fetchImpl?: typeof fetch;
}

/** One store per main process; only status and mutations are exposed over IPC. */
export function createLocalCurseForgeKeyStore(options: StoreOptions = {}) {
  const file = process.platform === "win32" ? (options.file ?? defaultKeyFile()) : null;
  let pending: Promise<string | null> | undefined;
  let mutations = Promise.resolve();
  const read = (): Promise<string | null> => {
    pending ??= readLocalKey(file);
    return pending;
  };
  const enqueue = <T>(operation: () => Promise<T>): Promise<T> => {
    const next = mutations.then(operation);
    mutations = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };
  const requireFile = (): string => {
    if (file === null) throw new Error("Local CurseForge credentials require Windows.");
    return file;
  };
  return {
    read,
    status: async (): Promise<boolean> => (await read()) !== null,
    save: (input: string): Promise<boolean> =>
      enqueue(async () => {
        const target = requireFile();
        const key = input.trim();
        if (key.length === 0 || key.length > 1024 || !/^[!-~]+$/.test(key)) {
          throw new Error("Enter a valid CurseForge API key.");
        }
        await fetchDirectCurseForge(options.fetchImpl ?? fetch, key, "/v1/mods/search?pageSize=1");
        await writeLocalKey(target, key);
        pending = undefined;
        return true;
      }),
    remove: (): Promise<boolean> =>
      enqueue(async () => {
        try {
          await rm(requireFile(), { force: true });
        } catch {
          throw new Error("Could not remove the local CurseForge credential.");
        }
        pending = undefined;
        return false;
      }),
  };
}
