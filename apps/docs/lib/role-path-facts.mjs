// The role paths the home's role tiles count ("6 pages · about 26 min"; HelpV2Home), read from each
// role page's own `<RolePath steps={[{ href: "…", minutes: n }, …]} />` at build time by
// next.config.mjs (Node only: the Worker has no content files to read), so a number is never typed
// twice. A role page without a path has no steps, and its tile has no foot.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The steps one page's `<RolePath>` lists: each `{ href, minutes }`, in order. */
export function rolePathSteps(raw) {
  const block = /<RolePath\b[\s\S]*?\/>/.exec(raw)?.[0];
  if (!block) return [];
  return [...block.matchAll(/\{\s*href:\s*"([^"]+)",\s*minutes:\s*(\d{1,3})\s*,?\s*\}/g)].map(
    ([, href, minutes]) => ({ href, minutes: Number(minutes) }),
  );
}

/**
 * Every role page's path in `dir` (content/docs/start/choose-your-role), keyed by the page's slug,
 * with `.ar` / `.ru` for a translation's own file: `{ coach: […], "coach.ar": […] }`. Pages without
 * a path are left out.
 */
export function rolePaths(dir) {
  return Object.fromEntries(
    readdirSync(dir)
      .filter((name) => name.endsWith(".mdx"))
      .sort()
      .flatMap((name) => {
        const steps = rolePathSteps(readFileSync(join(dir, name), "utf8"));
        return steps.length > 0 ? [[name.replace(/\.mdx$/, ""), steps]] : [];
      }),
  );
}
