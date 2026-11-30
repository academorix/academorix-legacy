#!/usr/bin/env node
// Issue register C-37 sweep list (heuristic, not a gate): the `idempotent(...)` call sites in
// services/ whose callback still authorises inside it (requirePermission / can / notFound /
// permissionDenied in the callback text). Move the check in front of the helper, then the site
// drops off this list. A role check (requirePermission / can / permissionDenied) inside a callback
// always lists the site. A not-found inside a callback is usually the row's own existence, read
// again inside the write after the caller was authorised in front of the helper: once a person
// has checked that, the callback carries the comment `idem-sweep: checked` and only a role check
// lists it again (ACA-830). Where the check IS the write (a one-time code is verified and spent,
// so a check in front would refuse the caller's own retry), the callback says
// `idem-sweep: the check is the write` and is not listed. Usage: node packages/academorix/cli/bin/academorix.mjs api idem-sweep [--count] [path prefix]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const AUTHZ =
  /\b(requirePermission|can|mustCan|assertCan|permissionDenied|notFound)\s*\(|APIError\.(permissionDenied|notFound)/;
const ROLE =
  /\b(requirePermission|can|mustCan|assertCan|permissionDenied)\s*\(|APIError\.permissionDenied/;
const CHECKED = /idem-sweep: checked/;
const CHECK_IS_WRITE = /idem-sweep: the check is the write/;
const sites = [];
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    if (f === "node_modules" || f.startsWith(".")) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (
      p.endsWith(".ts") &&
      !p.endsWith(".test.ts") &&
      !p.includes("platform/service-kit/idempotency.ts")
    )
      scan(p);
  }
};
function scan(path) {
  const src = readFileSync(path, "utf8");
  const re = /\b(idempotent|once)\(/g;
  let m;
  while ((m = re.exec(src))) {
    let depth = 0;
    let i = m.index + m[0].length - 1;
    for (; i < src.length; i++) {
      if (src[i] === "(") depth++;
      else if (src[i] === ")" && --depth === 0) break;
    }
    const body = src.slice(m.index, i);
    const cb = body.indexOf("=>");
    const run = cb >= 0 ? body.slice(cb) : "";
    if (CHECK_IS_WRITE.test(run)) continue;
    if (cb >= 0 && (ROLE.test(run) || (AUTHZ.test(run) && !CHECKED.test(run))))
      sites.push(`${path}:${src.slice(0, m.index).split("\n").length}`);
  }
}
const prefix = process.argv.slice(2).find((x) => !x.startsWith("--"));
walk(join(process.cwd(), prefix ?? "services"));
if (process.argv.includes("--count")) console.log(sites.length);
else console.log(sites.map((s) => s.replace(`${process.cwd()}/`, "")).join("\n"));
