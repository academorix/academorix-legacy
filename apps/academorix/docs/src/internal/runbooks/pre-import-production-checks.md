# Pre-import production checks (ACA-2198) — owner runbook and result template

What this covers: the checks that run on **production-gcp after the step (c) deploy and before the Oryx import** (step d),
from the CTO's cut-list review of 24 Nov. Every production step here is **run or approved by the owner**: no agent writes
production data, reads a secret value or deletes anything on its own. This page is the checklist and the form to fill in;
nothing in it was run against production when it was written.

Rules for the whole page:

- Never write a secret value, a token, a phone number or an email address in the result. Say "set / not set", "delivered /
  not delivered", counts and times only.
- A check that fails is **not** waved through: write what you saw, stop, and tell the CTO. The import (step d) waits for
  every row below to read PASS or for the CTO's written exception.
- Test accounts are throwaway: a test academy, a test phone and a test inbox the owner controls.

## 0. Before you start

| #   | Needed                                                                                                            | Source                                                |
| --- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| 0.1 | Step (c) is deployed on production-gcp and the build you are checking is named in the result.                     | the release record                                    |
| 0.2 | ACA-2163 (the `mail.academorix.com` sending subdomain) is live: see `apps/academorix/docs/src/internal/runbooks/email-sending-domain.md`.      | the same runbook                                      |
| 0.3 | ACA-2192 is deployed (uploads are refused where no scanner exists): see `services/platform/files/README.md`.      | the same README                                       |
| 0.4 | The approved consent texts (en and ar), as counsel approved them (ACA-1937).                                      | counsel / the owner: this page cannot know the wording |
| 0.5 | One real test inbox and one real test phone the owner controls (never recorded here).                             | the owner                                             |

## 1. Tenant isolation (two throwaway academies)

Goal: each test academy sees none of the other's people, sessions, invoices, files, medical or safeguarding data, through
the API and through the console.

**Known gap, decide before the day.** The existing API isolation spec (`apps/e2e/src/__tests__/api/isolation.test.ts`, the generated
`[tenant]` sweep) is written against the seeded demo academies (Elite Sports Academy and Ace Tennis Club) and needs
`POST /dev/seed`, which production refuses and must keep refusing. It cannot simply be pointed at production. So there are
two honest options, and the owner picks:

- **A. By hand, in the console and with the API.** Follow 1.1 to 1.5. Slower, needs no new code, covers what the CTO named.
- **B. A small production-safe isolation script** that signs in as two test owners and runs the same reads and writes as the
  spec, against test tenants only. It does not exist yet; building it is a separate ticket. If chosen, this section is
  replaced by its command and its output.

Steps for option A (the owner or someone he names, from the console, with the browser's developer tools or the API client
for 1.4):

1. Create two academies through the ordinary sign-up, named clearly as tests (for example "ZZ test isolation A" and "ZZ test
   isolation B"), with two different owner accounts you control. Record their public ids (`ten_…`), not the owners' emails.
2. In **A** create: one athlete with a guardian, one team, one invoice, one message thread, one uploaded file **only if
   uploads are available** (ACA-2192 refuses them on production: then record "files: uploads refused, nothing to leak" and
   move on), one medical card entry, one safeguarding concern. Note the record ids.
3. Sign in as **B**'s owner. In the console open athletes, families, invoices, messages, files, medical and safeguarding:
   none of A's records appear, in any list, search or count.
4. Through the API as B, request each of A's record ids directly (athlete, invoice, thread, case, medical card). Each must
   answer `not_found` (never `permission_denied`, never data). Send A's tenant id as a header and a query value as well:
   it must be ignored (tenant and scope come from the session only).
5. Check sessions: B's owner session lists none of A's sessions or devices; signing out of B changes nothing in A.
6. Repeat 3 to 5 the other way round (A cannot see B).
7. Record the result below.
8. **Deleting the two test academies is a production data step.** Do it only with the owner's yes (the account erase and
   academy closure in Settings > Data & privacy), and record that it was done and when. Do not leave test academies behind.

## 2. Deliverability (email and SMS)

1. **Email.** From production send one email that goes out on the `mail.academorix.com` sender (for example a family invite
   or the sign-in email to the test inbox). In the received message choose "Show original" and record: From line is
   `<Academy> via Academorix <notifications@mail.academorix.com>`, the Reply-To is right, and **SPF, DKIM and DMARC all say
   PASS**. Details and the DNS records: `apps/academorix/docs/src/internal/runbooks/email-sending-domain.md` and `apps/academorix/docs/src/internal/runbooks/email-deliverability.md`.
2. **SMS.** Send one SMS from production to the test phone (a family invite or a sign-in code). Record that it arrived and
   what **sender ID** it shows (the sender name, not a number). If the sender ID is a bare number where a registered name was
   expected, that is a FAIL to raise.

## 3. SMS is configured and delivering (CTO addition)

Sign-in codes, pickup codes and alerts all rely on SMS.

1. Confirm an SMS provider is configured on production-gcp. The provider secrets are Encore secrets set by a human (for
   example `UnifonicAppSid`, `TwilioAccountSid`; see `services/platform/notifications/src/modules/notifications/services/sms-config.service.ts`): check they are **set**
   with the owner's secrets tooling (`pnpm academorix secrets check-secrets <env>` prints names and format, never
   values). Record "set / not set" only.
2. Send one real test message to a **staff** number the owner controls (for example the sign-in code).
3. Open the notification delivery log (console staff read it: recipient name, channel, status, provider error). The row must
   show a **provider-delivered** status, not only "sent" or "queued". Record the status word and the time. **Write no number
   in the note.**

## 4. WhatsApp is off (CTO addition; ACA-2209 gates switching it on)

1. No WhatsApp provider credentials exist on production-gcp: the secrets `WhatsAppAccessToken`, `WhatsAppAppSecret` and
   `WhatsAppWebhookVerifyToken` are **not set** (same names-only check as 3.1), nor is the assistant sender's
   `WhatsAppAssistantAccessToken` (ACA-2733; its production number is owner step ACA-2758).
2. The academy's WhatsApp setting is **off**: `notifications.familyInvites.whatsapp` reads off for the Oryx academy
   (Settings > notifications, or the settings API as the owner). Record "off".
3. No WhatsApp message was sent: the delivery log shows no `whatsapp` channel row for the academy.

## 5. Consent texts are the approved ones

Open the production **family app** as a test guardian of a test athlete (use a throwaway athlete in a test academy, never a
real child). For each consent kind, in **English and Arabic**, read the text the guardian is shown and compare it, word for
word, with the approved text from 0.4:

`photo`, `video`, `medical_sharing`, `data_sharing`, `marketing`, `ai`, `video_analysis`, `leaderboard_name`,
`skills_challenges` (`packages/academorix/domain/src/core/safety/consent.ts`).

The kinds `ai`, `video_analysis` and `skills_challenges` carry a **wording version** (`CONSENT_TEXT_VERSIONS`); record the
version the app shows for each. A text that is a seed, a default or a placeholder, or a language that falls back to the
other one, is a FAIL. Record the result per kind and language below.

## 6. The Oryx import carries no files (ACA-2192)

Production has no virus scanner, so every upload there is refused. Before the import:

1. Look at the import source: it has **no file columns** (athlete photos, documents, pickup photos, signed forms), or those
   columns are dropped and listed for a later upload once a scanner exists. Record which, and the list of what was dropped
   (column names, no content).
2. Confirm the import steps in `apps/academorix/docs/src/internal/runbooks/oryx-import-rehearsal.md` section 3 do not ask for any file.

## 7. No file is stuck in `scanning` (CTO addition)

Files stored before ACA-2192 may sit in `scanning` and are never served. This is the internal endpoint
`POST /internal/files/scan-refuse-stuck` (`services/platform/files/src/modules/files/actions/scan.action.ts`; it is not exposed to the internet, so the
owner calls it by whatever route he uses for internal endpoints on production-gcp: **this page does not know that route**;
write it here once it is agreed).

1. **List first** (`dryRun: true` is the default). Record the **count**. It never changes anything in this mode.
2. If the count is **zero**: record it and stop.
3. If it is not zero: review the list with the owner, then run it for real (`dryRun: false`). It removes each object, marks
   the file `unscannable`, drops its queue row and audits `file.quarantined`. It **never** marks anything clean. Repeat while
   the answer says `more: true`. Record the count refused.
4. List again: the count must now be zero.

## Result (fill in; copy this table into the ticket or the release record)

Build / release checked: ______ Date and time (UTC): ______ Run by: ______ Approved by (owner): ______

| #   | Check                                              | Result (PASS / FAIL / EXCEPTION) | What you saw (no addresses, numbers or values) | Time (UTC) |
| --- | -------------------------------------------------- | -------------------------------- | ---------------------------------------------- | ---------- |
| 1.1 | Two test academies created (public ids only)       |                                  |                                                |            |
| 1.3 | B's console shows none of A's data                 |                                  |                                                |            |
| 1.4 | B's API reads of A's ids all answer `not_found`    |                                  |                                                |            |
| 1.5 | Sessions and devices are separate                  |                                  |                                                |            |
| 1.6 | The same the other way round                       |                                  |                                                |            |
| 1.8 | Both test academies deleted (owner's yes recorded) |                                  |                                                |            |
| 2.1 | Email: SPF / DKIM / DMARC all PASS                 |                                  |                                                |            |
| 2.2 | SMS arrived; sender ID shown                       |                                  |                                                |            |
| 3.1 | SMS provider secrets set (names only)              |                                  |                                                |            |
| 3.3 | Provider-delivered status for a real staff send    |                                  |                                                |            |
| 4.1 | WhatsApp secrets not set                           |                                  |                                                |            |
| 4.2 | `notifications.familyInvites.whatsapp` is off      |                                  |                                                |            |
| 4.3 | No WhatsApp row in the delivery log                |                                  |                                                |            |
| 5   | Consent texts approved, per kind and language      | (one row per kind x en / ar)     |                                                |            |
| 6.1 | Import source has no file columns (or dropped)     |                                  |                                                |            |
| 7.1 | Stuck-in-scanning count (dry run)                  | count: ______                    |                                                |            |
| 7.3 | Refused for real (only if the count was not zero)  | count: ______                    |                                                |            |
| 7.4 | Count after: zero                                  |                                  |                                                |            |

Consent texts (section 5), one line each: kind | en PASS / FAIL | ar PASS / FAIL | wording version shown (versioned kinds only)

Exceptions the CTO accepted in writing (who, when, what): ______

Open follow-ups (each with an owner): ______
