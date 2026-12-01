#!/usr/bin/env node
// No exposed write is gated by a role NAME alone (role-gate sweep, CTO 28 Nov, FIG-88).
//
//   node packages/academorix/cli/bin/academorix.mjs api role-gates           the findings (report only, exit 0)
//   node packages/academorix/cli/bin/academorix.mjs api role-gates --check   exit 1 on a write whose only gate is a role name
//   --root <dir>                                     read another checkout
//
// A role-name gate (`holdsRole`, `seesAll`, `seesAcademyGrants`, `isAcademyOwner`,
// `organizationAdmin`, `ownerOrAdmin`, or a raw comparison on the caller's grants: `g.role ===
// "owner"` in a callback, on a grant found / indexed / destructured from them, or their mapped role
// names asked with .includes / .has; also such a helper reached as `ns.holdsRole(…)` or handed over
// as a callback, `[a].every(seesAcademyGrants)`) admits a branch-scoped owner or admin as if it
// held the whole academy: it asks which role the caller holds somewhere, never whether it holds a
// permission on the record. The catalogue (apps/academorix/help/src/internal/api/actions.json, `roleGates`, read by
// packages/academorix/cli/src/core/api/functions/handler-facts.function.mjs) lists the role-name gates each handler reaches.
//
// An exposed write that reaches one passes only when it also has, from the same catalogue row:
//   - a permission that gates the flow: `permissionSource` literal, helper, dynamic, org or
//     declared (requirePermission / requireOn / requireOrgPermission / a declaration, or a can() /
//     allowedOn() / holdsAsStaff() whose answer decides a throw or a return). A permission that
//     only fills a flag, sits behind a `.catch(() => null)` or in a try whose catch lets its
//     refusal go with nothing after it, is the alternative of a role name in one condition
//     (`if (!seesAll(a) && !can(…)) throw`: the role alone passes) or is skipped by a
//     role holder (`if (!seesAll(a)) requirePermission(…)`) gates nothing: the row reads "flag";
//   - an operator guard: the row's actors include "operator" (the Ops roster, ADR 0015);
//   - or a written reason in .generated/write-permissions.json "public", "own" or
//     "operator" (the documented declaration mechanism: no session, the caller's own records, or
//     the roster). "pending" is not a reason: a pending write that is role-gated fails here.
// There is no allowlist: the fix is a permission on the node, an ownership check, or a reason.
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { finding, report } from "#core/check/functions/findings.function.mjs";
import { LEDGER_PATH, REASONED, readCatalogue, readLedger } from "./write-permissions.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");
const CHECK = "role-gate-guard";

/** Permission sources that gate the flow beside (or instead of) a role name: not "none" or "flag". */
export const PERMISSION_SOURCES = new Set(["literal", "helper", "dynamic", "org", "declared"]);

/** Whether a catalogue row's write is gated by something other than a role name. */
export function hasNonRoleGate(a, ledger) {
  if (PERMISSION_SOURCES.has(a.permissionSource)) return true;
  if ((a.actors ?? []).includes("operator")) return true;
  return REASONED.some((list) => Object.hasOwn(ledger?.[list] ?? {}, a.key));
}

/** The exposed typed writes whose only gate is a role name. Pure. */
export function roleOnlyWrites(doc, ledger) {
  return doc.actions.filter(
    (a) =>
      a.endpoint.expose &&
      a.write === true &&
      (a.roleGates ?? []).length > 0 &&
      !hasNonRoleGate(a, ledger),
  );
}

/** Findings for a catalogue against the ledger. Pure. */
export function roleGateFindings(doc, ledger) {
  const out = [];
  if (!doc.actions.some((a) => Array.isArray(a.roleGates)))
    out.push(
      finding({
        check: CHECK,
        rule: "catalogue-without-role-gates",
        severity: "error",
        path: "apps/academorix/help/src/internal/api/actions.json",
        message: "The action catalogue carries no `roleGates` facts, so the guard cannot read it.",
        fix: "Run `pnpm academorix api catalogue`.",
      }),
    );
  for (const a of roleOnlyWrites(doc, ledger))
    out.push(
      finding({
        check: CHECK,
        rule: "role-name-only-write",
        severity: "error",
        path: a.source,
        message: `${a.key} (${a.endpoint.method} ${a.endpoint.path}) is an exposed write whose only gate is a role name (${a.roleGates.join(", ")}); a branch-scoped owner or admin passes it for the whole academy.`,
        fix: `Gate it with requirePermission / requireOn / a negated can() on the record's node (permissions in packages/academorix/iam), an ownership check, or, when the caller's own records or no session are the rule, a written reason in ${LEDGER_PATH} "own" / "public" / "operator".`,
      }),
    );
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const at = argv.indexOf("--root");
  const repoRoot = at >= 0 && argv[at + 1] ? resolve(argv[at + 1]) : root;
  const doc = readCatalogue(repoRoot);
  const ledger = readLedger(repoRoot);
  const findings = roleGateFindings(doc, ledger);
  if (argv.includes("--check")) {
    for (const f of findings) console.error(`${f.rule}: ${f.message} Fix: ${f.fix}`);
    if (findings.some((f) => f.severity === "error")) process.exit(1);
    console.log("no exposed write is gated by a role name alone");
    process.exit(0);
  }
  process.exit(report(findings, { argv }));
}
