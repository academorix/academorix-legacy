# Fixed retention windows and grace periods

HARDCODED-SCAN-PLAN move 8 (19 Nov 2026). Where a number of days that Academorix promises is kept, who may change it, and
what reads it.

## One source

`packages/academorix/domain/src/retention.ts` (`RETENTION_WINDOWS`) holds the **default and the bounds** of each window.
Three things read it, so they cannot drift apart:

1. the platform settings registry (`services/platform/tenancy/settings.ts`): one `retention.*` key per window, platform
   scope, operator only (Ops, Platform settings, group "Retention and deletion"), validated against the bounds, with a
   reason for every write;
2. the services: `lib/retention-window.ts` (`retentionWindowReader`), one `retention-window.ts` per service, reads the
   value through `settings.platformValues` (60 s cache). A value outside the bounds, or settings not answering, gives the
   last good value, else the default: a purge never runs on a number nobody set;
3. the wording: the delete-account page (`apps/academorix/landing/.../docs/legal.ts`, guard `scripts/legal-retention-numbers.test.mjs`),
   the account deletion screen and the academy closure texts (`retention.period.days`, `{period}`).

The statutory carve-outs (financial years, safeguarding years after close, audit years, AI usage months) stay academy
settings with floors (`tenancy/settings.ts`, `erasure.ts`).

## The eight windows

| Key | Default | Bounds | Read by |
| --- | --- | --- | --- |
| `retention.account.deletionGraceDays` | 30 | 30 to 90 (**lengthen only**) | identity `account-erase-job.ts` |
| `retention.academy.erasureGraceDays` | 30 | 7 to 90 | tenancy `erasure.ts` (stored per academy as `erase_after`) |
| `retention.ai.workingCopyDays` | 90 | 7 to 90 (**DPIA C7 ceiling**, shorten only) | assistant drafts, saved prompts, saved conversations, workflow runs |
| `retention.connectors.purgeDays` | 30 | 1 to 90 | assistant connector grants |
| `retention.stories.days` | 90 | 1 to 365 | assistant story drafts |
| `retention.ocr.fieldDays` | 30 | 1 to 90 | ocr sweep |
| `retention.verification.evidenceDays` | 30 | 1 to 90 | verification webhook (stored as `delete_after`) |
| `retention.leads.days` | 30 | 1 to 90 | marketing website leads and CRM queue |

## Changing a value

Changing a value is an owner and legal decision. Every default above is the number Academorix publishes today (the
privacy notice, the delete-account page, the AI pages, the policies); ACA-1547 moved the numbers behind the settings and
changed none of them. An operator changes a `retention.*` value only after the owner, with legal review, has approved
the new number and the privacy notice and the apps' wording have been updated for the same release. Each setting's
description says so.

A failed settings read never gives zero or "keep forever": the reader falls back to the last good value, else the code
default (`services/lib/retention-window.ts`). The test `apps/academorix/landing/scripts/__tests__/retention-published.test.mjs`
pins every default to a sentence that states it in a published text, so a changed default fails until the text changes.

## Why the AI working copies can only be shortened

DPIA C7 (`dpia-ai-agent-addendum.md`) promises that AI drafts, saved prompts, saved conversations and workflow runs are
kept 90 days at most (ACA-2709). 90 is the default and the ceiling: the settings validator refuses a longer number, and a
value stored above 90 before the cap reads as the default, so the next sweep deletes what is older than 90 days.

## Why the account grace can only be lengthened

The erasure date is worked out from the request date when the daily sweep runs. A shorter number would erase people
earlier than the one they were told when they asked. A longer one only keeps the account a little longer.

## Kept in code on purpose

- **Raw match video (30), skills-challenge clips (30), visitor records (30):** the number is written into versioned
  consent text and screens (`console.video.privacyNote`, the consent wording). It changes with a new consent text
  version, never from a setting.
- **Staff photo purge (30):** the purge schedule stores its due dates (`staff_photo_purge_schedule`), so changing the
  number needs its own design (what happens to dates already scheduled).
- **Staff photo hashes (ACA-683 #8d d5):** `staff_photo_hashes` rows are deleted with the person, in the same step as
  the staff photo purge above (day 30 after leaving, a late return, the account erasure; files `removeStaffPhotoHashes`
  from tenancy's purge), and rows of uploads never attached to a staff record 1 day after their file is gone
  (`ORPHAN_HASH_DAYS`, files backfill cron). Kept in code: they follow the staff photo window, not a setting.
- **Guardian return hold address key (12 months; people; CTO ruling 1 Dec 2026, DRAFT pending counsel):** the
  keyed `address_key` on `guardian_return_holds` is cleared 12 months after the hold opened (daily cron
  `people-return-hold-address-key-purge`, `return-hold-address-key-purge.ts`) and at once when staff confirm the
  return; the hold row stays (ids, a time, a category) and matches no one. A fixed number in code, not a setting:
  changing it is an owner and legal decision (counsel has not yet confirmed the period or the lawful basis; see
  `dpia-pilot-child-data.md` §7).
- **Logs only:** webhook delivery log (30), website content counts (90).
- **Contract wording:** "export for 30 days, deleted within 90 days after" in the Terms, the privacy notice and the DPA is
  a contract term, not a purge window in code.

## Stable setting keys (other settings screens read these)

The keys in the table above and `documents.hiddenTypes` (ACA-1906) are a contract: the Ops settings shell reads
them and keeps no copy. Do not rename them, change their type or widen their bounds without telling the lane that
reads them.

| Key | Type | Scope | Default | Values | Owner |
| --- | --- | --- | --- | --- | --- |
| `documents.hiddenTypes` | string[] | tenant | `[]` | any of passport, national_id, emirates_id, gcc_id, medical_form, birth_certificate, photo_consent (never `other`) | `HIDEABLE_DOCUMENT_TYPES` |

What a value means lives in `packages/academorix/domain/src/athletes.ts` (`HIDEABLE_DOCUMENT_TYPES`,
`offeredDocumentTypes`); the key is declared in `services/academy/people/settings-definitions.ts`. A screen that
lists it reads the registry (`useEffectiveSettings`), not this table. Hiding a document type only changes what is
offered for a new record; documents on file keep their type.

## Known limit

The privacy notice, the app texts and the closure texts take the **default** at build time, not the live operator value.
An operator who changes a grace window must update the notice and the apps' wording in the same release: the two grace
keys say so in their description. A changed default fails the Arabic and Russian coverage test until the text is redone.
