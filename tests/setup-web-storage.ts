/**
 * Node >= 25 ships its own `localStorage` / `sessionStorage` globals. Without
 * `--localstorage-file` they read as `undefined`, and Vitest's jsdom
 * environment keeps Node's getter instead of jsdom's Storage. Put jsdom's
 * Storage back so jsdom suites behave the same on every supported Node.
 * No-op on Node < 25 and in the plain node environment.
 */
type JsdomGlobal = { jsdom?: { window: { localStorage: Storage; sessionStorage: Storage } } };

const jsdomWindow = (globalThis as JsdomGlobal).jsdom?.window;
if (jsdomWindow !== undefined) {
  for (const key of ["localStorage", "sessionStorage"] as const) {
    const current = (globalThis as Partial<Record<typeof key, Storage>>)[key];
    if (typeof current?.setItem !== "function") {
      Object.defineProperty(globalThis, key, {
        configurable: true,
        enumerable: true,
        get: () => jsdomWindow[key],
      });
    }
  }
}
