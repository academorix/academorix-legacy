// Pins the frontends.yml deploy job's branch rule (owner, 3 Dec 2026, FIG-88: "Yes: frontends.yml may deploy
// staging from the development branch (dispatch only)"): a manual dispatch with env=staging on development
// deploys staging; a push to development never deploys; production stays main-only. The job's `if:` is
// evaluated here with a small evaluator for the GitHub expression subset it uses (&&, ||, !, ==, !=,
// parentheses, string literals, contexts and cancelled()).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..", "..", "..");
const wf = parse(readFileSync(join(repo, ".github", "workflows", "frontends.yml"), "utf8"));
const condition = String(wf.jobs.deploy.if);

/** Splits a GitHub expression into tokens. */
function tokens(src) {
  const out = [];
  const rx = /\s*(?:('(?:[^']|'')*')|(&&|\|\||==|!=|!|\(|\))|([A-Za-z_][\w.-]*))/y;
  let i = 0;
  while (i < src.length) {
    if (/^\s*$/.test(src.slice(i))) break;
    rx.lastIndex = i;
    const m = rx.exec(src);
    if (!m) throw new Error(`cannot read the expression at: ${src.slice(i, i + 30)}`);
    if (m[1] !== undefined) out.push({ t: "str", v: m[1].slice(1, -1).replace(/''/g, "'") });
    else if (m[2] !== undefined) out.push({ t: "op", v: m[2] });
    else out.push({ t: "id", v: m[3] });
    i = rx.lastIndex;
  }
  return out;
}

/** Evaluates the expression against a context (GitHub's && / || return an operand). */
function evaluate(src, ctx) {
  const ts = tokens(src);
  let k = 0;
  const peek = () => ts[k];
  const take = (v) => {
    const x = ts[k];
    if (v && (!x || x.v !== v)) throw new Error(`expected ${v}`);
    k++;
    return x;
  };
  const truthy = (v) => v !== null && v !== undefined && v !== false && v !== "" && v !== 0;
  const lookup = (path) =>
    path.split(".").reduce((o, key) => (o == null ? null : (o[key] ?? null)), ctx);
  function primary() {
    const x = peek();
    if (!x) throw new Error("unexpected end");
    if (x.v === "(") {
      take("(");
      const v = or();
      take(")");
      return v;
    }
    if (x.v === "!") {
      take("!");
      return !truthy(primary());
    }
    if (x.t === "str") return take().v;
    take();
    if (peek()?.v === "(") {
      take("(");
      take(")");
      if (x.v === "cancelled") return false;
      throw new Error(`unknown function ${x.v}`);
    }
    return lookup(x.v);
  }
  function cmp() {
    let a = primary();
    while (peek()?.v === "==" || peek()?.v === "!=") {
      const op = take().v;
      const b = primary();
      const eq = String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase();
      a = op === "==" ? eq : !eq;
    }
    return a;
  }
  function and() {
    let a = cmp();
    while (peek()?.v === "&&") {
      take();
      const b = cmp();
      a = truthy(a) ? b : a;
    }
    return a;
  }
  function or() {
    let a = and();
    while (peek()?.v === "||") {
      take();
      const b = and();
      a = truthy(a) ? a : b;
    }
    return a;
  }
  const v = or();
  if (k !== ts.length) throw new Error("trailing tokens");
  return truthy(v);
}

/** The deploy job's verdict for one trigger. */
const deploys = ({ event, ref, env = null, target = null, approved = false }) =>
  evaluate(condition, {
    github: { event_name: event, ref },
    inputs: { env, target },
    needs: {
      "box-gate": { result: "success" },
      "approve-production": { result: approved ? "success" : "skipped" },
    },
  });

test("frontends.yml deploy: a dispatch with env=staging on development deploys staging", () => {
  assert.equal(
    deploys({ event: "workflow_dispatch", ref: "refs/heads/development", env: "staging" }),
    true,
  );
});

test("frontends.yml deploy: a push to development never deploys", () => {
  assert.equal(deploys({ event: "push", ref: "refs/heads/development" }), false);
});

test("frontends.yml deploy: production never deploys from development, even approved", () => {
  assert.equal(
    deploys({ event: "workflow_dispatch", ref: "refs/heads/development", env: "prod" }),
    false,
  );
  assert.equal(
    deploys({
      event: "workflow_dispatch",
      ref: "refs/heads/development",
      env: "prod",
      approved: true,
    }),
    false,
  );
});

test("frontends.yml deploy: a dispatch without env on development does not deploy", () => {
  assert.equal(deploys({ event: "workflow_dispatch", ref: "refs/heads/development" }), false);
});

test("frontends.yml deploy: main keeps its rules (staging on push, production only approved)", () => {
  assert.equal(deploys({ event: "push", ref: "refs/heads/main" }), true);
  assert.equal(deploys({ event: "workflow_dispatch", ref: "refs/heads/main", env: "prod" }), false);
  assert.equal(
    deploys({ event: "workflow_dispatch", ref: "refs/heads/main", env: "prod", approved: true }),
    true,
  );
  assert.equal(
    deploys({ event: "workflow_dispatch", ref: "refs/heads/main", env: "staging", target: "edge" }),
    false,
  );
});

test("frontends.yml deploy: dev still comes only from integrate/launch", () => {
  assert.equal(deploys({ event: "push", ref: "refs/heads/integrate/launch" }), true);
  assert.equal(
    deploys({ event: "workflow_dispatch", ref: "refs/heads/development", env: "dev" }),
    false,
  );
});
