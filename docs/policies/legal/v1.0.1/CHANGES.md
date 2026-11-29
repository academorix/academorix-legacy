# Academorix legal documents v1.0.1: changes against v1.0

The history of the text before this version is in `docs/legal/v1.0/CHANGES.md`. Version 1.0 stays in
`docs/legal/v1.0/` exactly as production published it (commit `1867a1d118`, its `SHA256SUMS` unchanged): it is the
archive, and every acceptance of it keeps the version and the hash that was accepted.

## 1. Company name, 28 November 2026 (ACA-2547, ACA-2113)

Owner decision of 28 November 2026 (through the CTO, logged on FIG-88; CTO ruling: legal v1.0.1, option b). Version
1.0.1 corrects the company's registered name to Figentra Technologies FZ-LLC, the only registered entity (its trade
licence and certificate of incorporation), until the new licence is issued (ACA-2113).

- **What changed:** every place the six documents (Terms, Privacy and the DPA, English and Arabic) name the company:
  the summaries, the short versions, the about clauses, the VAT sentence of the Terms and the Contact clauses. The
  Arabic keeps the name in Latin letters.
- **Nothing else changed.** Every other word of the six documents is the v1.0 text, byte for byte: the version line,
  the effective date, "a limited liability company in the United Arab Emirates", the governing law and courts, the
  sub-processors and every clause.
- **Non-material correction.** The name of the contracting company is corrected, not the agreement: the same rights,
  duties, processing and parties. Version 1.0.1 becomes current when the release that carries it reaches production,
  with no forced re-acceptance. An academy that accepted v1.0 is not asked to accept again; its acceptance keeps the
  version (1.0) and the hash it accepted (`LEGAL_DOCUMENTS` in `packages/academorix/domain/src/requirements.ts`:
  `material: false`, `supersedes: "1.0"`). A new acceptance records v1.0.1 and its hash.
- **Still not printed:** the licence number, the issuing authority and the registered address (`COMPANY_FACTS` holds
  them as `null`).
- **Pins:** `SHA256SUMS` in this folder; the website's generated modules come from this folder
  (`node tools/scripts/legal-v1.mjs`), and `--check` also proves that v1.0 still renders to the modules production
  served.
- **Switch:** LLC conversion pending (ACA-2113); switch when the new licence is issued: `LEGAL_FORM` in
  `packages/academorix/domain/src/company-facts.ts`, then a new legal version.
