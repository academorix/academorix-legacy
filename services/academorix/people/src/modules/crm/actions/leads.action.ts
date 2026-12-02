import {
  checkLeadMove,
  checkTrialOutcome,
  contactBlocker,
  followUpState,
  isIsoDate,
  LEAD_STAGES,
  LOST_REASONS,
  sourceAttribution,
  validateLeadDraft,
  type ContactPurpose,
  type LeadDraft,
  type LeadStage,
  type LostReason,
  type TrialBookingStatus,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import type { Caller } from "../../athletes/services/access.service";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { actorOf, homeScope } from "../../athletes/services/core.service";
import {
  LeadActivityRow,
  LeadRow,
  RegistrationRow,
  TrialBookingRow,
  TrialSessionRow,
  type LeadEntity,
} from "../../../database/entities/entities";
import { leadMessageRequested } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { publishLeadChanged } from "../events/lead-events.event";
import { leadUnsubscribeUrl } from "./lead-unsubscribe.action";
import type {
  LeadBoardWire,
  LeadDetailWire,
  LeadViewWire,
  MessageLeadsResultWire,
  TrialSessionViewWire,
} from "../../people/functions/wire.function";
import {
  leadDomain,
  leadViews,
  logActivity,
  registrationViews,
  sessionView,
  setStage,
  teamsByIds,
} from "../functions/shared.function";
import { gate } from "../../people/functions/gate.function";
import { callerName } from "../../athletes/actions/caller-name";

/*
 * Leads — the acquisition pipeline before an athlete exists: the kanban board with source
 * attribution and follow-ups, the stage machine (the domain's `checkLeadMove`), activities,
 * consent-aware messaging (marketing only with recorded consent), and trial bookings onto
 * trial sessions. `leads.manage` / `leads.message`.
 */

const leadName = (l: LeadEntity) => `${l.contact.firstName} ${l.contact.lastName}`;

async function leadOr404(em: EntityManager, id: string): Promise<LeadEntity> {
  fromPublicId("lead", id);
  const l = await em.findOne(LeadRow, { id: id as never });
  if (!l) throw coded.notFound("people_lead_not_found", "lead not found");
  return l;
}

async function oneView(em: EntityManager, l: LeadEntity, a: Caller): Promise<LeadViewWire> {
  return (await leadViews(em, [l], a))[0]!;
}

async function detail(em: EntityManager, l: LeadEntity, a: Caller): Promise<LeadDetailWire> {
  const acts = await em.find(
    LeadActivityRow,
    { leadId: l.id as never },
    { orderBy: { at: "desc" } },
  );
  const reg = l.registrationId
    ? await em.findOne(
        RegistrationRow,
        { id: l.registrationId as never },
        { filters: { scope: false } },
      )
    : null;
  return {
    lead: await oneView(em, l, a),
    activities: acts.map((x) => ({
      id: x.id,
      leadId: x.leadId,
      kind: x.kind,
      body: x.body,
      at: x.at.toISOString(),
      byUserId: (x.byUserId as string | null) ?? null,
      ...(x.purpose ? { purpose: x.purpose } : {}),
      byName: x.byName ?? null,
    })),
    registration: reg ? ((await registrationViews(em, [reg], a))[0] ?? null) : null,
  };
}

// --- reads -----------------------------------------------------------------------------------

interface LeadQueryRequest {
  q?: Query<"q">;
  source?: Query<"source">;
  ownerUserId?: Query<"ownerUserId">;
  /** `due` = follow-up due or overdue. */
  followUp?: Query<"followUp">;
}

/** `adminLeads` — the board: leads (newest activity first), attribution, follow-ups due. */
export const leadBoard = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/leads" },
  async (req: LeadQueryRequest): Promise<LeadBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "leads.manage", null);
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const all = await em.find(LeadRow, {}, { orderBy: { updatedAt: "desc" }, limit: 2000 });
        const today = new Date().toISOString().slice(0, 10);
        const due = (l: LeadEntity) =>
          ["due", "overdue"].includes(followUpState(leadDomain(l), today));
        const needle = req.q?.trim().toLowerCase();
        const rows = all.filter((l) => {
          if (req.source && l.source !== req.source) return false;
          if (req.ownerUserId && l.ownerUserId !== req.ownerUserId) return false;
          if (req.followUp === "due" && !due(l)) return false;
          if (needle) {
            const hay =
              `${l.contact.firstName} ${l.contact.lastName} ${l.child?.firstName ?? ""} ${l.contact.email ?? ""} ${l.contact.phone ?? ""}`.toLowerCase();
            if (!hay.includes(needle)) return false;
          }
          return true;
        });
        return {
          leads: await leadViews(em, rows, a),
          sources: sourceAttribution(all.map(leadDomain)),
          followUpsDue: all.filter(due).length,
          can: {
            create: can(a, "leads.manage", null),
            edit: can(a, "leads.manage", null),
            message: can(a, "leads.message", null),
          },
        };
      });
    }),
);

/** `adminLead` — one lead with its activity history and registration. */
export const getLead = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/leads/:id" },
  async ({ id }: { id: string }): Promise<LeadDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "leads.manage", null);
      const orm = await getOrm();
      return withScope(orm, a, async (em) => detail(em, await leadOr404(em, id), a));
    }),
);

// --- writes ----------------------------------------------------------------------------------

interface CreateLeadRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  source: string;
  sourceDetail?: string | null;
  referredByUserId?: string | null;
  contact: { firstName: string; lastName: string; email?: string | null; phone?: string | null };
  child?: { firstName: string; dateOfBirth?: string | null } | null;
  sportKey?: string | null;
  branchScopeId?: string | null;
  /**
   * ACA-2584 (CTO ruling, FIG-88): marketing consent is never given by staff. `true` answers
   * `people_lead_marketing_consent_family_only`; the family gives it on the website or in the app.
   */
  marketingConsent: boolean;
  followUpOn?: string | null;
  note?: string | null;
}

/** ACA-2584: staff may record a lead's opt-out (a stop request), never an opt-in. */
function refuseStaffMarketingConsent(value: boolean | undefined): void {
  if (value === true)
    throw coded.permissionDenied(
      "people_lead_marketing_consent_family_only",
      "Staff can't record marketing consent. The family gives it on the website or in the app.",
    );
}

/** `createLead`. The lead lands on its branch (when given) or the caller's top node. */
export const createLead = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/leads" },
  async (req: CreateLeadRequest): Promise<LeadViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      refuseStaffMarketingConsent(req.marketingConsent);
      const errors = validateLeadDraft(req as unknown as LeadDraft);
      if (errors.length)
        throw withCode(
          APIError.invalidArgument(errors[0]!.message).withDetails({ fields: errors }),
          "people_invalid_argument",
        );
      if (req.followUpOn && !isIsoDate(req.followUpOn))
        throw coded.invalidArgument(
          "people_follow_up_must_be_date",
          "follow-up must be a date (YYYY-MM-DD)",
        );
      if (req.referredByUserId) fromPublicId("user", req.referredByUserId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createLead",
          key: req.idempotencyKey,
        },
        async () => {
          const scope = req.branchScopeId
            ? await tenancy
                .resolveScope({ scopeId: req.branchScopeId })
                .then((s) => ({ scopeId: s.id, path: s.path }))
            : await homeScope(a, "leads.manage");
          requirePermission(a, "leads.manage", scope.path);
          const orm = await getOrm();
          const now = new Date();
          const by = await actorOf(a);
          const { l, view } = await withTenant(orm, a, async (em) => {
            const leadRow = em.create(LeadRow, {
              id: newPublicId("lead"),
              tenantId: a.tenantID as never,
              scopeId: scope.scopeId as never,
              scopePath: scope.path,
              stage: "new",
              source: req.source,
              sourceDetail: req.sourceDetail?.trim() || null,
              referredByUserId: (req.referredByUserId ?? null) as never,
              referredByName: null,
              contact: {
                firstName: req.contact.firstName.trim(),
                lastName: req.contact.lastName.trim(),
                email: req.contact.email?.trim().toLowerCase() || null,
                phone: req.contact.phone?.trim() || null,
              },
              child: req.child?.firstName
                ? {
                    firstName: req.child.firstName.trim(),
                    dateOfBirth: req.child.dateOfBirth || null,
                  }
                : null,
              sportKey: req.sportKey ?? null,
              branchScopeId: (req.branchScopeId ?? null) as never,
              ownerUserId: a.userID as never,
              ownerName: await callerName(a),
              consent: {
                marketing: req.marketingConsent,
                recordedAt: now.toISOString(),
                via:
                  req.source === "website"
                    ? "web_form"
                    : req.source === "phone"
                      ? "phone"
                      : "in_person",
              },
              followUpOn: req.followUpOn ?? null,
              lostReason: null,
              trialBookingId: null,
              registrationId: null,
              createdAt: now,
              updatedAt: now,
              stageChangedAt: now,
            });
            logActivity(
              em,
              a.tenantID,
              leadRow.id,
              "system",
              `Lead added by ${await callerName(a)}`,
              by,
            );
            if (req.note?.trim())
              logActivity(em, a.tenantID, leadRow.id, "note", req.note.trim(), by);
            await em.flush();
            return { l: leadRow, view: await oneView(em, leadRow, a) };
          });
          await publishLeadChanged(a.tenantID, l.id);
          await recordAudit(a, a.tenantID, {
            action: "lead.created",
            scopePath: l.scopePath,
            target: { type: "lead", id: l.id, label: leadName(l) },
            changes: [
              { field: "contact", after: l.contact, class: "pii" },
              { field: "source", after: l.source, class: "public" },
              { field: "marketingConsent", after: req.marketingConsent, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);

interface UpdateLeadRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  patch: {
    ownerUserId?: string | null;
    followUpOn?: string | null;
    sourceDetail?: string | null;
    sportKey?: string | null;
    contact?: { firstName: string; lastName: string; email: string | null; phone: string | null };
    /**
     * Only `false` (ACA-2584): staff record a stop request the person made in person or by phone;
     * an opt-in from staff answers `people_lead_marketing_consent_family_only`. Logged on the lead.
     */
    marketingConsent?: boolean;
  };
}

/** `updateLead`. Marketing-consent changes are logged on the lead. */
export const updateLead = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/people/leads/:id" },
  async (req: UpdateLeadRequest): Promise<LeadViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "leads.manage", null);
      const p = req.patch;
      refuseStaffMarketingConsent(p.marketingConsent);
      if (p.followUpOn && !isIsoDate(p.followUpOn))
        throw coded.invalidArgument(
          "people_follow_up_must_be_date",
          "follow-up must be a date (YYYY-MM-DD)",
        );
      if (p.ownerUserId) fromPublicId("user", p.ownerUserId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateLead",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const by = await actorOf(a);
          const { l, view, changes } = await withScope(orm, a, async (em) => {
            const leadRow = await leadOr404(em, req.id);
            requirePermission(a, "leads.manage", leadRow.scopePath);
            const changesInner: {
              field: string;
              before?: unknown;
              after?: unknown;
              class: string;
            }[] = [];
            if (p.contact) {
              const errors = validateLeadDraft({
                source: leadRow.source as LeadDraft["source"],
                contact: p.contact,
                marketingConsent: leadRow.consent.marketing,
                sourceDetail: leadRow.sourceDetail,
                referredByUserId: (leadRow.referredByUserId ?? null) as never,
              });
              if (errors.length)
                throw withCode(
                  APIError.invalidArgument(errors[0]!.message).withDetails({ fields: errors }),
                  "people_invalid_argument",
                );
              changesInner.push({
                field: "contact",
                before: leadRow.contact,
                after: p.contact,
                class: "pii",
              });
              leadRow.contact = {
                firstName: p.contact.firstName.trim(),
                lastName: p.contact.lastName.trim(),
                email: p.contact.email?.trim().toLowerCase() || null,
                phone: p.contact.phone?.trim() || null,
              };
            }
            if (p.ownerUserId !== undefined) {
              changesInner.push({
                field: "ownerUserId",
                before: leadRow.ownerUserId,
                after: p.ownerUserId,
                class: "internal",
              });
              leadRow.ownerUserId = (p.ownerUserId ?? null) as never;
              leadRow.ownerName =
                p.ownerUserId === a.userID
                  ? await callerName(a)
                  : p.ownerUserId
                    ? leadRow.ownerName
                    : null;
            }
            if (p.followUpOn !== undefined) {
              changesInner.push({
                field: "followUpOn",
                before: leadRow.followUpOn,
                after: p.followUpOn,
                class: "public",
              });
              leadRow.followUpOn = p.followUpOn;
            }
            if (p.sourceDetail !== undefined) leadRow.sourceDetail = p.sourceDetail?.trim() || null;
            if (p.sportKey !== undefined) leadRow.sportKey = p.sportKey;
            if (
              p.marketingConsent !== undefined &&
              p.marketingConsent !== leadRow.consent.marketing
            ) {
              changesInner.push({
                field: "marketingConsent",
                before: leadRow.consent.marketing,
                after: p.marketingConsent,
                class: "public",
              });
              leadRow.consent = {
                marketing: p.marketingConsent,
                recordedAt: new Date().toISOString(),
                via: "in_person",
              };
              logActivity(
                em,
                a.tenantID,
                leadRow.id,
                "system",
                p.marketingConsent ? "Marketing consent recorded" : "Opted out of marketing",
                by,
              );
            }
            leadRow.updatedAt = new Date();
            await em.flush();
            return { l: leadRow, view: await oneView(em, leadRow, a), changes: changesInner };
          });
          await publishLeadChanged(a.tenantID, l.id);
          await recordAudit(a, a.tenantID, {
            action: "lead.updated",
            scopePath: l.scopePath,
            target: { type: "lead", id: l.id, label: leadName(l) },
            changes,
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);

interface MoveLeadRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  to: string;
  lostReason?: string;
  note?: string;
}

/** `moveLead` — the stage machine; lost needs a reason, trial stages follow the booking. */
export const moveLead = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/people/leads/:id/stage" },
  async (req: MoveLeadRequest): Promise<LeadViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "leads.manage", null);
      if (!LEAD_STAGES.includes(req.to as LeadStage))
        throw coded.invalidArgument("people_unknown_stage", "unknown stage");
      if (req.lostReason && !LOST_REASONS.includes(req.lostReason as LostReason))
        throw coded.invalidArgument(
          "people_choose_why_lead_was_lost",
          "choose why the lead was lost",
        );
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, actor: idempotencyActor(a), op: "moveLead", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const { l, from, view } = await withScope(orm, a, async (em) => {
            const leadRow = await leadOr404(em, req.id);
            requirePermission(a, "leads.manage", leadRow.scopePath);
            const booking = leadRow.trialBookingId
              ? await em.findOne(TrialBookingRow, { id: leadRow.trialBookingId as never })
              : null;
            const why = checkLeadMove({ stage: leadRow.stage as LeadStage }, req.to as LeadStage, {
              trial: (booking?.status ?? null) as TrialBookingStatus | null,
              lostReason: (req.lostReason ?? null) as LostReason | null,
            });
            if (why) throw coded.failedPrecondition("people_failed_precondition", why);
            const fromStage = leadRow.stage;
            setStage(em, leadRow, req.to as LeadStage, await actorOf(a), req.note?.trim());
            if (req.to === "lost") leadRow.lostReason = req.lostReason!;
            await em.flush();
            return { l: leadRow, from: fromStage, view: await oneView(em, leadRow, a) };
          });
          await publishLeadChanged(a.tenantID, l.id);
          await recordAudit(a, a.tenantID, {
            action: "lead.moved",
            scopePath: l.scopePath,
            target: { type: "lead", id: l.id, label: leadName(l) },
            changes: [
              { field: "stage", before: from, after: l.stage, class: "public" },
              ...(l.lostReason
                ? [{ field: "lostReason", after: l.lostReason, class: "public" }]
                : []),
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);

interface LogActivityRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** note | call | email | whatsapp | meeting */
  kind: string;
  body: string;
  followUpOn?: string | null;
}

/** `logLeadActivity`. The first real touch moves a new lead to Contacted. */
export const logLeadActivity = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/people/leads/:id/activities",
  },
  async (req: LogActivityRequest): Promise<LeadDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "leads.manage", null);
      if (!["note", "call", "email", "whatsapp", "meeting"].includes(req.kind))
        throw coded.invalidArgument("people_unknown_activity_kind", "unknown activity kind");
      const body = req.body.trim();
      if (!body)
        throw withCode(
          APIError.invalidArgument("write what happened").withDetails({
            fields: [{ field: "body", message: "Write what happened" }],
          }),
          "people_write_what_happened",
        );
      if (body.length > 2000)
        throw coded.invalidArgument(
          "people_keep_it_under_2000_characters",
          "keep it under 2000 characters",
        );
      if (req.followUpOn && !isIsoDate(req.followUpOn))
        throw coded.invalidArgument(
          "people_follow_up_must_be_date",
          "follow-up must be a date (YYYY-MM-DD)",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "logLeadActivity",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { l, out } = await withScope(orm, a, async (em) => {
            const leadRow = await leadOr404(em, req.id);
            requirePermission(a, "leads.manage", leadRow.scopePath);
            const by = await actorOf(a);
            logActivity(em, a.tenantID, leadRow.id, req.kind, body, by);
            if (req.followUpOn !== undefined) leadRow.followUpOn = req.followUpOn;
            if (leadRow.stage === "new" && req.kind !== "note")
              setStage(em, leadRow, "contacted", by);
            leadRow.updatedAt = new Date();
            await em.flush();
            return { l: leadRow, out: await detail(em, leadRow, a) };
          });
          await recordAudit(a, a.tenantID, {
            action: "lead.updated",
            scopePath: l.scopePath,
            target: { type: "lead", id: l.id, label: leadName(l) },
            changes: [{ field: "activity", after: req.kind, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

interface MessageLeadsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  leadIds: string[];
  /** service | marketing */
  purpose: string;
  /** email | whatsapp | sms */
  channel: string;
  body: string;
}

/**
 * `messageLeads` — consent-aware: marketing goes only to leads with recorded consent; the rest
 * are skipped with a reason. Notifications delivers (`lead-message-requested`).
 */
export const messageLeads = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/leads/message" },
  async (req: MessageLeadsRequest): Promise<MessageLeadsResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "leads.message", null);
      if (req.purpose !== "service" && req.purpose !== "marketing")
        throw coded.invalidArgument(
          "people_purpose_is_service_or_marketing",
          "purpose is service or marketing",
        );
      if (req.channel !== "email" && req.channel !== "whatsapp" && req.channel !== "sms")
        throw coded.invalidArgument(
          "people_channel_is_email_whatsapp_or_sms",
          "channel is email, whatsapp or sms",
        );
      const body = req.body.trim();
      if (!body)
        throw withCode(
          APIError.invalidArgument("write a message").withDetails({
            fields: [{ field: "body", message: "Write a message" }],
          }),
          "people_write_message",
        );
      const ids = [...new Set(req.leadIds)];
      if (!ids.length)
        throw coded.invalidArgument("people_select_at_least_one_lead", "select at least one lead");
      if (ids.length > 200)
        throw coded.invalidArgument("people_most_200_leads", "at most 200 leads at a time");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "messageLeads",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const by = await actorOf(a);
          const { sent, skipped, recipients, scopePath } = await withScope(orm, a, async (em) => {
            const sentIds: string[] = [];
            const skippedLeads: { leadId: string; name: string; reason: string }[] = [];
            const recipientsInner: {
              leadId: string;
              name: string;
              email: string | null;
              phone: string | null;
              unsubscribeUrl: string | null;
            }[] = [];
            let lastScopePath = a.grantedPaths[0] ?? "";
            for (const id of ids) {
              const l = await leadOr404(em, id);
              lastScopePath = l.scopePath;
              if (!can(a, "leads.message", l.scopePath)) {
                skippedLeads.push({
                  leadId: l.id,
                  name: leadName(l),
                  reason: "Outside your access",
                });
                continue;
              }
              const why = contactBlocker(
                leadDomain(l),
                req.purpose as ContactPurpose,
                req.channel === "email" ? "email" : "phone",
              );
              if (why) {
                skippedLeads.push({ leadId: l.id, name: leadName(l), reason: why });
                continue;
              }
              logActivity(em, a.tenantID, l.id, req.channel, body, by, req.purpose);
              if (l.stage === "new") setStage(em, l, "contacted", by);
              l.updatedAt = new Date();
              sentIds.push(l.id);
              recipientsInner.push({
                leadId: l.id,
                name: leadName(l),
                email: l.contact.email,
                phone: l.contact.phone,
                unsubscribeUrl:
                  req.purpose === "marketing" && req.channel === "email"
                    ? leadUnsubscribeUrl(a.tenantID, l.id)
                    : null,
              });
            }
            await em.flush();
            return {
              sent: sentIds,
              skipped: skippedLeads,
              recipients: recipientsInner,
              scopePath: lastScopePath,
            };
          });
          if (recipients.length)
            await leadMessageRequested.publish({
              version: 1,
              dedupeKey: `lead.message:${a.tenantID}:${req.idempotencyKey}`,
              tenantId: a.tenantID,
              purpose: req.purpose as "service" | "marketing",
              channel: req.channel as "email" | "whatsapp" | "sms",
              body,
              recipients,
              sentByUserId: a.userID,
              occurredAt: new Date().toISOString(),
            });
          await recordAudit(a, a.tenantID, {
            action: "lead.messaged",
            scopePath,
            target: {
              type: "lead",
              id: sent[0] ?? ids[0]!,
              label: `${sent.length} sent · ${skipped.length} skipped`,
            },
            changes: [
              { field: "purpose", after: req.purpose, class: "public" },
              { field: "sent", after: sent.length, class: "internal" },
              { field: "skipped", after: skipped.length, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return { sent, skipped };
        },
      );
    }),
);

// --- trials -----------------------------------------------------------------------------------

async function bookedOn(em: EntityManager, eventIds: readonly string[]) {
  const rows = eventIds.length
    ? await em.find(TrialBookingRow, {
        eventId: { $in: [...eventIds] as never[] },
        status: { $ne: "cancelled" },
      })
    : [];
  const n = new Map<string, number>();
  for (const b of rows) n.set(b.eventId, (n.get(b.eventId) ?? 0) + 1);
  return n;
}

/** Trial sessions from a week ago on (scheduling owns them; this is people's read model). */
export const trialSessions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/trial-sessions" },
  async (): Promise<{ sessions: TrialSessionViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "leads.manage", null);
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const rows = await em.find(
          TrialSessionRow,
          { endsAt: { $gt: new Date(Date.now() - 7 * 86_400_000) } },
          { orderBy: { startsAt: "asc" } },
        );
        const n = await bookedOn(
          em,
          rows.map((s) => s.id),
        );
        const teams = await teamsByIds(
          em,
          rows.flatMap((s) => (s.teamId ? [s.teamId as string] : [])),
        );
        return {
          sessions: rows.map((s) =>
            sessionView(s, n.get(s.id) ?? 0, s.teamId ? (teams.get(s.teamId)?.name ?? null) : null),
          ),
        };
      });
    }),
);

interface BookTrialRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  sessionId: string;
}

/** `bookTrial` — rebooking cancels the previous booking; the lead moves to Trial booked. */
export const bookTrial = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/leads/:id/trial" },
  async (req: BookTrialRequest): Promise<LeadViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "leads.manage", null);
      fromPublicId("event", req.sessionId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "bookTrial",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { l, b, view } = await withTenant(orm, a, async (em) => {
            const leadRow = await leadOr404(em, req.id);
            requirePermission(a, "leads.manage", leadRow.scopePath);
            if (leadRow.stage === "won" || leadRow.stage === "lost")
              throw coded.failedPrecondition(
                "people_reopen_lead_before_booking",
                "reopen the lead before booking a trial",
              );
            await em.execute(
              "SELECT 1 FROM trial_sessions WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND id = ? FOR UPDATE",
              [fromPublicId("event", req.sessionId)],
            );
            const s = await em.findOne(
              TrialSessionRow,
              { id: req.sessionId as never },
              { filters: { scope: false } },
            );
            if (!s)
              throw coded.notFound("people_trial_session_not_found", "trial session not found");
            const booked = (await bookedOn(em, [s.id])).get(s.id) ?? 0;
            const why = sessionView(s, booked, null).blocker;
            if (why) throw coded.failedPrecondition("people_failed_precondition", why);
            const prev = leadRow.trialBookingId
              ? await em.findOne(TrialBookingRow, { id: leadRow.trialBookingId as never })
              : null;
            if (prev && prev.status === "booked") prev.status = "cancelled";
            const by = await actorOf(a);
            const bookingRow = em.create(TrialBookingRow, {
              id: newPublicId("trialBooking"),
              tenantId: a.tenantID as never,
              eventId: s.id as never,
              leadId: leadRow.id as never,
              registrationId: leadRow.registrationId ?? null,
              childName: `${leadRow.child?.firstName ?? leadRow.contact.firstName} ${leadRow.contact.lastName}`,
              status: "booked",
              outcome: null,
              note: null,
              bookedAt: new Date(),
              bookedByUserId: a.userID as never,
            });
            leadRow.trialBookingId = bookingRow.id as never;
            logActivity(
              em,
              a.tenantID,
              leadRow.id,
              "trial",
              `Trial booked: ${s.title}${prev ? " (rebooked)" : ""}`,
              by,
            );
            if (["new", "contacted", "trial_done"].includes(leadRow.stage))
              setStage(em, leadRow, "trial_booked", by);
            leadRow.updatedAt = new Date();
            await em.flush();
            return { l: leadRow, b: bookingRow, view: await oneView(em, leadRow, a) };
          });
          await publishLeadChanged(a.tenantID, l.id);
          await recordAudit(a, a.tenantID, {
            action: "trial_booking.saved",
            scopePath: l.scopePath,
            target: {
              type: "trial_booking",
              id: b.id,
              label: b.childName,
              parent: { type: "lead", id: l.id },
            },
            changes: [
              { field: "eventId", after: b.eventId, class: "public" },
              { field: "status", after: "booked", class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);

interface RecordTrialRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  bookingId: string;
  attended: boolean;
  /** recommend | not_ready | other_team */
  outcome?: string | null;
  note?: string | null;
}

/** `recordTrial` — attended moves the lead to Trial done; a no-show stays for rebooking. */
export const recordTrial = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/trial-bookings/:bookingId",
  },
  async (req: RecordTrialRequest): Promise<LeadViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "leads.manage", null);
      fromPublicId("trialBooking", req.bookingId);
      if (req.outcome && !["recommend", "not_ready", "other_team"].includes(req.outcome))
        throw coded.invalidArgument("people_unknown_trial_outcome", "unknown trial outcome");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recordTrial",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { l, b, view } = await withTenant(orm, a, async (em) => {
            const bookingRow = await em.findOne(TrialBookingRow, { id: req.bookingId as never });
            if (!bookingRow)
              throw coded.notFound("people_trial_booking_not_found", "trial booking not found");
            if (!bookingRow.leadId)
              throw coded.failedPrecondition(
                "people_this_trial_is_not_linked",
                "this trial isn't linked to a lead",
              );
            const leadRow = await leadOr404(em, bookingRow.leadId);
            requirePermission(a, "leads.manage", leadRow.scopePath);
            const s = await em.findOne(
              TrialSessionRow,
              { id: bookingRow.eventId as never },
              { filters: { scope: false } },
            );
            if (!s)
              throw coded.notFound("people_trial_session_not_found", "trial session not found");
            const why = checkTrialOutcome(
              { status: bookingRow.status as TrialBookingStatus },
              { startsAt: s.startsAt.toISOString() },
              new Date(),
            );
            if (why) throw coded.failedPrecondition("people_failed_precondition", why);
            bookingRow.status = req.attended ? "attended" : "no_show";
            bookingRow.outcome = req.attended ? (req.outcome ?? null) : null;
            bookingRow.note = req.note?.trim() || null;
            const by = await actorOf(a);
            logActivity(
              em,
              a.tenantID,
              leadRow.id,
              "trial",
              req.attended
                ? `Attended the trial${bookingRow.note ? ` — ${bookingRow.note}` : ""}`
                : "Didn't attend the trial",
              by,
            );
            if (req.attended && leadRow.stage === "trial_booked")
              setStage(em, leadRow, "trial_done", by);
            leadRow.updatedAt = new Date();
            await em.flush();
            return { l: leadRow, b: bookingRow, view: await oneView(em, leadRow, a) };
          });
          await publishLeadChanged(a.tenantID, l.id);
          await recordAudit(a, a.tenantID, {
            action: "trial_booking.saved",
            scopePath: l.scopePath,
            target: {
              type: "trial_booking",
              id: b.id,
              label: b.childName,
              parent: { type: "lead", id: l.id },
            },
            changes: [
              { field: "status", after: b.status, class: "public" },
              { field: "outcome", after: b.outcome ?? null, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);
