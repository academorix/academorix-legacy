# Academorix — agent guide

Read `README.md` and `TASKS.md` first. Product spec: `/Users/akouta/Projects/academorix-domain-blueprint.md`.

## Rules

1. **Screens use hooks from `@academorix/api/react` only.** Never import the fixture adapter
   into a screen; never call `fetch`. Tenant and scope are never request parameters.
2. **Sport-agnostic:** wording, capabilities and card fields come from `sport(key)` /
   `terminology()` in `@academorix/domain`. No `if (sportKey === "football")`.
3. **Money** is integer minor units; display with `formatMoney`. Never floats.
4. **Writes** go through the `use*` mutation hooks (they add an idempotency key and invalidate
   the affected queries). Surface `ApiError` messages with a toast; `aborted` means reload.
5. **Persona is presentation.** Hide what a persona can't do, but rely on the server's answer
   (`canManage`, `isPayer`, `canEditAttributes`) — never recompute permissions client-side.
6. **Styling:** Uniwind classes + HeroUI Native components; theme tokens from `global.css`
   (`bg-surface`, `text-muted`, `bg-accent` …). Fonts: `font-body*`, `font-heading*`. Support
   light + dark. Accessible labels on every pressable; colour is never the only signal.
7. **Native feel:** native stack headers (large titles), `NativeTabs`, `formSheet` modals,
   `expo-haptics` on confirmations, pull-to-refresh via `<Screen onRefresh>`.
8. **Secrets:** none in this repo. Never write a key, token or licence value into a file.
9. **Git:** commit only when the user asks. Stage explicit paths.
10. **Tenant and scope come from the session, never from client input.** The active tenant is
    session state set by `identity.switchTenant` (`useSwitchTenant`); the tenant id it sends is
    only a *hint*, checked against the caller's memberships (anything else answers `not_found`,
    no existence leak). A workspace subdomain or `?workspace=` is a UI hint too. The active
    *scope* (header switcher, app chip) is a view filter honoured only for a node inside the
    caller's grants (`resolveActiveScope`) and re-checked by the server. Read both through
    `@academorix/tenancy` (`TenantProvider`, `useTenant`, `useActiveScope`, `useScopeLabel`,
    `useCan`); never hard-code an academy name, a level word ("Branch") or a scope id.

## Verify

```bash
pnpm verify                                   # all workspaces
pnpm --filter @academorix/mobile typecheck    # the app
```

## PII

| Data                                                                                        | Where                                                               | Notes                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Athlete name, DOB, medical note                                                             | fixtures (fake)                                                     | coaches + guardians only; families never see other children's details                                                                                                                             |
| Guardian phone/email                                                                        | fixtures (fake)                                                     | shown to the athlete's coaches and co-guardians                                                                                                                                                   |
| Session token                                                                               | device SecureStore                                                  | cleared on sign-out                                                                                                                                                                               |
| Identity document numbers (M2)                                                              | fixtures (fake)                                                     | stored in full server-side only; every read returns `maskDocumentNumber` (last 4)                                                                                                                 |
| Consents, custody notes (M2)                                                                | fixtures (fake)                                                     | athlete's guardians, coaches and console staff; consent changes record who + when                                                                                                                 |
| **Medical card** (allergies, conditions, medication, emergency contacts) — special category | fixtures (fake), `fixtures/safety.ts`                               | guardians always; a coach only while on duty for a session with the child (30 min before → 30 min after), every read access-logged; never in notifications or analytics; not cached (`gcTime: 0`) |
| **Pickup people + photos** — special category                                               | fixtures (fake); photo is an object-storage ref, never a public URL | the child's guardians (edit) and the on-duty coach at release; one-time codes are single-use and expire                                                                                           |
| **Safeguarding cases** — special category                                                   | fixtures (fake)                                                     | DSL rota + people they add only; the raiser can't read it back; reads are logged but hidden from the family access log; notifications carry no child name or detail                               |
| Incident / injury reports, return-to-play                                                   | fixtures (fake)                                                     | the child's guardians (sign-off), the child's coaches, console staff                                                                                                                              |
| Access log ("who viewed my child's data")                                                   | fixtures (fake)                                                     | the child's guardians (minus safeguarding reads) and console staff                                                                                                                                |
| Staff credentials (background check, licence, first aid)                                    | fixtures (fake)                                                     | console staff; only the last 4 of a reference is kept in the app                                                                                                                                  |
| Emergency acknowledgements                                                                  | fixtures (fake)                                                     | console staff and the affected sessions' coaches (roll-call)                                                                                                                                      |
| Footbar connection (provider user id, status, consent record)                              | fixtures (fake), `fixtures/wearables.ts`                            | the athlete's guardians, the athlete, their coaches, console staff; connect needs a recorded guardian consent ("Share Footbar data with <academy>"); football athletes only |
| Footbar OAuth tokens (access + rotating refresh)                                            | backend only, encrypted at rest (Stage 4); **never** in a client, fixture, log or file | never sent to a client; deleted on disconnect or `invalid_grant`; the client secret is `secret("FootbarClientSecret")`, value set by a human |
| Wearable session data (distance, sprints, speeds, shots, 5-min splits, EPTS aggregates)     | fixtures (fake), `fixtures/wearables.ts`                            | the athlete's guardians, the athlete, their coaches, console staff; raw EPTS streams are never stored; profile DOB / height / weight from Footbar are dropped; academy keeps or deletes on disconnect per retention |
| PlayerCard suggestions from measured data                                                   | fixtures (fake)                                                     | coaches + console staff only (families never see drafts); applied only after the athlete's coach approves |
| Notification inbox + delivery log (titles may name a child) | fixtures (fake), `fixtures/notifications.ts` | inbox: the recipient only; delivery log: console staff (recipient name, title, channel, provider error) |
| Push device tokens | fixtures (server-side) | registered per user via `registerPushDevice`; never logged, returned or shown |
| Product analytics events (`@academorix/analytics`) | PostHog (console, mobile when wired), GA4 (landing) — only after consent; debug adapter locally | **no personal data**: catalogued props only (enum / number / boolean / public id / scrubbed label / normalised path); person + athlete ids (`ath_` `per_` `usr_` …) redacted; emails, phones, dates scrubbed; athlete personas never identified; replay masked and off on medical / safeguarding routes |
| Audit log (actor, before/after diffs, reasons, hashed IP / UA) | fixtures (fake), `fixtures/audit.ts`; `@academorix/audit` | owner / admin (`audit.view`); personal + special-category values masked unless `audit.reveal_pii` / `audit.reveal_special`; reveals need a reason and are themselves logged; IP / UA stored only as salted hashes |
| **Messages** (thread members, bodies, attachments as file slots, read marks, reports) | fixtures (fake), `fixtures/messaging.ts` | thread members only; a guardian is copied on every staff ↔ under-18 thread; staff can't delete, families hide for themselves only; kept 7 years (minor) / 2 years (adult); the DSL reads any thread via restricted `messages.oversee`, each read logged; audit records ids and counts, never the body; notification previews ≤ 90 chars, never an attachment name |
| Document files (file slots) + rejection reasons | fixtures (metadata + SHA-256); the file stays on the device / browser (local object URL) until object storage exists | the child's guardians and `documents.manage` staff; never a public URL |
| **E-signatures** (typed name, drawn signature path, signer, time, document hash, hashed device hint) | fixtures (fake), `fixtures/documents.ts` | the signing guardian, the child's other guardians, `documents.signatures.send` / `documents.manage` staff; immutable once signed; device hint stored only as a salted hash |
| **Medical profile** (card + immunisations, emergency plan, clinical notes) — special category | fixtures (fake), `fixtures/medical.ts` (card part in `fixtures/safety.ts`) | medical staff (restricted `medical.profile.read`, never implied by owner / admin); the child's guardians and an adult athlete (no clinical notes); the on-duty coach sees card + emergency plan only inside the session window; every read audited as `record.viewed` and staff reads shown in the family's access log; not cached on clients (`gcTime: 0`) |
| **Clearances + injuries** — special category | fixtures (fake), `fixtures/medical.ts` | written by medical staff only; coaches / console see status words (available · injured · cleared, clearance in date) and coach-safe restriction text — never a diagnosis; references shown to medical staff and the family only |
| **Care services on Postgres** (agent-be-care): `services/safety` (pickup people + code HMACs, gate log, timeline, consents, access log, incidents / RTP, credentials, emergency roll-calls; **safeguarding cases — special**, restrictive RLS, DSL rota only), `services/medical` (**own database; card, profile, clinical notes, clearances, injuries — special**; clinical notes behind a restrictive RLS policy), `services/messaging` (bodies = safeguarding evidence, 7y minor / 2y retention purge, no staff delete), `services/documents` (signatures immutable; device hint hashed), `services/files` (private bucket, signed URLs only) | Postgres per service (RLS ENABLE + FORCE); files in the private `care-files` bucket | see each service's `AGENTS.md` PII table; owner / admin never read safeguarding cases or clinical notes (tested); every medical read is `record.viewed` and reaches the family's access log |
| **Staff bank details** (IBAN, account holder, WPS routing code, MOL personal number) and pay (salary, payslips) | fixtures (fake), `fixtures/finance.ts` | `payroll.view` (owner / admin / finance) sees pay and **masked** bank details only (`maskIban` → `AE07 •••• 3456`, MOL id → last 4); full values never leave the fixture except inside a bank CSV / WPS SIF export (`payroll.export`, audited — the audit records who / format / headcount, never the values); pay-profile audit diffs carry the masked view; bank fields classified `pii` in `@academorix/audit` |
| Expense receipts (file refs) and reimbursement claims | fixtures (fake), `fixtures/finance.ts` | `expenses.view` roles; submitters without it see only their own claims; receipts are `FileRef`s to platform/files, never bytes or public URLs |
