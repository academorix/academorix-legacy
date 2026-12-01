# Academorix legal documents v1.0.2: changes against v1.0.1

The history of the text before this version is in `apps/academorix/docs/src/internal/policies/legal/v1.0/CHANGES.md` and
`apps/academorix/docs/src/internal/policies/legal/v1.0.1/CHANGES.md`. Versions 1.0 and 1.0.1 stay in `apps/academorix/docs/src/internal/policies/legal/v1.0/` and
`apps/academorix/docs/src/internal/policies/legal/v1.0.1/` exactly as they were published (their `SHA256SUMS` unchanged): they are the archive,
and every acceptance of them keeps the version and the hash that was accepted.

## 1. Terms: the pilot agreement and the trial clause, 29 November 2026 (ACA-2753)

Owner decision of 29 November 2026 (approved through the CTO): the Terms are corrected for the pilot, when
academies join by invitation, and the agreement an invited academy signs is called the **pilot agreement**.
The change is **not material**; the version stays 1.0.2.

- **What changed (the Terms only, English and Arabic):**
  - the version line, now "Version 1.0.2" (see "Version line" below);
  - the 4th bullet of "The short version": an academy we invite starts on the terms of its invitation or
    pilot agreement, with no card needed; the 15-day free trial with no card applies while academies can sign
    up without an invitation;
  - clause 3 (The Service and plans), where the one paragraph about the free trial is now two: the first for
    an Academy that joins by invitation (the terms of its invitation or pilot agreement, including any free
    period, its plan and its onboarding; no payment card), the second the 15-day trial for an Academy that
    signs up without an invitation, in the words of v1.0.1 apart from its opening.
- **Nothing else changed.** The privacy notice and the DPA (English and Arabic) are the v1.0.1 files, byte
  for byte. Every other word of the Terms is the v1.0.1 text, including the paragraphs after the trial
  (read-only, nothing deleted when a trial ends) and clause 14. The Terms carry no draft marker, and none was
  added.
- **Naming.** "Pilot agreement" in English; in Arabic "اتفاقية البرنامج التجريبي", with "(Pilot Agreement)"
  after its first use in clause 3, as the Terms already write the DPA. It is kept apart from the free trial
  (in Arabic "تجربة مجانية").
- **Non-material.** The text is true whether sign-up is open or by invitation. An academy that started a
  15-day trial keeps it, and an invited academy is under its own invitation or agreement. Nobody loses a
  right and nobody gains a duty. Version 1.0.2 becomes current when the release that carries it reaches
  production, with no forced re-acceptance. An academy that accepted v1.0 or v1.0.1 is not asked to accept
  again; its acceptance keeps the version and the hash it accepted (`LEGAL_DOCUMENTS` in
  `packages/academorix/domain/src/core/platform/requirements.ts`: `material: false`, `supersedes: "1.0.1"`, in
  `LEGAL_VERSIONS` of `packages/academorix/domain/src/core/platform/legal-acceptance.ts`). A new acceptance records v1.0.2
  and its hash.
- **Version line.** The Terms print "Version 1.0.2" and no effective date: the effective date of a version
  is the day the release that carries it reaches production, as for v1.0.1, so no date is written into the
  text. (Privacy and the DPA keep their v1.0.1 version line, "Version 1.0 · Effective 1 December 2026".)
- **Pins:** `SHA256SUMS` in this folder; the website's generated modules come from this folder
  (`node packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs`), and `--check` also proves that v1.0 and v1.0.1 still render to the
  modules production served.
