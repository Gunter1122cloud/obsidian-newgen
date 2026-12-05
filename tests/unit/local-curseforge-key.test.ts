import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createLocalCurseForgeKeyStore } from "../../src/main/local-curseforge-key";
import { ModsService } from "@backend/domains/mods/mods-service";

it.skipIf(process.platform !== "win32")(
  "persists Windows DPAPI keys and invalidates cached absence and removal",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "newgen-curseforge-"));
    const file = join(dir, "curseforge-key.dpapi");
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const key = new Headers(init?.headers).get("x-api-key");
      if (key === "bad-test-key") return new Response(null, { status: 401 });
      if (key === "offline-test-key") throw new Error("Simulated network failure");
      if (key === null) {
        return Response.json({ ok: true, data: { items: [], pagination: { totalCount: 0 } } });
      }
      return Response.json({ data: [], pagination: { totalCount: 0 } });
    });
    try {
      const store = createLocalCurseForgeKeyStore({ file, fetchImpl });
      const service = new ModsService({
        buildDefaultUrl: "https://proxy.example",
        fetchImpl,
        directApiKey: store.read,
      });
      expect(await store.status()).toBe(false);
      expect(await store.save("test-only-key")).toBe(true);
      expect(await store.status()).toBe(true);
      expect(await readFile(file, "ascii")).not.toContain("test-only-key");
      await service.search("");
      expect(fetchImpl).toHaveBeenLastCalledWith(
        "https://api.curseforge.com/v1/mods/search?gameId=83374",
        expect.objectContaining({ headers: expect.objectContaining({ "x-api-key": "test-only-key" }) }),
      );
      const reopened = createLocalCurseForgeKeyStore({ file, fetchImpl });
      expect(await reopened.read()).toBe("test-only-key");
      await expect(store.save("bad-test-key")).rejects.toThrow("HTTP 401");
      await expect(store.save("offline-test-key")).rejects.toThrow("Could not reach");
      expect(await store.read()).toBe("test-only-key");
      expect(await createLocalCurseForgeKeyStore({ file, fetchImpl }).read()).toBe("test-only-key");
      expect(await store.save("replacement-test-key")).toBe(true);
      expect(await store.read()).toBe("replacement-test-key");
      expect(await createLocalCurseForgeKeyStore({ file, fetchImpl }).read()).toBe("replacement-test-key");
      expect(await store.remove()).toBe(false);
      expect(await store.status()).toBe(false);
      expect(await createLocalCurseForgeKeyStore({ file, fetchImpl }).status()).toBe(false);
      await service.search("");
      expect(fetchImpl).toHaveBeenLastCalledWith(
        "https://proxy.example/v1/mods/search",
        expect.objectContaining({ headers: expect.not.objectContaining({ "x-api-key": expect.anything() }) }),
      );

      // Reproduce the original provisioning script's SecureString file format with a fake key.
      // Do not inherit PowerShell 7 module paths when invoking Windows PowerShell 5.1.
      execFileSync(
        join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
        [
          "-NoLogo",
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "$ErrorActionPreference = 'Stop'; $env:PSModulePath = [IO.Path]::Combine($PSHOME, 'Modules'); Import-Module Microsoft.PowerShell.Security; ConvertTo-SecureString 'legacy-test-key' -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $env:OBSIDIAN_KEY_FILE -Encoding ascii",
        ],
        { env: { ...process.env, OBSIDIAN_KEY_FILE: file }, windowsHide: true, timeout: 10_000 },
      );
      expect(await createLocalCurseForgeKeyStore({ file, fetchImpl }).read()).toBe("legacy-test-key");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
  60_000,
);

it.skipIf(process.platform !== "win32")("does not cache a failed credential read", async () => {
  const dir = await mkdtemp(join(tmpdir(), "newgen-curseforge-retry-"));
  // A directory where the key file should be makes readFile fail with EISDIR.
  const file = join(dir, "curseforge-key.dpapi");
  try {
    await mkdir(file);
    const store = createLocalCurseForgeKeyStore({ file });
    await expect(store.read()).rejects.toThrow("Could not read the local CurseForge credential");
    await rm(file, { recursive: true, force: true });
    // The transient failure must not stick: the next read sees the missing file.
    expect(await store.read()).toBeNull();
    expect(await store.status()).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
