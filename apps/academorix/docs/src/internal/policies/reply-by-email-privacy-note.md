# Privacy note: reply by email into a message thread (ACA-2162)

Status: **DRAFT for the owner and outside counsel. This is not legal advice.** Prepared by Layla · Privacy, an
AI role of the Figentra team, on 23 November 2026. A human lawyer and the named DPO (FIG-84) review and sign it.
Wherever the law decides the answer, the text says "for counsel to confirm".

**Pilot position.** The switch `messaging.replyByEmail` (academy scope, default off) stays **off** for the Oryx
pilot. Two-way messaging itself is phase 2 and is refused by the server while the `messages` module is off
(`services/comms/messaging/gate.ts:9-26`, owner decision D2, ACA-2011; pilot cut ACA-2004). So in the pilot
**no inbound email is processed**. This note sets the conditions for turning it on later for a real academy.

**What was read.** The folder given (`.claude/worktrees/build-box`) is not a git checkout and has no `docs/`
folder. Everything below was read from the main repository with `git show`:

- `origin/main` at **`d2f9b5c957`** (merge of PR #1007, 23 Nov 2026 10:54 +0200). Paths and line numbers are as
  they are on that commit.
- The legal documents v1.0 (`apps/academorix/docs/src/internal/policies/legal/v1.0/`) are **not on `origin/main`** yet. They were read from
  `origin/integrate/train-2026-11-23-20k` at **`93538f9d01`** (commit `0b61b2cce9`, ACA-2108).
- The feature itself is **not built** on `origin/main`: no file mentions `replyByEmail` or `reply.academorix.com`.
  The design comes from the Linear issue ACA-2162 as the caller passed it.

The legal entity is **Figentra Technologies FZ-LLC** (ACA-2113; no licence detail until the new licence is issued). Whether it is processor for the
academy (controller), as the DPA v1.0 says (`apps/academorix/docs/src/internal/policies/legal/v1.0/dpa.en.md:55`), is for counsel to confirm (FIG-81).

---

## 1. What inbound mail stores

**Kept (in our system).** Only the reply text, after quoted history and signatures are stripped, stored as one
ordinary message in the thread: the `messages` table of `services/comms/messaging`, its own Postgres database,
row-level security ENABLE + FORCE (`AGENTS.md:136`). The row is the same as an app message: thread, sender (the
member the code belongs to), sender kind and name, body, send time and `retain_until`. The body is classed as
personal data and **safeguarding evidence** (`services/comms/messaging/AGENTS.md:29`). The body limit is the
normal 4,000 characters (`packages/academorix/domain/src/messaging/threads.ts:111-122`).

**Also kept, new.** A reply-code table: the code's hash, tenant, thread, member, expiry and the reason it was
revoked. It holds no address, subject or body. It must be looked up before a tenant is known, so it is global
by design, like the file scan queue (`services/platform/files/AGENTS.md:77`), and its access is code-enforced.

**Not kept.** The raw MIME, every header (including `From`, `To`, `Subject`, `Received`, authentication
headers), the HTML part, quoted history, signatures, the sender's display name, and every attachment (not
fetched at all, see point 5). The sender's address is compared and then dropped. None of these reach logs,
events, analytics or the audit chain. Messaging events already carry ids only
(`services/comms/messaging/AGENTS.md:22-23`).

**Audit.** Ids and counts only, the same shape the inbound WhatsApp path already writes: action `message.sent`,
the message and thread ids, `channel` and `length` (`services/comms/messaging/whatsapp-inbound.ts:62-77`). For
email the channel is `email`. A refused reply is recorded with a reason code only (no address, no text).

**What Resend holds, and for how long.** Resend receives the whole email at `reply.academorix.com`: headers,
body, quoted history, signature and any attachment. Its `email.received` webhook carries metadata only (sender,
recipients, subject, attachment names); the body is fetched with a second API call
(`.agents/skills/resend/references/receiving.md:5`, `:62-86`, `:143-157`). Once the message is stored, the
handler deletes the email from Resend through the API. Until then, and if a delete fails, Resend holds the full
email, including the subject line, which can name a child (`apps/academorix/docs/src/internal/adr/0046-regional-cells-data-residency.md:271`).

- **Condition before switch-on:** the deletion is proven, not assumed. Engineering shows (a) that Resend's API
  deletes a received email and its attachments, (b) what Resend still keeps after deletion (logs, metadata,
  backups) and for how long, and (c) a daily sweep that retries failed deletes and alerts on any received email
  older than 24 hours. The repo's Resend notes describe receiving but **not** deleting a received email (Unverified).
- **Condition before switch-on:** the handler never logs the sender address, subject or any body text; a test
  pins this, as for SMS and WhatsApp (`services/platform/notifications/AGENTS.md:16-18`).

## 2. Retention

A reply posted by email is an ordinary message, so it gets the thread's retention: **7 years** when the thread
involves a minor, **2 years** otherwise (owner decision; `AGENTS.md:131`;
`packages/academorix/domain/src/messaging/threads.ts:271-273`). `involvesMinor` is fixed when the thread is
planned (`threads.ts:183`), and a reply only inherits it, as the WhatsApp path does
(`whatsapp-inbound.ts:20-25`, `:56`). The daily purge deletes messages past `retain_until`
(`services/comms/messaging/api.ts:2220-2235`, `purgeDaily` at `:2266`). Erasure, member erasure and the
account export already cover every message, whatever channel brought it (`services/comms/messaging/gate.ts:18-22`).

Copies outside our system are not covered by this retention: the member's own mailbox keeps the sent reply, and
Resend keeps the received email until it is deleted (point 1).

- **Condition before switch-on:** the email path stores `retain_until` through the same function as the app
  path, with a test for a minor thread (7 years) and an adult thread (2 years).
- For counsel to confirm: whether 7 / 2 years is proportionate for messages that arrive by email, and whether
  the privacy policy should say that a member's own mailbox keeps their sent replies outside the academy's control.

## 3. Guardian copy on under-18 threads

The copy rule belongs to the thread, not to the channel. A guardian is copied on every staff ↔ under-18 thread
when it is planned (`threads.ts:144-194`), and the rule can never be turned off
(`services/comms/messaging/settings-definitions.ts:7-9`, `:25-31`). A reply by email is posted into the same
thread through the normal write path, so a reply from a minor or from a staff member reaches the copied guardian
exactly as an app reply does. All other messaging rules still apply: no staff delete, reports, and the DSL's
restricted `messages.oversee` reading with each read logged (`AGENTS.md:131`; `api.ts:221`, `:1870-1879`).

Two points need a decision, because email changes who holds copies:

- **Staff replies leave a copy in the staff member's mailbox.** A staff ↔ minor exchange then also sits in a
  mailbox the academy may not control (a personal address, a shared phone). Today only a 90-character preview
  goes out by email (`settings-definitions.ts:15-17`).
- **A minor replying by email** needs a verified email on their own account; the reply still reaches the guardian.

- **Condition before switch-on:** the email path calls the same send function as the app (`sendMessage`,
  `services/comms/messaging/api.ts:1470`) with a test: a reply by email from a minor and from a staff member on a
  staff ↔ under-18 thread is visible to the copied guardian and to the DSL.
- **Owner decision needed:** may staff reply by email at all, and may minors? Recommended for v1: **guardians and
  adult athletes only**; staff and minors reply in the app. Counsel to confirm whether staff replies held in
  staff mailboxes create a safeguarding or records duty for the academy.

## 4. Spoofing and sender verification

**The controls in the design (ACA-2162).**

- **The code.** 128-bit random, one per (thread, member), stored only as a hash and bound to that member. It
  expires after 90 days, or when the member leaves the thread, or when the thread closes. A random 128-bit code
  can't be guessed; hashing means a database leak does not reveal live codes. (The Head of Engineering's list says
  "signed": a signature adds nothing to a random code that is looked up by hash; it would matter only if the code
  were stateless. Engineering to settle the wording.)
- **The tenant comes from the code only**, never from the address, subject or a header (AGENTS.md rule 10).
- **The webhook** is checked with its Svix signature before anything is read, as the existing Resend webhook does
  (`services/platform/notifications/email-webhooks.ts:25-28`, `:48-49`;
  `services/platform/notifications/AGENTS.md:19-20`).
- **The sender** must equal the member's verified email (identity keeps an `emailVerified` flag,
  `services/platform/identity/api.ts:248-251`).
- **At post time** the code is valid and unexpired, the member is still in the thread, the thread is open, and the
  messaging module and `messaging.replyByEmail` are both on for the academy.
- **Also:** auto-replies are ignored; rate and size limits apply.

**On a mismatch.** Nothing is posted. A short, polite email goes to the member's **verified** address, never to
the sender: "We received a reply to a conversation from an address that isn't yours, so we didn't post it. Reply
from <your verified address>, or open the app." It names no child, quotes no text and carries no new code. An
unknown or expired code is dropped silently (no reply at all), so the address can't be used to bounce mail at
strangers.

**What remains (residual risk).** The `From` line of an email can be forged. Someone who has **a leaked code**
(from a forwarded notification, a shared family mailbox, a mail-client sync, a screenshot) **and** forges `From`
as that member's address could post as that member, into a thread that may involve a child. The code limits the
damage to one thread and one member for at most 90 days. A shared mailbox is a separate case: anyone who can
read it can also send from it, and no check tells them apart.

**Recommended mitigations.**

1. **Check the email's authentication verdict.** Reject the reply when DMARC fails, or when neither SPF nor DKIM
   passes in alignment with the `From` domain. Resend's webhook payload carries no verdict
   (`receiving.md:62-86`); the full message fetch returns `headers` (`receiving.md:153-155`), which may include an
   `Authentication-Results` header added by Resend's receiving servers. **Unverified:** engineering must confirm
   that Resend adds and signs that header, and that the sender can't inject it. If no trustworthy verdict exists,
   say so to the owner; the residual risk above is then larger.
2. **Domains with no DMARC policy** (some small or local mail providers) can't be checked that way. Owner
   decision: refuse replies from them (safer, some families can't use the feature) or accept them with the
   residual risk recorded.
3. **Tighter codes on minor threads:** a shorter expiry (for example 30 days) and a new code with every
   notification email, so an old forwarded email stops working.
4. **Tell the member**: every reply posted by email shows "sent by email" in the thread, and the member can revoke
   their reply codes from the app.
5. **Rate-limit the mismatch notices** (for example one per member per hour), so forged mail can't flood a
   family's inbox.

- **Condition before switch-on:** the authentication-verdict check (1) is built, or the owner accepts in writing
  the residual risk of a forged `From` plus a leaked code on threads that may involve children.
- **Condition before switch-on:** tests for each refusal: wrong sender, expired code, member left, thread closed,
  feature off, auto-reply, over the rate or size limit, failed authentication verdict.
- **Unverified:** the messaging service on `origin/main` has no "thread closed" state (only a per-member archive
  mark, `services/comms/messaging/entities.ts:64`). Engineering must define what "the thread closes" means
  before the code can expire on it.

## 5. Attachments

Not processed in v1. The handler does not fetch any attachment from Resend; it posts the text only and deletes
the whole email, attachments included, from Resend. The member gets no silent loss: the thread shows the text,
and a short note goes back to their **verified** address saying attachments sent by email aren't added and that
they can attach the file in the app.

- **Condition (if ever allowed):** an attachment enters only as a `message` file slot through the existing
  upload and virus-scan path, and is never shown before a `clean` verdict
  (`services/platform/files/scan.ts:24-40`; `services/platform/files/AGENTS.md:49`;
  `services/comms/messaging/AGENTS.md:8-9`). The scan must run inside the academy's data region
  (`packages/academorix/domain/src/data-regions.ts:172-176`). That change needs its own privacy review: emailed
  attachments can carry medical letters, photos of children and identity documents.

## 6. Sub-processor and data residency

**What changes.** Resend already processes outbound email: recipient address, subject and rendered body,
including message previews that may name a child (`apps/academorix/docs/src/internal/adr/0046-regional-cells-data-residency.md:271`;
`services/platform/notifications/providers/resend.ts:4-34`). Reply by email adds a **new kind of processing**:
Resend **receives and holds** parents' and members' **free-text writing about children**, with quoted history,
signatures and attachments, until it is deleted. Families can write about health, injuries, custody or
safeguarding worries in a reply, so the content can be special category even though the product doesn't ask for it.

**Against the owner's residency rule.** The owner's rule is that academy personal data stays in the home region
(UAE first): `apps/academorix/docs/src/internal/adr/0046-regional-cells-data-residency.md:1-5`, `:47-56`;
`packages/academorix/domain/src/data-regions.ts:1-21`; the brief for this role names AWS me-central-1. The
owner's decision of 14 Nov 2026 is that, once Amazon SES is live in-region, **only card payments and AI
processing leave the UAE** (`apps/academorix/docs/src/internal/runbooks/integrations-and-secrets.md:110-115`, `:180-186`). Today every
environment still sends with Resend (`services/lib/env-config.ts:242-248`). Inbound replies through Resend would
be a **new, lasting flow of family content out of the region**, against that decision.

**Where Resend processes it is not settled.** The issue says inbound is on Resend receiving in **eu-west-1
(Ireland)**. The region registry records Resend for the UAE as `transfer_basis`, location **`us`**
(`data-regions.ts:146-150`). Resend domains have a fixed region chosen at creation and default to `us-east-1`
(`.agents/skills/resend/references/domains.md:173`, `:197`). Unverified: whether receiving on a domain created
in eu-west-1 stores the email only in the EU, and where Resend's API, webhook and logs keep data.

**Where the data lives is also not settled across documents.** The legal documents v1.0 say academy data is
hosted on Google Cloud in Doha, Qatar, with a planned move to AWS UAE (`apps/academorix/docs/src/internal/policies/legal/v1.0/dpa.en.md:38`, `:94`,
`:181-183`), while the registry and the role brief say AWS me-central-1. For this feature it doesn't change the
answer: either way, Resend is outside the hosting country.

**Options for the owner** (recommended first):

1. Keep `messaging.replyByEmail` off until inbound mail can be received in-region (for example Amazon SES
   receiving in the academy's region, if AWS offers it there: **Unverified**, engineering to check in the SES
   console, as the SES runbook requires for sending, `integrations-and-secrets.md:113-115`).
2. Allow Resend inbound as a **recorded exception**, like AI (`data-regions.ts:161-165`), with: deletion within
   minutes, no attachments, a documented transfer basis, and only for academies that accept it in writing.

- **Condition before switch-on (any real academy):** the owner confirms in writing which option applies. Without
  it the switch stays off.
- **Condition before switch-on:** the region registry gets an inbound-email entry (or the Resend note is widened)
  with the confirmed location, and the Resend location (`us` in code, Ireland in the issue) is reconciled.
- **Condition before switch-on:** Resend's DPA covers receiving as well as sending, and the transfer basis for
  the UAE PDPL (Federal Decree-Law 45 of 2021) and, for Saudi academies, the Saudi PDPL transfer regulations is
  recorded. For counsel to confirm.
- For counsel to confirm: whether a new purpose for an existing sub-processor triggers the 30-day sub-processor
  notice and objection right (`apps/academorix/docs/src/internal/policies/legal/v1.0/dpa.en.md:86-90`).

## 7. Updates needed

### 7.1 DPIA

There is **no messaging DPIA** in `apps/academorix/docs/src/internal/policies` on `origin/main` (the DPIAs there cover community, Oversight,
avatars, video analysis, the AI agent and brand import). The Oryx pilot DPIA (ACA-105) leaves messaging out
because it is phase 2. The nearest pattern for a provider outside the UAE is risk 11 of
`apps/academorix/docs/src/internal/policies/dpia-academy-community.md:375-392` (video stays off unless the provider confirms in-region).

Recommended: a phase-2 **messaging DPIA** (`apps/academorix/docs/src/internal/policies/dpia-messaging.md`) written before messaging is turned
on for any academy, with a reply-by-email section that adds:

- **Processing:** members' email replies, received by Resend at `reply.academorix.com`, fetched, stripped and
  stored as messages; attachments not processed; the email deleted from Resend after import.
- **Data:** reply text (may contain special-category data about children, unprompted); reply codes (hash only);
  verified email used for comparison only.
- **Recipients:** thread members (guardian copy kept), the DSL through `messages.oversee`; Resend as processor.
- **Transfer:** Resend outside the home region (point 6), with the owner's decision recorded.
- **Risks, each with its controls and what remains:** (a) forged `From` plus a leaked code (point 4); (b) content
  held at Resend longer than intended if deletion fails (point 1); (c) quoted history or signatures not fully
  stripped, so extra text is kept as safeguarding evidence for 7 years; (d) staff ↔ minor content kept in staff
  mailboxes (point 3); (e) attachments sent and silently lost, or later processed without a scan (point 5);
  (f) a shared family mailbox lets another person post as the member.
- **Conditions:** the "Condition before switch-on" lines of this note.
- **Sign-off:** owner and the named DPO (FIG-84); counsel's answers to the questions below.

### 7.2 Sub-processor list, DPA Annex C and privacy policy (v1.0.1)

The pinned files in `apps/academorix/docs/src/internal/policies/legal/v1.0/` are not edited. A v1.0.1 would need, **only if the owner allows Resend
inbound (option 2)**:

- **DPA Annex C** (`dpa.en.md:185`, and the matching line in `dpa.ar.md`): "Resend — delivery of transactional
  email." becomes "Resend — delivery of transactional email and, for academies that turn on reply by email,
  receipt of members' email replies to message notifications. Replies are held only until they are added to the
  conversation, then deleted. Attachments are not kept. Processed in [region, once confirmed]."
- **DPA section 8** (`dpa.en.md:92-98`): name inbound email replies as data a sub-processor processes outside the
  hosting country, and the basis.
- **Privacy policy** sub-processor list (`privacy.en.md:145`) with the same words; section 10, international
  transfers (`privacy.en.md:166-174`), naming received email replies; the data list (around `privacy.en.md:65`)
  adding "replies you send by email to a conversation".
- **CHANGES.md** for v1.0.1, and the sub-processor change notice if counsel says it applies.
- **Public help page** `apps/academorix/docs/src/content/docs/privacy-and-data/where-data-is-stored.mdx:11-19` today says
  messaging providers *deliver* email; it would need to say they also *receive* replies when the academy turns
  the feature on.

If the owner chooses option 1 (in-region receiving), the documents need the in-region provider instead, and
Resend's entry stays as it is.

### 7.3 AGENTS.md PII table: new row

Proposed row, next to **Messages** (`AGENTS.md:131`):

> | **Inbound email replies** (ACA-2162): stripped reply text posted as a message; reply codes (hash, tenant, thread, member, expiry) | `services/comms/messaging` (`messages`, as any message; reply-code table global, code-enforced); Resend receiving (`reply.academorix.com`) holds the full email only until import, then it is deleted through the API | only when `messaging.replyByEmail` is on (academy, default off; off for the pilot); the text gets every Messages rule (guardian copy, no staff delete, 7y minor / 2y adult, reports, DSL oversight); posted only when the sender equals the member's verified email and the code is valid; raw MIME, headers, subject, quoted history, signatures and attachments are never stored, logged or audited; audit records ids, channel and length only; a mismatch notice goes to the verified address only, never the sender |

The same row belongs in the messaging service's own PII table (`services/comms/messaging/AGENTS.md:27-41`), and
`apps/academorix/docs/src/internal/privacy/field-classes.json` needs the new reply-code fields classified.

---

## Questions for counsel

1. Is the processor role of Figentra Technologies FZ-LLC unchanged when it receives email on the academy's behalf (FIG-81)?
2. What transfer basis covers family replies held by Resend outside the hosting country, under the UAE PDPL and the Saudi PDPL?
3. Does a new purpose for an existing sub-processor need the 30-day notice and objection right?
4. Does special-category content that a parent volunteers in an email reply need a different legal basis or notice?
5. Do staff replies kept in staff mailboxes create a records or safeguarding duty for the academy?
6. Is the 90-day code life, and accepting replies from domains without DMARC, acceptable for threads involving children?

## Unverified

- That Resend's API deletes a received email and its attachments, and what Resend keeps after deletion.
- Where Resend stores received email (Ireland in the issue; `us` in `data-regions.ts:148`).
- That Resend adds a trustworthy `Authentication-Results` header to received email.
- Whether Amazon SES receiving is offered in me-central-1 (or the academy's region).
- What "the thread closes" means: no closed state exists on `origin/main`.
- The Linear contents of ACA-2162, ACA-2004, ACA-2011, ACA-105 and FIG-84 were not read; this note uses the caller's summary.
- Where production data is hosted today: AWS me-central-1 (registry, role brief) or Google Cloud Doha (legal v1.0).
