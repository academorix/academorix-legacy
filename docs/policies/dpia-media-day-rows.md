# Media day: the PII table row and the sub-processor rows (draft, ACA-1132, row MD-12)

Status: **draft, not placed.** These are the two rows that go with the Media day privacy assessment
(`docs/policies/dpia-media-day.md`, branch `docs/dpia-media-day-2026-11-26`, ACA-1458) and its consent
text (`dpia-media-day-consent-text.md`, ACA-1095). The owner signs the assessment; once it is signed,
each row is copied, unchanged or as the signer amends it, into the file named above it, in the same
commit that switches the `mediaday` module on for the first pilot academy. Until then no row here is
published and no academy or family is told of a portrait provider, because none exists.

Code read for these rows: this branch (`feat/domains-media-day-and-photos-r2-2026-11-26`), Media day
rows MD-2 (`ai_portrait` consent kind, `aiPortraitGranted`), MD-4 (`services/coaching/mediaday/checks.ts`),
MD-5 (`packages/academorix/domain/src/mediaday-review.ts`), MD-6 (`mediaday-mark.ts`), MD-7
(`services/coaching/mediaday/withdrawal.ts`) and MD-14 (the audit and analytics catalogue entries); the
job service itself (MD-1) as described in the assessment. Nothing was run; this is from reading the code.

## 1. The PII table row

Goes into: the PII table of `AGENTS.md` (repository root), after the "Stylised player avatars" row, whose
stylised-only rule Media day is the owner's deliberate exception to (16 Nov).

| Data | Where | Notes |
| --- | --- | --- |
| **Media day AI portraits** (rows MD-1 to MD-14): one reference photo of the athlete, one to six photos of the real kit, the generated studio portrait, the job record (athlete id, who asked, status, attempts, closed failure word, provider name and its handle for the portrait), the status trail, the check verdicts and the review trail (coach and family decisions, closed reason codes) — special risk: a realistic AI-made image of a real child's face | `services/coaching/mediaday` (`portrait_jobs`, `portrait_events`; RLS ENABLE + FORCE) + three `file` slots in `services/platform/files` (`portrait_reference`, `portrait_kit`, `portrait_result`; private bucket, signed links to an EXIF-free copy only); consent kind `ai_portrait` in `services/care/safety` | made only with a photo yes **and** the separate `ai_portrait` yes (a guardian per child, an adult athlete for themselves; `aiPortraitGranted`), checked at request, at processing and at every read; staff with `mediaday.manage` (owners / admins) ask, never see an unreviewed portrait; the coach reviews first, then the athlete's own guardian (adult: the athlete) approves before anyone else sees it — families never see a portrait the coach has not passed (`not_found`); every portrait shown or exported carries the "AI-made portrait" mark (`assertPortraitMarked`; provenance = method id, provider name, time — never a person, file or id); no prompt or free text from anyone (`PORTRAIT_METHOD`); a provider gets the photo bytes and the method id only, never a name; only the local fake provider is allowed (`PORTRAIT_PROVIDER_ALLOW`) until this assessment is signed and a provider is chosen; check verdicts keep reason words only, never a score beside a name; inside the academy only, public use (website, social, print) also needs a current Marketing yes (`portraitUseFor`); withdrawal of the AI portrait consent deletes the provider's copy, the reference and kit photos, the portrait and the job rows (`planPortraitWithdrawal`), a sent-back or declined portrait the same; audit and analytics carry ids, status words, reason codes and counts only — never a name, file id, score or image; never in notifications; module `mediaday` off until the assessment is signed |

## 2. The sub-processor rows

### 2.1 The draft Annex C list

Goes into: section 1 of `docs/policies/sub-processors.md` (the DPA v1.1 Annex C draft, ACA-105), after
the Amazon Bedrock row, and item 5 of its section 3 ("Adds the Media day portrait provider, off in the
pilot").

| Provider | Purpose | Data it receives | Location | Data processing terms | Pilot |
|---|---|---|---|---|---|
| Media day portrait provider (**not chosen**; assessment open decision 1) | Media day: one studio portrait from one photo of the athlete and photos of the real kit, only when the academy uses Media day and both consents stand | The reference photo and kit photos (GPS EXIF stripped), the product's method id; never a name, a prompt or any text a person wrote | To be decided with the provider (see point 1 below); must be named before this row is published | To be read before the provider is added: a data processing agreement, no training on inputs, deletion of the source photos after generation, deletion of a portrait by id | No (only the local fake provider exists; `mediaday` module off) |

The photos and portraits at rest are already covered by the Google Cloud row (Doha, Qatar, `me-central1`).

### 2.2 The processor register

Goes into: `PROCESSOR_CATALOGUE` in `packages/academorix/domain/src/processors.ts` first, then the same row
in the register table of `docs/policies/processor-register.md` (`processors-register.test.ts` compares
them), placed after the "Video analysis worker" row.

| Name | Purpose | Where | Personal data | Status |
| --- | --- | --- | --- | --- |
| Media day portrait provider (not chosen) | Makes one AI studio portrait of an athlete from one photo and photos of the real kit. | Not yet confirmed | the athlete's reference photo and kit photos (EXIF location removed); the method id (no name, no text) | Off by default |

## 3. Points for the signer

1. **Where a provider may run.** The assessment records the owner's 14 Nov decision: no processing of
   children's photos outside the UAE. Hosting has since moved to Doha, Qatar (ACA-2125), and the consent
   text names Google Cloud in Doha only. Later rulings allow AI processing in the US or EU with
   disclosure and consent. The signer states which rule applies to children's photos for Media day; the
   "Location" cell of row 2.1, the register's "Where" and the consent text's version are set from that
   answer, and the consent text is asked again if the place changes.
2. **The check analyser.** The likeness, age and kit checks (MD-4) run an analyser over each portrait.
   If that analyser is an outside service rather than our own code, it is a second sub-processor and
   needs its own row in 2.1 and 2.2, with the same location rule.
3. **Retention.** Row 1 states what is built (withdrawal, send-back and decline delete). How long a
   succeeded job keeps its photos is assessment open decision 2; when decided, add it to the Notes cell.
4. **The DPA notice.** Adding the provider to the published list follows DPA section 7: 30 days' notice
   to academies before the first real portrait is made.
