import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fetchDirectCurseForge } from "../backend/domains/mods/curseforge-direct";

function defaultKeyFile(): string | null {
  if (process.platform !== "win32" || !process.env.LOCALAPPDATA) return null;
  return join(process.env.LOCALAPPDATA, "ObsidianCommandNewGen", "curseforge-key.dpapi");
}

function powershellPath(): string {
  const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
  return join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

/** Windows PowerShell SecureString files are hex-encoded CurrentUser DPAPI over UTF-16LE. */
function credentialPowerShell(input: string, operation: "encrypt" | "decrypt"): Promise<string> {
  const command = [
    "$ErrorActionPreference = 'Stop'",
    "try { $reader = [System.IO.StreamReader]::new([Console]::OpenStandardInput()); $value = $reader.ReadToEnd() } catch { exit 21 }",
    "if ([string]::IsNullOrEmpty($value)) { exit 21 }",
    "try { Add-Type -AssemblyName System.Security } catch { exit 22 }",
    operation === "encrypt"
      ? "try { $bytes = [Text.Encoding]::Unicode.GetBytes($value); $encrypted = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser) } catch { exit 23 }"
      : "try { if ($value -notmatch '^(?:[0-9a-fA-F]{2})+$') { exit 21 }; $encrypted = New-Object byte[] ($value.Length / 2); for ($i = 0; $i -lt $encrypted.Length; $i++) { $encrypted[$i] = [Convert]::ToByte($value.Substring($i * 2, 2), 16) }; $bytes = [Security.Cryptography.ProtectedData]::Unprotect($encrypted, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser) } catch { exit 23 }",
    operation === "encrypt"
      ? "try { [Console]::Write([BitConverter]::ToString($encrypted).Replace('-', '').ToLowerInvariant()) } catch { exit 24 }"
      : "try { [Console]::Write([Text.Encoding]::Unicode.GetString($bytes)) } catch { exit 24 }",
    "if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) }",
  ].join("\n");
  const failure = (reason: string) => new Error(`Could not ${operation} the local CurseForge credential (${reason}).`);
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
    child.on("error", () => reject(failure("process")));
    child.on("close", (code) => {
      const result = stdout.trim();
      const valid = operation === "encrypt" ? /^(?:[0-9a-f]{2})+$/i.test(result) : /^[!-~]+$/.test(result);
      if (code !== 0 || !valid) {
        const reason =
          code === 21
            ? "input"
            : code === 22
              ? "assembly"
              : code === 23
                ? "DPAPI"
                : code === 24
                  ? "output"
                  : "process/output";
        reject(failure(reason));
      } else {
        resolve(result);
      }
    });
    // The secret travels only through the private stdin pipe, never in arguments or environment.
    child.stdin.on("error", () => undefined);
    child.stdin.end(input);
  });
}

async function readLocalKey(file: string | null): Promise<string | null> {
  if (file === null) return null;
  let encrypted: string;
  try {
    encrypted = (await readFile(file, "utf8")).trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error("Could not read the local CurseForge credential. Replace it in CurseForge settings.");
  }
  return credentialPowerShell(encrypted, "decrypt");
}

async function writeLocalKey(file: string, key: string): Promise<void> {
  const encrypted = await credentialPowerShell(key, "encrypt");
  if ((await credentialPowerShell(encrypted, "decrypt")) !== key) {
    throw new Error("Could not verify the local CurseForge credential before saving.");
  }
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
    if (pending === undefined) {
      const attempt = readLocalKey(file);
      pending = attempt;
      // Do not cache a failed read (locked file, transient DPAPI/PowerShell error):
      // the next call retries instead of failing until save/remove/restart.
      attempt.catch(() => {
        if (pending === attempt) pending = undefined;
      });
    }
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
