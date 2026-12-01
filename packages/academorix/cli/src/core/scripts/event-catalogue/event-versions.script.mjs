// Event versioning check (apps/academorix/docs/src/internal/standards/event-versioning.md, row 14.20).
// node packages/academorix/cli/bin/academorix.mjs events versions   (pnpm academorix events versions; pnpm academorix test events runs the self-test)
//
// Every Topic in services/**/*.ts is checked:
//  - its payload interface (declared in the same file) carries `version: <N>`;
//  - a topic named `<base>-vN` carries `version: N`, and a payload with version N ≥ 2 lives on `<base>-vN`;
//  - a vN topic (N ≥ 2) names its predecessor with `@supersedes <topic>` in its JSDoc; the predecessor
//    is declared in the same file with version N-1, or the tag says `removed` once it is gone.
// Internal job topics (only the owning service subscribes) are exempt with `@internal-job` in the JSDoc.
// A payload imported from a sibling file (`import type { X } from "./events"`, as a topics file written by
// packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs imports it) is read in that file.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const TOPIC_RE =
  /((?:\/\*\*(?:(?!\*\/)[\s\S])*\*\/\s*)?)export const \w+\s*=\s*new Topic<(\w+)>\(\s*"([^"]+)"/g;

const interfaceBody = (source, type) =>
  new RegExp(`interface ${type}\\b[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(source)?.[1];

/**
 * The relative module a type is imported from in `source` (`import type { X } from "./events"`), or null.
 * Only a relative module: a payload is declared inside the service.
 */
export function typeImportFrom(source, type) {
  for (const m of source.matchAll(
    /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["'](\.{1,2}\/[^"']+)["']/g,
  )) {
    const names = m[1].split(",").map(
      (n) =>
        n
          .trim()
          .replace(/^type\s+/, "")
          .split(/\s+as\s+/)[0],
    );
    if (names.includes(type)) return m[2];
  }
  return null;
}

/**
 * The topics declared in one source file, with what the check needs to know about each. `lookup(type)`
 * returns the text of the file a payload declared elsewhere is imported from (or undefined).
 */
export function parseTopics(source, lookup = () => undefined) {
  const topics = [];
  for (const m of source.matchAll(TOPIC_RE)) {
    const [, doc, type, name] = m;
    let body = interfaceBody(source, type);
    if (body === undefined) {
      const other = lookup(type);
      if (other !== undefined) body = interfaceBody(other, type);
    }
    const version = body ? /^\s*version:\s*(\d+);/m.exec(body)?.[1] : undefined;
    const supersedes = /@supersedes\s+([\w-]+)(\s+removed\b)?/.exec(doc);
    topics.push({
      name,
      type,
      version: version === undefined ? null : Number(version),
      internalJob: doc.includes("@internal-job"),
      supersedes: supersedes ? { name: supersedes[1], removed: Boolean(supersedes[2]) } : null,
    });
  }
  return topics;
}

/** Problems with the topics of one file, as human-readable lines (empty when the file is clean). */
export function checkTopics(topics) {
  const problems = [];
  const byName = new Map(topics.map((t) => [t.name, t]));
  for (const t of topics) {
    if (t.internalJob) continue;
    if (t.version === null) {
      problems.push(
        `${t.name}: payload ${t.type} must be declared here with a literal \`version: N\``,
      );
      continue;
    }
    const suffix = /-v(\d+)$/.exec(t.name)?.[1];
    if (suffix !== undefined && Number(suffix) !== t.version)
      problems.push(`${t.name}: topic suffix -v${suffix} but payload version ${t.version}`);
    if (t.version >= 2 && suffix === undefined)
      problems.push(
        `${t.name}: version ${t.version} must be a new topic named \`…-v${t.version}\``,
      );
    if (t.version < 2) {
      if (t.supersedes) problems.push(`${t.name}: a v1 topic has no predecessor (@supersedes)`);
      continue;
    }
    if (!t.supersedes) {
      problems.push(`${t.name}: v${t.version} must name its predecessor with @supersedes <topic>`);
      continue;
    }
    const prev = byName.get(t.supersedes.name);
    if (!prev && !t.supersedes.removed)
      problems.push(
        `${t.name}: predecessor ${t.supersedes.name} is not declared here (mark it \`@supersedes ${t.supersedes.name} removed\` once removed)`,
      );
    if (prev && t.supersedes.removed)
      problems.push(`${t.name}: predecessor ${prev.name} is still declared but marked removed`);
    if (prev && prev.version !== t.version - 1)
      problems.push(
        `${t.name}: predecessor ${prev.name} has version ${prev.version}, expected ${t.version - 1}`,
      );
  }
  return problems;
}

function* tsFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* tsFiles(path);
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) yield path;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../../../../../../..", import.meta.url));
  let failures = 0;
  let count = 0;
  for (const file of tsFiles(join(root, "services"))) {
    const source = readFileSync(file, "utf8");
    if (!source.includes("new Topic<")) continue;
    const lookup = (type) => {
      const from = typeImportFrom(source, type);
      if (from === null) return undefined;
      for (const candidate of [`${from}.ts`, join(from, "index.ts")])
        try {
          return readFileSync(join(dirname(file), candidate), "utf8");
        } catch {
          // try the next form
        }
      return undefined;
    };
    const topics = parseTopics(source, lookup);
    count += topics.length;
    for (const p of checkTopics(topics)) {
      failures++;
      console.error(`${relative(root, file)}: ${p}`);
    }
  }
  if (failures) {
    console.error(
      `event-versions: ${failures} problem(s) — see apps/academorix/docs/src/internal/standards/event-versioning.md`,
    );
    process.exit(1);
  }
  console.log(`event-versions: ${count} topics ok`);
}
