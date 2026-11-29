// Turning an analysed endpoint into plain functions (the handler, and `prepare` / `before` when the body
// had steps outside the transaction) and editing the source file: the `export const NAME = api(...)`
// statement is replaced by those functions, the types the declaration names are exported, the kit's
// context types are imported and the imports the wrapper code used (guard, withTenant, ...) are dropped
// when nothing else in the file uses them. Edits are made on the text, so every comment inside the
// moved code survives; the repository's oxfmt formats the result afterwards.
import { posix } from "node:path";
import { topReturns, usesName } from "./analyse.function.mjs";

/** The imports only the wrapper code used; removed from a file when nothing else in it mentions them. */
export const WRAPPER_NAMES = new Set([
  "api",
  "guard",
  "tenantCaller",
  "requirePermission",
  "withTenant",
  "getOrm",
  "idempotent",
  "idempotencyActor",
  "recordAudit",
  "idempotencyStore",
  "Header",
  "Query",
]);

/** Apply `[start, end, text]` edits (non-overlapping) to `text`. */
export function applyEdits(text, edits) {
  let out = text;
  for (const [a, b, t] of [...edits].sort((x, y) => y[0] - x[0]))
    out = out.slice(0, a) + t + out.slice(b);
  return out;
}

/** The text of a node with the comments that lead it. */
const full = (sf, n) => sf.text.slice(n.getFullStart(), n.end).replace(/^\s*\n/, "");

/** Relative path from a file of the service (`rel`, inside the service folder) to `services/<name>`. */
export function toServices(serviceId, rel, name) {
  const dirDepth = posix.dirname(rel) === "." ? 0 : posix.dirname(rel).split("/").length;
  return `${"../".repeat(serviceId.split("/").length + dirDepth)}${name}`;
}

// ---- the functions -------------------------------------------------------------------------------

/** The text of the functions that replace one endpoint: `prepare`, `before`, then the handler. */
export function functionsFor(ts, plan) {
  const sf = plan.sf;
  const out = [];
  const reqNames = plan.reqPattern ? plan.reqPatternNames : plan.reqName ? [plan.reqName] : [];
  const usesReq = (nodes) => reqNames.some((n) => nodes.some((x) => usesName(ts, x, n)));
  const patternLine = (nodes) =>
    plan.reqPattern && usesReq(nodes) ? `const ${plan.reqPattern} = ${plan.reqName};` : "";
  const reqParam = (nodes, force) =>
    plan.reqText === null
      ? null
      : `${usesReq(nodes) || force ? plan.reqName : `_${plan.reqName}`}: ${plan.reqText}`;

  // prepare: (a?, req?) => values the handler needs
  if (plan.prepare) {
    const p = plan.prepare;
    const needsA = p.nodes.some((n) => usesName(ts, n, plan.aName));
    const params = [
      needsA ? `${plan.aName}: ActionContext["a"]` : null,
      reqParam(p.nodes, false),
    ].filter(Boolean);
    const body = p.nodes.map((n) => full(sf, n)).join("\n");
    const ret = p.used.length ? `return { ${p.used.join(", ")} };` : "";
    out.push(
      `/** Input checks of \`${plan.name}\`: the generated wrapper runs them ${p.phase ? "before the permission check" : "after the permission check"}. */\nexport ${p.async ? "async " : ""}function ${p.name}(${params.join(", ")}) {\n${patternLine(p.nodes)}\n${body}\n${ret}\n}`,
    );
  }
  // before: (a, req) => values the transaction needs, run inside the replay
  if (plan.before) {
    const b = plan.before;
    const needsA = b.nodes.some((n) => usesName(ts, n, plan.aName));
    const params = [
      `${needsA ? plan.aName : `_${plan.aName}`}: ActionContext["a"]`,
      reqParam(b.nodes, true),
    ].filter(Boolean);
    const body = b.nodes.map((n) => full(sf, n)).join("\n");
    const ret = b.used.length ? `return { ${b.used.join(", ")} };` : "";
    out.push(
      `/** The steps of \`${plan.name}\` that run inside the replay and before the transaction. */\nexport async function ${b.name}(${params.join(", ")}) {\n${patternLine(b.nodes)}\n${body}\n${ret}\n}`,
    );
  }
  out.push(handlerFor(ts, plan, reqNames));
  const audited = plan.kind === "action" && plan.auditAction !== null;
  const outType = `Awaited<ReturnType<typeof ${plan.handlerName}>>${audited ? '["out"]' : ""}`;
  // afterCommit: (a, req, out) => Promise<void>, between the commit and the audit line
  if (plan.afterCommit) {
    const c = plan.afterCommit;
    const body = c.nodes.map((n) => full(sf, n)).join("\n");
    const aN = c.caller ? plan.aName : `_${plan.aName}`;
    const rN = c.request ? plan.reqName : `_${plan.reqName}`;
    const oN = c.nodes.some((n) => usesName(ts, n, c.outName)) ? c.outName : `_${c.outName}`;
    out.push(
      `/** What \`${plan.name}\` does between the commit and the audit line, inside the replay. */\nexport async function ${c.name}(${aN}: ActionContext["a"], ${rN}: ${plan.reqText}, ${oN}: ${outType}): Promise<void> {\n${patternLine(c.nodes)}\n${body}\n}`,
    );
  }
  // finish: (out, a?, req?) => the response, after the transaction and the audit line, inside the replay
  if (plan.finish) {
    const f = plan.finish;
    const body = f.nodes.map((n) => full(sf, n)).join("\n");
    const oN = f.outName ?? "out";
    const params = [
      `${oN}: ${outType}`,
      f.caller ? `${plan.aName}: ActionContext["a"]` : null,
      f.request ? `${plan.reqName}: ${plan.reqText}` : null,
    ].filter(Boolean);
    out.push(
      `/** What \`${plan.name}\` does after the transaction${audited ? " and the audit line" : ""}: its answer is the response. */\nexport async function ${f.name}(${params.join(", ")}): Promise<${plan.resText}> {\n${f.request ? patternLine(f.nodes) : ""}\n${body}\n}`,
    );
  }
  return out.join("\n\n");
}

function handlerFor(ts, plan, reqNames) {
  const sf = plan.sf;
  const { tx } = plan;
  const audited = plan.kind === "action" && plan.auditAction !== null;
  const handlerNodes = tx.block ? tx.statements : [tx.cb.body];
  const auditText = plan.auditProps ? plan.auditProps.join(",\n") : "";
  const mentions = (name) =>
    handlerNodes.some((n) => usesName(ts, n, name)) ||
    (audited && new RegExp(`\\b${name}\\b`).test(auditText));
  const usesA = mentions(plan.aName);
  const usesEm = mentions(plan.emName);
  const ctxParts = [
    usesA ? (plan.aName === "a" ? "a" : `a: ${plan.aName}`) : null,
    usesEm ? (plan.emName === "em" ? "em" : `em: ${plan.emName}`) : null,
  ].filter(Boolean);
  const ctx = ctxParts.length ? `{ ${ctxParts.join(", ")} }: ActionContext` : "_ctx: ActionContext";

  const later = Boolean(plan.prepare) || Boolean(plan.before);
  const reqUsed = reqNames.some((n) => mentions(n));
  const params = [ctx];
  if (plan.reqText !== null)
    params.push(`${reqUsed || later ? plan.reqName : `_${plan.reqName}`}: ${plan.reqText}`);
  if (plan.prepare) {
    const t = plan.prepare.async
      ? `Awaited<ReturnType<typeof ${plan.prepare.name}>>`
      : `ReturnType<typeof ${plan.prepare.name}>`;
    // the wrapper always passes what `prepare` answers, so the handler always has the parameter
    params.push(
      plan.prepare.used.length ? `{ ${plan.prepare.used.join(", ")} }: ${t}` : `_prepared: ${t}`,
    );
  }
  if (plan.before) {
    const t = `Awaited<ReturnType<typeof ${plan.before.name}>>`;
    params.push(
      plan.before.used.length ? `{ ${plan.before.used.join(", ")} }: ${t}` : `_early: ${t}`,
    );
  }

  // the body
  const pattern =
    plan.reqPattern && reqNames.some((n) => mentions(n))
      ? `const ${plan.reqPattern} = ${plan.reqName};`
      : "";
  let body;
  let returns;
  if (tx.block) {
    const stmts = tx.statements;
    const start = stmts.length ? stmts[0].getFullStart() : tx.block.getStart(sf) + 1;
    const end = tx.block.end - 1;
    let inner = sf.text.slice(start, end);
    if (audited) {
      const out = plan.outName ?? "out";
      const rets = topReturns(ts, tx.block);
      const lastStmt = stmts.at(-1);
      const clash = stmts.some(
        (s) =>
          ts.isVariableStatement(s) &&
          s.declarationList.declarations.some(
            (d) => ts.isIdentifier(d.name) && d.name.text === out,
          ),
      );
      if (rets.length === 1 && rets[0] === lastStmt && !clash) {
        const r = rets[0];
        const expr = r.expression
          ? sf.text.slice(r.expression.getStart(sf), r.expression.end)
          : "undefined";
        const a = r.getStart(sf) - start;
        const b = r.end - start;
        inner = `${inner.slice(0, a)}const ${out} = ${expr};${inner.slice(b)}`;
        body = inner;
      } else body = `const ${out} = await (async () => {${inner}})();`;
    } else body = inner;
  } else {
    const expr = sf.text.slice(tx.cb.body.getStart(sf), tx.cb.body.end);
    body = audited ? `const ${plan.outName ?? "out"} = ${expr};` : `return ${expr};`;
  }
  if (audited) {
    const out = plan.outName ?? "out";
    returns = `return { out${out === "out" ? "" : `: ${out}`}, audit: { ${auditText} } };`;
  } else returns = "";
  const ret = audited ? `Promise<ActionResult<${plan.resText}>>` : `Promise<${plan.resText}>`;
  // with `finish` or `afterCommit` the transaction's result is not the response: the type is inferred
  const annotation = plan.finish || plan.afterCommit ? "" : `: ${ret}`;
  return `/** The body of \`${plan.name}\`: the generated wrapper does the session, the permission, ${plan.kind === "action" ? "the replay, " : ""}the transaction${audited ? " and the audit line" : ""}. */\nexport async function ${plan.handlerName}(\n${params.join(",\n")},\n)${annotation} {\n${pattern}\n${body}\n${returns}\n}`;
}

// ---- editing a source file --------------------------------------------------------------------------

/**
 * The new text of a source file once its `declared` endpoints (analysis entries with a plan) are functions.
 * `kitSpec` is the specifier of `lib/kit/action` from this file. Returns `{ text, exportedTypes }`.
 */
export function rewriteSource(ts, { sf, declared, kitSpec, localTypes }) {
  const edits = [];
  let needResult = false;
  for (const e of declared) {
    const p = e.plan;
    edits.push([p.docStart, p.stmtEnd, functionsFor(ts, p)]);
    if (p.kind === "action" && p.auditAction !== null && !p.finish && !p.afterCommit)
      needResult = true;
  }
  // the local types a declaration names must be exported
  const exportedTypes = [];
  for (const n of localTypes) {
    const t = sf.statements.find(
      (st) =>
        (ts.isInterfaceDeclaration(st) ||
          ts.isTypeAliasDeclaration(st) ||
          ts.isEnumDeclaration(st) ||
          ts.isClassDeclaration(st)) &&
        st.name?.text === n,
    );
    if (t && !t.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      edits.push([t.getStart(sf), t.getStart(sf), "export "]);
      exportedTypes.push(n);
    }
  }
  // the kit's context types, after the last import
  const imports = sf.statements.filter((st) => ts.isImportDeclaration(st));
  const at = imports.length ? imports.at(-1).end : 0;
  const names = needResult ? "ActionContext, ActionResult" : "ActionContext";
  edits.push([
    at,
    at,
    `${imports.length ? "\n" : ""}import type { ${names} } from ${JSON.stringify(kitSpec)};${imports.length ? "" : "\n"}`,
  ]);
  return { text: applyEdits(sf.text, edits), exportedTypes };
}

/** Drop wrapper imports nothing else in the file mentions. Works on text; returns the new text. */
export function dropUnusedWrapperImports(ts, text, file = "x.ts") {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const mentioned = new Set();
  (function walk(n) {
    if (ts.isImportDeclaration(n)) return;
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const isProp =
        (ts.isPropertyAccessExpression(p) && p.name === n) ||
        (ts.isPropertyAssignment(p) && p.name === n) ||
        (ts.isQualifiedName(p) && p.right === n);
      if (!isProp) mentioned.add(n.text);
    }
    ts.forEachChild(n, walk);
  })(sf);
  const edits = [];
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause) continue;
    const c = st.importClause;
    const nb = c.namedBindings;
    if (!nb || !ts.isNamedImports(nb)) continue;
    const keep = nb.elements.filter(
      (el) => !(WRAPPER_NAMES.has(el.name.text) && !mentioned.has(el.name.text)),
    );
    if (keep.length === nb.elements.length) continue;
    if (keep.length === 0 && !c.name) {
      // the whole statement, and the line break after it
      let end = st.end;
      if (text[end] === "\n") end++;
      edits.push([st.getFullStart() === 0 ? st.getStart(sf) : st.getStart(sf), end, ""]);
    } else {
      const spec = st.moduleSpecifier.getText(sf);
      const named = keep.length ? `{ ${keep.map((el) => el.getText(sf)).join(", ")} }` : "";
      const head = [c.name ? c.name.text : null, named || null].filter(Boolean).join(", ");
      edits.push([
        st.getStart(sf),
        st.end,
        `import ${c.isTypeOnly ? "type " : ""}${head} from ${spec};`,
      ]);
    }
  }
  return applyEdits(text, edits);
}
