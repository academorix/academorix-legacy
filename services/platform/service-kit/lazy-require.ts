import { createRequire } from "node:module";

/*
 * Load a heavy dependency on first use instead of at startup (ACA-2096). All 45 services run in
 * ONE process inside a 512 MiB container, so a library that only one rarely-used call needs
 * (the AI SDK, a PDF renderer) must not sit in memory for every request. Use `import()` where the
 * call site is async; use this where the caller is synchronous. Node 22.12+ `require()`s an ES
 * module that has no top-level await, which is what the packages loaded this way ship.
 */
const nodeRequire = createRequire(import.meta.url);

export function lazyRequire<T>(id: string): () => T {
  let loaded: T | undefined;
  return () => (loaded ??= nodeRequire(id) as T);
}
