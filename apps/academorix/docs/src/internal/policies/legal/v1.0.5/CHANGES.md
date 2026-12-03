# Academorix legal documents v1.0.5: changes against v1.0.4

The history of the text before this version is in the `CHANGES.md` of `v1.0/`, `v1.0.1/`, `v1.0.2/`, `v1.0.3/` and
`v1.0.4/`. Those folders stay exactly as they were published (their `SHA256SUMS` unchanged): they are the archive,
and every acceptance of them keeps the version and the hash that was accepted.

## 1. Interim EU hosting (Milan, Italy), 3 December 2026 (ACA-3137)

AWS reported on 3 December 2026 that its UAE region (me-central-1) cannot reliably run customer services, and its
Bahrain region (me-south-1) could not be reached. Production is hosted with AWS in the European Union, Milan, Italy
(eu-south-1), for now. The owner signed the interim EU hosting package on 3 December 2026 (FIG-88; part 2, the
hosting paragraph for the privacy notice and the DPA). Signed by the owner, 3 Dec 2026 (FIG-88). v1.0.4 is a
published record and is never edited, so the change is a new version, 1.0.5.

- **What changed.** In the privacy notice and the DPA, English and Arabic: the summary bullet on where data is
  hosted; the hosting paragraph (privacy section 10, DPA section 8), which names every location and its status
  (Milan, Italy: active, temporary; the UAE, Bahrain and Saudi Arabia: paused due to current circumstances), the
  return to the Gulf when service resumes, the notice before a planned move (14 days) or after a forced move (72
  hours), and the deletion of the old copies within 90 days; the transfers paragraph of privacy section 10 (the
  safeguards for storage in Italy); the DPA's hosting instruction ("in the locations in this section, as their
  status sets out"); and the sub-processor lists (privacy section 8, DPA Annex C), where one Amazon Web Services
  line replaces the former hosting provider's line and the "planned hosting" AWS line, and the Encore Cloud line
  no longer names a hosting place (below). In the Terms, English and Arabic, the data-location sentence of
  section 12 points to DPA section 8 instead of naming the former place. Each version line reads "Version 1.0.5".
- **How the signed words were placed.** The package's location table is written as a list (the legal renderer
  draws paragraphs and lists only): "Location (AWS region eu-south-1) — Status". The table's date is the day the
  owner signed, 3 December 2026. Saudi Arabia's region is not named yet, so its line names no region. The
  bracketed "[CTO: and in the console under Settings, Privacy]" is left out (the Arabic signed text names the
  Trust page only), and so is the bracketed sentence on the former hosting place that the package leaves to the
  CTO, until the owner answers whether production there ever held academy data. Both are open points; a later
  version adds them if they are confirmed.
- **Encore Cloud line (wave e4, CTO, 3 Dec 2026).** The line said Encore Cloud deploys the application into a
  project with the former hosting provider. v1.0.5 describes hosting only as the signed package does (Amazon Web
  Services, one location at a time, Milan, Italy, for now), so the line keeps what Encore Cloud does and names no
  place. It stays in the list: the interim production in Milan is self-hosted and sends Encore Cloud nothing, but
  the Encore Cloud production route is still in the release workflow for the return to the Gulf. Wave e5 (CTO,
  3 Dec 2026) drops "receives tracing metadata", which is not true of the Milan production: the line reads
  "provides build and deployment tooling. It stores no academy data." If production routes through Encore Cloud
  again, a new version adds the tracing metadata back.
- **Terms section 12 and the Arabic date (wave e5, 3 Dec 2026).** The Terms said "at least 14 days' written
  notice before we move" with no exception, more than the signed hosting paragraph says. Section 12 now carries
  the signed part 2 sentences word for word, in English and Arabic: 14 days' notice before a planned move, and
  notice within 72 hours after a forced move. The Arabic privacy notice and DPA write the table's date in
  Arabic-Indic digits (٣ ديسمبر ٢٠٢٦), as the signed Arabic text writes its numbers (١٤، ٧٢، ٩٠).
- **Unchanged.** Every AI line (Anthropic in the United States, Amazon Bedrock in the EU, Sweden), so the AI route
  gate keeps the same list for v1.0.5 (`LEGAL_AI_ROUTES`). The other sub-processors. The transfers clause on the
  UAE and Saudi laws (privacy section 10, last paragraph; DPA section 8, last paragraph). The company is named as
  before.
- **Material change.** Where academy data is stored changes, so v1.0.5 is `material: true`, `supersedes: "1.0.4"`
  (`LEGAL_VERSIONS` in `packages/academorix/domain/src/core/platform/legal-acceptance.ts`). Every academy is asked
  to accept again; a recorded acceptance of v1.0.3 or v1.0.4 keeps its version and hash. A new acceptance records
  v1.0.5 and its hash, and the DPA version a founding academy records is "v1.0.5" (`DPA_VERSION`).
- **Family consent.** The storage location is a material change for families too (CTO ruling, 3 December 2026):
  the family consent version follows the newest material legal version (`FAMILY_CONSENT_VERSION`, built from
  `materialVersionOf(LEGAL_VERSION)`, ACA-3953), so it moves to `1.0.5+2026-12-03.1` with the signed storage and
  processing points, and every guardian is asked again.
- **Pins:** `SHA256SUMS` in this folder; the website's generated modules come from this folder
  (`node packages/academorix/cli/bin/academorix.mjs gen legal`), and `--check` also proves that v1.0 to v1.0.4
  still render to the modules they were generated as.
