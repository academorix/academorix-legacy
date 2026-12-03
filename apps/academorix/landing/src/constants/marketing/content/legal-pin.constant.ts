/**
 * The legal pages are pinned to the repository: Sanity never serves legal text (27 Nov 2026).
 *
 * Every `legal` document (terms, privacy, DPA, cookie policy, delete-account page, child safety
 * standards) and the /legal index page are served from the local snapshot (`./local.constant.ts`), in every
 * language and on every deployment:
 *   - terms, privacy and DPA are the owner-approved `apps/academorix/docs/src/internal/policies/legal/v1.0.4/*.md`, generated into
 *     `./docs/legal-v1.generated.ts` (English) and `./ar/legal-v1.generated.ts` (Arabic) by
 *     `packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs`, whose `--check` fails when the Markdown no longer matches its
 *     SHA256SUMS or a generated module is stale;
 *   - the drafts (cookies, delete-account, child safety) are written in `./docs/legal.constant.ts`;
 *   - every other language is the same document drafted by its dictionary, as for any snapshot
 *     document (`public/i18n/<locale>.json`; Arabic is final for v1.0, the rest show English).
 *
 * Why: legal text is versioned in the repository, and a change to it is a new `apps/academorix/docs/src/internal/policies/legal/vX`
 * approved by the owner, never a CMS edit. The dataset's copies went stale once already (after
 * v1.0 they still named a former company form and an earlier data location), and the content shape
 * check (`./shape.constant.ts`) only asks whether a document can be drawn, not whether its words are current.
 * So the loader (`./index.ts`) never serves a pinned document from Sanity: the `legal` type and the
 * /legal index are never fetched, in English or another language; a list of `page` documents read
 * from the dataset has its /legal index swapped for the repo's. `scripts/__tests__/legal-pages-pinned.test.mjs`
 * holds this, through the real loader with a Sanity stub that answers stale legal text.
 */
import { LEGAL_SETTINGS, type LegalSettings } from "./legal-version.constant";
import type { DocType } from "./schema";

/** The slug of the `page` document served at `/legal`: the index of the legal documents. */
export const LEGAL_INDEX_SLUG = "legal";

/** The slug of the `page` document served at `/trust`: the v2.2 Trust Center is legal text. */
export const TRUST_SLUG = "trust";

/**
 * True when Sanity must never serve the document: every `legal` document (with no `slug`: the whole
 * type), the /legal index page and, only while `legal.version` is "2.2" (`./legal-version.constant.ts`),
 * the /trust page, whose v2.2 Trust Center text is versioned in `apps/academorix/docs/src/internal/policies/legal/v2.2.1` like the rest.
 */
export function isPinned(
  type: DocType,
  slug?: string,
  settings: LegalSettings = LEGAL_SETTINGS,
): boolean {
  if (type === "legal") return true;
  if (type !== "page") return false;
  return slug === LEGAL_INDEX_SLUG || (slug === TRUST_SLUG && settings.version === "2.2");
}

/**
 * True for a pinned legal page (`isPinned`) given the document itself, whatever its type is typed
 * as: every `legal` document, the /legal index and, on v2.2, the /trust page. Its text is legal
 * text as a whole (`./legal-text.constant.ts`: the approved English where no native review is recorded).
 */
export function isPinnedDoc(doc: { _type: string; slug?: string }): boolean {
  return doc._type === "legal" || (doc._type === "page" && isPinned("page", doc.slug));
}
