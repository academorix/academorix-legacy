// The service-level part of a declaration, read from the hand-written files the generator will replace:
// `encore.service.ts` (name, summary, middlewares), `db.ts` + `orm.ts` (database), `cache.ts`
// (idempotency), `audit-publish.ts` (recorders), `erasure.ts` (erasure) and the topics of the folder.
//
// The rule: a file is DERIVED only when it is the standard shape the generator writes; the declaration key
// is then written and the generator replaces the file with its own text. A file that is not standard stays
// by hand (its key is left out and the file named in `byHand`), except `encore.service.ts`, which the
// generator always writes: when that one is not standard the service is blocked.
import { exportsOf, unwrap } from "../../../../gen/functions/declaration.function.mjs";
import {
  IMPERSONATION_TOKEN,
  MIDDLEWARES,
  RECORDERS,
} from "../../../../gen/functions/registry.function.mjs";
import { docOf, isExported } from "./analyse.function.mjs";

const parse = (ts, text, file) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
const str = (ts, n) => {
  if (!n) return null;
  const u = unwrap(ts, n);
  return ts.isStringLiteral(u) || ts.isNoSubstitutionTemplateLiteral(u) ? u.text : null;
};
/** `new X(...)` or a call as the value of `export const <name> = ...`. */
function exportedConst(ts, sf, name) {
  for (const st of sf.statements)
    if (ts.isVariableStatement(st) && isExported(ts, st))
      for (const d of st.declarationList.declarations)
        if (ts.isIdentifier(d.name) && d.name.text === name && d.initializer) return d.initializer;
  return null;
}
/** The statement that is `export const <name> = ...`. */
function exportedConstStatement(ts, sf, name) {
  return (
    sf.statements.find(
      (st) =>
        ts.isVariableStatement(st) &&
        isExported(ts, st) &&
        st.declarationList.declarations.some(
          (d) => ts.isIdentifier(d.name) && d.name.text === name,
        ),
    ) ?? null
  );
}
/** Statements that are not imports. */
const body = (ts, sf) => sf.statements.filter((st) => !ts.isImportDeclaration(st));
const objProps = (ts, o) => {
  const m = new Map();
  for (const p of o.properties) {
    const k =
      ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))
        ? p.name.text
        : null;
    if (k === null) return null;
    m.set(k, p.initializer);
  }
  return m;
};

/**
 * `read(rel)` -> text or undefined; `files` every file of the folder (code-unit order).
 * Returns `{ blockers, byHand, notes, decl }`.
 */
export function deriveServiceLevel(ts, { read, files, id }) {
  const blockers = [];
  const byHand = [];
  const notes = [];
  const decl = {};

  // ---- encore.service.ts (always generated: must be standard)
  const svcText = read("encore.service.ts");
  if (svcText === undefined)
    return {
      blockers: ["encore.service.ts does not exist: not an Encore service folder"],
      byHand,
      notes,
      decl,
    };
  const sf = parse(ts, svcText, "encore.service.ts");
  let serviceCall = null;
  let serviceStmt = null;
  let sawSecret = false;
  let sawProof = false;
  let other = null;
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st)) continue;
    if (ts.isExportAssignment(st)) {
      const e = unwrap(ts, st.expression);
      if (
        ts.isNewExpression(e) &&
        ts.isIdentifier(e.expression) &&
        e.expression.text === "Service"
      ) {
        serviceCall = e;
        serviceStmt = st;
        continue;
      }
    }
    if (ts.isVariableStatement(st) && st.declarationList.declarations.length === 1) {
      const d = st.declarationList.declarations[0];
      const init = d.initializer && unwrap(ts, d.initializer);
      if (
        ts.isIdentifier(d.name) &&
        init &&
        ts.isCallExpression(init) &&
        ts.isIdentifier(init.expression) &&
        init.expression.text === "secret" &&
        str(ts, init.arguments[0]) === "EdgeWorkerSharedSecret"
      ) {
        sawSecret = true;
        continue;
      }
    }
    if (ts.isExpressionStatement(st)) {
      const e = unwrap(ts, st.expression);
      if (
        ts.isCallExpression(e) &&
        ts.isIdentifier(e.expression) &&
        e.expression.text === "registerEdgeProof"
      ) {
        sawProof = true;
        continue;
      }
    }
    other ??= ts.SyntaxKind[st.kind];
  }
  if (!serviceCall) blockers.push("encore.service.ts has no `export default new Service(...)`");
  else if (other)
    blockers.push(`encore.service.ts holds a statement the generator does not write (${other})`);
  else {
    const name = str(ts, serviceCall.arguments?.[0]);
    const opts = serviceCall.arguments?.[1] && unwrap(ts, serviceCall.arguments[1]);
    const props = opts && ts.isObjectLiteralExpression(opts) ? objProps(ts, opts) : null;
    if (!name) blockers.push("the Service name is not a string literal");
    else if (!props || [...props.keys()].some((k) => k !== "middlewares"))
      blockers.push("the Service has an option other than middlewares");
    else {
      decl.name = name;
      const mw = props.get("middlewares");
      const arr = mw && unwrap(ts, mw);
      const tokens = [];
      if (!arr || !ts.isArrayLiteralExpression(arr))
        blockers.push("middlewares is not a literal list");
      else
        for (const el of arr.elements) {
          const u = unwrap(ts, el);
          let token = null;
          if (ts.isIdentifier(u)) token = u.text;
          else if (
            ts.isCallExpression(u) &&
            ts.isIdentifier(u.expression) &&
            u.expression.text === "impersonationGuard" &&
            u.arguments.length === 1 &&
            ts.isIdentifier(u.arguments[0]) &&
            u.arguments[0].text === "supportRecorder"
          )
            token = IMPERSONATION_TOKEN;
          if (token === null || !(token in MIDDLEWARES))
            blockers.push(`middleware ${el.getText(sf)} is not one the generator knows`);
          else tokens.push(token);
        }
      decl.middlewares = tokens;
      const doc = docOf(ts, sf, serviceStmt).doc;
      if (doc === null) {
        decl.summary = `${name} service.`;
        notes.push(
          "encore.service.ts has no doc comment: the summary is defaulted to the service name",
        );
      } else decl.summary = doc;
      if (sawSecret !== sawProof)
        blockers.push(
          "encore.service.ts has half of the edge proof block (secret without registerEdgeProof, or the reverse)",
        );
      if (sawSecret && sawProof) decl.edgeProof = true;
    }
  }

  // ---- db.ts + orm.ts
  const dbText = read("db.ts");
  const ormText = read("orm.ts");
  const dbWhy = [];
  let dbName = null;
  if (dbText === undefined) dbWhy.push("db.ts does not exist");
  else {
    const dsf = parse(ts, dbText, "db.ts");
    const init = exportedConst(ts, dsf, "db");
    const call = init && unwrap(ts, init);
    const rest = body(ts, dsf).filter((st) => st !== exportedConstStatement(ts, dsf, "db"));
    if (
      !call ||
      !ts.isNewExpression(call) ||
      !ts.isIdentifier(call.expression) ||
      call.expression.text !== "SQLDatabase"
    )
      dbWhy.push("db.ts is not `new SQLDatabase(...)`");
    else {
      const opts = call.arguments?.[1] && unwrap(ts, call.arguments[1]);
      const props = opts && ts.isObjectLiteralExpression(opts) ? objProps(ts, opts) : null;
      dbName = str(ts, call.arguments?.[0]);
      if (
        !dbName ||
        !props ||
        props.size !== 1 ||
        str(ts, props.get("migrations")) !== "./migrations"
      )
        dbWhy.push('db.ts has options other than migrations: "./migrations"');
      if (rest.length) dbWhy.push("db.ts has more than the database");
    }
  }
  let entities = null;
  if (ormText === undefined) dbWhy.push("orm.ts does not exist");
  else {
    const osf = parse(ts, ormText, "orm.ts");
    const init = exportedConst(ts, osf, "getOrm");
    const call = init && unwrap(ts, init);
    const rest = body(ts, osf).filter((st) => st !== exportedConstStatement(ts, osf, "getOrm"));
    if (
      !call ||
      !ts.isCallExpression(call) ||
      !ts.isIdentifier(call.expression) ||
      call.expression.text !== "serviceOrm"
    )
      dbWhy.push("orm.ts is not `serviceOrm({...})`");
    else {
      const o = call.arguments[0] && unwrap(ts, call.arguments[0]);
      const props = o && ts.isObjectLiteralExpression(o) ? objProps(ts, o) : null;
      if (!props || [...props.keys()].sort().join(",") !== "connectionString,entities")
        dbWhy.push("orm.ts has options other than connectionString and entities");
      else {
        const cs = unwrap(ts, props.get("connectionString"));
        if (
          !(
            ts.isArrowFunction(cs) &&
            cs.getText(osf).replace(/\s+/g, "") === "()=>db.connectionString"
          )
        )
          dbWhy.push("orm.ts connection string is not `db.connectionString`");
        const list = (arr) =>
          arr &&
          ts.isArrayLiteralExpression(arr) &&
          arr.elements.every((e) => ts.isIdentifier(unwrap(ts, e)))
            ? arr.elements.map((e) => unwrap(ts, e).text)
            : null;
        const ent = unwrap(ts, props.get("entities"));
        if (ts.isArrayLiteralExpression(ent)) entities = list(ent);
        else if (ts.isIdentifier(ent)) {
          const etext = read("entities.ts");
          const esf = etext === undefined ? null : parse(ts, etext, "entities.ts");
          const v = esf && exportedConst(ts, esf, ent.text);
          entities = v ? list(unwrap(ts, v)) : null;
        }
        if (!entities) dbWhy.push("the entity list of orm.ts is not a literal list of names");
      }
      if (rest.length) dbWhy.push("orm.ts has more than the orm");
    }
  }
  if (!dbWhy.length && dbName && entities)
    decl.database = { name: dbName, migrations: "./migrations", entities };
  else if (dbText !== undefined || ormText !== undefined) {
    byHand.push("db.ts", "orm.ts");
    notes.push(`db.ts and orm.ts stay by hand: ${dbWhy.join("; ") || "no entities"}`);
  }

  // ---- cache.ts
  const cacheText = read("cache.ts");
  if (cacheText !== undefined && decl.name) {
    const csf = parse(ts, cacheText, "cache.ts");
    const init = exportedConst(ts, csf, "idempotencyStore");
    const call = init && unwrap(ts, init);
    const rest = body(ts, csf).filter(
      (st) => st !== exportedConstStatement(ts, csf, "idempotencyStore"),
    );
    let hours = null;
    if (
      call &&
      ts.isNewExpression(call) &&
      ts.isIdentifier(call.expression) &&
      call.expression.text === "StructKeyspace" &&
      call.arguments?.length === 2
    ) {
      const o = unwrap(ts, call.arguments[1]);
      const props = ts.isObjectLiteralExpression(o) ? objProps(ts, o) : null;
      const exp = props?.get("defaultExpiry") && unwrap(ts, props.get("defaultExpiry"));
      const h =
        exp &&
        ts.isCallExpression(exp) &&
        ts.isIdentifier(exp.expression) &&
        exp.expression.text === "expireInHours" &&
        exp.arguments.length === 1
          ? unwrap(ts, exp.arguments[0])
          : null;
      if (
        props &&
        props.size === 2 &&
        str(ts, props.get("keyPattern")) === `${decl.name}/idem/:tenant/:op/:key` &&
        h &&
        ts.isNumericLiteral(h) &&
        Number.isInteger(Number(h.text)) &&
        Number(h.text) >= 1 &&
        !rest.length &&
        ts.isIdentifier(unwrap(ts, call.arguments[0])) &&
        unwrap(ts, call.arguments[0]).text === "cluster"
      )
        hours = Number(h.text);
    }
    if (hours) decl.idempotency = { keyspace: "idempotencyStore", hours };
    else {
      byHand.push("cache.ts");
      notes.push(
        exportsOf(ts, cacheText, "cache.ts").names.has("idempotencyStore")
          ? "cache.ts stays by hand (not the standard idempotency keyspace)"
          : "cache.ts has no idempotencyStore",
      );
    }
  } else if (cacheText === undefined) notes.push("no cache.ts: a write needs an idempotencyStore");

  // ---- audit-publish.ts
  const auditText = read("audit-publish.ts");
  if (auditText !== undefined) {
    const { names } = exportsOf(ts, auditText, "audit-publish.ts");
    const recorders = RECORDERS.filter((r) => names.has(r));
    const onlyRecorders = [...names].every((n) => RECORDERS.includes(n));
    const normal = auditText.replace(/\s+/g, " ");
    const publishOk = /auditRecorded\.publish\(auditMessage\(a, tenantId, input\)\)/.test(normal);
    const systemOk =
      !names.has("recordSystemAudit") ||
      (normal.includes('dedupeKey: input.dedupeKey ?? newPublicId("event")') &&
        normal.includes('role: "system"') &&
        normal.includes("idempotencyKey: null"));
    if (names.has("recordAudit") && onlyRecorders && publishOk && systemOk)
      decl.audit = { recorders };
    else {
      byHand.push("audit-publish.ts");
      notes.push(
        "audit-publish.ts stays by hand (more than the two standard recorders, or a variant of them)",
      );
    }
  }

  // ---- erasure.ts
  const erasureText = read("erasure.ts");
  if (erasureText !== undefined && decl.name) {
    const { names } = exportsOf(ts, erasureText, "erasure.ts");
    const esf = parse(ts, erasureText, "erasure.ts");
    let ok = names.size === 2 && names.has("onTenantErasure") && names.has("_tenantErasure");
    let word = null;
    let handleArgs = 0;
    let subName = null;
    (function walk(n) {
      if (
        ts.isCallExpression(n) &&
        ts.isIdentifier(n.expression) &&
        n.expression.text === "handleTenantErasure"
      ) {
        handleArgs = n.arguments.length;
        word = str(ts, n.arguments[1]);
      }
      if (
        ts.isNewExpression(n) &&
        ts.isIdentifier(n.expression) &&
        n.expression.text === "Subscription"
      )
        subName = str(ts, n.arguments?.[1]);
      ts.forEachChild(n, walk);
    })(esf);
    ok = ok && handleArgs === 4 && word !== null && subName === `${word}-tenant-erasure`;
    const fn = esf.statements.find(
      (st) => ts.isFunctionDeclaration(st) && st.name?.text === "onTenantErasure",
    );
    // The generated file is imports, the handler and the subscription, and the handler's whole body is
    // `return handleTenantErasure(...)`. Anything more (work after the call, a second statement, another
    // top-level declaration) is erasure work the template would drop, so the file stays by hand.
    const handlerBody = fn?.body?.statements ?? [];
    const only =
      handlerBody.length === 1 && ts.isReturnStatement(handlerBody[0])
        ? handlerBody[0].expression
        : undefined;
    ok =
      ok &&
      only !== undefined &&
      ts.isCallExpression(only) &&
      ts.isIdentifier(only.expression) &&
      only.expression.text === "handleTenantErasure" &&
      esf.statements.every(
        (st) =>
          ts.isImportDeclaration(st) ||
          st === fn ||
          (ts.isVariableStatement(st) &&
            st.declarationList.declarations.length === 1 &&
            st.declarationList.declarations[0].name.getText(esf) === "_tenantErasure"),
      );
    if (ok) {
      const ranges = (fn && ts.getLeadingCommentRanges(erasureText, fn.getFullStart())) ?? [];
      const c = [...ranges].reverse().find((r) => erasureText.startsWith("/*", r.pos));
      let summary;
      if (c) {
        const inner = erasureText.slice(
          c.pos + (erasureText.startsWith("/**", c.pos) ? 3 : 2),
          c.end - 2,
        );
        const lines = inner.split("\n").map((l) => l.replace(/^\s*\* ?/, "").replace(/\s+$/, ""));
        while (lines.length && lines[0] === "") lines.shift();
        while (lines.length && lines.at(-1) === "") lines.pop();
        summary = lines.join("\n");
      } else {
        summary = `${word}'s part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md).`;
        notes.push("erasure.ts has no block comment: the erasure summary is defaulted");
      }
      decl.erasure = { mode: "standard", summary, ...(word !== decl.name ? { name: word } : {}) };
    } else {
      decl.erasure = { mode: "hand" };
      notes.push("erasure.ts stays by hand (not the standard two-export shape)");
    }
  }

  // ---- topics (hand-written resources, only checked to exist)
  const topics = [];
  for (const f of files) {
    if (
      !f.endsWith(".ts") ||
      f.endsWith(".test.ts") ||
      f.endsWith(".d.ts") ||
      f === "service.declaration.ts"
    )
      continue;
    const text = read(f);
    if (text === undefined || !/\bnew Topic\b/.test(text)) continue;
    const tsf = parse(ts, text, f);
    for (const st of tsf.statements) {
      if (!(ts.isVariableStatement(st) && isExported(ts, st))) continue;
      for (const d of st.declarationList.declarations) {
        const init = d.initializer && unwrap(ts, d.initializer);
        if (
          ts.isIdentifier(d.name) &&
          init &&
          ts.isNewExpression(init) &&
          ts.isIdentifier(init.expression) &&
          init.expression.text === "Topic"
        ) {
          const tn = str(ts, init.arguments?.[0]);
          if (tn)
            topics.push({
              name: tn,
              export: d.name.text,
              file: `../../../../scripts/codemod/codemods/to-declaration.script${f.replace(/\.ts$/, "")}`,
            });
        }
      }
    }
  }
  if (topics.length) decl.resources = { topics };

  void id;
  return { blockers, byHand, notes, decl };
}
