# Legal documents v1.0.1: changes from v1.0

The texts in this folder are the owner-approved v1.0 (`docs/legal/v1.0/`, approved 23 November 2026, effective
1 December 2026) with one correction. The full drafting history of v1.0 stays in `docs/legal/v1.0/CHANGES.md`; that
folder is frozen as the record of what production served and what academies accepted, and is never edited.

## 1. The company's registered name, 28 November 2026 (ACA-2547, ACA-2113)

Owner decision (28 Nov 2026, through the CTO, logged on FIG-88): the company's legal name everywhere is
**Figentra Technologies FZ-LLC**, its only registered entity. The LLC conversion is pending (ACA-2113); v1.0 named the
company by the plain-LLC form that conversion would give it, which is not registered yet.

- v1.0.1 corrects the company's registered name to Figentra Technologies FZ-LLC. Every place v1.0 names the company,
  in the terms, the privacy policy and the DPA, English and Arabic (summaries, short versions, clauses and the
  Contact clauses), now reads **Figentra Technologies FZ-LLC**. The Arabic text keeps the name in Latin letters, as
  v1.0 did.
- **Nothing else changed.** Every other word, the numbering, the anchors, the version line ("Version 1.0 · Effective
  1 December 2026"), the governing law and courts, the sub-processors and the dates are exactly as in v1.0. No licence
  number, issuing authority or registered address is added.
- **A non-material correction.** It names the same company the same way it is registered; no right, duty or
  processing changes. v1.0.1 becomes the current version when the release that carries it reaches production, with
  **no forced re-acceptance**: an academy that accepted v1.0 keeps its acceptance, which still records the version
  (1.0) and the SHA-256 of the v1.0 text it accepted. New acceptances record 1.0.1 and the SHA-256 of these files.
  In code, `LEGAL_VERSIONS` in `@academorix/domain` marks 1.0.1 `material: false`, superseding 1.0; a later material
  version still asks every academy to accept again.
- The name comes from one constant, `LEGAL_FORM` in `@academorix/domain` `COMPANY_FACTS` ("LLC conversion pending
  (ACA-2113); switch when the new licence is issued"). The site, the footer links, `/llms.txt`, the help corpus and the
  Studio seed serve this folder only, through the modules `node tools/scripts/legal-v1.mjs` generates from it; the
  hashes an academy accepts are `LEGAL_DOCUMENTS` in `packages/academorix/domain/src/requirements.ts`.
