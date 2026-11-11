import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/*
 * Guard (map 3.1 "No exits mid-way"): nothing inside a journey step navigates to a console route.
 * A component in `components/onboarding/` that calls `navigate(` / `useNavigate(`, renders a router
 * `<Link`, or sets an `href=` fails here unless it is on the list below by name, with the reason.
 * New exits belong on a finish page, in a sheet or drawer, or in a new tab, never in a step.
 */

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "components", "onboarding");

/** `file:Component` (a top-level function) or `file:*` (a whole file that is not a step). */
const ALLOWED = new Map([
  // "Finish later" is the person's own choice and is labelled as leaving.
  ["journey-runner.tsx:JourneyRunner", "Finish later"],
  // The finish pages: the journey is complete there.
  ["academy-journey.tsx:AcademyFinish", "finish page"],
  ["personal-journey.tsx:PersonalCelebration", "finish page"],
  ["finish-extras.tsx:NextStepCards", "finish page next steps"],
  ["finish-extras.tsx:AppQrCodes", "finish page store links, new tab"],
  // Part two (fees and Stripe) keeps its exits until it is rebuilt.
  ["academy-journey.tsx:FeesStep", "part two: Settings → Invoicing link, Stripe redirect"],
  // Not steps: the gate that opens a journey and the resume card on the dashboard.
  ["journey-gate.tsx:*", "opens a journey from console routes"],
  ["resume-card.tsx:*", "dashboard resume entry"],
]);

const EXIT = /\bnavigate\(|\buseNavigate\(|<Link\b|\bhref=/;

/** Split a source file into its top-level functions: `[name, body]`. Anything before the first is `*`. */
function chunks(src) {
  const lines = src.split("\n");
  const out = [];
  let name = "*";
  let buf = [];
  for (const line of lines) {
    const m = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)/.exec(line);
    if (m) {
      out.push([name, buf.join("\n")]);
      name = m[1];
      buf = [];
    }
    buf.push(line);
  }
  out.push([name, buf.join("\n")]);
  return out;
}

/** The code of a chunk without comments, so a sentence mentioning `navigate(` is not an exit. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

function exits() {
  const found = [];
  for (const file of readdirSync(DIR).filter((f) => f.endsWith(".tsx"))) {
    for (const [name, body] of chunks(readFileSync(join(DIR, file), "utf8")))
      if (EXIT.test(code(body))) found.push(`${file}:${name}`);
  }
  return found;
}

test("no step component navigates to a console route", () => {
  const bad = exits().filter((k) => {
    const [file] = k.split(":");
    return !ALLOWED.has(k) && !ALLOWED.has(`${file}:*`);
  });
  assert.deepEqual(
    bad,
    [],
    `New exit inside the journey: ${bad.join(", ")}. Move it to a finish page, a sheet or a new tab, or list it in ALLOWED with the reason.`,
  );
});

test("the allow-list holds no stale entries", () => {
  const seen = new Set(exits());
  const files = new Set([...seen].map((k) => k.split(":")[0]));
  const stale = [...ALLOWED.keys()].filter((k) => {
    const [file, name] = k.split(":");
    return name === "*" ? !files.has(file) : !seen.has(k);
  });
  assert.deepEqual(
    stale,
    [],
    `Allowed exits that no longer exist: ${stale.join(", ")}. Remove them.`,
  );
});

test("the guard sees an exit when one is added", () => {
  assert.ok(EXIT.test('const go = useNavigate(); go("/settings")'));
  assert.ok(EXIT.test('<Link to="/people">x</Link>'));
  assert.ok(!EXIT.test("a plain sentence about navigation"));
  assert.ok(!EXIT.test(code("/* navigate( ) */ const a = 1;")));
});
