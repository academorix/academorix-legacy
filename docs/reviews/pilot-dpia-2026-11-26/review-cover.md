# Pilot child-data DPIA pack: review cover and corrections (ACA-105, row 7.1)

**Draft for counsel and DPO review. Not legal advice. Not signed, not sent.**

| | |
| --- | --- |
| Who reviews | 1. The DPO service (FIG-84), once engaged: reviews the three documents below and signs the DPIA. 2. Outside counsel: the UAE and KSA PDPL mapping and the DPA changes. 3. The owner signs last. |
| What we need back | Each document's sign-off table filled in (approved / approved with changes / not approved). An answer to each open item in section 3. The corrections in section 2 accepted or changed. |
| By when | TO SET (planning assumption in ACA-105: engagement day + 10 days) |

## 1. The pack

The three documents were drafted on 26 Nov 2026 and sit on branch
`feat/decided-policy-packs-2026-11-26`, commit `961da40409`. They are not on `development` yet.

| Document | Path on that branch | Signed by |
| --- | --- | --- |
| Pilot child-data DPIA | `docs/policies/dpia-pilot-child-data.md` | DPO, owner |
| Sub-processor list (location, DPA link, used in the pilot) | `docs/policies/sub-processors.md` | DPO, owner |
| DPA v1.1 changes, with the UAE and KSA PDPL mapping (Annex D) | `docs/policies/dpa-v1.1-draft.md` | DPO, owner |

Also attached to ACA-105 in Linear, as drafts for counsel: a record of processing, a UAE PDPL
mapping, a Doha interim hosting addendum, and a summary for the Academorix Lead.

Companion for AI: `docs/policies/dpia-ai-us-inference-addendum-2026-11-25.md` (ACA-2253).

## 2. Corrections since the pack was written (26 Nov, later the same day)

These facts changed or were found after commit `961da40409`. The DPO should read the pack with
them. The engineer who lands the branch applies the accepted ones.

| # | Where | The pack says | The fact now | Source |
| --- | --- | --- | --- | --- |
| C1 | DPIA §3 (row "AI users"), §6 ("US AI inference"), R7; sub-processors row "Amazon Web Services (Bedrock, GLM-5)"; DPA v1.1 §8 (AI paragraph) | AI requests go to the Claude API in the US. Bedrock in Stockholm is off (`ai.provider.bedrock`). | Since 26 Nov, production flags set `ai.provider.bedrock` on and `ai.provider.default` = "bedrock". **Bedrock GLM-5 in eu-north-1 (Sweden) is the default.** The Claude API (US) is the second provider: an academy's choice, and web search. | ACA-2391; addendum ACA-2253 §1 and §2 |
| C2 | DPIA §3 ("never an athlete under 18 as a user") | No AI for athletes under 18. | Still true in the code (`services/insights/assistant/minors-rule.ts`). But on 25 Nov the owner chose "enable all AI day 1", including under-18 athletes. Counsel decides whether direct use by 13 to 17 year olds may follow (addendum §5). | ACA-2253 |
| C3 | DPIA §5 (owner decisions) | No line for decision D3 of 21 Nov (the family app hides consent kinds of features that are off). | **TO CONFIRM (engineering):** the consent screen lists every kind that has a label (`apps/mobile/components/safety/domain-labels.ts:81`, `phoneConsentKinds`). No filter by module state was found. Either point to the code that does it, or record D3 as not built. | ACA-105 comment, 21 Nov |
| C4 | DPIA §1 (messaging out of scope) | Off in the pilot (agreement clause 3.6). | The server refuses messaging while the module is off (`services/comms/messaging/gate.ts`, D2, ACA-2011). The store labels now **declare** messaging (owner, 25 Nov: "Declare it"), and "no academy gets messaging" is no longer a commitment. So: not processed in the pilot **while the module stays off**. If any pilot academy turns it on, the DPIA needs the messaging rows (7-year / 2-year retention, guardian copy). | `.claude/launch-store/privacy-labels-1.1.0.md` (25 Nov decisions) |
| C5 | Sub-processors §1 | No row for UAE PASS. | The 25 Nov store decisions list UAE PASS among the processors (sign-in). **For the DPO:** a sub-processor, or an independent controller the member chooses to sign in with? | Same file |
| C6 | DPIA §7, R9; DPA v1.1 §11 | 30 daily backups (30 days), 7-day PITR (changed on 27 Nov from 14). | Matches production: 30 backups kept on 24 Nov. No infra change. The owner's 26 Nov target was 14; lowering the setting means changing DPIA §7, R9 and DPA v1.1 §11, Annex B and Annex D back to 14 together. | `docs/runbooks/backups-and-restore.md` §1 |
| C7 | Sub-processors, "Location" column | Four cells "ACA-1088: to confirm"; DPA links written from memory. | **TO CONFIRM (ACA-1088):** each location and DPA link read from the provider's page, with the date read. | ACA-1088 |

Suggested text for C1, DPIA §6 (replaces the "US AI inference addendum" paragraph):

> **AI inference outside the hosting region.** When an academy turns AI on, the minimum data each
> request needs is processed by Amazon Bedrock (Z.ai GLM-5) in Stockholm, Sweden (`eu-north-1`,
> in-region only), the production default since 26 Nov 2026, or by Anthropic's Claude API in the
> United States (`inference_geo` "us") when the academy chooses it or a question needs a web search.
> Stored data stays in the hosting region. Controls and open questions are in the AI addendum
> (`docs/policies/dpia-ai-us-inference-addendum-2026-11-25.md`).

Suggested text for C1, DPA v1.1 §8 (replaces its AI paragraph):

> If the Academy turns on Academorix AI, the data each AI request needs is processed by Amazon Web
> Services (Amazon Bedrock) in Sweden or, where the Academy chooses it or a request needs a web
> search, by Anthropic in the United States. It is not stored there by us. Stored data stays in the
> hosting region. AI never receives medical, safeguarding, incident or message records.

## 3. Open items for the DPO and counsel (from the pack, in one place)

1. Transfer basis for Doha hosting, per country (UAE, KSA), and whether Qatar's law adds duties
   (DPIA §9.1).
2. Whether Figentra must appoint a DPO (DPIA §9.2). The pack recommends one before the first KSA
   academy.
3. Each AI provider's retention and training terms (DPIA §9.3; addendum §6).
4. The four open provider locations (C7).
5. Production checks: backups 30, PITR 7 days, location `me-central1`, a restore rehearsal done (C6).
6. The pilot threat model's HIGH items (ACA-106) closed before the pilot.
7. UAE PASS role (C5) and D3 (C3).
8. Article numbers in DPA v1.1 Annex D checked against the official texts.

## 4. Sign-off of this cover

| Role | Name | Corrections C1 to C7 accepted? | Date |
| --- | --- | --- | --- |
| DPO (FIG-84) | | | |
| Outside counsel | | | |
| Owner | | | |
