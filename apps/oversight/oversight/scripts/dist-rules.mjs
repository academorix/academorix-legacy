/*
 * What a build of each mode may and may not hold (README "Production mode"). Pure, so `check-no-fixtures.mjs
 * --dist`, `vite.config.ts` (which prunes the demo's public files) and `src/functions/__tests__/dist-rules.test.ts` read one
 * list. A string here is one that only the demo has: if a production build holds it, the flag did not prove the
 * demo unreachable and the build fails.
 */

/** Strings that only the fixture adapter holds (ids, sample names, storage key, the fake store). */
export const FIXTURE_ONLY = [
  "auth_nysa",
  "auth_cryso",
  "NYSA-DEMO",
  "National Youth Sport Authority",
  "Khalid Al Mansoori",
  "Elite Sports Academy",
  "Marina Gymnastics Club",
  "academorix.oversight.demo.v1",
  "fixture-object:",
  // The demo-grade device proofs (`@academorix/oversight-api/demo-proofs`): the simulated passkey's signature
  // and the keyless handshake code. A production build holds neither.
  "demo-assertion:",
  "demo-proof:",
];

/**
 * Strings that only the demo's own screens and words hold: the catalogue keys of the demo menu, the
 * invitation-code page, the sample sign-in and the academy's side (`oversight.demo.*`, `oversight.academySide.*`,
 * and the beta's old names), their English words, and the handle of the mock server.
 */
export const DEMO_ONLY = [
  "oversight.demo.",
  "oversight.academySide.",
  "oversight.beta.",
  "Reset demo data",
  "Beta preview · sample data",
  "Open the demo",
  "Demo code from your invitation",
  "The academy's side · sample",
  "__oversightMock",
];

/** Files of `public/` that are sample content: sample authorities' crests and the sample portraits. */
export const DEMO_PUBLIC_FILES = [/^crests\//, /^people\/img-[^/]+\.webp$/];

export const isDemoPublicFile = (relative) => DEMO_PUBLIC_FILES.some((re) => re.test(relative));

/** The mock flags of a build (development and the journeys only): none may be set on a production build. */
export function mockFlags(env, argv = []) {
  const flags = [];
  if (argv.includes("--mock")) flags.push("--mock");
  if (env.VITE_OVERSIGHT_MOCK === "1") flags.push("VITE_OVERSIGHT_MOCK");
  if (env.VITE_OVERSIGHT_MOCK_SERVICES) flags.push("VITE_OVERSIGHT_MOCK_SERVICES");
  return flags;
}

/**
 * Whether `text` holds `needle`. A catalogue-key prefix (`oversight.demo.`) counts only as a key of its own,
 * not inside another dotted name: the fixture's storage key `academorix.oversight.demo.v1` is the finding of
 * that handle, not a second one for the key prefix.
 */
function holds(text, needle) {
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1))
    if (!needle.startsWith("oversight.") || at === 0 || !/[\w.]/.test(text[at - 1])) return true;
  return false;
}

/**
 * What is wrong with a built production app. `files` is `[{ name, text }]` of every script, `public` the relative
 * paths of the files copied from `public/`, `html` the text of `index.html`, `build` the parsed `build.json` (or null),
 * `demoPhrases` the sentences only the demo says (optional).
 */
export function productionFindings({ scripts, publicFiles, html, build, flags, demoPhrases = [] }) {
  const findings = [];
  for (const flag of flags) findings.push(`a production build was made with ${flag}`);
  for (const needle of [...FIXTURE_ONLY, ...DEMO_ONLY])
    for (const s of scripts)
      if (holds(s.text, needle)) findings.push(`${s.name} holds "${needle}"`);
  // The demo's own sentences (`mode-catalogue.mjs` `demoOnlyPhrases`): one finding per sentence, naming the first file.
  for (const phrase of demoPhrases) {
    const at = scripts.find((s) => s.text.includes(phrase));
    if (at) findings.push(`${at.name} holds the demo's sentence "${phrase.slice(0, 60)}"`);
  }
  for (const f of publicFiles)
    if (isDemoPublicFile(f))
      findings.push(`dist/${f} is sample content (a production build ships none)`);
  if (/<meta[^>]+name=["']robots["']/i.test(html))
    findings.push(
      "dist/index.html has a robots meta tag: indexing is decided by the Worker's X-Robots-Tag, and a tag in the page overrides it",
    );
  if (!build) findings.push("dist/build.json is missing (the build id for support)");
  else if (build.mode !== "production")
    findings.push(`dist/build.json says mode "${build.mode}", not production`);
  return findings;
}
