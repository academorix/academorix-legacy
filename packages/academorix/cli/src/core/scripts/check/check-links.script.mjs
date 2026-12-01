#!/usr/bin/env node
// One link rule (ACA-2146, apps/academorix/help/src/internal/standards/ui.md 5g.16).
//
//   node packages/academorix/cli/bin/academorix.mjs check links [--root <dir>]
//
// Fails when:
//   1. Any code or template under apps/, packages/, services/ or workers/ names an outside URL
//      shortener (bit.ly, tinyurl.com, ...). Public links go through our own short-link engine
//      (Marketing → Short links); an outside shortener is a sub-processor and looks like phishing.
//   2. A transactional or auth surface (services/ outside marketing, the emails package, the
//      identity package) puts a tracking parameter on a link (utm_*, fbclid, gclid, ...) or turns
//      on click or open tracking. Invites, sign-in, recovery, pay links and messages about a child
//      are never tracked.
//
// Tests (*.test.*, *.spec.*) and this script are skipped. A real exception goes in ALLOW below
// with its reason. Exit 0 when clean, 1 otherwise.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** Outside URL shorteners (link-in-bio and social shorteners included). */
export const SHORTENERS = [
  "bit.ly",
  "bitly.com",
  "tinyurl.com",
  "goo.gl",
  "ow.ly",
  "is.gd",
  "v.gd",
  "buff.ly",
  "rebrand.ly",
  "cutt.ly",
  "shorturl.at",
  "rb.gy",
  "tiny.cc",
  "lnkd.in",
  "t.ly",
  "t.co",
  "dub.sh",
  "bl.ink",
  "short.io",
  "shorte.st",
  "adf.ly",
  "tr.im",
  "qrco.de",
  "linktr.ee",
];

/** Too short to match without a scheme (`t.co/` would hit `(t.co/…` in code). */
const SCHEME_ONLY = new Set(["t.co"]);

const esc = (d) => d.replace(/\./g, "\\.");
const SHORTENER_HOSTS = SHORTENERS.map(esc).join("|");
const BARE_HOSTS = SHORTENERS.filter((d) => !SCHEME_ONLY.has(d))
  .map(esc)
  .join("|");
/** `https://bit.ly/x`, `//bit.ly/x`, or a bare `bit.ly/x` after a quote, space or bracket. */
const SHORTENER_RE = new RegExp(
  `(?:https?:)?//(?:www\\.)?(?:${SHORTENER_HOSTS})(?![\\w.-])|(?:^|[\\s"'\`(<>=])(?:www\\.)?(?:${BARE_HOSTS})/`,
  "i",
);

/** [pattern, why] for transactional and auth surfaces. */
export const TRACKING = [
  [/\butm_(?:source|medium|campaign|term|content|id)\b/, "a UTM parameter"],
  [/\bwithUtm\(/, "a UTM parameter (withUtm)"],
  [
    /[?&](?:fbclid|gclid|dclid|gbraid|wbraid|msclkid|yclid|igshid|twclid|ttclid|li_fat_id|mc_cid|mc_eid|_hsenc|_hsmi|mkt_tok|_ga|_gl)=/,
    "a click-tracking parameter",
  ],
  [/\b(?:open|click)_?tracking\b["']?\s*[:=]\s*(?:true|["']on["'])/i, "open or click tracking"],
  [/\btrack_?(?:opens|clicks)\b["']?\s*[:=]\s*true/i, "open or click tracking"],
];

/** Where rule 1 looks. */
const SHORTENER_DIRS = ["apps", "packages", "services", "workers"];
/** Where rule 2 looks: transactional and auth surfaces. */
const TRANSACTIONAL_DIRS = ["services", "packages/academorix/emails", "packages/figentra/identity"];
/** Public, tracked links live here (campaigns, short links with UTM): rule 2 does not apply. */
const PUBLIC_LINK_DIRS = ["services/academorix/comms/marketing"];

/** Real exceptions, repo-relative path → reason. */
export const ALLOW = {
  "services/platform/identity/tenancy/src/database/seeders/demo-world-platform.seeder.ts":
    "demo data: a public QR short link for a trial campaign (Marketing → Short links), not a transactional link",
};

const EXT = /\.(?:[cm]?[jt]sx?|json|html?|mdx|hbs|njk|liquid|txt|ya?ml)$/i;
const TEST = /\.(?:test|spec)\.[^.]+$/i;
const SELF =
  /(?:^|\/)packages\/academorix\/cli\/(?:src\/core\/scripts\/check\/check-links\.script|__tests__\/check\/check-links\.test)\.mjs$/;

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".venv",
  "venv",
  "dist",
  "build",
  "out",
  ".turbo",
  ".expo",
  ".next",
  ".open-next",
  ".wrangler",
  "encore.gen",
  ".claude",
  "__pycache__",
  "target",
  "coverage",
  "playwright-report",
  "test-results",
  "__tests__",
  "__fixtures__",
]);

/** Findings in one file's text: [{ line, rule, why }]. `rel` uses forward slashes. */
export function scanText(rel, text) {
  if (SELF.test(rel) || TEST.test(rel) || !EXT.test(rel)) return [];
  const under = (dirs) => dirs.some((d) => rel === d || rel.startsWith(`${d}/`));
  const shortener = under(SHORTENER_DIRS);
  const transactional = under(TRANSACTIONAL_DIRS) && !under(PUBLIC_LINK_DIRS) && !(rel in ALLOW);
  if (!shortener && !transactional) return [];
  const out = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (shortener) {
      const m = SHORTENER_RE.exec(l);
      if (m)
        out.push({
          line: i + 1,
          rule: "outside-shortener",
          why: `outside URL shortener (${m[0].trim()}): use Marketing → Short links`,
        });
    }
    if (transactional)
      for (const [re, why] of TRACKING)
        if (re.test(l)) {
          out.push({
            line: i + 1,
            rule: "tracked-transactional-link",
            why: `${why} on a transactional or auth surface: these links are never tracked`,
          });
          break;
        }
  }
  return out;
}

function* walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) yield* walk(join(dir, e.name));
    } else if (e.isFile()) yield join(dir, e.name);
  }
}

/** Scan a tree; returns { files, findings: [{ file, line, rule, why }] }. */
export function scanTree(root) {
  let files = 0;
  const findings = [];
  for (const top of SHORTENER_DIRS) {
    const base = join(root, top);
    if (!existsSync(base)) continue;
    for (const abs of walk(base)) {
      const rel = relative(root, abs).split(sep).join("/");
      if (!EXT.test(rel) || TEST.test(rel)) continue;
      // Big generated or vendored files carry no templates of ours.
      if (statSync(abs).size > 4_000_000) continue;
      files++;
      for (const f of scanText(rel, readFileSync(abs, "utf8"))) findings.push({ file: rel, ...f });
    }
  }
  return { files, findings };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { values } = parseArgs({ options: { root: { type: "string" } } });
  const root = resolve(
    values.root ??
      join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..", "..", ".."),
  );
  if (!existsSync(root)) {
    console.error(`check-links: no such directory ${root}`);
    process.exit(1);
  }
  const { files, findings } = scanTree(root);
  if (findings.length) {
    for (const f of findings) console.error(`check-links: ${f.file}:${f.line}: ${f.why}`);
    console.error(
      `check-links: ${findings.length} finding${findings.length === 1 ? "" : "s"} (apps/academorix/help/src/internal/standards/ui.md 5g.16)`,
    );
    process.exit(1);
  }
  console.log(`check-links: ok (${files} files scanned)`);
}
