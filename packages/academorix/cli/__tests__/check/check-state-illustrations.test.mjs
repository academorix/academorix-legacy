import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import {
  APPS,
  stateProblems,
} from "../../src/core/scripts/check/check-state-illustrations.script.mjs";

/** A throwaway app: `files` is path → source; returns the problems' messages with their files. */
function run(files, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "state-illustrations-"));
  try {
    const base = {
      "src/state-page.tsx":
        "export function StatePage({ illustration }: { illustration: string }) {\n  return <SpotIllustration name={illustration} />;\n}\n",
      "src/page.ts":
        'import art from "./art.json";\nexport function statePageHtml(p: { art: string }) {\n  return art.art[p.art];\n}\n',
    };
    for (const [p, src] of Object.entries({ ...base, ...files })) {
      if (src === null) continue;
      mkdirSync(dirname(join(dir, p)), { recursive: true });
      writeFileSync(join(dir, p), src);
    }
    return stateProblems({
      root: "",
      abs: dir,
      repoRoot: dir,
      alias: "src",
      dirs: ["src"],
      renderers: ["SpotIllustration"],
      states: [{ name: "StatePage", prop: "illustration", def: "src/state-page.tsx" }],
      calls: [{ name: "statePageHtml", key: "art", def: "src/page.ts" }],
      ...extra,
    }).map((p) => `${p.file}: ${p.message}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a state page with its drawing, and route states that draw, pass", () => {
  assert.deepEqual(
    run({
      "src/a.tsx":
        'import { StatePage } from "@/state-page";\nexport const A = () => (\n  <StatePage\n    illustration="error"\n    actions={<button onClick={() => go(1 > 0)}>x</button>}\n    title="t"\n  />\n);\n',
      "src/app/not-found.tsx":
        'import { Gone } from "../gone";\nexport default function NotFound() {\n  return <Gone />;\n}\n',
      "src/gone.tsx":
        'import { StatePage } from "./state-page";\nexport const Gone = () => <StatePage illustration="error" title="t" />;\n',
      "src/app/+not-found.tsx": 'export default () => <SpotIllustration name="error" />;\n',
      "src/router.tsx":
        'import { Gone } from "./gone";\nexport const routes = [{ path: "/", errorElement: <Gone /> }];\n',
      "src/live.tsx":
        'export default function Live() { return <p>x</p>; }\nexport function ErrorBoundary() {\n  return <StatePage illustration="error" title="t" />;\n}\n',
      "src/outage.ts": 'statePageHtml({ lang: "en", art: "error", title: "t" });\n',
    }),
    [],
  );
});

test("must fail: a state page used without its illustration, or with a spread only", () => {
  const out = run({
    "src/a.tsx": 'export const A = () => <StatePage title="t" body="b" />;\n',
    "src/b.tsx": 'export const B = (p) => <StatePage {...p} title="t" />;\n',
  });
  assert.equal(out.length, 2, out.join("\n"));
  assert.match(out[0], /src\/a\.tsx: <StatePage> without `illustration`/);
  assert.match(out[1], /src\/b\.tsx: <StatePage> without `illustration`/);
});

test("must fail: a state page component whose drawing is optional or not drawn", () => {
  const optional = run({
    "src/state-page.tsx":
      "export function StatePage({ illustration }: { illustration?: string }) {\n  return illustration ? <SpotIllustration name={illustration} /> : null;\n}\n",
  });
  assert.match(optional.join("\n"), /StatePage must take `illustration` as a required prop/);
  const undrawn = run({
    "src/state-page.tsx":
      "export function StatePage({ illustration }: { illustration: string }) {\n  return <h1>{illustration}</h1>;\n}\n",
  });
  assert.match(undrawn.join("\n"), /StatePage no longer draws its illustration/);
  const gone = run({ "src/state-page.tsx": null });
  assert.match(gone.join("\n"), /StatePage is not defined here any more/);
});

test("must fail: a Next not-found, error or global-error file that draws nothing", () => {
  for (const f of ["not-found.tsx", "error.tsx", "global-error.tsx", "global-not-found.tsx"]) {
    const out = run({
      [`src/app/${f}`]: "export default function S() { return <h1>Gone</h1>; }\n",
    });
    assert.deepEqual(out, [
      `src/app/${f}: this route-level state renders neither a state page nor a brand illustration`,
    ]);
  }
  // A component that draws nothing does not count, nor does a commented-out state page.
  const plain = run({
    "src/app/[locale]/not-found.tsx":
      'import { Plain } from "@/plain";\n// <StatePage illustration="error" />\nexport default () => <Plain />;\n',
    "src/plain.tsx": "export const Plain = () => <main><h1>Gone</h1></main>;\n",
  });
  assert.equal(plain.length, 1, plain.join("\n"));
  // A not-found component outside app/ is not a route.
  assert.deepEqual(
    run({ "src/components/not-found.tsx": "export const N = () => <p>x</p>;\n" }),
    [],
  );
});

test("must fail: an Expo +not-found route, an ErrorBoundary and an errorElement that draw nothing", () => {
  const out = run({
    "src/app/+not-found.tsx": "export default () => <Text>Not here</Text>;\n",
    "src/live.tsx":
      'export default () => <StatePage illustration="error" title="t" />;\nexport function ErrorBoundary() {\n  return <Text>Broke</Text>;\n}\n',
    "src/router.tsx":
      'import { Oops } from "./oops";\nexport const routes = [{ path: "/", errorElement: <Oops /> }];\n',
    "src/oops.tsx": "export const Oops = () => <pre>stack</pre>;\n",
  });
  assert.equal(out.length, 3, out.join("\n"));
  assert.match(out.join("\n"), /\+not-found\.tsx: this route-level state/);
  assert.match(out.join("\n"), /live\.tsx: ErrorBoundary renders neither/);
  assert.match(out.join("\n"), /router\.tsx: errorElement <Oops> renders neither/);
});

test("a root layout whose ErrorBoundary draws through its own screen passes", () => {
  assert.deepEqual(
    run(
      {
        "src/app/_layout.tsx":
          'import { Broke } from "@/broke";\nexport default function Root() { return <Stack />; }\nexport function ErrorBoundary({ error, retry }) {\n  return (\n    <Providers>\n      <Broke error={error} retry={retry} />\n    </Providers>\n  );\n}\nfunction Later() { return null; }\n',
        "src/broke.tsx":
          'import { StatePage } from "./state-page";\nexport const Broke = () => <StatePage illustration="error" title="t" />;\n',
      },
      { rootLayout: "src/app/_layout.tsx" },
    ),
    [],
  );
});

test("must fail: a root layout with no ErrorBoundary, one that draws nothing, or no layout", () => {
  const none = run(
    { "src/app/_layout.tsx": "export default function Root() { return <Stack />; }\n" },
    { rootLayout: "src/app/_layout.tsx" },
  );
  assert.deepEqual(none, [
    "src/app/_layout.tsx: the root layout exports no ErrorBoundary: a screen that throws must still show a state page with a brand illustration",
  ]);
  // A commented-out boundary is no boundary.
  const commented = run(
    {
      "src/app/_layout.tsx":
        'export default function Root() { return <Stack />; }\n// export function ErrorBoundary() { return <StatePage illustration="error" />; }\n',
    },
    { rootLayout: "src/app/_layout.tsx" },
  );
  assert.equal(commented.length, 1, commented.join("\n"));
  const blank = run(
    {
      "src/app/_layout.tsx":
        "export default function Root() { return <Stack />; }\nexport function ErrorBoundary() {\n  return <Text>Broke</Text>;\n}\n",
    },
    { rootLayout: "src/app/_layout.tsx" },
  );
  assert.deepEqual(blank, [
    "src/app/_layout.tsx: ErrorBoundary renders neither a state page nor a brand illustration",
  ]);
  const gone = run({}, { rootLayout: "src/app/_layout.tsx" });
  assert.deepEqual(gone, ["src/app/_layout.tsx: the root layout is not here any more"]);
});

test("must fail: a Worker state page with no drawing", () => {
  const out = run({ "src/outage.ts": 'statePageHtml({ lang: "en", title: "t", body: "b" });\n' });
  assert.deepEqual(out, [
    "src/outage.ts: statePageHtml() without `art`: a full-page state always carries a brand illustration",
  ]);
});

test("the five apps pass as they are", () => {
  for (const [name, config] of Object.entries(APPS))
    assert.deepEqual(stateProblems(config), [], name);
});
