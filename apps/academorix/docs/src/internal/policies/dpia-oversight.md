# DPIA note: Oversight, the authorities' command centre

Status: **DRAFT. Owner sign-off required, and the DPO's answers to the questions at the end, before any
real official signs in or any real academy's figure is sent to an authority.** Today only the contract
and a demo exist (`packages/academorix/oversight-api`, `apps/oversight/oversight`): the demo runs on invented
authorities, officials and academies and holds no real personal data. `services/oversight` is not built
(its home and the authority principal are open: `cbc6fc6270:docs/history/REMAINING-TASKS.md` Oversight rows). This note is the
design the service must meet; the contract is `apps/academorix/docs/src/internal/specs/oversight-api.md` (section 2 privacy levels,
rule 8, 7.8 sign-in, section 8 requests, section 10 operations), the rules that decide privacy are code
(`@academorix/oversight-api/privacy`).

## Processing

| Item | Answer |
| --- | --- |
| Purpose | Let a sports authority (a ministry, council or federation) supervise the academies it licenses: the register, licences, inspections, enforcement cases and appeals, evidence reviews, alerts, the national and per-office picture, reports and a public register, without ever seeing a child |
| Data in | **Aggregated figures** from each academy (counts and rates of athletes by sport, age band and gender; staff counts and verification; incident, referral and concern counts; attendance and retention rates), suppressed in the academy's own context before they leave it. **Facts the academy publishes** (name, licence number and status, sports, places). **Adults by name**: the academy's staff and owners, the authority's officials. **A named record, one request at a time** (level D): what the academy shares for an approved request. **Evidence** the academy uploads (certificates, insurance, plans). **The academy's quarterly report** (counts, the owner's typed name as signer). **The call desk's log** (topic, relation, who, when, the callback number masked; never the complaint's text). **Files** (brand logos, evidence, appeal documents, facility photos, boundary files, exports). **Officials' accounts** (name, work email through the authority's SSO or directory, role, reach, sessions, passkeys, devices). **API keys** (SHA-256 of the secret and its first characters only). **Audit lines** (who, what, when, ids and counts) |
| Never | A child's name at any level but D. Safeguarding cases, medical data, messages, pickup people, photos of children. A complaint's text. The questions typed to the Assistant. A national identity number, phone number or photo from a directory (the directory connection refuses those attributes) |
| Subjects | Officials and the authority's staff; adults of the academies (owners, staff); athletes, mostly minors, **only as counts, and as a reference inside an approved request view** |
| Special risk | Small numbers that point at a child or a family (a 1 in a small place); a named record of a child; safeguarding counts; AI over authority figures; officials' sessions |
| Recipients | Officials of the same authority, inside their **reach** (the whole jurisdiction, their offices, chosen areas or sports); an outside party is `not_found` and learns nothing. The requester and the second approver of a named record, and nobody else. The academy: it sees who opened its record (the three logs of each opening) and its own scorecard. The public: level A only (the register). Sub-processors below |
| Lawful basis | **Placeholder, to be set with each authority and its counsel.** Expected: the authority's statutory supervision of licensed academies (its own controllership; Academorix a processor under a data-processing agreement); the academy's legal duty to report to its licensing authority for the aggregated figures; for a named record the legal basis the requester states (`getRequestOptions`) and the academy's own decision to share. The aggregate use of incident data needs a basis not yet written (study 02, section 7) |
| Retention | Approved reports and what they are built from follow the owner's decision of 15 Nov 2026 (same as messages): **7 years after the athlete leaves for under-18s, 2 years for adults** (the figures hold no athlete, so what is kept is the authority's store of reports and logs; to confirm below). Export files: **24 hours**, then deleted; the export log line: 7 years. A named record view: expires with its request and is never cached on a client. The position an inspector shares with an "I need help" request: kept only on the open request, for the supervisor who answers it, and removed when it is acknowledged (assumed; DPO to confirm). A complaint's text: kept nowhere. The Assistant's questions: kept nowhere. Audit lines: retention class to be set in `packages/figentra/audit` (7 years proposed). An official's account is erased with their identity account. An authority's copy of a document shared for a named record: the authority's own legal retention, at most 366 days on the platform, and not reached by the academy's erasure (**DRAFT** position, section "Erasure and an authority's copy of a named record") |

## Flows

1. **Figures in.** Each academy's figures job aggregates and suppresses in the academy's context
   (floor of at least 6, secondary suppression, rate base) and sends counts and rates to the authority's
   store **in the same regional cell** (spec rule 8: no live query into an academy). The authority's store
   suppresses again at read time where a table needs the whole picture (`@academorix/oversight-api/privacy`).
2. **Officials read.** The session (host-only cookie, `__Host-oversight`) selects the official; the host
   selects the authority; reach comes from the session and never from a request. The server cuts every
   answer to reach and applies suppression; a screen prints what arrives.
3. **A named record.** An official asks (`createRequest`), a second approver approves, the academy shares
   or refuses in its own console, and the official opens a secure view (watermark drawn by the server,
   expiry by clock). Each opening is a write, audited, in three logs, and shown to the academy. Step-up
   (a fresh second factor within 10 minutes) is asked before the request and the approval. Never in a
   notification, an export or analytics.
4. **Evidence and files.** Uploaded to private object storage (signed URLs, malware scan); a document that
   names a child is closed at once, returned unread and taken out of the authority's store
   (`returnEvidenceUnread`).
5. **The Assistant.** The authority must first agree in writing where AI may process its figures. A
   question runs on the caller's own reach with suppression applied before any figure reaches a model, with
   the refusal rules in code in front of the model (a named record, a child, a safeguarding case is
   refused). Questions and answers are not stored.
6. **Exports and reports.** A job, 24 hours, the same suppression as the screen, an audit line; a sensitive
   one needs step-up.
7. **Public register and portal.** The register is level A only. The academy's portal reports counts; the
   server refuses anything that looks like a name (`names_not_accepted`, `person_in_text`).

## Sub-processors and recipients outside the platform

| Who | For what | Where | Status |
| --- | --- | --- | --- |
| Platform infrastructure (AWS, Encore) | Everything of the service: database, jobs, files, audit | AWS me-central-1 (UAE), the authority's regional cell (ADR 0046) | Platform decision; the service joins the cell of its academies |
| Cloudflare | Serves the static app and the same-origin API proxy; sees request metadata (IP, path) | Global edge | Same as the console; the proxy Worker is not built |
| **Assistant AI provider** (through `platform/ai`, ADR 0007 and 0043) | Models for the Assistant | Processing in the EU or the US is allowed under the owner's exception of 12 Nov 2026; nothing is stored there; storage stays in the UAE. Each authority's written agreement says where (`assistant.processedIn`) | Provider and model route per the platform's list (`apps/academorix/docs/src/internal/policies/third-party-models.md`); say "not used to train models", never "zero retention", until a written zero-retention agreement exists |
| **Map tiles provider** | The basemap under the map screens | The demo uses a public CARTO style as a placeholder: **officials' viewport and IP go to a US provider**. Not acceptable for real use | Before real use: self-hosted tiles in the authority's region (spec section 5) or an in-region provider; DPA and region recorded |
| **Telephony vendor for the call desk** | Calls from parents and the public about an academy | Undecided | **Vendor undecided**; the contract is vendor-neutral and holds a masked number, a topic and a time, not the call's content. This note must be updated with the vendor, its region, recording (none is designed) and retention before the desk goes live |
| Notifications (email, SMS, in-app, through `platform/notifications`) | Alert digests, scheduled reports as sign-in links, invitations | The platform's providers and regions | Bodies carry no child's name and no figure of a small group; a report is a link that needs sign-in |
| Files (`platform/files`) | Evidence, appeal documents, brand logos, exports | Private bucket in the cell, signed URLs only, malware scan | New file purposes to be registered with the files owner |
| The authority's own identity provider | Officials' sign-in (SSO, directory sync) | The authority's | Controller is the authority; the directory refuses national id, phone and photo attributes |
| Sentry | Crash reports | Per ADR 0008 | **Not wired in Oversight yet**; when it is, no user, IP, screenshots or replay, as ADR 0008 |
| Analytics | none | none | Oversight has no analytics; if one is added it is kept off every named-record, safeguarding and request route |

## Residency

All stores of an authority and of the academies that report to it are in one regional cell, in the UAE
today (ADR 0046; `DATA_REGION_REGISTRY` has `uae`, `ksa`, `bhr`). The contract types an authority's
`dataRegion` as a registry id. AI processing outside the UAE is the one recorded exception, per authority
and in writing. Files, map tiles and telephony must follow the cell. **The demo's second invented
authority has a European-looking coast but is hosted in `uae`, a labelled sample: the registry has no
European region** (open question 6).

## Risks and controls

- **Identifying a child.** Levels A to C carry no field that could hold a child's identity (tested); a
  named record exists only inside an approved request view, opened by the requester after a second approver,
  logged three times and shown to the academy; free text is refused when it holds a name-like reference,
  an email, a number of six digits or more or a date of birth (`holdsAPerson`, every free-text write,
  every script's digits); a document that names a child is returned unread; the Assistant refuses a child
  in code.
- **Small numbers.** The authority's floor is at least 6; a count under it is `Fewer than 6`, the next
  smallest cell is hidden when exactly one is (secondary suppression), a rate needs a base and never gives a
  hidden count back, and a filter that would isolate a suppressed group is refused as an answer with ways to widen (`group_too_small`, never a small group);
  exports carry the same suppression and a `suppression_violation` writes no file.
- **Safeguarding.** Counts and times only, never a case, never an identity; per-academy and small-area
  counts are banded around the floor for everyone but the safeguarding role (open question 1); the
  case itself stays in the academy's DSL rota and `services/care/safety`.
- **An official misusing reach.** Reach is the session's: outside it answers `not_found`; step-up before a
  named record, an approval or a sensitive export; every opening and export is audited; the academy sees
  who opened its record; a second approver for named records and for the governed writes.
- **Account takeover.** Officials never use passwords: SSO where the authority connects it, otherwise a
  passkey (an e-mailed link or code only enrols or recovers a passkey, on the authority's sign-in host), plus a
  second factor; the realm session is a host-only cookie and never mints a JWT; an idle and an absolute lifetime, a device list and
  sign-out everywhere, rate limits on every sign-in step.
- **A lost or shared inspection device** (IN-7). What an inspector's device keeps while offline (answers,
  findings, notes, the visit report) is encrypted at rest: AES-256-GCM per entry under a key the server gives
  the signed-in official only (`getInspectorDeviceKey`, `no-store`), held in memory and dropped at sign-out,
  never written to the device. Storage holds ciphertext plus the entry's id, key id, official id and sealing
  time. Another official's sealed entries on a shared device are deleted 14 days after sealing. The app's
  one outbox uses this vault, and `services/oversight` issues the key (ACA-860): 32 random bytes per
  official, kept server-side only sealed (AES-256-GCM under the `OversightDeviceKeyEncryptionKey` keyring,
  bound to the authority, the official and the key id), never logged, traced or audited by value. It is
  rotated every 30 days; the retired key is handed beside the new one for 14 days so the device re-seals
  what it holds, then deleted (no key lives longer than 44 days). Ending the official's sessions leaves a
  lost device with ciphertext only.
  On a shared phone (IN-6) the signed-in official is told how many sealed items of another official wait and
  the day they are deleted, never whose they are or what they hold; they can discard them sooner, unread, only
  after a step-up (`security_setting`), and their own items stay. The discard is audited on the server
  (ACA-862): when next online the device sends one event with who discarded, the step-up id, the item count,
  the other officials' ids and the deletion day, never an item or its content; the authority's audit log
  holds it.
- **The authority as a cross-tenant way in** (ADR 0030). An authority principal has no tenant. It reads only
  what academies report as aggregates and what an academy shares for an approved request; it never reads an
  academy's own database, and an academy never sees another academy's data.
- **AI over authority figures.** Written agreement first; reach and suppression before any figure reaches a
  model; refusal rules as code; nothing stored; the platform's kill switch and credits apply.
- **Outside parties by accident.** Map tiles (above), notifications and exports are the places data could
  leave; none carries a child, and tiles move into the region before real use.

## Erasure and an authority's copy of a named record

Status: **DRAFT (ACA-2917): privacy's write-up of the CTO's working position of 30 Nov 2026. Counsel reviews it
(an outside-party step); until then it is a position, not a decision, and nothing here is built beyond what
ACA-2880 records.**

When an academy shares a named record for an approved request (flow 3), the documents it attaches are copied into
the authority's own store: `authority_files` and `authority/<aut id>/…` in the private `care-files` bucket
(`services/platform/files`, ACA-2880 wave 0, behind the `oversightNamedRecords` flag, off in production). That copy is
the authority's record, held for its supervision, not a file of the academy.

- **Working position.** An authority's copy of a named record follows **the authority's own legal retention, not the
  academy's erasure**. An academy's erasure (or a member's account erase in that academy) deletes the academy's own
  data; it does not reach a copy an authority already holds. An erasure request about that copy is the authority's to
  answer, as controller of its supervision records, under its own law.
- **A cascade stays possible.** Each copy keeps the source tenant id and the source file id (`source_tenant_id`,
  `source_file_id`). They are never returned to an official; they serve only an erasure rule and the academy's own
  log. No file name is kept. A cascade can therefore be added later without moving data.
- **Our ceiling.** Whatever the authority's retention, the platform keeps a copy at most 366 days after it was shared
  (`keep_until`); the hourly purge then deletes the object and the row. A longer retention that the authority's law
  requires is kept in the authority's own systems, not ours (to confirm with counsel and in each authority's DPA).
- **What is never copied.** Medical, safeguarding, a photo of a person, a video or a message: only document purposes
  are shared, so the position covers the documents of an approved request and nothing else.
- **What the academy and the family are told.** The academy sees each opening in its three logs. Its notice and the
  DPA must say that a record shared with a licensing authority, under the legal basis the requester stated, is then
  held by that authority under its own retention. Wording for counsel; the DPA and the Privacy notice are not changed
  by this draft.
- **Open: a cascade rule.** Whether to build a rule that, on an academy's erasure, acts on the authority's copies of
  that academy found by `source_tenant_id` / `source_file_id`: delete them, tell the authority so it decides, or
  leave them to the authority's retention (the working position). Open question 11 below; the record-of-processing
  line is in `apps/academorix/docs/src/internal/policies/processor-register.md` ("Oversight authorities").

## Open questions for the DPO

1. **Banded safety counts.** Counts that are not counts of children (concerns raised, referrals,
   incidents, emergency alerts) are exact at an office and the whole jurisdiction and banded below that
   (`none` for 0, `under` for 1 to 5, `atLeast` for 6 or more) for everyone but the safeguarding role.
   Confirm the level at which banding starts, the bands (0, 1 to 5, 6+) and whether incident counts need
   banding too.
2. **New events.** The count events at triage (severity, on time, ids only) and at referral behind "Triaged
   on time" and the safeguarding tables need sign-off (open decision I) before they go live.
3. **Legal basis**, per authority: the statutory function, the academy's duty to report, and the basis for
   the aggregate use of incident data (study 02, section 7); the data-processing agreement with each
   authority.
4. **Retention.** Confirm 7 years for under-18s and 2 years for adults for what the authority keeps, the
   export log (7 years) and the audit lines, and what "after the athlete leaves" means for figures that hold
   no athlete.
5. **Named records.** Confirm the legal bases offered to a requester, the second-approval rule, how long a
   shared record may be opened, and the watermark's content.
6. **Region.** The registry has no European region. Can an authority outside the Gulf be served, from where,
   and what happens to an academy that lives in another cell than its authority (the onboarding refusal)?
7. **AI processing.** Is each authority's written agreement enough for processing in the EU or the US, and
   what wording may be used until a zero-retention agreement exists?
8. **Map tiles.** Which in-region provider or self-hosted source, and the DPA.
9. **Call desk.** The telephony vendor, its region, whether calls are recorded (none is designed), and the
   retention of the masked callback number and the log.
10. **Officials' data.** Whether an official's approved photo, name and role shown to academies are covered by
    the authority's own notice, and how an official's name stays in audit lines after their account is erased.
11. **Erasure and authority copies** (ACA-2917, **DRAFT**). Confirm or change the working position above: an
    authority's copy of a named record follows the authority's own legal retention, not the academy's erasure. Say
    whether a cascade rule should be built (delete the copies, tell the authority to decide, or none), and what the
    academy's notice and the DPA must say. Counsel reviews; that review is an outside-party step.

## Owner decisions still open

1. Sign-off of this note, the DPO's answers above, and the lawful basis with each authority.
2. The telephony vendor and the map tiles provider (both before any real use).
3. Whether an authority outside the Gulf is in scope for launch (region).
