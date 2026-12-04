import { execFile } from "node:child_process";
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
  const command = [
    "$ErrorActionPreference = 'Stop'",
    "$secret = Get-Content -LiteralPath $env:OBSIDIAN_KEY_FILE -Raw | ConvertTo-SecureString",
    "$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)",
    "try { [Console]::Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)) }",
    "finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secret.Dispose() }",
  ].join("; ");
  try {
    const { stdout } = await execFileAsync(
      powershellPath(),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command],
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
    "$reader = New-Object System.IO.StreamReader ([Console]::OpenStandardInput())",
    "$secret = ConvertTo-SecureString -String ($reader.ReadToEnd()) -AsPlainText -Force",
    "try { [Console]::Write(($secret | ConvertFrom-SecureString)) }",
    "finally { $secret.Dispose() }",
  ].join("; ");
  return new Promise((resolve, reject) => {
    const child = execFile(
      powershellPath(),
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(command, "utf16le").toString("base64"),
      ],
      { windowsHide: true, timeout: 10_000, maxBuffer: 16_384 },
      (error, stdout) => {
        if (error || !/^[0-9a-f]+$/i.test(stdout.trim())) {
          reject(new Error("Could not encrypt the local CurseForge credential."));
        } else {
          resolve(stdout.trim());
        }
      },
    );
    // The secret travels only through the private stdin pipe, never in arguments or environment.
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(key);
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
