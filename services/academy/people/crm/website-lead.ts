import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { InferEntity } from "@mikro-orm/core";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { info } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { coded, guard } from "../../../lib/errors";
import { idempotent } from "../../../lib/idempotency";
import { authAs } from "../../../lib/synthetic-auth";
import { recordSystemAudit } from "../audit-publish";
import { idempotencyStore } from "../cache";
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
 *   - Idempotent on marketing's request id: a retried hand-off returns the first answer.
 *
 * Retention (§9.10): an unconverted website lead (no registration, not won) is deleted 12 months
 * after it came in (`_purgeWebsiteLeads`, daily). Audit carries ids only.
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
}

export interface WebsiteLeadResult {
  leadId: string;
  outcome: "requested" | "booked" | "waits";
  trialBookingId: string | null;
}

const WEBSITE: Actor = { userId: null, name: "Website" };
const AUTO_CUTOFF_MS = 12 * 3_600_000;
const RETENTION_MONTHS = 12;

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
          const out = await withTenant(orm, { tenantID: req.tenantId }, async (em) => {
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
              id: newPublicId("lead"),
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
              ...req.answers
                .slice(0, 10)
                .map((x) => `${x.label.slice(0, 120)}: ${x.value.slice(0, 200)}`),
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
          await publishLeadChanged(req.tenantId, out.leadId);
          await recordSystemAudit(req.tenantId, "Website", {
            action: "lead.created",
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
 * Daily: delete website leads that never converted (no registration, not won), 12 months after
 * they came in. Their activity goes with them (FK cascade or the delete below).
 */
export const purgeWebsiteLeads = api(
  { expose: false, method: "POST", path: "/internal/people/website-leads/purge" },
  async (): Promise<{ deleted: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const conn = orm.em.fork().getConnection();
      const tenants = await conn.execute<{ tenant_id: string }[]>(
        `SELECT DISTINCT tenant_id::text AS tenant_id FROM tenant_roots`,
      );
      let deleted = 0;
      for (const t of tenants) {
        const tenantId = toPublicId("tenant", t.tenant_id);
        deleted += await withTenant(orm, { tenantID: tenantId }, async (em) => {
          const tenant = t.tenant_id;
          await em.execute(
            `DELETE FROM lead_activities WHERE tenant_id = ?::uuid AND lead_id IN (
               SELECT id FROM leads WHERE tenant_id = ?::uuid AND source = 'website'
                 AND registration_id IS NULL AND stage <> 'won'
                 AND created_at < now() - make_interval(months => ?))`,
            [tenant, tenant, RETENTION_MONTHS],
          );
          const rows = await em.execute<{ id: string }[]>(
            `DELETE FROM leads WHERE tenant_id = ?::uuid AND source = 'website'
               AND registration_id IS NULL AND stage <> 'won'
               AND created_at < now() - make_interval(months => ?)
             RETURNING id::text AS id`,
            [tenant, RETENTION_MONTHS],
          );
          return rows.length;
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
