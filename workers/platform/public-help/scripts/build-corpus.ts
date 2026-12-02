/**
 * Build the public help corpus for the R2 bucket that AI Search indexes (ADR 0083 A1). The pages
 * come from corpus-pages.ts (the help-corpus generator's sources and filters: the landing's
 * published pages, the Help Centre in every language it exists in, legal and privacy pages as a
 * title and a link only); src/corpus.ts then refuses any page outside the corpus locales
 * (`CORPUS_LOCALES`: en and ar, ADR 0083 A2 corpus rule), outside the allow-list or carrying
 * personal data.
 *
 *   pnpm --filter @academorix/public-help-worker corpus:build -- --out <empty folder>
 *
 * Writes `<out>/<key>` for every object and `<out>/manifest.json` (keys, URLs, refusals, and the
 * eval manifest: pages and chunks per locale, a content hash, the query set's hash, the same one
 * `eval:due` compares with eval/last-eval.json, ACA-2994); uploads nothing. The upload to R2 is an apply step (README.md). Needs no secret and no network.
 */
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { corpusManifest } from "../eval/manifest";
import { evalQueries } from "../eval/queries";
import { buildCorpus } from "../src/corpus";
import { PUBLIC_LOCALES } from "../src/locales";
import { collectPublicPages } from "./corpus-pages";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../..");

const outArg = process.argv.indexOf("--out");
const out = outArg > 0 ? process.argv[outArg + 1] : undefined;
if (!out) {
  process.stderr.write("usage: build-corpus.ts --out <empty folder>\n");
  process.exit(2);
}
const outDir = resolve(out);
mkdirSync(outDir, { recursive: true });
if (readdirSync(outDir).length) {
  process.stderr.write(`${outDir} is not empty; give a fresh folder\n`);
  process.exit(2);
}

const corpus = buildCorpus(collectPublicPages(root));
for (const o of corpus.objects) {
  const file = join(outDir, o.key);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, o.body);
}
writeFileSync(
  join(outDir, "manifest.json"),
  `${JSON.stringify(
    {
      objects: corpus.objects.map(({ key, url, title, locale, source, linkOnly, body }) => ({
        key,
        url,
        title,
        locale,
        source,
        linkOnly,
        bytes: Buffer.byteLength(body),
      })),
      refused: corpus.refused,
      evalManifest: corpusManifest(corpus.objects, evalQueries(PUBLIC_LOCALES)),
    },
    null,
    2,
  )}\n`,
);
process.stdout.write(
  `wrote ${corpus.objects.length} objects to ${outDir} (${corpus.refused.length} refused; see manifest.json)\n`,
);
