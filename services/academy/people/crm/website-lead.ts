import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { InferEntity } from "@mikro-orm/core";
import { createHash } from "node:crypto";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, info } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { coded, guard } from "../../../lib/errors";
import { idempotent } from "../../../lib/idempotency";
import { authAs } from "../../../lib/synthetic-auth";
import { auditValuesPurgeRequested } from "../../../platform/audit/events";
import { recordSystemAudit } from "../audit-publish";
import { idempotencyStore } from "../cache";
import { platformInteger } from "../platform-settings";
import { rememberRoot, tenantRoot, type Actor, type ScopeRef } from "../core";
import { LeadRow, TrialBookingRow, TrialSessionRow } from "../entities";
import { getOrm } from "../orm";
import { publishLeadChanged } from "./lead-events";
import { logActivity, setStage } from "./shared";

/*
 * A confirmed website form becomes a lead (plan sites-builder Stage 4 §9.12, canvas SiteTrialCode
 * "What staff see in Enrolment", EditorForms "Where requests land"). Internal only: marketing calls
 * it after the family confirmed their email or phone with a code, passing the tenant it resolved
 * from the website host (never client input).
 *
 *   - Always a lead, `source = website`, the parent's details only (name, email, phone; the child's
 *     first name only when typed). Never an account, guardian, athlete or child record. No
 *     marketing consent (the form has no marketing tick): `consent.marketing = false`.
 *   - A trial request takes NO place (open decision B): the lead says which session was asked for
 *     and staff book it from the lead ("Confirm a time"), which is the existing `bookTrial`.
 *   - "Confirm automatically while places are open" (SiteTrialInstant, academy setting `auto`): the
 *     place is booked at once (a `trial_bookings` row, lead → Trial booked) only while the session
 *     still has more free places than the academy keeps for staff and starts more than 12 hours
 *     from now; otherwise it turns back into a request (`waits`), never an overbooking. The session
 *     row is locked while it counts.
 *   - Idempotent on marketing's request id, durably (SI20 d): the lead's id is derived from the
 *     tenant and the request id (`websiteLeadId`, so the primary key is the unique key), and the
 *     transaction first takes an advisory lock on that pair and looks the lead up again. Two
 *     simultaneous confirms, or a retry after the cache lost its entry, find the first lead and
 *     return its answer; the cache below only saves the round trip.
 *   - The family's answers on the academy's own questions are kept on the lead only while the
 *     email (the contact a registration is matched by) was proved with the code; with an
 *     unverified email they are not stored at all (SI20 e).
 *
 * Retention (§9.10): an unconverted website lead (no registration, not won) is deleted 12 months
 * after its last change of stage (`_purgeWebsiteLeads`, daily). Audit carries ids only.
 */

export interface WebsiteLeadRequest {
  tenantId: string;
  /** Marketing's request id (uuid): the idempotency key. */
  requestId: string;
  kind: "trial" | "register" | "enquiry";
  contact: { name: string; email: string | null; phone: string | null };
  childFirstName: string | null;
  /** "8-11". */
  ageBand: string | null;
  message: string | null;
  sportKey: string | null;
  /** The branch's scope id (`scp_…`) when the site chose one. */
  branchScopeId: string | null;
  /** The trial session asked for (`evt_…`); null = "No date suits me" or not a trial. */
  trialEventId: string | null;
  /** The programme asked for (`tem_…`), register or enquiry. */
  teamId: string | null;
  mode: "staff" | "auto";
  keptPlaces: number;
  /** Register: who is joining, and the academy's questions answered (label and value). */
  forWhom: "child" | "self" | null;
  answers: { label: string; value: string }[];
  reference: string;
  /** The contacts the family did NOT prove with the code ("email", "phone"): marked on the lead (SI20). */
  unverified?: ("email" | "phone")[];
  /** Register: the consent boxes the server found ticked ("guardian", "terms") and when (SI32). */
  consentGiven?: string[];
  consentAt?: string;
  /** The version of the academy's own questions the answers were given to (kept with them). */
  questionsKey?: string | null;
  questionsVersion?: number | null;
}

export interface WebsiteLeadResult {
  leadId: string;
  outcome: "requested" | "booked" | "waits";
  trialBookingId: string | null;
}

const WEBSITE: Actor = { userId: null, name: "Website" };
const AUTO_CUTOFF_MS = 12 * 3_600_000;
const RETENTION_MONTHS = 12;
/** The platform setting `people.leads.retentionMonths` (Ops; default 12, never more than 12). */
const retentionMonths = () =>
  platformInteger("people.leads.retentionMonths", RETENTION_MONTHS, { min: 1, max: 12 });

/** "Fatima Al Zaabi" → first and last name as the lead keeps them (pure; exported for tests). */
export function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.replace(/\s+/g, " ").trim().split(" ");
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

/**
 * Whether an automatic booking may take a place (pure; exported for tests): the session is still
 * scheduled, starts more than 12 hours from now, and more places are free than the academy keeps.
 */
export function autoBookable(
  s: { status: string; startsAt: Date; capacity: number },
  booked: number,
  keptPlaces: number,
  now = new Date(),
): boolean {
  return (
    s.status === "scheduled" &&
    s.startsAt.getTime() - now.getTime() > AUTO_CUTOFF_MS &&
    s.capacity - booked > Math.max(0, keptPlaces)
  );
}

/**
 * The lead's id for one hand-off (pure; exported for tests): a UUID made from the tenant and
 * marketing's request id, so one request can only ever be one row (the primary key refuses a second).
 */
export function websiteLeadId(tenantId: string, requestId: string): string {
  const h = createHash("sha256")
    .update(`website-lead\u0000${tenantId}\u0000${requestId.trim().toLowerCase()}`)
    .digest();
  h[6] = (h[6]! & 0x0f) | 0x80;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return toPublicId(
    "lead",
    `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`,
  );
}

const SOURCE_DETAIL = { trial: "Trial request", register: "Registration", enquiry: "Question" };

const bandWords = (band: string | null) => {
  const m = /^(\d*)-(\d*)$/.exec(band ?? "");
  if (!m) return null;
  return m[1] && m[2]
    ? `Ages ${m[1]} to ${m[2]}`
    : m[1]
      ? `Ages ${m[1]} and over`
      : `Up to ${m[2]}`;
};

const idOr = (kind: "scope" | "event" | "team", v: string | null) => {
  if (!v) return null;
  try {
    fromPublicId(kind, v);
    return v;
  } catch {
    return null;
  }
};

/** The academy's root scope: remembered by people, else read from tenancy once and remembered. */
async function rootOf(tenantId: string): Promise<ScopeRef | null> {
  const known = await tenantRoot(tenantId);
  if (known) return known;
  // The academy's root node, asked as a system caller of that tenant (tenancy's internal lookup;
  // the tenant was resolved by marketing from the website host, never from client input).
  const root = await tenancy
    .rootScope({ authData: authAs({ tenantID: tenantId, name: "Website" }) })
    .catch(() => null);
  if (!root) return null;
  await rememberRoot(tenantId, root.id, root.path);
  return { scopeId: root.id, path: root.path };
}

export const createWebsiteLead = api(
  { expose: false, method: "POST", path: "/internal/people/website-leads", sensitive: true },
  async (req: WebsiteLeadRequest): Promise<WebsiteLeadResult> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      const name = splitName(req.contact.name);
      if (!name.firstName || (!req.contact.email && !req.contact.phone))
        throw coded.invalidArgument("people_invalid_argument", "a name and a contact are needed");
      return idempotent(
        idempotencyStore,
        { tenant: req.tenantId, actor: "-", op: "createWebsiteLead", key: req.requestId },
        async () => {
          const root = await rootOf(req.tenantId);
          if (!root)
            throw coded.failedPrecondition(
              "people_this_academy_is_not_taking_online",
              "this academy isn't taking online requests yet",
            );
          const eventId = idOr("event", req.trialEventId);
          const branch = idOr("scope", req.branchScopeId);
          const orm = await getOrm();
          const now = new Date();
          const leadId = websiteLeadId(req.tenantId, req.requestId);
          // The email is what a registration is matched to a lead by: the answers are kept only when
          // it was proved (or there is none), never next to an address anyone could have typed.
          const answersKept = !req.unverified?.includes("email");
          const out = await withTenant(orm, { tenantID: req.tenantId }, async (em) => {
            // The durable claim: one request is one lead. The lock is held to the end of this
            // transaction, so a second confirm waits, then finds the committed lead and answers
            // with it (the lead's own id is the unique key if the lock were ever skipped).
            await em.execute("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [
              `website-lead:${req.tenantId}:${req.requestId.trim().toLowerCase()}`,
            ]);
            const known = await em.findOne(
              LeadRow,
              { id: leadId as never },
              { filters: { scope: false } },
            );
            if (known) {
              const bookingId = (known.trialBookingId as string | null) ?? null;
              return {
                leadId,
                scopePath: known.scopePath,
                outcome: (bookingId
                  ? "booked"
                  : req.mode === "auto" && eventId
                    ? "waits"
                    : "requested") as WebsiteLeadResult["outcome"],
                bookingId,
              };
            }
            let session: InferEntity<typeof TrialSessionRow> | null = null;
            if (eventId) {
              await em.execute(
                "SELECT 1 FROM trial_sessions WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND id = ? FOR UPDATE",
                [fromPublicId("event", eventId)],
              );
              session = await em.findOne(
                TrialSessionRow,
                { id: eventId as never },
                { filters: { scope: false } },
              );
            }
            const scope = session
              ? { scopeId: session.scopeId as string, path: session.scopePath }
              : root;
            const l = em.create(LeadRow, {
              id: leadId as never,
              tenantId: req.tenantId as never,
              scopeId: scope.scopeId as never,
              scopePath: scope.path,
              stage: "new",
              source: "website",
              sourceDetail: `${SOURCE_DETAIL[req.kind]} · ${req.reference}`,
              referredByUserId: null,
              referredByName: null,
              contact: {
                firstName: name.firstName.slice(0, 80),
                lastName: name.lastName.slice(0, 80),
                email: req.contact.email?.trim().toLowerCase() || null,
                phone: req.contact.phone?.trim() || null,
              },
              child: req.childFirstName?.trim()
                ? { firstName: req.childFirstName.trim().slice(0, 40), dateOfBirth: null }
                : null,
              sportKey: req.sportKey ?? session?.sportKey ?? null,
              branchScopeId: (branch ?? null) as never,
              ownerUserId: null,
              ownerName: null,
              consent: { marketing: false, recordedAt: now.toISOString(), via: "web_form" },
              // The answers stay off the activity text (a wider audience than the PII table allows: an
              // academy can ask about allergies); they sit here and move to the registration (SI20 e),
              // only when the email was proved (a registration finds its lead by that email).
              websiteAnswers:
                answersKept && req.answers.some((x) => x.label !== "birth_year")
                  ? {
                      key: req.questionsKey ?? null,
                      version: req.questionsVersion ?? null,
                      answers: Object.fromEntries(
                        req.answers
                          .filter((x) => x.label !== "birth_year")
                          .slice(0, 10)
                          .map((x) => [x.label.slice(0, 120), x.value.slice(0, 200)]),
                      ),
                    }
                  : null,
              followUpOn: null,
              lostReason: null,
              trialBookingId: null,
              registrationId: null,
              createdAt: now,
              updatedAt: now,
              stageChangedAt: now,
            });
            const lines = [
              `${SOURCE_DETAIL[req.kind]} from the website, contact confirmed (${req.reference})`,
              bandWords(req.ageBand),
              req.forWhom === "self" ? "For themself (18 or over)" : null,
              req.answers.find((x) => x.label === "birth_year")
                ? `Birth year: ${req.answers.find((x) => x.label === "birth_year")!.value.slice(0, 4)}`
                : null,
              req.unverified?.length
                ? `Not verified: ${req.unverified.map((u) => (u === "phone" ? "phone number" : "email address")).join(", ")}`
                : null,
              !answersKept && req.answers.some((x) => x.label !== "birth_year")
                ? "Answers to the academy's questions not kept: the email address was not verified"
                : null,
              req.consentGiven
                ? `Consent given: ${req.consentGiven.join(", ") || "none"}${req.consentAt ? ` (${req.consentAt.slice(0, 10)})` : ""}`
                : null,
            ].filter((x): x is string => !!x);
            logActivity(em, req.tenantId, l.id, "system", lines.join("\n"), WEBSITE);
            if (req.message?.trim())
              logActivity(
                em,
                req.tenantId,
                l.id,
                "note",
                req.message.trim().slice(0, 1000),
                WEBSITE,
              );

            let outcome: WebsiteLeadResult["outcome"] = "requested";
            let bookingId: string | null = null;
            if (session) {
              const booked = await em.count(TrialBookingRow, {
                eventId: session.id as never,
                status: { $ne: "cancelled" },
              });
              if (req.mode === "auto" && autoBookable(session, booked, req.keptPlaces, now)) {
                const b = em.create(TrialBookingRow, {
                  id: newPublicId("trialBooking"),
                  tenantId: req.tenantId as never,
                  eventId: session.id as never,
                  leadId: l.id as never,
                  registrationId: null,
                  childName:
                    `${l.child?.firstName ?? l.contact.firstName} ${l.contact.lastName}`.trim(),
                  status: "booked",
                  outcome: null,
                  note: null,
                  bookedAt: now,
                  bookedByUserId: null,
                });
                l.trialBookingId = b.id as never;
                bookingId = b.id;
                outcome = "booked";
                logActivity(
                  em,
                  req.tenantId,
                  l.id,
                  "trial",
                  `Trial booked from the website: ${session.title}`,
                  WEBSITE,
                );
                setStage(em, l, "trial_booked", WEBSITE);
              } else {
                outcome = req.mode === "auto" ? "waits" : "requested";
                logActivity(
                  em,
                  req.tenantId,
                  l.id,
                  "trial",
                  `Trial requested from the website: ${session.title}, ${session.startsAt.toISOString()}. No place is taken until staff confirm it.`,
                  WEBSITE,
                );
              }
            } else if (req.kind === "trial") {
              logActivity(
                em,
                req.tenantId,
                l.id,
                "trial",
                "No trial date suits them: call to find a time.",
                WEBSITE,
              );
            }
            await em.flush();
            return { leadId: l.id, scopePath: l.scopePath, outcome, bookingId };
          });
          // Sent on a replay too (a first run may have died after the commit); the audit key is the
          // lead's, so the line is never doubled, and the change event is harmless twice.
          await publishLeadChanged(req.tenantId, out.leadId);
          await recordSystemAudit(req.tenantId, "Website", {
            action: "lead.created",
            dedupeKey: `website-lead-created:${out.leadId}`,
            scopePath: out.scopePath,
            target: { type: "lead", id: out.leadId, label: out.leadId },
            changes: [
              { field: "source", after: "website", class: "public" },
              { field: "outcome", after: out.outcome, class: "public" },
              ...(out.bookingId
                ? [{ field: "trialBookingId", after: out.bookingId, class: "public" as const }]
                : []),
            ],
          });
          return { leadId: out.leadId, outcome: out.outcome, trialBookingId: out.bookingId };
        },
      );
    }),
);

/**
 * Academies that hold a website lead past its retention (ids only; the one cross-academy read, the
 * way coach-reminders.ts reads its academies: a connection with no tenant sees no row of a
 * tenant-owned table, so this one statement runs under the bypass the leads table's policy admits).
 */
async function tenantsWithOldWebsiteLeads(): Promise<string[]> {
  const months = await retentionMonths();
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>(
      `SELECT DISTINCT tenant_id::text AS tenant_id FROM leads
        WHERE source = 'website' AND registration_id IS NULL AND stage <> 'won'
          AND stage_changed_at < now() - make_interval(months => ?)`,
      [months],
    );
  });
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/**
 * One academy: delete its unconverted website leads (no registration, not won) whose last change of
 * stage was 12 months ago or more (a lead staff are still working is not deleted: the 12 months run
 * from the last change, not from creation), with their activity and the child's name on their trial
 * bookings. Answers how many leads went. One system audit line with counts.
 */
export async function purgeWebsiteLeadsOf(tenantId: string): Promise<number> {
  const orm = await getOrm();
  const root = await tenantRoot(tenantId);
  const months = await retentionMonths();
  const gone = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    // The activity log is append-only; only the erasure path and this retention may delete from it,
    // inside the academy's own transaction (the trigger checks the transaction's tenant too).
    await em.execute(`SELECT set_config('app.erasing', 'on', true)`);
    const tenant = fromPublicId("tenant", tenantId);
    const old = await em.execute<{ id: string }[]>(
      `SELECT id::text AS id FROM leads WHERE tenant_id = ?::uuid AND source = 'website'
         AND registration_id IS NULL AND stage <> 'won'
         AND stage_changed_at < now() - make_interval(months => ?)
       FOR UPDATE`,
      [tenant, months],
    );
    // FOR UPDATE: a lead staff or a registration touches meanwhile waits for this transaction, and the
    // rows chosen here are the rows deleted below (follow-up 39).
    if (!old.length) return 0;
    const ids = `{${old.map((r) => r.id).join(",")}}`;
    // The trial bookings of these leads carry the child's name: blank it (the booking itself is
    // the session's attendance record and stays).
    await em.execute(
      `UPDATE trial_bookings SET child_name = '', note = NULL
        WHERE tenant_id = ?::uuid AND lead_id = ANY(?::uuid[])`,
      [tenant, ids],
    );
    await em.execute(
      `DELETE FROM lead_activities WHERE tenant_id = ?::uuid AND lead_id = ANY(?::uuid[])`,
      [tenant, ids],
    );
    const removed = await em.execute<{ id: string }[]>(
      `DELETE FROM leads WHERE tenant_id = ?::uuid AND id = ANY(?::uuid[]) AND source = 'website'
         AND registration_id IS NULL AND stage <> 'won' RETURNING id::text AS id`,
      [tenant, ids],
    );
    // The audit line goes out BEFORE the transaction commits: if it cannot be sent, nothing is deleted
    // and the next daily run tries again, so personal data never goes without its record (follow-up 38).
    // The key is per academy and day, so a retry never doubles the line.
    if (removed.length)
      await recordSystemAudit(tenantId, "Website leads", {
        action: "website_lead.purged",
        scopePath: root?.path ?? "root",
        target: { type: "tenant", id: tenantId, label: null },
        changes: [
          { field: "leads", after: removed.length, class: "internal" },
          { field: "retentionMonths", after: months, class: "internal" },
        ],
        dedupeKey: `website-lead-purge:${tenantId}:${new Date().toISOString().slice(0, 10)}`,
      });
    // The audit lines about the purged leads (who, when, which fields) keep the event but lose their
    // personal values (SITE-T06: platform/audit value-purge). Ids only, 100 to a message, inside the
    // same transaction like the line above: a rolled-back delete clears values the next run clears again.
    const day = new Date().toISOString().slice(0, 10);
    for (let i = 0; i < removed.length; i += 100)
      await auditValuesPurgeRequested.publish({
        version: 1,
        dedupeKey: `website-lead-values-purge:${tenantId}:${day}:${i / 100}`,
        tenantId,
        targetType: "lead",
        targetIds: removed.slice(i, i + 100).map((r) => toPublicId("lead", r.id)),
        reason: "lead_retention",
        occurredAt: new Date().toISOString(),
      });
    return removed.length;
  });
  return gone;
}

/**
 * Daily: delete website leads that never converted (no registration, not won), 12 months after
 * their last change of stage. One try per academy, so one academy's failure leaves the others' run.
 */
export const purgeWebsiteLeads = api(
  { expose: false, method: "POST", path: "/internal/people/website-leads/purge" },
  async (): Promise<{ deleted: number }> =>
    guard(async () => {
      let deleted = 0;
      for (const tenantId of await tenantsWithOldWebsiteLeads())
        try {
          deleted += await purgeWebsiteLeadsOf(tenantId);
        } catch (e) {
          error("website leads purge failed for a tenant", {
            tenant: tenantId,
            error: e instanceof Error ? e.message : "unknown",
          });
        }
      if (deleted) info("website leads purged", { deleted });
      return { deleted };
    }),
);

export const _purgeWebsiteLeads = new CronJob("people-website-leads-purge", {
  title: "Delete unconverted website leads after 12 months",
  schedule: "30 2 * * *",
  endpoint: purgeWebsiteLeads,
});
