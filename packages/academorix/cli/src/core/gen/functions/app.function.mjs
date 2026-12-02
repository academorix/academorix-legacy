// The app declaration (G24; row 14.22, cbc6fc6270:docs/plans/define-app.md "Manifest additions" 2 and 5):
// `services/app.declaration.ts` holds `export const declaration = defineApp({ presets: {...} })`, the
// service defaults a `service.declaration.ts` takes by naming `preset: "<name>"`. Like a service
// declaration it is READ with the TypeScript parser and never run: only literals.
//
// A preset may hold `middlewares`, `idempotency`, `audit`, `topics: { delivery }` and `subscriptions:
// { ackDeadline, maxConcurrency, retryPolicy }`. A service's own value always wins. `idempotency` and
// `audit` are taken only by a service with a write that needs them, so a preset never adds a file a
// service does not use. The preset's values become part of the service's model, so they are hashed:
// changing a preset makes every service that takes it stale until it is generated again.
//
// The gateway and CORS stay in `services/encore.app` (one gateway per product, the file Encore reads):
// the app declaration refuses those keys instead of writing them.
import { literalReader, refusal, unwrap } from "./declaration.function.mjs";
import {
  APP_ENCORE_KEYS,
  APP_FILE,
  APP_KEYS,
  DURATION,
  MIDDLEWARES,
  PRESET_KEYS,
  PRESET_NAME,
  PRESET_SUBSCRIPTION_KEYS,
  PRESET_TOPIC_KEYS,
  RECORDERS,
  RETRY_POLICY_KEYS,
} from "./registry.function.mjs";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string" && v !== "";
const clone = (v) => (v === undefined ? v : structuredClone(v));

/**
 * Parse the app declaration's text. Returns `{ value, locs, findings }`: `value` is the plain object (null on
 * a refusal), `locs` maps a dotted path (`presets.standard.middlewares`) to `{ file, line }`.
 */
export function parseApp(ts, text, file = APP_FILE) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const { findings, locs, evalProps, bad } = literalReader(ts, sf, file, (node) => ({
    file,
    line: lineOf(node),
  }));
  let init = null;
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    if (!st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    for (const d of st.declarationList.declarations)
      if (ts.isIdentifier(d.name) && d.name.text === "declaration" && d.initializer)
        init = d.initializer;
  }
  const call = init && unwrap(ts, init);
  if (
    !call ||
    !ts.isCallExpression(call) ||
    !ts.isIdentifier(call.expression) ||
    call.expression.text !== "defineApp" ||
    call.arguments.length !== 1
  ) {
    findings.push(
      refusal(
        "G24",
        file,
        init ? lineOf(init) : 1,
        "the app declaration must hold `export const declaration = defineApp({...})`",
      ),
    );
    return { value: null, locs, findings };
  }
  const arg = unwrap(ts, call.arguments[0]);
  if (!ts.isObjectLiteralExpression(arg)) {
    bad(arg, "something other than an object");
    return { value: null, locs, findings };
  }
  const value = evalProps(arg);
  locs.set("", { file, line: lineOf(call) });
  return { value: findings.length ? null : value, locs, findings };
}

/** The findings of a parsed app declaration (`parseApp`'s value and locs). */
export function validateApp(app, locs, file = APP_FILE) {
  const out = [];
  const at = (path) => {
    for (let p = path; ; p = p.slice(0, Math.max(0, p.lastIndexOf(".")))) {
      if (locs.has(p)) return locs.get(p);
      if (!p) return null;
    }
  };
  const no = (rule, path, message, fix = null) => {
    const loc = at(path);
    out.push(refusal(rule, loc?.file ?? file, loc?.line ?? null, message, fix));
  };
  if (!isObj(app)) {
    no("G24", "", "the app declaration is not an object");
    return out;
  }
  for (const k of Object.keys(app)) {
    if (APP_ENCORE_KEYS.includes(k))
      no(
        "G24",
        k,
        `${k} stays in services/encore.app: the gateway and CORS are one per product and Encore reads them there; the app declaration holds presets only`,
        `move ${k} to services/encore.app`,
      );
    else if (!APP_KEYS.includes(k))
      no("G24", k, `unknown key "${k}": the app declaration holds presets only`);
  }
  if (app.presets === undefined) return out;
  if (!isObj(app.presets)) {
    no(
      "shape",
      "presets",
      "presets is { <name>: { middlewares?, idempotency?, audit?, topics?, subscriptions? } }",
    );
    return out;
  }
  for (const [name, p] of Object.entries(app.presets)) {
    const pre = `presets.${name}`;
    if (!PRESET_NAME.test(name))
      no("shape", pre, `preset name ${JSON.stringify(name)} is lower kebab case`);
    if (!isObj(p)) {
      no("shape", pre, `preset ${name} is an object`);
      continue;
    }
    for (const k of Object.keys(p))
      if (!PRESET_KEYS.includes(k))
        no(
          "G24",
          `${pre}.${k}`,
          `preset ${name}: ${k} cannot be preset (only ${PRESET_KEYS.join(", ")})`,
        );
    if (p.middlewares !== undefined) {
      if (!Array.isArray(p.middlewares))
        no("shape", `${pre}.middlewares`, "middlewares must be a list");
      else {
        const seen = new Set();
        p.middlewares.forEach((m, i) => {
          if (typeof m !== "string" || !(m in MIDDLEWARES))
            no(
              "G3",
              `${pre}.middlewares.${i}`,
              `unknown middleware ${JSON.stringify(m)}; known: ${Object.keys(MIDDLEWARES).join(", ")}`,
            );
          else if (seen.has(m))
            no("G3", `${pre}.middlewares.${i}`, `middleware "${m}" appears twice`);
          seen.add(m);
        });
      }
    }
    if (p.idempotency !== undefined) {
      const idem = p.idempotency;
      if (
        !isObj(idem) ||
        Object.keys(idem).some((k) => !["keyspace", "hours"].includes(k)) ||
        idem.keyspace !== "idempotencyStore" ||
        !Number.isInteger(idem.hours) ||
        idem.hours < 1
      )
        no(
          "shape",
          `${pre}.idempotency`,
          'idempotency is { keyspace: "idempotencyStore", hours: <whole number, 1 or more> }',
        );
    }
    if (p.audit !== undefined) {
      const a = p.audit;
      if (
        !isObj(a) ||
        Object.keys(a).some((k) => k !== "recorders") ||
        !Array.isArray(a.recorders) ||
        a.recorders.some((r) => !RECORDERS.includes(r))
      )
        no(
          "shape",
          `${pre}.audit`,
          `audit is { recorders: [${RECORDERS.map((r) => JSON.stringify(r)).join(" | ")}] }`,
        );
    }
    if (p.topics !== undefined) {
      const t = p.topics;
      if (!isObj(t) || Object.keys(t).some((k) => !PRESET_TOPIC_KEYS.includes(k)))
        no("shape", `${pre}.topics`, "topics is { delivery }");
      else if (t.delivery !== undefined && !["at-least-once", "exactly-once"].includes(t.delivery))
        no(
          "shape",
          `${pre}.topics.delivery`,
          `delivery must be "at-least-once" or "exactly-once" (Encore's two guarantees)`,
        );
    }
    if (p.subscriptions !== undefined) {
      const s = p.subscriptions;
      if (!isObj(s) || Object.keys(s).some((k) => !PRESET_SUBSCRIPTION_KEYS.includes(k)))
        no(
          "shape",
          `${pre}.subscriptions`,
          `subscriptions is { ${PRESET_SUBSCRIPTION_KEYS.join(", ")} }`,
        );
      else {
        if (
          s.ackDeadline !== undefined &&
          !(typeof s.ackDeadline === "string" && DURATION.test(s.ackDeadline))
        )
          no(
            "shape",
            `${pre}.subscriptions.ackDeadline`,
            `ackDeadline must be a duration such as "60s", "10m" or "1h"`,
          );
        if (
          s.maxConcurrency !== undefined &&
          !(Number.isInteger(s.maxConcurrency) && s.maxConcurrency >= 1)
        )
          no(
            "shape",
            `${pre}.subscriptions.maxConcurrency`,
            "maxConcurrency must be a whole number, 1 or more",
          );
        if (s.retryPolicy !== undefined) {
          const rp = s.retryPolicy;
          if (
            !isObj(rp) ||
            Object.keys(rp).some((k) => !RETRY_POLICY_KEYS.includes(k)) ||
            !Number.isInteger(rp.maxRetries) ||
            rp.maxRetries < 0 ||
            ["minBackoff", "maxBackoff"].some(
              (k) => rp[k] !== undefined && !(typeof rp[k] === "string" && DURATION.test(rp[k])),
            )
          )
            no(
              "shape",
              `${pre}.subscriptions.retryPolicy`,
              "retryPolicy is { minBackoff?: <duration>, maxBackoff?: <duration>, maxRetries: <whole number> }",
            );
        }
      }
    }
  }
  return out;
}

/**
 * Read and check the app declaration through `read(repoRel) -> text | undefined`. Returns
 * `{ app, locs, findings }`; `app` is null when there is no app declaration or it was refused.
 */
export function readApp(ts, read, file = APP_FILE) {
  const text = read(file);
  if (text === undefined) return { app: null, locs: new Map(), findings: [], exists: false };
  const parsed = parseApp(ts, text, file);
  if (!parsed.value)
    return { app: null, locs: parsed.locs, findings: parsed.findings, exists: true };
  const findings = validateApp(parsed.value, parsed.locs, file);
  return { app: findings.length ? null : parsed.value, locs: parsed.locs, findings, exists: true };
}

/**
 * Apply the service's `preset` to its model, in place (`d` and `locs` as `readServiceFrom` returns them).
 * `app` is `readApp`'s result. Returns the findings (a preset that is not declared, a broken app declaration).
 * The defaults written into the model carry the app declaration's lines in `locs`, so a refusal of a preset
 * value names the line of the preset.
 */
export function applyPreset(d, locs, app, file) {
  if (!isObj(d) || d.preset === undefined) return [];
  const where = locs.get("preset") ?? null;
  const line = where !== null && typeof where === "object" ? where.line : where;
  const wfile = where !== null && typeof where === "object" ? where.file : file;
  if (!isStr(d.preset) || !PRESET_NAME.test(d.preset))
    return [
      refusal(
        "shape",
        wfile,
        line,
        "preset is the name of a preset of services/app.declaration.ts (lower kebab case)",
      ),
    ];
  if (app.findings.length) return app.findings;
  if (!app.exists)
    return [
      refusal(
        "G24",
        wfile,
        line,
        `preset ${JSON.stringify(d.preset)} is named, but ${APP_FILE} does not exist`,
      ),
    ];
  const presets = isObj(app.app?.presets) ? app.app.presets : {};
  const p = presets[d.preset];
  if (!isObj(p))
    return [
      refusal(
        "G24",
        wfile,
        line,
        `preset ${JSON.stringify(d.preset)} is not declared in ${APP_FILE} (declared: ${Object.keys(presets).join(", ") || "none"})`,
      ),
    ];
  const base = `presets.${d.preset}`;
  /** Copy the app declaration's locations under `from` to the service path `to`. */
  const relocate = (from, to) => {
    for (const [k, v] of app.locs)
      if (k === from || k.startsWith(`${from}.`)) locs.set(`${to}${k.slice(from.length)}`, v);
  };
  const actions = (Array.isArray(d.endpoints) ? d.endpoints : []).filter(
    (e) => isObj(e) && e.kind === "action",
  );
  const keyed = actions.some((e) => e.idempotency !== null && e.idempotency !== undefined);
  const audited = actions.some((e) => e.audit !== null && e.audit !== undefined);
  if (d.middlewares === undefined && p.middlewares !== undefined) {
    d.middlewares = clone(p.middlewares);
    relocate(`${base}.middlewares`, "middlewares");
  }
  if (d.idempotency === undefined && p.idempotency !== undefined && keyed) {
    d.idempotency = clone(p.idempotency);
    relocate(`${base}.idempotency`, "idempotency");
  }
  if (d.audit === undefined && p.audit !== undefined && audited) {
    d.audit = clone(p.audit);
    relocate(`${base}.audit`, "audit");
  }
  const g = isObj(d.generated) ? d.generated : null;
  if (g && isObj(p.topics) && p.topics.delivery !== undefined)
    (Array.isArray(g.topics) ? g.topics : []).forEach((t, i) => {
      if (!isObj(t) || t.delivery !== undefined) return;
      t.delivery = p.topics.delivery;
      relocate(`${base}.topics.delivery`, `generated.topics.${i}.delivery`);
    });
  if (g && isObj(p.subscriptions))
    (Array.isArray(g.subscriptions) ? g.subscriptions : []).forEach((s, i) => {
      if (!isObj(s)) return;
      for (const k of PRESET_SUBSCRIPTION_KEYS)
        if (s[k] === undefined && p.subscriptions[k] !== undefined) {
          s[k] = clone(p.subscriptions[k]);
          relocate(`${base}.subscriptions.${k}`, `generated.subscriptions.${i}.${k}`);
        }
    });
  return [];
}
