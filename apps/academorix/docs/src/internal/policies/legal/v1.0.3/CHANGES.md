# Academorix legal documents v1.0.3: changes against v1.0.2

The history of the text before this version is in the `CHANGES.md` of `v1.0/`, `v1.0.1/` and `v1.0.2/`. Those
folders stay exactly as they were published (their `SHA256SUMS` unchanged): they are the archive, and every
acceptance of them keeps the version and the hash that was accepted.

## 1. The privacy notice and the DPA: the AI route, 2 December 2026 (ACA-3058, ACA-2554)

Owner decision of 2 December 2026 (FIG-88: "I sign the AI texts"; AI is on for launch on 14 December 2026;
counsel reviews after launch) and the CTO rulings of the same day (ACA-2554): Claude models are not available to
us on Amazon Bedrock, so the Claude API (Anthropic, United States) is the platform default AI provider and Amazon
Bedrock (Sweden, `eu-north-1`) is its fallback and the provider an academy may choose instead. A request that
carries athlete data runs only on Amazon Bedrock in Sweden, whatever the academy chose: the operator gate
`ai.provider.anthropicAthleteData` is the master and stays off in production. The change is **material**: the
version is 1.0.3.

- **What changed (the privacy notice and the DPA, English and Arabic):**
  - the version line, now "Version 1.0.3" (no effective date: a version is in effect from the release that
    carries it, as for the Terms of v1.0.2);
  - the Anthropic line of the sub-processor list (privacy section 8, DPA Annex C): the default AI provider;
    requests that carry athlete data are not sent to it;
  - the Amazon Web Services (Amazon Bedrock) line of the same lists: the fallback AI provider and the provider an
    academy may choose instead; every request that carries athlete data runs there; not used to train AI models.
    The words "only if Academorix switches to it from the Claude API" are gone;
  - privacy section 10 (International transfers), the AI clause: the one sentence the website uses (ACA-2817),
    "Academorix AI requests are processed in the United States or the European Union, and are not used to train
    models", then the two providers and their places.
- **Nothing else changed.** The places stay the United States (Anthropic, `inference_geo` "us") and the EU
  (Sweden, Amazon Bedrock in `eu-north-1`): the AI route gate keeps the same two routes for v1.0.3
  (`LEGAL_AI_ROUTES` in `services/platform/ai/src/modules/ai/functions/bedrock-route-gate.function.ts`). The Terms
  are the v1.0.2 files, byte for byte (they keep their "Version 1.0.2" line). No company detail changes: the
  company is named as before, by its registered name, with no licence detail.
- **Arabic** is written first-hand in Modern Standard Arabic. The AI product is named "أكاديموريكس AI" in the
  sentences this version changes (owner ruling of 2 December 2026); other sentences keep their v1.0.2 wording.
  The other languages show the approved English with the translation-pending notice, as before: a signed legal
  text is never machine-translated.
- **Material change, re-acceptance through the existing flow.** The default AI provider and the route of athlete
  data change, so v1.0.3 is `material: true` (`LEGAL_VERSIONS` in
  `packages/academorix/domain/src/core/platform/legal-acceptance.ts`, `supersedes: "1.0.2"`). When the release
  that carries it reaches production, an academy that accepted v1.0, v1.0.1 or v1.0.2 is asked to accept again
  (`renewal_due`); its earlier acceptance keeps the version and the hash it accepted. The family consent version
  follows `LEGAL_VERSION` (`FAMILY_CONSENT_VERSION`), so guardians are asked again on their next open through the
  existing consent step. The DPA version a founding academy records is "v1.0.3" (`DPA_VERSION`).
- **Pins:** `SHA256SUMS` in this folder; the website's generated modules come from this folder
  (`node packages/academorix/cli/bin/academorix.mjs gen legal`), and `--check` also proves that v1.0, v1.0.1 and
  v1.0.2 still render to the modules production served.
- **Drafts that named v1.0.3:** the Cloudflare Turnstile draft (`../drafts/v1.0.3-cloudflare-turnstile.md`,
  ACA-3125) and the hosting-move draft (ACA-3060) take the next free version when they are applied.
