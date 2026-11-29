// PostHog in the console build (console bundle diet cut 5, ACA-2643; CTO approval 28 Nov).
//
// The console bundles no PostHog code, web or desktop: after a member allows analytics, the
// adapter loads PostHog's pinned build from PostHog's asset host (`src/lib/posthog-sdk.ts`).
// `scripts/no-posthog-in-bundle.mjs` scans every built `dist` for the markers below and fails
// when a source map lists a PostHog package, so a stray `import("posthog-js")` (or a package
// that pulls it in) is caught by the build, not by a budget surprise.

/** Text only the PostHog SDK holds: its opt-out storage key and its missing-token warning. */
export const POSTHOG_MARKERS: readonly string[] = [
  "__ph_opt_in_out_",
  "PostHog was initialized without a token",
];

/** A source map entry from a PostHog package (posthog-js, @posthog/*), pnpm layout included. */
export const POSTHOG_SOURCE = /(^|\/)node_modules\/(posthog-js|@posthog\/[^/]+)\//;

export interface BuiltFile {
  path: string;
  text: string;
}

export interface PostHogLeak {
  path: string;
  marker: string;
}

/** The sources a source map lists, or none when the text is not a map. */
function mapSources(text: string): string[] {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) return [];
    const sources: unknown = Reflect.get(parsed, "sources");
    return Array.isArray(sources) ? sources.filter((s) => typeof s === "string") : [];
  } catch {
    return [];
  }
}

/** Every PostHog marker in `files`, and every source map entry from a PostHog package. */
export function posthogLeaks(files: readonly BuiltFile[]): PostHogLeak[] {
  const leaks: PostHogLeak[] = [];
  for (const f of files) {
    for (const marker of POSTHOG_MARKERS)
      if (f.text.includes(marker)) leaks.push({ path: f.path, marker });
    if (f.path.endsWith(".map"))
      for (const source of mapSources(f.text))
        if (POSTHOG_SOURCE.test(source)) leaks.push({ path: f.path, marker: source });
  }
  return leaks;
}
