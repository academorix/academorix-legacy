#!/usr/bin/env node
/*
 * Risk class of a change, by script, never by opinion (lead's proposal, 18 Nov; DRY RUN until the owner's word).
 *   node risk-class.mjs <repo> <base> <tip>     prints JSON {class, lines, rules:[...], files:[...]}
 * RED   = the lead alone. AMBER = two independent reviewer lanes. NORMAL = one check lane. Unplaceable = RED.
 * Lines counted: changed lines outside tests and generated files (renames with no content change count 0).
 */
import { execFileSync } from "node:child_process";

const [repo, base, tip] = process.argv.slice(2);
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28 });

const isTest = (f) => /(^|\/)(tests?|__tests__|e2e)\/|\.(test|spec)\.[cm]?[jt]sx?$|\/fixtures?\//.test(f);
const isGenerated = (f) =>
  /(^|\/)generated\/|encore-client\.ts$|inventory\.json$|pnpm-lock\.yaml$|\.snap$|(^|\/)(openapi|contract)[^/]*\.json$/.test(f);

const RED_PATHS = [
  ["sign-in, sessions, tokens, auth", /services\/platform\/identity\/|(^|\/)auth[^/]*\.ts$|session|sign-?in|signin|passkey|oauth|(^|\/)sso|token(?!s\.css)|two-?step|2fa|enrol/i],
  ["tenant or scope resolution", /services\/platform\/tenancy\/|packages\/academorix\/tenancy\/|resolve-?active-?scope|tenant-?hint/i],
  ["guards, roles, access map", /services\/platform\/iam\/|guard|(^|\/)roles?[^/]*\.ts$|permission|access-?map|grants?\.ts$/i],
  ["money that moves", /services\/money\/|payment|refund|payout|payroll|entitlement|checkout|wallet|charge|invoice|receivable|till|zatca|price/i],
  ["consent and special-category data", /services\/care\/|services\/comms\/messaging\/|consent|signature|pickup|medical|safeguard|safety/i],
  ["CI IAM, secrets, deploy", /^\.github\/workflows\/(release|frontends|infra-platform|approve-production|desktop-release)\.yml$|^infra\/|secret|deploy/i],
  ["theme tokens", /(^|\/)(global|theme)\.css$|tokens?\.(css|json|ts)$|packages\/academorix\/brand\//i],
];
const SCREEN = /^apps\/[^/]+\/(src|app)\/.*\.(tsx|jsx)$/;
const SCREEN_RED_STMT = /\b(fetch|use[A-Z]\w*(Mutation|Query)|api\.|mutate|permission|canManage|useCan|isPayer|localStorage|sessionStorage|setItem)\b/;
const MIG = /(^|\/)migrations\/[^/]+\.sql$/;
const MIG_RED_STMT = /\b(ALTER\s+TABLE[^;]*\b(DROP|ALTER\s+COLUMN|RENAME)|DROP\s|UPDATE\s|DELETE\s|POLICY|DISABLE\s+ROW)/i;
const CI_TEST_PLUMBING = /^\.github\/(workflows\/(ci|backend|e2e|api-e2e|mobile-e2e|desktop-e2e|full-checks|machine-fault-retry|previews|video-worker)\.yml|actions\/)|^ci\/|^tools\/ci\//;

const numstat = git("diff", "-M", "--numstat", `${base}`, `${tip}`).trim().split("\n").filter(Boolean);
let lines = 0;
const rules = new Set();
const files = [];
let red = false;
let amber = false;
for (const row of numstat) {
  const [a, d, ...rest] = row.split("\t");
  let f = rest.join("\t");
  const rename = f.match(/^(.*)\{(.*) => (.*)\}(.*)$/) || f.match(/^(.*) => (.*)$/);
  if (rename) f = rename.length === 5 ? `${rename[1]}${rename[3]}${rename[4]}` : rename[2];
  const n = (Number(a) || 0) + (Number(d) || 0);
  if (isTest(f)) { if (n) amber ||= false; continue; }
  if (isGenerated(f)) continue;
  if (n === 0) continue; // a pure rename or a mode change
  lines += n;
  let placed = null;
  if (MIG.test(f)) {
    const body = git("diff", `${base}`, `${tip}`, "--", f);
    const added = body.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).join("\n");
    if (MIG_RED_STMT.test(added)) placed = ["RED", "migration alters, drops, updates, deletes or touches RLS"];
    else if (/CREATE\s+TABLE/i.test(added) && !(/ENABLE\s+ROW\s+LEVEL/i.test(added) && /FORCE\s+ROW\s+LEVEL/i.test(added)))
      placed = ["RED", "new table without RLS ENABLE + FORCE"];
    else placed = ["AMBER", "additive migration"];
  } else if (SCREEN.test(f)) {
    const hit = RED_PATHS.find(([, re]) => re.test(f));
    if (hit) {
      const body = git("diff", `${base}`, `${tip}`, "--", f);
      const changed = body.split("\n").filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---)/.test(l)).join("\n");
      placed = SCREEN_RED_STMT.test(changed) ? ["RED", `${hit[0]} (screen changes a request, permission or stored value)`] : ["AMBER", `screen-only change on a sensitive screen (${hit[0]})`];
    }
  } else if (CI_TEST_PLUMBING.test(f)) {
    const body = git("diff", `${base}`, `${tip}`, "--", f);
    placed = /secrets\.|id-token|aws-actions|role-to-assume|deploy|rollout|environment:/.test(body) ? ["RED", "CI with a secret, IAM or deploy part"] : ["AMBER", "CI test plumbing"];
  } else {
    const hit = RED_PATHS.find(([, re]) => re.test(f));
    if (hit) placed = ["RED", hit[0]];
  }
  if (placed) {
    files.push(`${placed[0]} ${f} (${placed[1]})`);
    rules.add(`${placed[0]}: ${placed[1]}`);
    if (placed[0] === "RED") red = true; else amber = true;
  }
}
const cls = red ? "RED" : amber ? "AMBER" : "NORMAL";
process.stdout.write(JSON.stringify({ class: cls, lines, rules: [...rules], files: files.slice(0, 12) }) + "\n");
