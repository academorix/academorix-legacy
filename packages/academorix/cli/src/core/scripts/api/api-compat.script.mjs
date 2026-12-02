#!/usr/bin/env node
// API compatibility check (platform foundations, F2): what changed on the wire since a base.
//
//   pnpm academorix api compat                    against the ref in apps/academorix/docs/src/internal/api/baseline/release.json
//   pnpm academorix api compat --base <git ref>   against any commit, tag or branch
//   pnpm academorix api compat --base-file <f>    against an inventory file on disk
//   --all            include endpoints that are not exposed (service to service)
//   --format json    the findings document
//   --strict         exit 1 when a breaking change is found (report-only without it)
//   --conversion     V2, the gate of a service conversion: every finding is an error (warnings too),
//                    and every catalogue row must be unchanged except where its code lives
//                    (CONVERSION_FREE_FIELDS); implies --strict
//   --service <svc>  with --conversion: only that Encore service's endpoints (e.g. competition)
//
// It compares apps/e2e/src/__tests__/api/inventory.json (the wire facts of every endpoint) at the base with
// the working tree, and apps/academorix/docs/src/internal/api/actions.json (the permission of every endpoint) when the base
// has one. An old client keeps working when nothing here is an error:
//
//   endpoint-removed        an endpoint an old client calls is gone
//   method-changed, path-changed, kind-changed
//   auth-changed            a public endpoint now needs sign-in (error) or the reverse (warn)
//   request-field-required  a new required request field, or an optional one made required
//   request-field-retyped, request-field-moved (body / query / header / path)
//   request-enum-narrowed   the server stopped accepting a value
//   request-field-removed   (warn) the server no longer reads a field old clients send
//   response-field-removed, response-field-retyped
//   response-field-optional a field old clients rely on may now be absent or null
//   response-enum-widened   (warn) a value old clients have never seen
//   endpoint-renamed        (warn) same method and path, new name: the generated client changes
//   permission-changed      (warn) the permission an endpoint requires changed
//
// The public API (ACA-2743, apps/academorix/docs/src/content/api/openapi.public.generated.json, written by
// packages/academorix/cli/src/core/scripts/deploy/openapi.mjs) is a promise to outside developers,
// so when the base has that document:
//
//   public-operation-removed  an operation the base published is gone from the document
//   public-operation-moved    its method or path changed
//   public-security-changed   the authentication it takes changed
//
// and every finding above about an endpoint the base published is an error, a warning included (a
// renamed endpoint changes its operationId).
//
// Adding an endpoint, an optional request field or a response field is not a finding.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { finding, report } from "../../check/functions/findings.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");
const CHECK = "api-compat";
const INVENTORY = "apps/e2e/src/__tests__/api/inventory.json";
const CATALOGUE = "apps/academorix/docs/src/internal/api/actions.json";
/** Where the inventory lived before the structure transplant; a baseline cut before it still holds it here (ACA-3145). */
export const LEGACY_INVENTORY = "tests/e2e/api/inventory.json";
export const BASELINE = "apps/academorix/docs/src/internal/api/baseline/release.json";
/** The public OpenAPI document (ACA-2743, scripts/deploy/openapi.mjs). */
export const PUBLIC_OPENAPI = "apps/academorix/docs/src/content/api/openapi.public.generated.json";
/** Where the document was committed before it left src/internal; a baseline cut in between still holds it here. */
export const LEGACY_PUBLIC_OPENAPI = "apps/academorix/docs/src/internal/api/openapi.public.json";

const keyOf = (e) => `${e.service}.${e.endpoint}`;
const wireOf = (e) => `${e.methods.join(",")} ${e.path}`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function typeWord(s) {
  if (!s) return "nothing";
  if (s.anyOf) return "union";
  if (s.type === "array") return `array of ${typeWord(s.items)}`;
  if (s.enum) return `${s.type} enum`;
  return `${s.type}${s.format ? ` (${s.format})` : ""}`;
}

/**
 * Compare two schemas. `side` is "request" or "response"; `at` is the dotted place.
 * `emit(rule, severity, at, message)` receives each difference.
 */
export function diffSchema(base, head, side, at, emit) {
  if (same(base, head)) return;
  if (!base || !head) {
    emit(
      `${side}-field-retyped`,
      "error",
      at,
      `${at} was ${typeWord(base)} and is ${typeWord(head)}.`,
    );
    return;
  }
  const baseKind = base.anyOf ? "union" : base.type;
  const headKind = head.anyOf ? "union" : head.type;
  if (baseKind !== headKind || (base.format ?? null) !== (head.format ?? null)) {
    // `any` on either side says nothing about the wire: a tightened or loosened annotation.
    const soft = baseKind === "any" || headKind === "any";
    emit(
      `${side}-field-retyped`,
      soft ? "warn" : "error",
      at,
      `${at} was ${typeWord(base)} and is ${typeWord(head)}.`,
    );
    return;
  }
  if (side === "response" && !base.nullable && head.nullable)
    emit("response-field-optional", "error", at, `${at} can now be null.`);
  if (side === "request" && base.nullable && !head.nullable)
    emit("request-field-required", "error", at, `${at} no longer accepts null.`);
  if (base.enum || head.enum) {
    const b = new Set(base.enum ?? []);
    const h = new Set(head.enum ?? []);
    const gone = [...b].filter((v) => !h.has(v));
    const added = [...h].filter((v) => !b.has(v));
    if (!base.enum && head.enum && side === "request")
      emit("request-enum-narrowed", "error", at, `${at} now accepts only ${[...h].join(", ")}.`);
    else if (base.enum && !head.enum && side === "response")
      emit("response-enum-widened", "warn", at, `${at} is no longer a closed list of values.`);
    else {
      if (gone.length && side === "request")
        emit("request-enum-narrowed", "error", at, `${at} no longer accepts ${gone.join(", ")}.`);
      if (added.length && side === "response")
        emit("response-enum-widened", "warn", at, `${at} can now be ${added.join(", ")}.`);
    }
  }
  if (base.anyOf) {
    emit(`${side}-field-retyped`, "warn", at, `${at}: the union's members changed.`);
    return;
  }
  if (base.type === "array") {
    diffSchema(base.items, head.items, side, `${at}[]`, emit);
    return;
  }
  if (base.type !== "object") return;
  if (base.truncated || head.truncated) {
    if ((base.ref ?? null) !== (head.ref ?? null) || base.truncated !== head.truncated)
      emit(
        `${side}-field-retyped`,
        "warn",
        at,
        `${at}: a deep object changed (${base.ref} to ${head.ref}).`,
      );
    return;
  }
  if (base.additionalProperties || head.additionalProperties) {
    diffSchema(base.additionalProperties, head.additionalProperties, side, `${at}{}`, emit);
    return;
  }
  const bp = base.properties ?? {};
  const hp = head.properties ?? {};
  const breq = new Set(base.required ?? []);
  const hreq = new Set(head.required ?? []);
  for (const name of Object.keys(bp)) {
    const place = `${at}.${name}`;
    if (!(name in hp)) {
      if (side === "response")
        emit("response-field-removed", "error", place, `${place} is no longer returned.`);
      else emit("request-field-removed", "warn", place, `${place} is no longer read.`);
      continue;
    }
    if (side === "response" && breq.has(name) && !hreq.has(name))
      emit("response-field-optional", "error", place, `${place} may now be absent.`);
    if (side === "request" && !breq.has(name) && hreq.has(name))
      emit("request-field-required", "error", place, `${place} is now required.`);
    diffSchema(bp[name], hp[name], side, place, emit);
  }
  if (side === "request")
    for (const name of Object.keys(hp))
      if (!(name in bp) && hreq.has(name))
        emit(
          "request-field-required",
          "error",
          `${at}.${name}`,
          `${at}.${name} is new and required.`,
        );
}

function diffFields(base, head, emit) {
  const b = new Map((base.fields ?? []).map((f) => [f.name, f]));
  const h = new Map((head.fields ?? []).map((f) => [f.name, f]));
  for (const [name, bf] of b) {
    const place = `request.${name}`;
    const hf = h.get(name);
    if (!hf) {
      emit("request-field-removed", "warn", place, `${place} is no longer read.`);
      continue;
    }
    if (bf.in !== hf.in || bf.wireName !== hf.wireName)
      emit(
        "request-field-moved",
        "error",
        place,
        `${place} moved from ${bf.in} "${bf.wireName}" to ${hf.in} "${hf.wireName}".`,
      );
    if (!bf.required && hf.required)
      emit("request-field-required", "error", place, `${place} is now required.`);
    diffSchema(bf.schema, hf.schema, "request", place, emit);
  }
  for (const [name, hf] of h)
    if (!b.has(name) && hf.required)
      emit(
        "request-field-required",
        "error",
        `request.${name}`,
        `request.${name} is new and required.`,
      );
}

/**
 * Findings between two inventories (and two catalogues, when both are given).
 * `all: true` includes endpoints that are not exposed.
 */
export function compareApi({
  base,
  head,
  baseCatalogue = null,
  headCatalogue = null,
  all = false,
}) {
  const out = [];
  const scope = (list) => list.filter((e) => all || e.expose);
  const baseList = scope(base.endpoints);
  const headAll = new Map(head.endpoints.map((e) => [keyOf(e), e]));
  const headByWire = new Map(scope(head.endpoints).map((e) => [wireOf(e), e]));
  const add = (e, rule, severity, message, fix = null) =>
    out.push(
      finding({
        check: CHECK,
        rule,
        severity,
        path: e.source.replace(/:\d+$/, ""),
        message: `${keyOf(e)} (${wireOf(e)}): ${message}`,
        fix,
      }),
    );
  for (const b of baseList) {
    const h = headAll.get(keyOf(b));
    if (!h || (!all && !h.expose)) {
      const moved = headByWire.get(wireOf(b));
      if (moved && !h)
        add(
          b,
          "endpoint-renamed",
          "warn",
          `the endpoint is now ${keyOf(moved)}; the wire is the same, the generated client method changes.`,
        );
      else
        add(
          b,
          "endpoint-removed",
          "error",
          h ? "the endpoint is no longer exposed." : "the endpoint is gone.",
          "Keep the old endpoint until every released app has stopped calling it.",
        );
      continue;
    }
    if (b.kind !== h.kind) add(b, "kind-changed", "error", `was ${b.kind} and is ${h.kind}.`);
    if (!same(b.methods, h.methods))
      add(b, "method-changed", "error", `the method is now ${h.methods.join(",")}.`);
    if (b.path !== h.path) add(b, "path-changed", "error", `the path is now ${h.path}.`);
    if (b.auth !== h.auth)
      add(
        b,
        "auth-changed",
        h.auth ? "error" : "warn",
        h.auth ? "it now needs a signed-in caller." : "it no longer needs a signed-in caller.",
      );
    const emit = (rule, severity, _at, message) => add(b, rule, severity, message);
    diffFields(b, h, emit);
    if (b.kind === "typed" && h.kind === "typed")
      diffSchema(b.response, h.response, "response", "response", emit);
  }
  if (baseCatalogue && headCatalogue) {
    const hc = new Map(headCatalogue.actions.map((a) => [a.key, a]));
    for (const b of baseCatalogue.actions) {
      const h = hc.get(b.key);
      if (!h || (!all && !b.endpoint.expose)) continue;
      if (!same(b.permission, h.permission))
        out.push(
          finding({
            check: CHECK,
            rule: "permission-changed",
            severity: "warn",
            path: h.source,
            message: `${b.key}: the permission was ${b.permission.join(", ") || "none"} and is ${h.permission.join(", ") || "none"}.`,
          }),
        );
    }
  }
  return out;
}

/**
 * Catalogue fields a conversion may change (V2, the wire contract of a service conversion): where
 * the code lives and how the permission is stated (a helper call becomes the declaration's field),
 * never what any of it is.
 */
export const CONVERSION_FREE_FIELDS = ["source", "permissionSource"];

/**
 * The operations of a public OpenAPI document: operationId -> { method, path, security }.
 *
 * @param {object | null} doc The OpenAPI document, or null.
 * @returns {Map<string, { method: string, path: string, security: string }>} One entry per operation.
 */
export function publicOperations(doc) {
  const out = new Map();
  for (const [path, ops] of Object.entries(doc?.paths ?? {}))
    for (const [method, op] of Object.entries(ops ?? {}))
      if (op && typeof op.operationId === "string")
        out.set(op.operationId, {
          method: method.toUpperCase(),
          path,
          security: JSON.stringify(op.security ?? doc.security ?? []),
        });
  return out;
}

/**
 * The published surface (ACA-2743): every operation of the base's public document must still be in
 * the head's, at the same method and path, taking the same authentication. `head` null means the
 * document is gone. Adding an operation is not a finding.
 *
 * @param {{ base: object, head: object | null }} docs The base's and the head's public documents.
 * @returns {object[]} The findings, every one an error.
 */
export function comparePublic({ base, head }) {
  const out = [];
  const headOps = publicOperations(head);
  const add = (rule, key, message) =>
    out.push(
      finding({
        check: CHECK,
        rule,
        severity: "error",
        path: PUBLIC_OPENAPI,
        message: `${key}: ${message}`,
        fix: "A published operation stays as it is; add a new one and keep the old one until no client calls it.",
      }),
    );
  for (const [key, b] of publicOperations(base)) {
    const h = headOps.get(key);
    if (!h) {
      add("public-operation-removed", key, `${b.method} ${b.path} is no longer in the public API.`);
      continue;
    }
    if (h.method !== b.method || h.path !== b.path)
      add(
        "public-operation-moved",
        key,
        `was ${b.method} ${b.path} and is ${h.method} ${h.path} in the public API.`,
      );
    if (h.security !== b.security)
      add(
        "public-security-changed",
        key,
        `the authentication was ${b.security} and is ${h.security}.`,
      );
  }
  return out;
}

/**
 * Findings about an endpoint the base published become errors (a public promise).
 *
 * @param {object[]} findings The wire findings.
 * @param {object} base The base's public document.
 * @returns {object[]} The findings, those about a published endpoint raised to errors.
 */
export function escalatePublic(findings, base) {
  const keys = [...publicOperations(base).keys()];
  if (!keys.length) return findings;
  return findings.map((f) =>
    keys.some((k) => f.message.startsWith(`${k} (`) || f.message.startsWith(`${k}: `))
      ? { ...f, severity: "error" }
      : f,
  );
}

/**
 * Catalogue fields a conversion may FILL but never change: unknown in the hand-written row, stated
 * by the declaration. `risk` (with its `riskSource`) is the one: a declaration states its risk
 * level (`meta.risk`), where a hand-written endpoint with no permission key had none. Unknown is
 * `risk: null` (before ACA-2720) or `riskSource: "unknown"` (since: L4 by default, never a tool).
 * The source may also move between "permission" and "declared" when the level stays the same (the
 * declaration restates the table's level). It feeds only the catalogue and the AI tool table
 * (switched off, `ai.tools.generated`); no runtime code acts on it. A stated risk that changes, or
 * becomes unknown, is still an error.
 */
export const CONVERSION_FILLABLE_FIELDS = ["risk", "riskSource"];

/** Whether a catalogue row's risk is unknown: none at all, or the L4 given for want of one. */
export const riskUnknown = (row) => row.risk == null || row.riskSource === "unknown";

/** Whether `field` went from unknown in `base` to stated in `head` (or stayed unknown). */
export function riskFilled(field, base, head) {
  if (field !== "risk" && field !== "riskSource") return false;
  if (riskUnknown(base)) return true; // filled, or unknown in both (null then, L4 unknown now)
  if (riskUnknown(head)) return false; // a stated risk must not become unknown
  return field === "riskSource" && base.risk === head.risk; // restated at the same level
}

/**
 * Conversion mode (V2): every catalogue row of the endpoints in scope (one service, or all) is
 * unchanged apart from CONVERSION_FREE_FIELDS. A row that is gone or differs in any other field
 * is an error naming the fields, so a pull request that converts a service shows exactly what it
 * changed, and nothing may.
 */
export function compareCatalogueRows({ baseCatalogue, headCatalogue, service = null }) {
  const out = [];
  const head = new Map(headCatalogue.actions.map((a) => [a.key, a]));
  const free = new Set(CONVERSION_FREE_FIELDS);
  const fillable = new Set(CONVERSION_FILLABLE_FIELDS);
  const filled = (f, b, h) => fillable.has(f) && riskFilled(f, b, h);
  for (const b of baseCatalogue.actions) {
    if (service && b.service !== service) continue;
    const h = head.get(b.key);
    if (!h) {
      out.push(
        finding({
          check: CHECK,
          rule: "catalogue-row-removed",
          severity: "error",
          path: b.source,
          message: `${b.key}: the catalogue row is gone.`,
        }),
      );
      continue;
    }
    const fields = [...new Set([...Object.keys(b), ...Object.keys(h)])]
      .filter(
        (f) => !free.has(f) && !filled(f, b, h) && JSON.stringify(b[f]) !== JSON.stringify(h[f]),
      )
      .sort();
    if (fields.length)
      out.push(
        finding({
          check: CHECK,
          rule: "catalogue-row-changed",
          severity: "error",
          path: h.source,
          message: `${b.key}: a conversion changed ${fields.join(", ")}.`,
          fix: "A conversion keeps every row as it was; change behaviour in a separate pull request.",
        }),
      );
  }
  return out;
}

// ---- command line --------------------------------------------------------------------------
function gitShow(ref, path) {
  try {
    return execFileSync("git", ["show", `${ref}:${path}`], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}
const argValue = (argv, name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  let baseText;
  let baseCatalogueText = null;
  let basePublicText = null;
  let label;
  const baseFile = argValue(argv, "--base-file");
  if (baseFile) {
    baseText = readFileSync(resolve(baseFile), "utf8");
    label = baseFile;
  } else {
    let ref = argValue(argv, "--base");
    if (!ref) {
      const p = join(root, BASELINE);
      if (!existsSync(p)) {
        console.error(`api-compat: no --base and no ${BASELINE}`);
        process.exit(2);
      }
      ref = JSON.parse(readFileSync(p, "utf8")).ref;
    }
    baseText = gitShow(ref, INVENTORY) ?? gitShow(ref, LEGACY_INVENTORY);
    if (baseText === null) {
      console.error(`api-compat: cannot read ${INVENTORY} at ${ref} (is the commit fetched?)`);
      process.exit(2);
    }
    baseCatalogueText = gitShow(ref, CATALOGUE);
    basePublicText = gitShow(ref, PUBLIC_OPENAPI) ?? gitShow(ref, LEGACY_PUBLIC_OPENAPI);
    label = ref;
  }
  const headCataloguePath = join(root, CATALOGUE);
  const baseCatalogue = baseCatalogueText ? JSON.parse(baseCatalogueText) : null;
  const headCatalogue = existsSync(headCataloguePath)
    ? JSON.parse(readFileSync(headCataloguePath, "utf8"))
    : null;
  let findings = compareApi({
    base: JSON.parse(baseText),
    head: JSON.parse(readFileSync(join(root, INVENTORY), "utf8")),
    baseCatalogue,
    headCatalogue,
    all: argv.includes("--all"),
  });
  if (basePublicText) {
    // ACA-2743: the published surface holds, and a finding about a published endpoint is an error.
    const basePublic = JSON.parse(basePublicText);
    const headPublicPath = join(root, PUBLIC_OPENAPI);
    const headPublic = existsSync(headPublicPath)
      ? JSON.parse(readFileSync(headPublicPath, "utf8"))
      : null;
    findings = [
      ...escalatePublic(findings, basePublic),
      ...comparePublic({ base: basePublic, head: headPublic }),
    ];
  }
  if (argv.includes("--conversion")) {
    // V2: a conversion changes nothing on the wire and no catalogue row. Every finding counts,
    // a warning included (a renamed endpoint changes the generated client), and the run fails.
    if (!baseCatalogue || !headCatalogue) {
      console.error(`api-compat: --conversion needs ${CATALOGUE} at the base and in the tree`);
      process.exit(2);
    }
    const service = argValue(argv, "--service") ?? null;
    findings = [
      ...findings.filter((f) => !service || f.message.startsWith(`${service}.`)),
      ...compareCatalogueRows({ baseCatalogue, headCatalogue, service }),
    ].map((f) => ({ ...f, severity: "error" }));
    if (!argv.includes("--strict")) argv.push("--strict");
  }
  const json = argv.includes("--format") || argv.some((a) => a.startsWith("--format="));
  if (!json)
    console.log(
      findings.length
        ? `api-compat: ${findings.length} wire difference${findings.length === 1 ? "" : "s"} since ${label}`
        : `api-compat: zero wire differences since ${label}`,
    );
  process.exit(findings.length || json ? report(findings, { argv }) : 0);
}
