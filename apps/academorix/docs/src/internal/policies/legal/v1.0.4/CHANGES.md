# Academorix legal documents v1.0.4: changes against v1.0.3

The history of the text before this version is in the `CHANGES.md` of `v1.0/`, `v1.0.1/`, `v1.0.2/` and
`v1.0.3/`. Those folders stay exactly as they were published (their `SHA256SUMS` unchanged): they are the archive,
and every acceptance of them keeps the version and the hash that was accepted.

## 1. The brand name in Arabic script, 3 December 2026 (ACA-3058)

Owner ruling of 2 December 2026 (FIG-88: Arabic running text writes the brand in Arabic script, everywhere;
logos, lockups, store names and the badge stay Latin) and the CTO ruling of 3 December 2026: v1.0.3 is a
published record and is never edited, so the change is a new version, 1.0.4.

- **What changed (the Arabic privacy notice and the Arabic DPA only):** ten lines, eight in `privacy.ar.md` and two
  in `dpa.ar.md`. In each, the Latin brand name "Academorix" in the Arabic running text is written «أكاديموريكس»;
  no other word of those lines changes. The web address academorix.com stays as it is.
- **Nothing else changed.** The English privacy notice and DPA, and the Terms in English and Arabic, are the v1.0.3
  files, byte for byte. The version lines are the v1.0.3 lines (as v1.0.1 kept the v1.0 line for its name
  correction). No logo, lockup, store name or badge occurs in these files. The company is named as before.
- **Non-material correction.** How the brand is written changes, not the agreement: the same rights, duties,
  processing, providers and parties. v1.0.4 is `material: false`, `supersedes: "1.0.3"` (`LEGAL_VERSIONS` in
  `packages/academorix/domain/src/core/platform/legal-acceptance.ts`). An academy that accepted v1.0.3 is not asked
  to accept again; its acceptance keeps the version (1.0.3) and the hash it accepted. An acceptance of v1.0, v1.0.1
  or v1.0.2 is still asked again, because v1.0.3 is material. A new acceptance records v1.0.4 and its hash, and the
  DPA version a founding academy records is "v1.0.4" (`DPA_VERSION`). The AI route gate keeps the same list for
  v1.0.4 as for v1.0.3 (`LEGAL_AI_ROUTES` in
  `services/platform/ai/src/modules/ai/functions/bedrock-route-gate.function.ts`).
- **Family consent.** v1.0.4 is non-material, so no guardian is asked again: the family consent version follows the
  newest material legal version only (`FAMILY_CONSENT_VERSION`, built from `materialVersionOf(LEGAL_VERSION)`; CTO
  ruling of 3 December 2026, ACA-3953), so it stays `1.0.3+2026-11-29.1` and a yes given under v1.0.3 still counts;
  its words are unchanged.
- **Pins:** `SHA256SUMS` in this folder; the website's generated modules come from this folder
  (`node packages/academorix/cli/bin/academorix.mjs gen legal`), and `--check` also proves that v1.0, v1.0.1, v1.0.2
  and v1.0.3 still render to the modules they were generated as.
