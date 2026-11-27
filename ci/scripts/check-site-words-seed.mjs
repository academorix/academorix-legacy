#!/usr/bin/env node
// The site words seed reaches the image (ACA-1119, SITE-T47). The academy sites read every visitor word from the
// marketing word catalogue, and the catalogue starts from `services/comms/marketing/seed/site-words.json`. Encore
// Cloud builds the backend image from the commit and bundles each service: a file the code imports statically is
// inside the bundle, a file the code would open by path at run time is not guaranteed to be there. A deploy whose
// commit lacks the seed, carries a broken one, or reads it by path ships a catalogue that cannot fill itself.
//
// This check, run by backend.yml's deploy job on the exact commit it rolls out, fails when:
//   - the seed file is not tracked at that commit (Encore Cloud builds from git, so an untracked file never ships);
//   - it is not JSON, holds no phrases, repeats a key, or a phrase with English text lacks Arabic or Russian;
//   - a service file names the seed other than through a static `import … from "…/site-words.json"` (the form the
//     bundler carries into the image), or a static import points at a path that is not the tracked seed.
// With --since <rev> it also says whether the seed changed since that commit: staging and production never move
// live words by themselves, so a changed seed needs the Ops "Reseed words" action after the rollout (the deploy
// job raises that reminder; it never reseeds by itself, the action needs an operator's second factor).
//
//   node ci/scripts/check-site-words-seed.mjs [--rev <commit>] [--since <commit>]
//   (no --rev: the working tree; prints `changed=true|false` to $GITHUB_OUTPUT when set)
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";

export const SEED_PATH = "services/comms/marketing/seed/site-words.json";
/** The languages every phrase of the seed carries (the catalogue's first three; later languages join per key). */
export const SEED_LANGUAGES = ["en", "ar", "ru"];

const isText = (v) => typeof v === "string" && v.trim() !== "";
/** A phrase's text: one string, or a group of plural forms (an object of strings). */
const isPhraseText = (v) =>
  isText(v) ||
  (v !== null &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    Object.keys(v).length > 0 &&
    Object.values(v).every(isText));

/**
 * Read the seed's text: its phrases and what is wrong with it. The file is a list of phrases or `{ words: [...] }`
 * (the store reads both). A phrase without `en` is a later language joining an existing key and is not counted.
 */
export function checkSeedText(text) {
  const problems = [];
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return { phrases: 0, problems: [`${SEED_PATH} is not JSON: ${e.message}`] };
  }
  const list = Array.isArray(data) ? data : data && Array.isArray(data.words) ? data.words : null;
  if (!list)
    return {
      phrases: 0,
      problems: [`${SEED_PATH} is neither a list of phrases nor { words: [...] }`],
    };
  const seen = new Set();
  let phrases = 0;
  list.forEach((p, i) => {
    if (!p || typeof p !== "object" || !isText(p.key)) {
      problems.push(`entry ${i} has no key`);
      return;
    }
    if (seen.has(p.key)) problems.push(`"${p.key}" appears twice`);
    seen.add(p.key);
    if (!("en" in p)) return;
    phrases += 1;
    const missing = SEED_LANGUAGES.filter((l) => !isPhraseText(p[l]));
    if (missing.length) problems.push(`"${p.key}" has no ${missing.join(", ")} text`);
  });
  if (phrases === 0) problems.push(`${SEED_PATH} holds no phrase with English text`);
  return { phrases, problems };
}

const STATIC_IMPORT =
  /^\s*(?:(?:import|export)\s+(?:type\s+)?[\w*{}\s,]*?|\})\s*from\s*["']([^"']*site-words\.json)["']/;
const COMMENT = /^\s*(?:\/\/|\/?\*)/;

/**
 * What is wrong with one service file that names the seed: every line naming `site-words.json` is a comment or a
 * static import that resolves to the tracked seed. `file` is repository-relative (posix separators).
 */
export function checkReader(file, text, seedPath = SEED_PATH) {
  const problems = [];
  let imports = 0;
  text.split("\n").forEach((line, i) => {
    if (!line.includes("site-words.json") || COMMENT.test(line)) return;
    const m = STATIC_IMPORT.exec(line);
    if (!m) {
      problems.push(
        `${file}:${i + 1} reads the seed at run time; import it statically so the bundle (and the image) carries it`,
      );
      return;
    }
    const target = m[1].startsWith(".")
      ? posix.normalize(posix.join(posix.dirname(file), m[1]))
      : m[1];
    if (target !== seedPath)
      problems.push(`${file}:${i + 1} imports ${m[1]}, which is not ${seedPath}`);
    else imports += 1;
  });
  return { imports, problems };
}

/** The whole check over a reader of repository files (a commit or the working tree). */
export function checkSeed({ seedText, readers }) {
  if (seedText === null)
    return { phrases: 0, imports: 0, readers: 0, problems: [`${SEED_PATH} is not tracked`] };
  const seed = checkSeedText(seedText);
  const problems = [...seed.problems];
  let imports = 0;
  for (const { file, text } of readers) {
    const r = checkReader(file, text);
    imports += r.imports;
    problems.push(...r.problems);
  }
  return { phrases: seed.phrases, imports, readers: readers.length, problems };
}

// --- git plumbing ----------------------------------------------------------------------------------------------------

const git = (args, cwd) =>
  execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const tryGit = (args, cwd) => {
  try {
    return git(args, cwd);
  } catch {
    return null;
  }
};

/** The seed's text at `rev` (null when it is not tracked there); without `rev`, the tracked working-tree file. */
export function seedAt(root, rev) {
  if (rev) return tryGit(["show", `${rev}:${SEED_PATH}`], root);
  if (tryGit(["ls-files", "--error-unmatch", SEED_PATH], root) === null) return null;
  const p = `${root}/${SEED_PATH}`;
  return existsSync(p) ? readFileSync(p, "utf8") : null;
}

/** Service source files (not tests) that name the seed, with their text, at `rev` or in the working tree. */
export function readersAt(root, rev) {
  const args = ["grep", "-l", "-F", "site-words.json"];
  if (rev) args.push(rev);
  args.push(
    "--",
    "services/*.ts",
    "services/*.mts",
    "services/*.js",
    "services/*.mjs",
    ":!*.test.*",
  );
  const out = tryGit(args, root) ?? "";
  return out
    .split("\n")
    .filter(Boolean)
    .map((line) => (rev ? line.slice(rev.length + 1) : line))
    .map((file) => ({
      file,
      text: rev ? git(["show", `${rev}:${file}`], root) : readFileSync(`${root}/${file}`, "utf8"),
    }));
}

/** Whether the seed differs between two commits (null when `since` is unknown here, e.g. the zero sha of a new ref). */
export function seedChanged(root, since, rev = "HEAD") {
  if (
    !since ||
    /^0+$/.test(since) ||
    tryGit(["cat-file", "-e", `${since}^{commit}`], root) === null
  )
    return null;
  const a = tryGit(["rev-parse", `${since}:${SEED_PATH}`], root);
  const b = tryGit(["rev-parse", `${rev}:${SEED_PATH}`], root);
  return (a ?? "").trim() !== (b ?? "").trim();
}

function main(argv) {
  const opt = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const rev = opt("--rev");
  const since = opt("--since");
  const root = git(["rev-parse", "--show-toplevel"], process.cwd()).trim();
  const out = checkSeed({ seedText: seedAt(root, rev), readers: readersAt(root, rev) });
  const where = rev ? `at ${rev.slice(0, 12)}` : "in the working tree";
  if (out.problems.length) {
    for (const p of out.problems) console.log(`::error::site words seed ${where}: ${p}`);
    console.log(
      `The image would ship without a usable word catalogue seed (${out.problems.length} problem(s)).`,
    );
    return 1;
  }
  console.log(
    `site words seed ${where}: ${out.phrases} phrases in ${SEED_LANGUAGES.join(", ")}; ` +
      (out.readers === 0
        ? "no service reads it yet"
        : `${out.imports} static import(s) in ${out.readers} service file(s), carried in the bundle`),
  );
  const changed = since ? seedChanged(root, since, rev ?? "HEAD") : null;
  if (changed !== null)
    console.log(`seed ${changed ? "changed" : "unchanged"} since ${since.slice(0, 12)}`);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed === true}\n`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exit(main(process.argv.slice(2)));
