import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { isPackaged: true }, shell: { openExternal: vi.fn() } }));
vi.mock("electron-updater", async () => {
  const { EventEmitter: Emitter } = await import("node:events");
  return {
    autoUpdater: Object.assign(new Emitter(), {
      checkForUpdates: vi.fn(),
      downloadUpdate: vi.fn(),
      quitAndInstall: vi.fn(),
    }),
  };
});

const updater = (await import("electron-updater")).autoUpdater as unknown as EventEmitter & {
  checkForUpdates: ReturnType<typeof vi.fn>;
  downloadUpdate: ReturnType<typeof vi.fn>;
};
const { AppUpdateService } = await import("../../src/main/app-update-service");

const gate = { evaluate: () => null };

function releasesResponse(tag: string): Response {
  return Response.json([{ tag_name: tag, html_url: `https://github.com/x/y/releases/tag/${tag}`, draft: false }]);
}

describe("AppUpdateService download after the GitHub API fallback (L8)", () => {
  beforeEach(() => {
    updater.removeAllListeners();
    updater.checkForUpdates.mockReset();
    updater.downloadUpdate.mockReset();
    // The feed (latest.yml) is missing while the release is mid-publish.
    updater.checkForUpdates.mockRejectedValueOnce(new Error("Cannot find latest.yml in the latest release artifacts"));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => releasesResponse("v9.9.9")),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("loads the feed before downloading", async () => {
    const service = new AppUpdateService(gate, true, "0.32.0");
    expect((await service.checkForUpdate()).phase).toBe("available");

    updater.checkForUpdates.mockImplementationOnce(async () => {
      const updateInfo = { version: "9.9.9" };
      updater.emit("update-available", updateInfo);
      return { updateInfo };
    });
    updater.downloadUpdate.mockResolvedValue([]);

    const status = await service.downloadUpdate();
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
    expect(updater.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(status.phase).toBe("ready");
  });

  it("explains a missing installer instead of calling downloadUpdate", async () => {
    const service = new AppUpdateService(gate, true, "0.32.0");
    await service.checkForUpdate();

    updater.checkForUpdates.mockRejectedValueOnce(new Error("Cannot find latest.yml"));
    await expect(service.downloadUpdate()).rejects.toThrow(/not published yet/);
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
    const status = service.getStatus();
    expect(status.phase).toBe("error");
    expect(status.availableVersion).toBe("9.9.9");
  });

  it("does not re-check when the feed itself reported the update", async () => {
    updater.checkForUpdates.mockReset();
    updater.checkForUpdates.mockImplementation(async () => {
      const updateInfo = { version: "9.9.9" };
      updater.emit("update-available", updateInfo);
      return { updateInfo };
    });
    updater.downloadUpdate.mockResolvedValue([]);
    const service = new AppUpdateService(gate, true, "0.32.0");
    await service.checkForUpdate();
    await service.downloadUpdate();
    expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  });
});
