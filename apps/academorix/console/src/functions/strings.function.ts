/*
 * The console's strings, one namespace at a time (27 Nov 2026; 2 Dec 2026, ACA-3042).
 *
 * The store, the Suspense gate and the build's cut are shared with Oversight and live in
 * `@academorix/i18n/strings` (runtime) and `@academorix/i18n/strings/split` (build). This file binds the
 * store to the console's build: `virtual:console-ns/loaders` (src/build/catalog-namespaces.plugin.ts),
 * and the Noto Sans SC faces that come with Chinese's shell.
 */
import {
  createStringsStore,
  SHELL_NAMESPACE,
  SOURCE_CATALOG,
  type StringsManifest,
} from "@academorix/i18n/strings";

export { SHELL_NAMESPACE, SOURCE_CATALOG };
export type { Strings, StringsStore } from "@academorix/i18n/strings";

/** The console's store: the build's loaders, and the Noto Sans SC faces with Chinese. */
export const strings = createStringsStore(
  () => import("virtual:console-ns/loaders") as Promise<StringsManifest>,
  {
    // The Noto Sans SC faces (101 unicode-range rules, ~31 KiB gzip of the first-load stylesheet) come
    // with Chinese's shell: only `:root:lang(zh)` names them (styles.css), and the console paints
    // nothing in Chinese before they resolve. A failed stylesheet leaves the system's own face.
    "zh-Hans": () => import("@fontsource-variable/noto-sans-sc/wght.css"),
  },
);

/** `import()` of a lazy module, resolved once its namespaces are in (the build writes the calls). */
export const withStrings = <T>(load: Promise<T>, namespaces: readonly string[]): Promise<T> =>
  strings.withStrings(load, namespaces);
