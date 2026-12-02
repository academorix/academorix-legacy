import { toPublicId, tryFromPublicId, uuidv7, withGlobal } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { info } from "encore.dev/log";

import { coded, guard } from "../../../../../service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../service-kit/idempotency";
import { operatorWith } from "../../operator_roster/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { academyOf, operatorFor } from "./operator-console.action";
import { getOrm } from "../../../database/orm";
import {
  checkMove,
  checkProposal,
  proposalState,
  trailAction,
  type Checked,
} from "./proposal-rule";
import { logOperatorActionQuietly } from "../../operator_roster/services/trail.service";
import type {
  OpsProposalAddOnWire,
  OpsProposalChargeWire,
  OpsProposalCurrencyWire,
  OpsProposalDetailWire,
  OpsProposalEventWire,
  OpsProposalPeriodWire,
  OpsProposalPlanWire,
  OpsProposalStatusWire,
  OpsProposalWire,
} from "../functions/wire.function";
import { callerName } from "./caller-name";

/*
 * Ops proposals (R1-32c, ACA-1015; board OpsProposal). What Academorix offers one lead academy:
 * sales writes it in Ops from the calculator's quote (the catalogue's own rater) and moves it
 * draft -> sent -> accepted / declined, or withdraws it. There was no proposal record.
 *
 *   GET  /support/operator/proposals             open ones first, then the newest (every operator)
 *   GET  /support/operator/proposals/:id         one proposal and its history, oldest first
 *   POST /support/operator/proposals             write a draft (roster `billing`)
 *   POST /support/operator/proposals/:id/status  send, record the answer, or withdraw (`billing`)
 *
 * Global tables (`ops_proposals`, `ops_proposal_events`; migration 14), read and written through
 * operator routes only. A proposal keeps the quote as rated when it was written (the charges and
 * the price book version); the totals are worked out here from the charges (proposal-rule.ts).
 * Accepting records the academy's yes and changes no plan: the plan changes on the academy's page
 * (roster `billing`, step-up) as before. Each write lands in that academy's operator trail with
 * ids and statuses only, never the note or an amount. No step-up: a proposal moves no money and
 * changes nothing a member sees; it names its capability (`billing`) as the AGENTS.md rule asks.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const LIST_MAX = 200;

interface ProposalRow {
  id: string;
  tenant_id: string;
  academy_name: string;
  plan: OpsProposalPlanWire;
  billed_plan: OpsProposalPlanWire;
  period: OpsProposalPeriodWire;
  currency: OpsProposalCurrencyWire;
  athletes: number;
  academies: number;
  branches: number;
  staff_logins: number;
  add_ons: OpsProposalAddOnWire[] | null;
  price_book_version: string;
  charges: OpsProposalChargeWire[];
  period_minor: string | number;
  monthly_minor: string | number;
  yearly_minor: string | number;
  once_minor: string | number;
  per_year_minor: string | number;
  valid_until: string;
  note: string | null;
  status: OpsProposalStatusWire;
  created_by_name: string;
  created_at: Date | string;
  updated_at: Date | string;
  sent_at: Date | string | null;
  closed_at: Date | string | null;
}

interface EventRow {
  id: string;
  status: OpsProposalStatusWire;
  note: string | null;
  by_name: string;
  at: Date | string;
}

const iso = (d: Date | string) => new Date(d).toISOString();
const isoOrNull = (d: Date | string | null) => (d ? iso(d) : null);

function toProposal(r: ProposalRow): OpsProposalWire {
  return {
    id: toPublicId("opsProposal", r.id),
    tenantId: toPublicId("tenant", r.tenant_id),
    academyName: r.academy_name,
    plan: r.plan,
    billedPlan: r.billed_plan,
    period: r.period,
    currency: r.currency,
    athletes: Number(r.athletes),
    academies: Number(r.academies),
    branches: Number(r.branches),
    staffLogins: Number(r.staff_logins),
    addOns: r.add_ons ?? [],
    priceBookVersion: r.price_book_version,
    charges: r.charges,
    periodMinor: Number(r.period_minor),
    monthlyMinor: Number(r.monthly_minor),
    yearlyMinor: Number(r.yearly_minor),
    onceMinor: Number(r.once_minor),
    perYearMinor: Number(r.per_year_minor),
    validUntil: r.valid_until,
    note: r.note,
    status: r.status,
    createdByName: r.created_by_name,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    sentAt: isoOrNull(r.sent_at),
    closedAt: isoOrNull(r.closed_at),
  };
}

function toEvent(r: EventRow): OpsProposalEventWire {
  return {
    id: toPublicId("event", r.id),
    status: r.status,
    note: r.note,
    byName: r.by_name,
    at: iso(r.at),
  };
}

// The day as text, so a DATE never shifts with the server's time zone.
const SELECT_PROPOSAL = `SELECT p.id, p.tenant_id, p.academy_name, p.plan, p.billed_plan, p.period,
       p.currency, p.athletes, p.academies, p.branches, p.staff_logins, p.add_ons,
       p.price_book_version, p.charges, p.period_minor, p.monthly_minor, p.yearly_minor,
       p.once_minor, p.per_year_minor, to_char(p.valid_until, 'YYYY-MM-DD') AS valid_until,
       p.note, p.status, p.created_by_name, p.created_at, p.updated_at, p.sent_at, p.closed_at
  FROM ops_proposals p`;

const OPEN = `p.status IN ('draft', 'sent')`;

/** The checked value, or the refusal as an API error. */
function accepted<T>(c: Checked<T>): T {
  if (c.ok) return c.value;
  if (c.code === "support_proposal_move_not_allowed" || c.code === "support_proposal_expired")
    throw coded.failedPrecondition(c.code, c.message);
  throw coded.invalidArgument(c.code, c.message);
}

/** The proposal's row id, or `not_found` (also for a malformed id). */
function proposalUuid(id: string): string {
  const uuid = tryFromPublicId("opsProposal", id);
  if (!uuid) throw coded.notFound("support_proposal_not_found", "proposal not found");
  return uuid;
}

/** The proposal just written, read back in the same transaction (`not_found` if it is not there). */
function writtenProposal(row: ProposalRow | undefined): OpsProposalWire {
  if (!row) throw coded.notFound("support_proposal_not_found", "proposal not found");
  return toProposal(row);
}

/** `GET /support/operator/proposals` — open ones first, then the newest (every operator). */
export const operatorProposals = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/operator/proposals" },
  async (req: {
    /** `open` (draft or sent), `closed` or `all` (the default). */
    state?: Query<string>;
  }): Promise<{ items: OpsProposalWire[] }> =>
    guard(async () => {
      await operatorFor(false);
      const state = proposalState(req.state);
      const where =
        state === "open" ? `WHERE ${OPEN}` : state === "closed" ? `WHERE NOT ${OPEN}` : "";
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<ProposalRow[]>(
          `${SELECT_PROPOSAL} ${where}
            ORDER BY (${OPEN}) DESC, p.created_at DESC, p.id DESC LIMIT ?`,
          [LIST_MAX],
        ),
      );
      return { items: rows.map(toProposal) };
    }),
);

/** `GET /support/operator/proposals/:id` — one proposal and its history, oldest first. */
export const operatorProposal = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/proposals/:id",
  },
  async (req: { id: string }): Promise<OpsProposalDetailWire> =>
    guard(async () => {
      await operatorFor(false);
      const uuid = proposalUuid(req.id);
      return withGlobal(await getOrm(), async (em) => {
        const [row] = await em.execute<ProposalRow[]>(`${SELECT_PROPOSAL} WHERE p.id = ?::uuid`, [
          uuid,
        ]);
        if (!row) throw coded.notFound("support_proposal_not_found", "proposal not found");
        const events = await em.execute<EventRow[]>(
          `SELECT id, status, note, by_name, at
             FROM ops_proposal_events WHERE proposal_id = ?::uuid
            ORDER BY at ASC, id ASC`,
          [uuid],
        );
        return { proposal: toProposal(row), events: events.map(toEvent) };
      });
    }),
);

/** `POST /support/operator/proposals` — write a proposal to a lead academy, as a draft (`billing`). */
export const createOperatorProposal = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/proposals",
  },
  async (
    req: Idem & {
      /** The lead academy (ten_…). */
      tenantId: string;
      plan: OpsProposalPlanWire;
      billedPlan: OpsProposalPlanWire;
      period: OpsProposalPeriodWire;
      currency: OpsProposalCurrencyWire;
      athletes: number;
      academies: number;
      branches: number;
      staffLogins: number;
      addOns: OpsProposalAddOnWire[];
      priceBookVersion: string;
      charges: OpsProposalChargeWire[];
      /** YYYY-MM-DD, today to 180 days on. */
      validUntil: string;
      note?: string;
    },
  ): Promise<OpsProposalWire> =>
    guard(async () => {
      const a = await operatorWith("billing");
      const d = accepted(checkProposal(req));
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `createOperatorProposal:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const academy = await academyOf(req.tenantId);
          const tenantUuid = tryFromPublicId("tenant", academy.id);
          if (!tenantUuid) throw coded.notFound("support_academy_not_found", "academy not found");
          const id = uuidv7();
          const now = new Date();
          const proposal = await withGlobal(await getOrm(), async (em) => {
            await em.execute(
              `INSERT INTO ops_proposals
                 (id, tenant_id, academy_name, plan, billed_plan, period, currency, athletes,
                  academies, branches, staff_logins, add_ons, price_book_version, charges,
                  period_minor, monthly_minor, yearly_minor, once_minor, per_year_minor,
                  valid_until, note, status, created_by, created_by_name, created_at, updated_at,
                  sent_at, closed_at)
               VALUES (?::uuid, ?::uuid, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?::jsonb,
                       ?, ?, ?, ?, ?, ?::date, ?, 'draft', ?, ?, ?, ?, NULL, NULL)`,
              [
                id,
                tenantUuid,
                academy.name,
                d.plan,
                d.billedPlan,
                d.period,
                d.currency,
                d.athletes,
                d.academies,
                d.branches,
                d.staffLogins,
                JSON.stringify(d.addOns),
                d.priceBookVersion,
                JSON.stringify(d.charges),
                d.periodMinor,
                d.monthlyMinor,
                d.yearlyMinor,
                d.onceMinor,
                d.perYearMinor,
                d.validUntil,
                d.note,
                a.userID,
                await callerName(a),
                now,
                now,
              ],
            );
            await em.execute(
              `INSERT INTO ops_proposal_events (id, proposal_id, status, note, by_user, by_name, at)
               VALUES (?::uuid, ?::uuid, 'draft', ?, ?, ?, ?)`,
              [uuidv7(), id, d.note, a.userID, await callerName(a), now],
            );
            const [row] = await em.execute<ProposalRow[]>(
              `${SELECT_PROPOSAL} WHERE p.id = ?::uuid`,
              [id],
            );
            return writtenProposal(row);
          });
          await logOperatorActionQuietly(a, academy.id, "proposal.created", proposal.id, {
            key: "proposal",
            after: { id: proposal.id, status: "draft", plan: d.billedPlan, period: d.period },
          });
          info("support: operator wrote a proposal", {
            operator: a.userID,
            proposal: proposal.id,
          });
          return proposal;
        },
      );
    }),
);

/** `POST /support/operator/proposals/:id/status` — send, record the answer, or withdraw (`billing`). */
export const moveOperatorProposal = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/proposals/:id/status",
  },
  async (
    req: Idem & {
      id: string;
      status: OpsProposalStatusWire;
      /** Why, in a few words (the academy's reason for declining, say). */
      note?: string;
    },
  ): Promise<OpsProposalWire> =>
    guard(async () => {
      const a = await operatorWith("billing");
      const uuid = proposalUuid(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `moveOperatorProposal:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const { proposal, before, m } = await withGlobal(await getOrm(), async (em) => {
            // The row is locked for the move, so two operators answering at once are ordered.
            const [cur] = await em.execute<
              { status: OpsProposalStatusWire; valid_until: string }[]
            >(
              `SELECT status, to_char(valid_until, 'YYYY-MM-DD') AS valid_until
                 FROM ops_proposals WHERE id = ?::uuid FOR UPDATE`,
              [uuid],
            );
            if (!cur) throw coded.notFound("support_proposal_not_found", "proposal not found");
            const next = accepted(
              checkMove({ status: cur.status, validUntil: cur.valid_until }, req, now.getTime()),
            );
            await em.execute(
              `INSERT INTO ops_proposal_events (id, proposal_id, status, note, by_user, by_name, at)
               VALUES (?::uuid, ?::uuid, ?, ?, ?, ?, ?)`,
              [uuidv7(), uuid, next.status, next.note, a.userID, await callerName(a), now],
            );
            await em.execute(
              `UPDATE ops_proposals
                  SET status = ?, updated_at = ?,
                      sent_at = CASE WHEN ? = 'sent' THEN ?::timestamptz ELSE sent_at END,
                      closed_at = CASE WHEN ? IN ('accepted', 'declined', 'withdrawn')
                                       THEN ?::timestamptz ELSE NULL END
                WHERE id = ?::uuid`,
              [next.status, now, next.status, now, next.status, now, uuid],
            );
            const [row] = await em.execute<ProposalRow[]>(
              `${SELECT_PROPOSAL} WHERE p.id = ?::uuid`,
              [uuid],
            );
            return { proposal: writtenProposal(row), before: cur.status, m: next };
          });
          await logOperatorActionQuietly(a, proposal.tenantId, trailAction(m.status), proposal.id, {
            key: "proposal",
            before: { id: proposal.id, status: before },
            after: { id: proposal.id, status: m.status },
          });
          info("support: operator moved a proposal", {
            operator: a.userID,
            proposal: proposal.id,
            status: m.status,
          });
          return proposal;
        },
      );
    }),
);
