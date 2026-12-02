/*
 * Oversight's strings, core and rest (2 Dec 2026, ACA-836).
 *
 * The store, the Suspense gate and the build's cut are shared with the console and live in
 * `@academorix/i18n/strings` (runtime) and `@academorix/i18n/strings/split` (build). This file binds the store
 * to Oversight's build: `virtual:oversight-ns/loaders` (src/build/catalogue-strings.plugin.ts), whose parts are
 * the `shell` (the core: what the first screen paints with, English's preloaded by index.html) and the `rest`
 * (every other key, which a lazy screen waits for behind its skeleton). The build wraps each lazy module's
 * `import()` in `withStrings(import(…), ["rest"])`, so a screen never paints a raw key and never shifts.
 */
import {
  createStringsStore,
  SHELL_NAMESPACE,
  SOURCE_CATALOG,
  type StringsManifest,
} from "@academorix/i18n/strings";

export { SHELL_NAMESPACE, SOURCE_CATALOG };
export type { Strings, StringsStore } from "@academorix/i18n/strings";

/** Oversight's store over the build's loaders (imported on demand: its chunk is preloaded by index.html). */
export const strings = createStringsStore(
  () => import("virtual:oversight-ns/loaders") as Promise<StringsManifest>,
);

/** `import()` of a lazy module, resolved once its parts are in (the build writes the calls). */
export const withStrings = <T>(load: Promise<T>, namespaces: readonly string[]): Promise<T> =>
  strings.withStrings(load, namespaces);
