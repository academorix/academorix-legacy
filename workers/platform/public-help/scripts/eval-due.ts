/**
 * Whether the retrieval eval must run again (ACA-2994): builds the corpus as `corpus:build` does,
 * takes its manifest (pages and chunks per locale, a content hash, the query set's hash) and
 * compares it with the manifest the last eval recorded in `eval/last-eval.json`. Fails with the one
 * command to run when a locale is added or removed, the pages or chunks move by more than 20%, a
 * locale's pages by more than 30%, or the query set changed (eval/manifest.ts holds the rules).
 *
 *   pnpm --filter @academorix/public-help-worker eval:due
 *   pnpm academorix check public-help-eval                       the same, from the repository root
 *   pnpm --filter @academorix/public-help-worker eval:due -- --json            print the manifest
 *   pnpm --filter @academorix/public-help-worker eval:due -- --write-baseline  only when no record
 *
 * `--write-baseline` writes the current manifest with no scores ("eval not yet recorded") and
 * refuses when a record exists: a baseline never replaces an eval. Needs no secret and no network.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  EVAL_RECORD_PATH,
  NOT_RECORDED,
  checkEvalDue,
  corpusManifest,
  type EvalRecord,
} from "../eval/manifest";
import { evalQueries } from "../eval/queries";
import { buildCorpus } from "../src/corpus";
import { PUBLIC_LOCALES } from "../src/locales";
import { collectPublicPages } from "./corpus-pages";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, "..");
const root = resolve(here, "../../../..");
const recordFile = join(pkg, EVAL_RECORD_PATH);
const shown = relative(root, recordFile);
const argv = process.argv.slice(2);

const corpus = buildCorpus(collectPublicPages(root));
const current = corpusManifest(corpus.objects, evalQueries(PUBLIC_LOCALES));

if (argv.includes("--json")) {
  process.stdout.write(`${JSON.stringify(current, null, 2)}\n`);
  process.exit(0);
}

if (argv.includes("--write-baseline")) {
  if (existsSync(recordFile)) {
    process.stderr.write(
      `public-help eval: ${shown} exists; a baseline is written only when no record exists (an eval run rewrites it)\n`,
    );
    process.exit(1);
  }
  const record: EvalRecord = {
    manifest: current,
    eval: null,
    note: `${NOT_RECORDED}: baseline manifest of the corpus when the check was added; the next eval:retrieval run replaces this file`,
  };
  writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`);
  process.stdout.write(`wrote ${shown} (${current.pages} pages, ${current.chunks} chunks)\n`);
  process.exit(0);
}

let raw: unknown = null;
if (existsSync(recordFile)) {
  try {
    raw = JSON.parse(readFileSync(recordFile, "utf8"));
  } catch {
    raw = { unreadable: true };
  }
}
const result = checkEvalDue(raw, current, shown);
(result.ok ? process.stdout : process.stderr).write(`${result.message}\n`);
process.exit(result.ok ? 0 : 1);
