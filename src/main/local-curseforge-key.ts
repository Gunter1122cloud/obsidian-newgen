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

/** Use the native Windows PowerShell SecureString format for both directions. */
function credentialPowerShell(input: string, operation: "encrypt" | "decrypt"): Promise<string> {
  const command = [
    "$ErrorActionPreference = 'Stop'",
    "$reader = [System.IO.StreamReader]::new([Console]::OpenStandardInput())",
    "$value = $reader.ReadToEnd()",
    operation === "encrypt"
      ? "$secret = ConvertTo-SecureString -String $value -AsPlainText -Force"
      : "$secret = ConvertTo-SecureString -String $value",
    operation === "encrypt"
      ? "try { [Console]::Write((ConvertFrom-SecureString -SecureString $secret)) } finally { $secret.Dispose() }"
      : "try { [Console]::Write([System.Net.NetworkCredential]::new('', $secret).Password) } finally { $secret.Dispose() }",
  ].join("\n");
  const failure = () => new Error(`Could not ${operation} the local CurseForge credential.`);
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
    child.on("error", () => reject(failure()));
    child.on("close", (code) => {
      const result = stdout.trim();
      const valid = operation === "encrypt" ? /^[0-9a-f]+$/i.test(result) : /^[!-~]+$/.test(result);
      if (code !== 0 || !valid) {
        reject(failure());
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
  try {
    const encrypted = (await readFile(file, "utf8")).trim();
    return await credentialPowerShell(encrypted, "decrypt");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error("Could not read the local CurseForge credential. Replace it in CurseForge settings.");
  }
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
