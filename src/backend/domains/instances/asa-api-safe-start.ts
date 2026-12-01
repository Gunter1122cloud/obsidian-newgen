/** Two bounded attempts, using the existing process lifecycle supplied by the caller. */
export type SafeStartResult = "api" | "direct" | "fallback";
type AttemptResult = "ready" | "failed" | "cancelled";

interface SafeStartOperations {
  useApi: boolean;
  attempt: (withoutApi: boolean) => Promise<AttemptResult>;
  discardFailedAttempt: () => Promise<void>;
}

export class SafeStartCancelledError extends Error {
  constructor() {
    super("ASA API safe startup cancelled by manual control");
    this.name = "SafeStartCancelledError";
  }
}

/** Only for read-only preflight: abandoning a check must never leave a writer behind. */
export async function awaitSafeStartCheck<T>(work: Promise<T>, cancelled?: () => boolean): Promise<T> {
  if (cancelled === undefined) return work;
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        const check = () => {
          if (cancelled()) reject(new SafeStartCancelledError());
        };
        timer = setInterval(check, 100);
        check();
      }),
    ]);
  } finally {
    if (timer !== undefined) clearInterval(timer);
  }
}

export async function runAsaApiSafeStart(operations: SafeStartOperations): Promise<SafeStartResult> {
  const first = await operations.attempt(false);
  if (first === "cancelled") throw new SafeStartCancelledError();
  if (first === "ready") return operations.useApi ? "api" : "direct";

  await operations.discardFailedAttempt();
  if (!operations.useApi) throw new Error("ASA server startup failed");

  const fallback = await operations.attempt(true);
  if (fallback === "cancelled") throw new SafeStartCancelledError();
  if (fallback === "ready") return "fallback";

  await operations.discardFailedAttempt();
  throw new Error("ASA server startup failed with and without ASA API");
}
