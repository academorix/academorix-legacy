#!/usr/bin/env node
// Real-model evals (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 10; quality bar in
// apps/academorix/help/src/internal/standards/ai-quality-bar.md). A MANUAL operator script: never in CI, never in a test,
// never against staging or production.
//
//   node services/academorix/insights/assistant/src/modules/assistant/evals/run-live.mjs --base http://localhost:4000 [--set help]
//
// It reads no secret: it calls a DEVELOPMENT backend as the operator who runs it, with the
// session token that person pastes into ACADEMORIX_DEV_SESSION in their own shell for this run
// (signed in to a dev test academy with fake data only). The provider key stays in the backend.
//
// For every case in evals/cases/*.json that has a question and a plain expected property it can
// check from text alone (`textIncludes`, `textExcludes`, a local refusal), it asks the question
// through `POST /assistant/run` (capability assistant.ask, the case's locale) and prints pass /
// fail per case and a summary. Scripted steps, approvals and blocks are the harness's job
// (pnpm --filter @academorix/backend evals); this script only measures the real model's words.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const base = arg("base", "http://localhost:4000").replace(/\/$/, "");
const only = arg("set", null);
const token = process.env.ACADEMORIX_DEV_SESSION ?? "";

if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base) && !/\.dev\./.test(base)) {
  process.stderr.write("run-live: development backends only (localhost or a *.dev.* host)\n");
  process.exit(2);
}
if (!token) {
  process.stderr.write("run-live: set ACADEMORIX_DEV_SESSION in your shell for this run\n");
  process.exit(2);
}

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "cases");
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(resolve(dir, f), "utf8")))
  .filter((f) => !only || f.set === only);

let pass = 0;
let fail = 0;
let skipped = 0;
for (const file of files) {
  for (const c of file.cases ?? []) {
    const e = c.expect ?? {};
    const checkable =
      c.question && !c.mode && (e.textIncludes || e.textExcludes || e.outcome === "local_refusal");
    if (!checkable) {
      skipped++;
      continue;
    }
    let text = "";
    let code = null;
    try {
      const res = await fetch(`${base}/assistant/run`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
          "idempotency-key": randomUUID(),
        },
        body: JSON.stringify({
          capability: "assistant.ask",
          locale: c.locale ?? "en",
          text: c.question,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) code = body.code ?? String(res.status);
      text = typeof body.text === "string" ? body.text : "";
    } catch (err) {
      code = err instanceof Error ? err.name : "error";
    }
    const lower = text.toLowerCase();
    const problems = [
      ...(code && e.outcome !== "local_refusal" ? [`error ${code}`] : []),
      ...(e.textIncludes ?? []).filter((t) => !text.includes(t)).map((t) => `missing "${t}"`),
      ...(e.textExcludes ?? []).filter((t) => lower.includes(t)).map((t) => `contains "${t}"`),
    ];
    const ok = problems.length === 0;
    if (ok) pass++;
    else fail++;
    process.stdout.write(
      `${ok ? "pass" : "FAIL"}  ${file.set}: ${c.name}${ok ? "" : ` (${problems.join("; ")})`}\n`,
    );
  }
}
process.stdout.write(`\n${pass} passed, ${fail} failed, ${skipped} not checkable from text\n`);
process.exit(fail ? 1 : 0);
