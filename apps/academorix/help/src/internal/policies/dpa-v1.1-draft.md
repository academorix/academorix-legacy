# DPA version 1.1: changes and PDPL mapping (DRAFT, ACA-105)

Status: **draft for the DPO's review. Not signed and not published.** Prepared on 26 Nov 2026 for row 7.1 under the
owner's "apply all recommendations" decision. Not legal advice; no lawyer has reviewed it. Article numbers in section 3
are given for the reviewer to confirm against the official texts.

Base text: DPA v1.0, `apps/academorix/help/src/internal/policies/legal/v1.0/dpa.en.md` (effective 1 December 2026). This file lists only the clauses that
change, with the full replacement text, then maps the DPA to the UAE and KSA personal data protection laws. When the
DPO and the owner have signed, the replacement text goes into `apps/academorix/help/src/internal/policies/legal/v1.1/dpa.en.md` and the Arabic version, and
then into the website's legal source (`apps/academorix/landing/src/constants/marketing/content/docs/legal.constant.ts` and `content/ar/legal.ts`).

Companion documents: the privacy assessment `apps/academorix/help/src/internal/policies/dpia-pilot-child-data.md` and the sub-processor list
`apps/academorix/help/src/internal/policies/sub-processors.md`.

## 1. Summary of changes

| # | Clause | Change | Why |
|---|---|---|---|
| D1 | Header | "Version 1.1 · Effective [date set at signature]" | New version |
| D2 | 8. Data location | Names the backup and recovery location, adds the AI exception | DPIA section 6 |
| D3 | 11. Return and deletion | States the backup cycle: 30 daily backups (30 days) and 7 days of point-in-time recovery; deletion confirmed after the cycle | Owner decision 26 Nov; the count is the one production keeps (runbook §1) |
| D4 | 16. Annex B | Backup retention figures; restore rehearsal | Owner decision 26 Nov |
| D5 | 17. Annex C | Replaced by the signed sub-processor list | ACA-1088, sub-processor list |
| D6 | New 18. Annex D | UAE and KSA PDPL mapping (section 3 of this file) | Row 7.1 |
| D7 | Contact (renumbered 19) | DPO line, if one is appointed (DPIA open item 2) | DPIA section 9 |

## 2. Replacement text

### 8. Data location and international transfers (replaces v1.0 section 8)

Customer Personal Data, including backups and point-in-time recovery logs, is hosted on Google Cloud in Doha, Qatar
(region me-central1). We intend to move it to Amazon Web Services in the United Arab Emirates (region me-central-1)
when that environment is ready. The Academy instructs us to host Customer Personal Data in the region described in this
section.

We will give the Academy written notice at least 14 days before we move its Customer Personal Data to another hosting
region, stating the new region and the planned date. After a move is complete, we delete the copies held in the old
region, including backups, within 90 days, and confirm the deletion in writing on request.

If the Academy turns on Academorix AI, the data each AI request needs is processed by Anthropic in the United States,
and is not stored there by us. Stored data stays in the hosting region. AI never receives medical, safeguarding,
incident or message records.

Where a sub-processor processes Customer Personal Data outside the country where it is hosted, we make sure the
transfer is permitted by Data Protection Law: to a country with an adequate level of protection, with appropriate
safeguards such as contractual clauses, or under another lawful basis. This includes, where they apply, the Saudi
regulations on transferring personal data outside the Kingdom.

### 11. Return and deletion (replaces v1.0 section 11)

The Academy can export Customer Personal Data at any time during the subscription and for 30 days after it ends. After
that, we delete Customer Personal Data within 90 days, unless the law requires us to keep it.

Backups are taken daily and we keep the latest 30, so each backup is kept for 30 days. Point-in-time recovery logs
are kept for 7 days. Deleted data therefore leaves our backups within 30 days of its deletion from the live service.
Until then, backups stay encrypted, in the hosting region, and are used only to restore the Service.

On request, we will confirm the deletion in writing, including that the backup cycle has passed.

### 16. Annex B, Security measures (changed bullet only)

Replace "automated backups, kept in the same hosting region, with restores rehearsed;" with:

- automated daily backups, the latest 30 kept (30 days), and 7 days of point-in-time recovery, all encrypted and kept in the
  hosting region, with a restore rehearsed at least once a year;

### 17. Annex C, Sub-processors (replaces v1.0 section 17)

The table in `apps/academorix/help/src/internal/policies/sub-processors.md` section 1, once signed, without the "Pilot" column, and with the
sentence: "Before we add or replace a sub-processor, we update this list and give the notice section 7 sets out."

## 3. Annex D: UAE and KSA PDPL mapping

UAE: Federal Decree-Law No. 45 of 2021 on the Protection of Personal Data ("UAE PDPL"). Its executive regulations had
not been issued when this draft was written; the reviewer checks whether they have. Academies in the DIFC or ADGM fall
under those free zones' own laws, which this mapping does not cover.
KSA: Personal Data Protection Law, Royal Decree M/19 of 1443H as amended ("KSA PDPL"), its Implementing Regulation and
the Regulation on Personal Data Transfer outside the Kingdom.

| Duty | UAE PDPL | KSA PDPL | Where the DPA and the product meet it | Gap or note |
|---|---|---|---|---|
| Lawful basis, consent conditions | Art. 4, 6 | Art. 5, 6 | Controller's duty (DPA §2); Consent Centre records each purpose with who and when; no decision means no | Academy writes its privacy notice |
| Children and people without full capacity | Art. 4 (consent of the guardian) | Implementing Regulation (consent of the legal guardian) | Guardian decides for a minor; from 18 the athlete decides; DPA §6 | — |
| Sensitive data (health, and safeguarding as it touches health and family) | Art. 1 definition; Art. 7 | Art. 1 definition; Art. 26 (health data) | Medical in its own database, coach window, every read logged; safeguarding to the DSL rota; never in analytics or AI (DPA §6) | — |
| Processing on instructions; processor duties | Art. 8 | Art. 8 (processor selection), Implementing Regulation | DPA §3, §4 | — |
| Sub-processors | Art. 8 | Art. 8 | DPA §7, 30 days' notice and objection; Annex C | Four locations open (ACA-1088) |
| Security | Art. 20 | Art. 19 | DPA §5, Annex B; RLS, encryption, MFA, audit | Restore rehearsal still to run |
| Breach notice | Art. 9 (controller to the Data Office), processor to controller | Art. 20; Implementing Regulation (72 hours to SDAIA) | DPA §10: 48 hours to the Academy, help with the 72-hour notice | — |
| Data subject rights (access, correction, erasure, portability, objection) | Art. 13 to 19 | Art. 4 | DPA §9: console tools; requests passed to the Academy | — |
| Retention and destruction | Art. 5 (storage limitation) | Art. 18 | DPA §11 and Annex B: export 30 days, deletion within 90 days, backups 30 days, PITR 7 days; statutory carve-outs (`tenant-erasure.md`) | — |
| Records of processing | Art. 7 | Implementing Regulation | DPA Annex A; DPIA section 3 | — |
| Impact assessment | Art. 21 | Implementing Regulation (high-risk processing) | DPA §9 (assist); `dpia-pilot-child-data.md` | Needs the DPO's sign-off |
| Data protection officer | Art. 10 | Implementing Regulation (sensitive data as a core activity, or large-scale monitoring) | None appointed (DPA Contact) | DPIA open item 2: recommend appointing one before the first KSA academy |
| Cross-border transfer | Art. 22 (adequate country), Art. 23 (other bases: contract, consent) | Art. 29; Transfer Regulation (adequacy, safeguards, risk assessment) | DPA §8: Doha hosting on the Academy's instruction and signed acknowledgement; US AI only when turned on | DPO confirms the basis for Qatar and for the US per country; KSA may need a transfer risk assessment |
| Registration with the regulator | — | Registration on SDAIA's national data governance platform where required | Controller's duty | Check whether Figentra as processor must register |
| Requests from authorities | Art. 8 | — | DPA §13 | — |

## 4. For the reviewer

1. Confirm the article numbers in section 3 against the official texts.
2. The backup cycle in §11, Annex B and Annex D is 30 daily backups (30 days), the count production keeps
   (`apps/academorix/help/src/internal/runbooks/backups-and-restore.md` §1, checked 24 Nov). The owner's 26 Nov target was 14; if the setting is
   lowered to 14 before v1.1 takes effect, those three places change back to 14 together.
3. Decide the effective date and whether the 30-day notice to existing academies applies (the change does not reduce
   protection).
4. Translate the replacement text into Arabic only after sign-off, as for v1.0.

## 5. Sign-off

| Role | Name | Decision | Date | Signature |
|---|---|---|---|---|
| DPO (reviewer) | | | | |
| Owner | | | | |
