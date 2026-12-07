import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import type { LiveProcessIdentity } from "@shared/settings/left-running";

const ADOPT_POLL_MS = 2000;
/** Every Nth poll (~60 s) re-checks the OS creation time; a WMI query is too heavy for every 2 s. */
const IDENTITY_CHECK_EVERY_POLLS = 30;

export interface AdoptedChildIdentityCheck {
  /** OS creation time recorded when the PID was adopted. */
  expectedOsCreationTime: string;
  queryIdentity: (pid: number) => Promise<LiveProcessIdentity | null>;
}

/** EPERM means the PID exists but belongs to another user / elevation level — still alive. */
export function pidAlive(pid: number, probe: (pid: number) => void = (target) => process.kill(target, 0)): boolean {
  try {
    probe(pid);
    return true;
  } catch (error: unknown) {
    return (error as NodeJS.ErrnoException | null)?.code === "EPERM";
  }
}

/**
 * Synthetic ChildProcess for an OS PID we did not spawn (crash-recovery reattach).
 * Polls liveness and emits `exit` when the process disappears.
 *
 * The poll `setInterval` stays referenced on purpose while YARK tracks the
 * server (do not unref): an unref'd timer could be GC'd and miss process death.
 * {@link markExited} clears the interval when the PID disappears or kill succeeds.
 */
export function createAdoptedChildHandle(pid: number, identity?: AdoptedChildIdentityCheck): ChildProcess {
  const child = new EventEmitter() as ChildProcess;
  let exitCode: number | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const markExited = (code: number): void => {
    if (exitCode !== null) {
      return;
    }
    exitCode = code;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    child.emit("exit", code, null);
  };

  Object.defineProperty(child, "pid", {
    get: () => pid,
    enumerable: true,
  });
  Object.defineProperty(child, "exitCode", {
    get: () => exitCode,
    enumerable: true,
  });
  Object.assign(child, {
    stdout: null,
    stderr: null,
    stdin: null,
    killed: false,
    connected: false,
    kill: (): boolean => {
      if (exitCode !== null) {
        return true;
      }
      if (!pidAlive(pid)) {
        markExited(0);
        return true;
      }
      // Prefer ProcessManager taskkill on win32; signal may not work for ASA.
      try {
        process.kill(pid);
        return true;
      } catch {
        return false;
      }
    },
    /** The PID was verified to belong to another process now: report the server as exited. */
    markGone: (): void => markExited(0),
    unref: (): ChildProcess => child,
    ref: (): ChildProcess => child,
    disconnect: (): void => undefined,
  });

  let polls = 0;
  let identityCheckRunning = false;
  timer = setInterval(() => {
    if (!pidAlive(pid)) {
      // Unexpected disappearance (not a tracked graceful stop signal).
      markExited(1);
      return;
    }
    polls += 1;
    if (identity === undefined || identityCheckRunning || polls % IDENTITY_CHECK_EVERY_POLLS !== 0) return;
    // `kill(pid, 0)` cannot tell a reused PID from the server (audit N-L3):
    // compare the OS creation time now and then. An unreadable identity
    // (osCreationTime null) is not treated as death.
    identityCheckRunning = true;
    void identity
      .queryIdentity(pid)
      .then((live) => {
        if (
          live === null ||
          (live.osCreationTime !== null && live.osCreationTime !== identity.expectedOsCreationTime)
        ) {
          markExited(1);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        identityCheckRunning = false;
      });
  }, ADOPT_POLL_MS);
  // Intentionally referenced — see createAdoptedChildHandle docs.

  if (!pidAlive(pid)) {
    // Defer so callers can attach `exit` listeners first.
    setImmediate(() => markExited(1));
  }

  return child;
}
