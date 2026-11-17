import { parseConfig } from "./config";

/*
 * The one build flag: `VITE_OVERSIGHT_MODE=demo|production` (default `demo` for now, README "Production mode").
 *
 *   demo         the beta on sample data: the fixture adapter, the Demo menu and its reset, the invitation-code
 *                gate, the sample sign-in, the academy's side as a sample owner, the "Beta preview" strip.
 *   production   a real server only. None of the above is reachable, and where the bundler can prove it, none of
 *                it is in the build: every demo-only screen and component is behind a dynamic import whose
 *                condition is `isDemo`, and `scripts/check-no-fixtures.mjs --dist` fails a production build
 *                that still holds the fixture or a demo string.
 *
 * `isDemo` is written against `import.meta.env` directly (not through `config`) so Vite replaces it with a
 * literal and the other mode's branch is dead code: Rollup removes the dynamic imports inside it, and their
 * chunks are never emitted. Test for it with `isDemo ? <Demo /> : null`, never with a stored copy of it.
 */
export const isDemo: boolean = import.meta.env.VITE_OVERSIGHT_MODE !== "production";
export const isProduction: boolean = !isDemo;

/** The checked configuration of this build (`lib/config.ts`). */
const parsed = parseConfig(import.meta.env);
export const config = parsed.config;
/** What is wrong with it; in production `main.tsx` stops and says which variable. */
export const configProblems = parsed.problems;

/** The build's id for support, printed on error pages and sent by the Worker as `X-Oversight-Build`. */
export const buildId: string = config.buildId;
