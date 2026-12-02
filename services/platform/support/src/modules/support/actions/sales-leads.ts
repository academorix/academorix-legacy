import { tryFromPublicId, uuidv7, withGlobal } from "@academorix/db";
import { ACADEMY_PLAN_IDS } from "@academorix/domain";
import { api } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { coded, guard } from "../../../../../service-kit/errors";
import { issueInviteAs, type AcademyInviteWire } from "./academy-invites.action";
import { operatorWith } from "../../operator_roster/services/authority.service";
import { getOrm } from "../../../database/orm";
import {
  cleanSalesLead,
  effectiveStage,
  inviteNoteFor,
  inviteRefusal,
  isManualStage,
  SALES_LEAD_KEEP_DAYS,
  type SalesLeadDraft,
  type SalesLeadFields,
  type SalesLeadProblem,
} from "./sales-leads-model";
import {
  SALES_LEAD_COLUMNS,
  toWire,
  updateSet,
  type SalesLeadRow,
  type SalesLeadWire,
} from "./sales-leads-wire";
import { logOperatorAction } from "../../operator_roster/services/trail.service";

/*
 * Ops sales leads (ACA-2636, boards `OpsLeads` and `OpsPipeline`): schools and clubs the sales team
 * talks to before an academy exists, on a five-stage board (New, Contacted, Demo booked, Invited,
 * Signed up), and the lead drawer's Send invitation, which issues an ordinary academy invite to the
 * contact's address (`issueInviteAs`, the same refusals, trail and founder email as the Invites
 * page). The rules are pure in `sales-leads-model.ts`.
 *
 *   GET    /support/operator/sales-leads                  the leads, newest change first
 *   POST   /support/operator/sales-leads                  add a lead
 *   PATCH  /support/operator/sales-leads/:id              edit fields or move between the manual stages
 *   DELETE /support/operator/sales-leads/:id              delete the lead (the prospect's data goes)
 *   POST   /support/operator/sales-leads/:id/invitation   send the academy invite (second factor)
 *
 * Who: operators on the roster with `support` (anything else answers not_found, like every operator
 * read). Global table, code-enforced (`sales_leads`, migration 15). The operator trail records ids
 * and stage words only: never the contact's name, address or phone, nor the academy name.
 */

const gate = (stepUp = false): Promise<AuthData> => operatorWith("support", { stepUp });

const notFound = () => coded.notFound("support_sales_lead_not_found", "lead not found");

const PROBLEM_WORDS: Record<SalesLeadProblem, string> = {
  academy_name: "Enter the academy's name (1 to 120 characters)",
  contact_name: "The contact's name is at most 120 characters",
  contact_role: "The contact's role is at most 80 characters",
  email: "Enter a valid email address",
  phone: "Enter a phone number of digits, spaces and an optional leading +",
  country: "Pick a country",
  athletes: "Athletes is a whole number from 0 to 100,000",
  branches: "Branches is a whole number from 0 to 1,000",
  source: "Pick where the lead came from",
  demo_at: "Enter a valid demo date and time",
  plan: "Pick one of the plans",
};

function cleanOrThrow(draft: SalesLeadDraft, mode: "create" | "update"): SalesLeadFields {
  const c = cleanSalesLead(draft, mode, ACADEMY_PLAN_IDS);
  if (!c.ok)
    throw coded.invalidArgument("support_sales_lead_field_invalid", PROBLEM_WORDS[c.problem]);
  return c.fields;
}

/** The academy invites by id (tenancy keeps the newest 200), for the invitation statuses. */
async function invitesById(): Promise<Map<string, AcademyInviteWire>> {
  const { invites } = await tenancy.opsListAcademyInvites();
  return new Map(invites.map((i) => [i.id, i]));
}

async function readLead(uuid: string): Promise<SalesLeadRow | null> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<SalesLeadRow[]>(`SELECT ${SALES_LEAD_COLUMNS} FROM sales_leads WHERE id = ?::uuid`, [
      uuid,
    ]),
  );
  return rows[0] ?? null;
}

function leadUuid(id: string): string {
  const uuid = tryFromPublicId("salesLead", id);
  if (!uuid) throw notFound();
  return uuid;
}

/** Trail lines carry ids and stage words only (the prospect is not a member: no name, no address). */
const trail = (a: AuthData, action: string, body: string) =>
  logOperatorAction(a, null, action, body).catch((e: unknown) =>
    warn("support: sales lead action not in the operator trail", {
      action,
      error: e instanceof Error ? e.constructor.name : "error",
    }),
  );

export const operatorSalesLeads = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/sales-leads",
  },
  async (): Promise<{ leads: SalesLeadWire[] }> =>
    guard(async () => {
      await gate();
      const rows = await withGlobal(await getOrm(), async (em) => {
        // Prospect data is not kept open-ended: a lead untouched for two years goes at the next read.
        await em.execute(
          `DELETE FROM sales_leads WHERE updated_at < now() - make_interval(days => ?)`,
          [SALES_LEAD_KEEP_DAYS],
        );
        return em.execute<SalesLeadRow[]>(
          `SELECT ${SALES_LEAD_COLUMNS} FROM sales_leads ORDER BY updated_at DESC, id DESC LIMIT 500`,
        );
      });
      // An invite list that cannot be read leaves the statuses empty, never the board.
      const invites = rows.some((r) => r.invite_id)
        ? await invitesById().catch((e: unknown) => {
            warn("support: academy invites not read for the sales leads", {
              error: e instanceof Error ? e.constructor.name : "error",
            });
            return new Map<string, AcademyInviteWire>();
          })
        : new Map<string, AcademyInviteWire>();
      return {
        leads: rows.map((r) => toWire(r, r.invite_id ? invites.get(r.invite_id) : undefined)),
      };
    }),
);

export const createSalesLead = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/sales-leads",
  },
  async (req: SalesLeadDraft): Promise<{ lead: SalesLeadWire }> =>
    guard(async () => {
      const a = await gate();
      const f = cleanOrThrow(req, "create");
      const operator = tryFromPublicId("user", a.userID);
      if (!operator) throw coded.notFound("support_not_found", "not found");
      const id = uuidv7();
      const now = new Date().toISOString();
      await withGlobal(await getOrm(), (em) =>
        em.execute(
          `INSERT INTO sales_leads (id, academy_name, contact_name, contact_role, email, phone,
             country, athletes, branches, source, stage, demo_at, plan, created_by, created_at,
             updated_at, stage_at)
           VALUES (?::uuid, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?::timestamptz, ?, ?::uuid,
             ?::timestamptz, ?::timestamptz, ?::timestamptz)`,
          [
            id,
            f.academyName ?? "",
            f.contactName ?? null,
            f.contactRole ?? null,
            f.email ?? null,
            f.phone ?? null,
            f.country ?? null,
            f.athletes ?? null,
            f.branches ?? null,
            f.source ?? "other",
            f.demoAt ?? null,
            f.plan ?? null,
            operator,
            now,
            now,
            now,
          ],
        ),
      );
      const row = await readLead(id);
      if (!row) throw notFound();
      const lead = toWire(row, undefined);
      await trail(a, "sales_lead.created", `Sales lead ${lead.id} added (${lead.source})`);
      info("support: operator added a sales lead", { operator: a.userID, lead: lead.id });
      return { lead };
    }),
);

interface UpdateSalesLeadRequest extends SalesLeadDraft {
  id: string;
  /** A manual stage: `new`, `contacted` or `demo_booked`. */
  stage?: string;
}

export const updateSalesLead = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/support/operator/sales-leads/:id",
  },
  async (req: UpdateSalesLeadRequest): Promise<{ lead: SalesLeadWire }> =>
    guard(async () => {
      const a = await gate();
      const uuid = leadUuid(req.id);
      const wanted = req.stage;
      // The draft's own keys only: `id` and `stage` are not lead fields and are not read by it.
      const f = cleanOrThrow(req, "update");
      if (wanted !== undefined && !isManualStage(wanted))
        throw coded.invalidArgument(
          "support_sales_lead_stage_not_manual",
          "A lead moves to Invited by sending the invitation, and to Signed up when the academy is created",
        );
      const row = await readLead(uuid);
      if (!row) throw notFound();
      const invites = row.invite_id ? await invitesById() : new Map<string, AcademyInviteWire>();
      const invite = row.invite_id ? invites.get(row.invite_id) : undefined;
      const current = effectiveStage(row.stage, invite?.status ?? null);
      const stage = wanted !== undefined && wanted !== current ? wanted : null;
      if (stage && (invite?.status === "open" || invite?.status === "redeemed"))
        throw coded.failedPrecondition(
          "support_sales_lead_invitation_open",
          "This lead has an open or used invitation. Revoke the invitation on the Invites page first.",
        );
      const { set, values } = updateSet(f, stage, new Date().toISOString());
      await withGlobal(await getOrm(), (em) =>
        em.execute(`UPDATE sales_leads SET ${set} WHERE id = ?::uuid`, [...values, uuid]),
      );
      const after = await readLead(uuid);
      if (!after) throw notFound();
      const lead = toWire(after, stage ? undefined : invite);
      await trail(
        a,
        "sales_lead.updated",
        stage
          ? `Sales lead ${lead.id} moved from ${current} to ${stage}`
          : `Sales lead ${lead.id} edited (${Object.keys(f).sort().join(", ") || "no field"})`,
      );
      return { lead };
    }),
);

export const deleteSalesLead = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/support/operator/sales-leads/:id",
  },
  async (req: { id: string }): Promise<{ deleted: boolean }> =>
    guard(async () => {
      const a = await gate();
      const uuid = leadUuid(req.id);
      const gone = await withGlobal(await getOrm(), (em) =>
        em.execute<{ id: string }[]>(`DELETE FROM sales_leads WHERE id = ?::uuid RETURNING id`, [
          uuid,
        ]),
      );
      const deleted = gone.length > 0;
      if (deleted) await trail(a, "sales_lead.deleted", `Sales lead ${req.id} deleted`);
      return { deleted };
    }),
);

interface SendInvitationRequest {
  id: string;
  /** Days until the invite expires (default 14, at most 90). */
  ttlDays?: number;
  /** The language of the founder's email: `en` (default), `ar` or `ru`. */
  language?: string;
  /** A founding offer key; tenancy checks it and the places left. */
  offer?: string | null;
}

export const inviteSalesLead = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/support/operator/sales-leads/:id/invitation",
    sensitive: true,
  },
  async (
    req: SendInvitationRequest,
  ): Promise<{
    lead: SalesLeadWire;
    invite: AcademyInviteWire;
    code: string;
    emailSent: boolean;
  }> =>
    guard(async () => {
      // Issuing an invite can found an academy (possibly at a founding price): a fresh second factor.
      const a = await gate(true);
      const uuid = leadUuid(req.id);
      const row = await readLead(uuid);
      if (!row) throw notFound();
      const known = row.invite_id ? (await invitesById()).get(row.invite_id) : undefined;
      const refusal = inviteRefusal({ email: row.email, inviteStatus: known?.status ?? null });
      if (refusal === "no_email")
        throw coded.failedPrecondition(
          "support_sales_lead_no_email",
          "Add the contact's email address first: the invitation is bound to it",
        );
      if (refusal === "already_invited")
        throw coded.failedPrecondition(
          "support_sales_lead_already_invited",
          "This lead already has an open invitation",
        );
      if (refusal === "signed_up")
        throw coded.failedPrecondition(
          "support_sales_lead_signed_up",
          "This lead has already created its academy",
        );
      const issued = await issueInviteAs(a, {
        email: row.email ?? "",
        note: inviteNoteFor(row.academy_name),
        ttlDays: req.ttlDays,
        language: req.language,
        offer: req.offer ?? null,
      });
      const now = new Date().toISOString();
      try {
        await withGlobal(await getOrm(), (em) =>
          em.execute(
            `UPDATE sales_leads SET stage = 'invited', invite_id = ?, invited_at = ?::timestamptz,
               stage_at = ?::timestamptz, updated_at = ?::timestamptz WHERE id = ?::uuid`,
            [issued.invite.id, now, now, now, uuid],
          ),
        );
      } catch (e) {
        // The invite is real and the founder has the email: the board catches up on the next edit.
        warn("support: sales lead not moved to invited", {
          invite: issued.invite.id,
          error: e instanceof Error ? e.constructor.name : "error",
        });
      }
      const after = (await readLead(uuid)) ?? row;
      const lead = toWire(after, issued.invite);
      await trail(
        a,
        "sales_lead.invited",
        `Sales lead ${lead.id} sent academy invite ${issued.invite.id}`,
      );
      return { lead, ...issued };
    }),
);
