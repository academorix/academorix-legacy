/**
 * Republish the legal documents from the repo: brings the dataset's copies of the terms, privacy
 * policy, DPA, cookie policy, delete-account page and the /legal index (English, Arabic, Russian)
 * in line with what the site serves from `apps/academorix/help/src/internal/policies/legal/v1.0.1` (`./legal-republish.ts` says how each
 * document is built). The site never reads these documents; this only stops the Studio (where they
 * are read-only) and anything else reading the dataset from showing stale legal text: a former
 * company form, a licence detail or the former EU hosting.
 *
 * 🔒 Owner, from the repository root (your own Sanity login; no token is read from a file or
 * an environment variable other than the one `--with-user-token` hands this script):
 *
 *   cd apps/academorix/cms && npx sanity exec scripts/republish-legal-from-repo.ts --with-user-token -- --dry-run
 *   cd apps/academorix/cms && npx sanity exec scripts/republish-legal-from-repo.ts --with-user-token
 *
 * `--dry-run` prints, per document, every field that differs (live → repo) and writes nothing; add
 * `--full` to print long values whole. Without it the same plan is committed as ONE transaction:
 * each changed document is patched and published in place, guarded by the revision read a moment
 * before (an edit in between fails the whole transaction and nothing is written), and a pending
 * draft of it is discarded. Nothing is written when a document cannot be built, or would carry a
 * name the company-name rule (ACA-2113) forbids or a former hosting place (ACA-2125).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { createSchema } from "sanity";
import { getCliClient } from "sanity/cli";

import { toDictionary } from "../../landing/src/constants/marketing/content/dictionaries.constant";
import { LOCAL_DOCS } from "../../landing/src/constants/marketing/content/local.constant";
import type { Dictionary } from "../../landing/src/constants/marketing/content/translate.constant";
// The company-name rule (ACA-2113), shared with the web app's guard; typed by its `.d.mts`.
import { documentViolations, legalTextStrings } from "../../landing/scripts/company-name-rule.mjs";
import { apiVersion, dataset, projectId } from "../src/constants/env.constant";
import { schemaTypes } from "../src/constants/schema-types";
import {
  REPUBLISH_IDS,
  buildTargets,
  formatPlan,
  mutationsFor,
  planAll,
  targetProblems,
  type LiveDoc,
} from "./legal-republish";

const DRY_RUN = process.argv.includes("--dry-run");
const FULL = process.argv.includes("--full");

function fail(message: string): never {
  console.error(`republish-legal-from-repo: ${message}`);
  process.exit(1);
}

// `sanity exec` sets SANITY_BASE_PATH to the Studio folder; run any other way, stop.
const STUDIO_DIR =
  process.env.SANITY_BASE_PATH ??
  fail("run it through `npx sanity exec` from apps/academorix/cms (see the file header)");

/** The dictionary the site loads for a language (`apps/academorix/landing/public/i18n/<language>.json`). */
function siteDictionary(language: string): Dictionary {
  const file = resolve(STUDIO_DIR, "..", "web", "public", "i18n", `${language}.json`);
  const dict = toDictionary(JSON.parse(readFileSync(file, "utf8")));
  if (!dict) fail(`${file} is not a dictionary`);
  return dict;
}

const { targets, errors } = buildTargets({
  schema: createSchema({ name: "republish-legal", types: schemaTypes }),
  docs: LOCAL_DOCS,
  dictionaries: { ar: siteDictionary("ar"), ru: siteDictionary("ru") },
});
const legalText = legalTextStrings();
const problems = [
  ...errors,
  ...targetProblems(targets, (doc) => documentViolations(doc, legalText)),
];
if (problems.length) fail(`nothing written:\n  ${problems.join("\n  ")}`);

// The CLI's client: project and dataset of this Studio, the user token only with --with-user-token.
const client = getCliClient({ apiVersion, projectId, dataset, useCdn: false }).withConfig({
  perspective: "raw",
});
const signedIn = Boolean(client.config().token);
if (!signedIn && !DRY_RUN) fail("writing needs your login: add --with-user-token");

const ids = [...REPUBLISH_IDS, ...REPUBLISH_IDS.map((id) => `drafts.${id}`)];
const live = await client.fetch<LiveDoc[]>(`*[_id in $ids]`, { ids });
const plans = planAll(targets, live);

console.log(
  `${projectId}/${dataset}: ${plans.length} documents` +
    (signedIn ? "" : " (published copies only: without --with-user-token drafts are not visible)"),
);
console.log(formatPlan(plans, FULL));

const mutations = mutationsFor(plans);
const changed = plans.filter((p) => p.changes.length > 0 || p.draft).length;
if (mutations.length === 0) {
  console.log("Every document matches the repo: nothing to write.");
} else if (DRY_RUN) {
  console.log(
    `Dry run: ${changed} document(s) would be published (${mutations.length} mutations). Nothing written.`,
  );
} else {
  const result = await client.transaction(mutations).commit({ visibility: "sync" });
  console.log(
    `Published ${changed} document(s) in transaction ${result.transactionId} (${result.results.length} mutations).`,
  );
}
