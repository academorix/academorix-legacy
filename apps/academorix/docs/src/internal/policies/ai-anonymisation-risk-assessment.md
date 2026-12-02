# AI anonymisation risk assessment (draft for privacy and the owner)

Status: draft, 2 December 2026, ACA-2554 (legal v2.2 item T08). Not signed off. It sets the test any
"anonymised" or "synthetic" AI data set must pass before it is made, and records where Academorix stands
today. Companion: the per-route data lineage (`ai-route-lineage.md`) and the retention schedule
(`ai-retention.md`).

## 1. Why this exists

The v2.2 Responsible AI policy (`legal/v2.2/responsible-ai.en.md` §3) says Figentra may develop its own
models "using only genuinely anonymized and synthetic data, subject to lawful anonymization, contractual
authorization and re-identification risk assessment", and that "removing names is insufficient where a
person can still be identified by image, movement, context or combinations of data". The v2.2 privacy
policy lets irreversibly anonymised information be kept indefinitely. Both promises need an assessment
behind them before any data set is built. This is that assessment's first draft.

## 2. What Academorix does today

| Question | Answer today |
| --- | --- |
| Does Academorix train or fine-tune any model on customer data? | No pipeline in the repository trains or fine-tunes a model on customer data. The video worker's fine-tuned detector weights (RF-DETR, ADR 0042) live outside the repository; where their training data came from must be recorded in the third-party models register, and any future retraining on academy footage goes through section 6. |
| Do the AI providers train on it? | No, by their terms: Anthropic's commercial API terms, and AWS's stated rule that Bedrock does not pass inputs or outputs to the model maker. The signed settings are still to be filed (`ai-retention.md` §6). |
| Is the data sent for inference anonymised? | No, and it is never called anonymised. Inference sends identifiable data the authorised task needs, under consent. `redactPii` removes e-mail addresses, IBANs and long numbers, which is pseudonymisation of a few fields, nothing more. |
| Is anything kept "as anonymous"? | AI usage totals (`ai_usage_monthly`): per month, capability, provider and outcome, calls and tokens, without user ids. Counts at academy level, no person. A member's erasure replaces their user id on usage rows with a fixed "erased" id; that row is still linked to an academy and a time, so it is treated as pseudonymous, not anonymous. |
| The labelled video evaluation set (`ai-retention.md` §3) | Proposed, not built. Consented academy footage only, consent per child, kept apart from customer data. It is identifiable data under consent, not an anonymised set, and this assessment does not cover it. |

So the anonymisation risk today is limited to the usage totals. The rest of this file is the test for
any future set.

## 3. The test a data set must pass

A set counts as anonymised only when none of the three classic risks remains, judged against a motivated
intruder who has the other data an academy, a parent, a rival club or a scout could reasonably hold:

1. **Singling out.** No record or small group of records can be picked out as one person.
2. **Linkability.** No two records about the same person can be joined, inside the set or with another
   set (a league table, a club website, a match video, social media).
3. **Inference.** No attribute of a person can be deduced with significant probability.

If any of the three remains, the set is personal data: it stays under consent, retention and every right
in the privacy policy, and it can't be used for training under v2.2 §3.

## 4. Re-identification risks specific to youth sport

| Risk | Why it matters here | Measure required before a set is called anonymous |
| --- | --- | --- |
| Small groups | A squad is 15 to 25 children; an age group in one academy may be fewer. Any per-squad figure can single a child out. | Aggregate across academies, never per squad; suppress any cell under a minimum count the privacy lead sets (k-anonymity) |
| Date of birth and age group | Birth date plus team plus academy identifies a child almost always. | Drop dates of birth; band ages; never keep academy, team or venue identifiers |
| Jersey numbers and positions | A number in a known squad is a name. | Drop jersey numbers and squad lists; positions only in coarse groups |
| Rare events and outliers | The fastest sprinter, the only left-footed goalkeeper, an injury on a known date. | Remove or generalise outliers; no event dates |
| Movement and gait in video or tracking data | Movement patterns can identify a person without a face. | No raw tracks or frames in a training set; derived, aggregated features only, after a specific test |
| Faces and images | An identifiable child's face is excluded by v2.2 §3. | Never in a training set; synthetic images only |
| Free text | Coach notes and answers can name people or describe them. | No free text from customer data in a training set |
| Linkage with public sources | Match results, league tables, club social media. | Test linkage against those sources before release |
| Special category data | Medical and safeguarding records never enter AI (v2.2 §2). | Excluded at the source; the context builders can't read them |

## 5. Synthetic data

A synthetic set made from customer data inherits the risks of its source until it is tested. Before use:
it is generated from aggregates, never record by record; it is checked for records that copy or nearly copy
a real person (distance to the closest real record); and outliers in the source are removed first.

## 6. Process before any set is built

1. A written purpose and the contractual authorisation v2.2 §3 needs (the academy's agreement).
2. A data protection impact assessment for the set, with this file's test applied and its result recorded.
3. The privacy lead signs that the three risks of section 3 are gone, naming the method (aggregation,
   suppression, generalisation, synthesis) and the minimum counts.
4. A re-test whenever the set is refreshed or a new outside source becomes available.
5. The set, its method and the sign-off are listed in the third-party models register
   (`third-party-models.md`) or its successor for our own models.

## 7. Residual risk and decisions

| Decision | Draft position |
| --- | --- |
| Train or fine-tune on customer data | Not now. Revisit only through section 6. |
| Minimum count for a published or kept aggregate | To be set by the privacy lead (proposal: no cell under 10 people, and never per squad) |
| Usage totals without user ids | Kept as today: academy-level counts, no person; low residual risk |
| Erased-member usage rows | Treated as pseudonymous, kept for the academy's counts until the 13-month fold |
| Who signs | Owner and the privacy lead (needs owner) |
