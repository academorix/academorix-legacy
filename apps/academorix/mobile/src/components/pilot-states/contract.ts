/*
 * Source-level contracts for the display states of the phone's pilot flows. The app's unit tests run
 * in node with no React Native renderer (vitest.config.ts), so a screen cannot be rendered here; like
 * calm-screens.test.ts and dark-mode.test.ts these helpers read the screen source and assert the
 * rules of apps/academorix/docs/src/internal/standards/ui.md (loading, empty, error with a title, offline, 44 pt targets, RTL,
 * light and dark). Test-only code: nothing imports it from the app.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..");

/** A source file with block and line comments removed (strings stay: class names live in them). */
export function readSource(rel: string): string {
  const raw = readFileSync(join(ROOT, rel), "utf8");
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/[^\n]*/g, (_m, p: string) => p);
}

/** The props text of every `<Name ...>` tag in `src`, balancing braces and quotes (`=>` and `>` in props). */
export function tagProps(src: string, name: string): { props: string; line: number }[] {
  const out: { props: string; line: number }[] = [];
  const open = new RegExp(`<${name}(?=[\\s/>])`, "g");
  for (const m of src.matchAll(open)) {
    let i = m.index + m[0].length;
    let depth = 0;
    let quote: string | null = null;
    let end = -1;
    for (; i < src.length; i++) {
      const c = src[i]!;
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) {
        end = i;
        break;
      }
    }
    if (end < 0) continue;
    out.push({
      props: src.slice(m.index + m[0].length, end),
      line: src.slice(0, m.index).split("\n").length,
    });
  }
  return out;
}

const hasSpread = (props: string) => /\{\.\.\./.test(props);

/** QueryState / QueryPending tags that pass no `title` (a failed load must name what did not load). */
export const untitledLoads = (src: string): number[] =>
  ["QueryState", "QueryPending"].flatMap((n) =>
    tagProps(src, n)
      .filter((t) => !hasSpread(t.props) && !/\btitle=/.test(t.props))
      .map((t) => t.line),
  );

/** Empty tags with no description (an empty state says what to do). */
export const emptiesWithoutDescription = (src: string): number[] =>
  tagProps(src, "Empty")
    .filter((t) => !hasSpread(t.props) && !/\bdescription=/.test(t.props))
    .map((t) => t.line);

/** HeroUI Buttons at `size="sm"` (40 pt) without a `min-h-11` / `size-11` class: under the 44 pt target. */
export const smallButtonsUnder44 = (src: string): number[] =>
  tagProps(src, "Button")
    .filter(
      (t) => /\bsize="sm"/.test(t.props) && !/\bmin-h-11\b|\bsize-11\b|\bmin-h-12\b/.test(t.props),
    )
    .map((t) => t.line);

/** Physical (left/right) layout classes: RTL needs the logical ones (ms-, me-, ps-, pe-, start-, end-, text-start). */
export const physicalClasses = (src: string): string[] => {
  const re =
    /(?<![\w-])(?:-?(?:ml|mr|pl|pr)-(?:\d|\[|px|auto)|-?(?:left|right)-(?:\d|\[|px|full)|text-(?:left|right)\b|rounded-(?:l|r|tl|tr|bl|br)(?:-|\b)|border-(?:l|r)(?:-|\b))/g;
  return [...src.matchAll(re)].map((m) => m[0]);
};

/** Raw colours: hex literals and white/black utility classes (tokens only, so light and dark both work). */
export const rawColours = (src: string): string[] => {
  const hex = [...src.matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g)].map((m) => m[0]);
  const cls = [...src.matchAll(/(?<![\w-])(?:bg|text|border)-(?:white|black)(?:\/\d+)?\b/g)].map(
    (m) => m[0],
  );
  return [...hex, ...cls];
};

/**
 * A write guarded for a missing connection: the hook and the shared line are both used. `protectiveTry` is the
 * hint line of a child-protecting action, which is never disabled by it (safeguarding-offline.test.ts).
 */
export const hasOfflineGuard = (src: string): boolean =>
  /\buseIsOnline\b/.test(src) &&
  /mobile\.offline\.(needsConnection|payNeedsConnection|protectiveTry)/.test(src);

/** The page loads through the shared states (skeleton while loading, error and offline with a title). */
export const usesSharedLoadStates = (src: string): boolean =>
  /\b(QueryState|QueryPending)\b/.test(src);

/** Test ids of pressables and Buttons: those with none (a Maestro journey cannot address them). */
export const controlsWithoutTestId = (src: string): { tag: string; line: number }[] =>
  ["Button", "PressableScale", "Pressable"].flatMap((n) =>
    tagProps(src, n)
      .filter((t) => !hasSpread(t.props) && !/\btestID=/.test(t.props))
      .map((t) => ({ tag: n, line: t.line })),
  );
