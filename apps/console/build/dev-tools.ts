// Dev tools in the console build (R1-07; owner, 26 Nov: on dev, previews and staging too).
//
// A build whose app env (`VITE_APP_ENV`) is development, staging or preview carries the Dev tools
// drawer; a production build never does. vite.config.ts defines `__DEV_TOOLS__` from
// `devToolsBuild`, so the sign-in page's dynamic import of the drawer folds away in production, and
// drops the drawer's strings (`console.dev.*`) from that build's catalogues. After the build,
// `scripts/no-dev-tools-in-prod.mjs` scans a production `dist` for the markers below.

/** The drawer's catalogue keys. */
export const DEV_TOOLS_KEY_PREFIX = "console.dev.";

/** Whether a build with this `VITE_APP_ENV` carries Dev tools: every one but production. */
export function devToolsBuild(appEnv: string | undefined): boolean {
  const v = (appEnv ?? "").trim().toLowerCase();
  return v !== "production" && v !== "prod";
}

/** The catalogue without the drawer's strings, unless the build carries Dev tools. */
export function withoutDevTools(
  catalog: Record<string, string>,
  keep: boolean,
): Record<string, string> {
  if (keep) return catalog;
  return Object.fromEntries(
    Object.entries(catalog).filter(([k]) => !k.startsWith(DEV_TOOLS_KEY_PREFIX)),
  );
}

/**
 * Text a production bundle must not hold: the drawer's module and test ids, its catalogue keys,
 * and its subtitle in en / ar / ru (the ar / ru chunks carry values only, no keys).
 */
export const DEV_TOOLS_MARKERS: readonly string[] = [
  "dev-tools-drawer",
  "dev-tools-button",
  "dev-tools-sign-in",
  "dev-accounts",
  DEV_TOOLS_KEY_PREFIX,
  "Test environments only",
  "لبيئات الاختبار فقط",
  "Только для тестовых сред",
];

/** A marker as a minifier may write it: non-ASCII characters as `\uXXXX` escapes. */
const escaped = (marker: string, upper: boolean): string =>
  marker.replace(/[^\x20-\x7e]/g, (c) => {
    const hex = c.charCodeAt(0).toString(16).padStart(4, "0");
    return `\\u${upper ? hex.toUpperCase() : hex}`;
  });

export interface DevToolsLeak {
  path: string;
  marker: string;
}

/** The drawer's source directory, as a source map names it. */
const DRAWER_SOURCE = /(?:^|\/)components\/dev\//;

/**
 * Every marker found in the given files' text (as written or escaped) or in their path (a chunk
 * named after the drawer): [] for a clean bundle. A source map is held to what it maps: it must not
 * list the drawer's own source. Its `sourcesContent` is the original text of shipped modules, so
 * the sign-in page's folded-away door (and its comment) may appear there without shipping code.
 */
export function devToolsLeaks(
  files: readonly { path: string; text: string }[],
  markers: readonly string[] = DEV_TOOLS_MARKERS,
): DevToolsLeak[] {
  const out: DevToolsLeak[] = [];
  for (const f of files) {
    if (f.path.endsWith(".map")) {
      let sources: unknown = [];
      try {
        sources = (JSON.parse(f.text) as { sources?: unknown }).sources ?? [];
      } catch {
        out.push({ path: f.path, marker: "(unreadable source map)" });
        continue;
      }
      if (Array.isArray(sources) && sources.some((s) => DRAWER_SOURCE.test(String(s))))
        out.push({ path: f.path, marker: "components/dev/" });
      continue;
    }
    for (const marker of markers) {
      const forms = new Set([marker, escaped(marker, false), escaped(marker, true)]);
      if (f.path.includes(marker) || [...forms].some((form) => f.text.includes(form)))
        out.push({ path: f.path, marker });
    }
  }
  return out;
}
