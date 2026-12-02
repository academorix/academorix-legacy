/**
 * Registration requests (people, member-standard lane): the family app, the academy's public link
 * and the front desk submit; staff review, accept into a team, waitlist or decline; the family
 * withdraws. Declining or withdrawing a request that was handed kit puts that kit back on the
 * shelf through the inventory ledger (ACA-1912, `registration-kit.ts`): the decision commits a row
 * in people's put-back outbox (`registration-kit-outbox.ts`) and never calls commerce, so it is
 * never refused because commerce is down. It skips that row only when people knows no kit was
 * ever handed out for the request (`kit_state` none, ACA-1912 follow-up, 30 Nov).
 */
import {
  checkJoinWaitlist,
  checkRegistrationDecision,
  normalizeReferralCode,
  registrationStatusAfter,
  sport,
  validateRegistrationRequest,
  type RegistrationChannel,
  type RegistrationDecision,
  type RegistrationRequestDraft,
  type GuardianAttestationEvidence,
  type RegistrationStatus,
  type SportKey,
  type WaitlistEntry,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { forms, identity, tenancy } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { loadViewer, type Caller } from "../../athletes/services/access.service";
import { recordAudit, recordSystemAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  actorOf,
  duplicateOf,
  homeScope,
  resolveGuardian,
  saveGuardian,
  tenantRoot,
  type ResolvedGuardian,
  type ScopeRef,
} from "../../athletes/services/core.service";
import {
  AthleteRow,
  GuardianRow,
  LeadActivityRow,
  LeadRow,
  OfferRow,
  RegistrationRow,
  TeamRefRow,
  WaitlistEntryRow,
  type LeadEntity,
  type RegistrationEntity,
  type TeamRef,
} from "../../../database/entities/entities";
import { registrationDecided, type RegistrationDecidedV1 } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { limitPublic } from "../services/rate-limit.service";
import type {
  RegistrationAnswersWire,
  RegistrationDetailWire,
  RegistrationFormWire,
  RegistrationOptionsWire,
  RegistrationViewWire,
} from "../../people/functions/wire.function";
import { placeFor } from "../functions/placing.function";
import { notifyDeclined, notifySubmitted } from "../services/registration-notices.service";
import {
  advanceLead,
  closeOffer,
  Effects,
  logActivity,
  markSweepDue,
  placementOption,
  placesOf,
  priorityFor,
  registrationViews,
  sweepOffers,
} from "../functions/shared.function";
import { gate } from "../../people/functions/gate.function";
import {
  attestationAuditChange,
  attestationOrRefuse,
  guardianAttestationOn,
  type GuardianAttestationWire,
} from "../../athletes/actions/guardian-attestation";
import { decisionKitState, stageKitReversal } from "./registration-kit-outbox";
import {
  cancelsWithKit,
  decisionStagesKitPutBack,
  KIT_STATE_ON_CREATE,
} from "./registration-kit-rules";

/*
 * Registration requests: the family app (signed in), the academy's public link (no sign-in),
 * or the front desk. Staff review (`registrations.review`): accept into a team — the child is
 * placed through the create flow and commerce issues the first invoice — waitlist on a full
 * team, or decline with a reason. Families withdraw their own requests.
 */

const OPEN: RegistrationStatus[] = ["submitted", "in_review", "waitlisted"];

/** One registration request in the caller's academy (RLS), or not_found. */
export async function registrationOr404(em: EntityManager, id: string) {
  fromPublicId("registration", id);
  const r = await em.findOne(RegistrationRow, { id: id as never });
  if (!r) throw coded.notFound("people_registration_not_found", "registration not found");
  return r;
}

// --- options ----------------------------------------------------------------------------------

/** The academy's own registration questions (services/platform/forms, row 12.37), or null. */
async function registrationForm(tenantId: string): Promise<RegistrationFormWire | null> {
  const { form } = await forms.formForTarget({ tenantId, target: REGISTRATION_TARGET });
  return form ? { key: form.key, version: form.version, document: form.document } : null;
}

const REGISTRATION_TARGET = "people.registration";

/**
 * A family's answers to the academy's questions, checked by forms against the version they
 * answered. No form assigned = nothing stored (answers sent anyway are dropped); a form assigned
 * = answers are required.
 */
async function checkedAnswers(
  tenantId: string,
  form: SubmitRequest["form"],
): Promise<RegistrationAnswersWire | null> {
  const assigned = await registrationForm(tenantId);
  if (!assigned) return null;
  if (!form)
    throw coded.failedPrecondition(
      "people_academy_added_questions_reload",
      "The academy added questions. Reload and try again.",
    );
  const { answers } = await forms.checkSubmission({
    tenantId,
    target: REGISTRATION_TARGET,
    key: form.key,
    version: form.version,
    answers: form.answers,
  });
  return { key: form.key, version: form.version, answers };
}

/**
 * The smallest team the PUBLIC link lists. A team is typed by staff and has no "open to the
 * public" flag, so a 1:1 or a private group (named after a child) is a team of a handful of
 * places: those never reach a caller who isn't signed in.
 */
export const MIN_PUBLIC_TEAM_CAPACITY = 6;

/**
 * `ageGroup` is free text typed by staff (it could name a child). Only the `U<number>` form a
 * family can read as an age band is published to a caller who is not staff; anything else is "".
 */
export const publicAgeGroup = (ageGroup: string) => (/^U\d+$/.test(ageGroup) ? ageGroup : "");

/** What an unauthenticated caller may learn about a team: age group and level, never the staff-typed name. */
export const publicTeamLabel = (t: Pick<TeamRef, "ageGroup" | "level">, fallback: string) =>
  [publicAgeGroup(t.ageGroup), t.level]
    .map((x) => x.trim())
    .filter(Boolean)
    .join(" · ") || fallback;

async function options(
  em: EntityManager,
  academyNameInner: string,
  form: RegistrationFormWire | null,
  /**
   * Whether the caller may see this team as staff do (real name, however small). The public link
   * sees none; a signed-in caller sees the teams their roster permission reaches. Everyone else
   * gets only teams meant for families, under public labels. Decided here, on the server.
   */
  staffSees: (t: TeamRef) => boolean = () => false,
): Promise<RegistrationOptionsWire> {
  const all = await em.find(
    TeamRefRow,
    { status: "active", seasonStatus: "active" },
    { filters: { scope: false }, orderBy: { name: "asc" } },
  );
  const teams = all.filter((t) => staffSees(t) || t.capacity >= MIN_PUBLIC_TEAM_CAPACITY);
  const by = new Map<string, TeamRef[]>();
  for (const t of teams) by.set(t.sportKey, [...(by.get(t.sportKey) ?? []), t]);
  const programmes = [];
  for (const [key, list] of by) {
    const w = list.find((t) => t.registrationWindow)?.registrationWindow ?? null;
    const rows = [];
    for (const t of list)
      rows.push({
        id: t.id as string,
        name: staffSees(t) ? t.name : publicTeamLabel(t, sport(key as SportKey).name),
        ageGroup: staffSees(t) ? t.ageGroup : publicAgeGroup(t.ageGroup),
        branchName: t.branchName,
        full: (await placesOf(em, t)).free === 0,
      });
    programmes.push({
      sportKey: key,
      label: sport(key as SportKey).name,
      window: w ? { id: w.id, name: w.name, closesAt: w.closesAt } : null,
      teams: rows,
    });
  }
  return { academyName: academyNameInner, programmes, form };
}

async function academyName(tenantId: string): Promise<string> {
  const { tenants } = await tenancy.tenantSummaries({ ids: [tenantId] });
  const t = tenants[0];
  if (!t || t.status === "suspended")
    throw coded.notFound("people_academy_not_found", "academy not found");
  return t.name;
}

/** What the family app can ask for (programmes, teams, whether they're full). */
export const registrationOptions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/people/registration-options",
  },
  async (): Promise<RegistrationOptionsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      const name = await academyName(a.tenantID);
      const form = await registrationForm(a.tenantID);
      const orm = await getOrm();
      return withTenant(orm, a, (em) =>
        options(
          em,
          name,
          form,
          (t) => can(a, "teams.view", t.scopePath) || t.coachUserIds.includes(a.userID),
        ),
      );
    }),
);

/** The same for the academy's public registration link. Public: no sign-in by design. */
export const publicRegistrationOptions = api(
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "GET",
    path: "/people/public/:tenantId/registration-options",
  },
  async ({ tenantId }: { tenantId: string }): Promise<RegistrationOptionsWire> =>
    guard(async () => {
      fromPublicId("tenant", tenantId);
      await limitPublic(tenantId, "options");
      await gate.requireModuleForAcademy("enrollment", tenantId);
      const name = await academyName(tenantId);
      const form = await registrationForm(tenantId);
      const orm = await getOrm();
      return withTenant(orm, { tenantID: tenantId }, (em) => options(em, name, form));
    }),
);

// --- submit -----------------------------------------------------------------------------------

export interface SubmitRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  child: {
    firstName: string;
    lastName: string;
    dateOfBirth: string;
    gender: string;
    medicalNotes?: string | null;
  };
  athleteId?: string | null;
  guardian: { firstName: string; lastName: string; email: string; phone: string | null };
  sportKey: string;
  preferredTeamId?: string | null;
  windowId?: string | null;
  marketingConsent: boolean;
  acceptTerms?: boolean;
  message?: string | null;
  /** Row 15.25: a referral code (`?ref=` on the join link). An unusable one is dropped, never an error. */
  referralCode?: string | null;
  /** Row 12.37: answers to the academy's own questions (`form` in the options), when it has some. */
  form?: { key: string; version: number; answers: Record<string, unknown> } | null;

  /**
   * ACA-2550: the guardian's "I am 18 or older and can act for this child" (`GUARDIAN_ATTESTATION_TEXT`,
   * both ticked, and the text version shown). Required while `people.guardianAttestation` is on;
   * stored as evidence whenever valid.
   */
  guardianAttestation?: GuardianAttestationWire | null;
}

/**
 * The open lead a request belongs to. The family app matches on the signed-in guardian's own
 * account address (`ownEmail`), never on the address typed in the form: anyone can type any
 * address. The public link proves nothing about its address, so it joins no lead. The front desk
 * (a staff member converting an offered trialist) vouches for the typed address and keeps the link.
 */
export function leadFor<L extends { contact: { email: string | null } }>(
  leads: L[],
  channel: RegistrationChannel,
  ownEmail: string | null,
  typedEmail: string,
): L | undefined {
  if (channel === "public_link") return undefined;
  const wanted = channel === "family_app" ? ownEmail?.trim().toLowerCase() : typedEmail;
  if (!wanted) return undefined;
  return leads.find((l) => l.contact.email === wanted);
}

/**
 * Whether a lead's website answers may move onto a registration: the family verified the lead's
 * email address on the website (the lead keeps what it did not verify, as `contact.unverified` or,
 * on a lead made before that, as the "Not verified:" line of its first activity), and the lead is
 * not about another child (a named child must be this one).
 */
export async function answersMayTravel(
  em: EntityManager,
  lead: LeadEntity,
  childFirstName: string,
): Promise<boolean> {
  if (!lead.websiteAnswers) return false;
  if (lead.contact.unverified?.includes("email")) return false;
  const lines = await em.find(
    LeadActivityRow,
    { leadId: lead.id as never, kind: "system" },
    { filters: { scope: false } },
  );
  if (lines.some((x) => /^Not verified:.*email address/m.test(x.body))) return false;
  const named = lead.child?.firstName.trim().toLowerCase();
  return !named || named === childFirstName.trim().toLowerCase();
}

export async function submit(
  em: EntityManager,
  tenantId: string,
  req: SubmitRequest,
  channel: RegistrationChannel,
  a: Caller | null,
  scope: ScopeRef,
  /** Answers already checked by forms (`checkedAnswers`); null = none asked. */
  answered: RegistrationAnswersWire | null = null,
  /** ACA-2550: the guardian's attestation, already checked (`attestationOrRefuse`); null = none. */
  attestation: GuardianAttestationEvidence | null = null,
): Promise<RegistrationEntity> {
  const errors = validateRegistrationRequest(
    req as unknown as RegistrationRequestDraft,
    new Date().toISOString().slice(0, 10),
    channel,
  );
  if (errors.length)
    throw withCode(
      APIError.invalidArgument(errors[0]!.message).withDetails({ fields: errors }),
      "people_invalid_argument",
    );
  let child = {
    firstName: req.child.firstName.trim(),
    lastName: req.child.lastName.trim(),
    dateOfBirth: req.child.dateOfBirth,
    gender: req.child.gender,
    medicalNotes: req.child.medicalNotes?.trim() || null,
  };
  if (req.athleteId) {
    const v = a ? await loadViewer(em, a) : null;
    if (!v || !v.childIds.has(req.athleteId))
      throw coded.notFound("people_athlete_not_found", "athlete not found");
    const x = await em.findOne(
      AthleteRow,
      { id: req.athleteId as never },
      { filters: { scope: false } },
    );
    if (!x) throw coded.notFound("people_athlete_not_found", "athlete not found");
    child = {
      firstName: x.firstName,
      lastName: x.lastName,
      dateOfBirth: x.dateOfBirth,
      gender: x.gender,
      medicalNotes: null,
    };
  }
  if (req.preferredTeamId) {
    fromPublicId("team", req.preferredTeamId);
    const t = await em.findOne(
      TeamRefRow,
      { id: req.preferredTeamId as never },
      { filters: { scope: false } },
    );
    // The public link only places into teams it lists (a private group answers like an unknown id).
    if (!t || (channel === "public_link" && t.capacity < MIN_PUBLIC_TEAM_CAPACITY))
      throw coded.notFound("people_team_not_found", "team not found");
    if (t.sportKey !== req.sportKey)
      throw withCode(
        APIError.invalidArgument("that team isn't in the chosen programme").withDetails({
          fields: [{ field: "preferredTeamId", message: "Pick a team in this programme" }],
        }),
        "people_that_team_is_not",
      );
  }
  const k = (s: string) => s.trim().toLowerCase();
  const open = await em.find(
    RegistrationRow,
    { status: { $in: OPEN }, sportKey: req.sportKey },
    { filters: { scope: false } },
  );
  // The public link must not confirm that a named child already has a request (anyone holding a
  // name and a date of birth could probe an academy): it answers as accepted, and staff see the
  // duplicate in the request's detail. Only a signed-in guardian is told.
  if (
    channel !== "public_link" &&
    open.some(
      (r) =>
        k(r.child.firstName) === k(child.firstName) &&
        k(r.child.lastName) === k(child.lastName) &&
        r.child.dateOfBirth === child.dateOfBirth,
    )
  )
    throw coded.failedPrecondition(
      "people_request_for_is_already",
      `a request for ${child.firstName} is already with the academy`,
    );
  const email = req.guardian.email.trim().toLowerCase();
  const now = new Date();
  const own = a ? await em.findOne(GuardianRow, { userId: a.userID as never }) : null;
  const leads = await em.find(
    LeadRow,
    { stage: { $nin: ["won", "lost"] } },
    { filters: { scope: false } },
  );
  // A request joins a lead only on an address its sender has proved (see `leadFor`), and carries the
  // lead's website answers only when the family app's own, verified address matches a lead whose
  // contact the family verified on the website (the PII table: allergies and the like).
  const lead = leadFor(leads, channel, own?.email ?? null, email);
  const leadAnswers =
    lead && channel === "family_app" && (await answersMayTravel(em, lead, child.firstName))
      ? (lead.websiteAnswers ?? null)
      : null;
  const r = em.create(RegistrationRow, {
    id: newPublicId("registration"),
    tenantId: tenantId as never,
    scopeId: scope.scopeId as never,
    scopePath: scope.path,
    channel,
    status: "submitted",
    submittedAt: now,
    child,
    athleteId: (req.athleteId ?? null) as never,
    guardian: {
      userId: a?.userID ?? null,
      firstName: (own?.firstName ?? req.guardian.firstName).trim(),
      lastName: (own?.lastName ?? req.guardian.lastName).trim(),
      email: own?.email ?? email,
      phone: req.guardian.phone?.trim() || own?.phone || null,
    },
    sportKey: req.sportKey,
    preferredTeamId: (req.preferredTeamId ?? null) as never,
    windowId: req.windowId ?? null,
    marketingConsent: req.marketingConsent,
    message: req.message?.trim() || null,
    // A family the academy already knows isn't a referral.
    referralCode: own ? null : normalizeReferralCode(req.referralCode),
    // The answers a family gave on the academy's website form are kept on the lead (never in its
    // activity text) and travel here when this request comes from that lead (SI20 e).
    formKey: answered?.key ?? leadAnswers?.key ?? null,
    formVersion: answered?.version ?? leadAnswers?.version ?? null,
    formAnswers: answered?.answers ?? leadAnswers?.answers ?? null,
    leadId: (lead?.id ?? null) as never,
    decidedAt: null,
    decidedByUserId: null,
    declineReason: null,
    result: null,
    // ACA-1912 (CTO ruling, 30 Nov): the column defaults to NULL ("not decided yet"); a new
    // request has had nothing handed out, so its creator says so explicitly.
    kitState: KIT_STATE_ON_CREATE,
    guardianAttestation: attestation,
  });
  if (lead) {
    lead.registrationId = r.id as never;
    logActivity(
      em,
      tenantId,
      lead.id,
      "system",
      `Registration request received (${channel === "public_link" ? "public link" : "family app"})`,
      a ? await actorOf(a) : null,
    );
    if (req.marketingConsent !== lead.consent.marketing)
      lead.consent = {
        marketing: req.marketingConsent,
        recordedAt: now.toISOString(),
        via: channel === "public_link" ? "web_form" : "family_app",
      };
    lead.updatedAt = now;
  }
  await em.flush();
  return r;
}

export async function scopeForRequest(
  tenantId: string,
  preferredTeamId: string | null | undefined,
  a: Caller | null,
): Promise<ScopeRef> {
  if (preferredTeamId) {
    fromPublicId("team", preferredTeamId);
    const orm = await getOrm();
    const t = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(TeamRefRow, { id: preferredTeamId as never }, { filters: { scope: false } }),
    );
    if (t) return { scopeId: t.scopeId, path: t.scopePath };
  }
  const root = await tenantRoot(tenantId);
  if (root) return root;
  if (a) return homeScope(a);
  throw coded.failedPrecondition(
    "people_this_academy_is_not_taking_online",
    "this academy isn't taking online registrations yet",
  );
}

export const submittedAudit = (r: RegistrationEntity) => ({
  action: "registration.submitted",
  scopePath: r.scopePath,
  target: {
    type: "registration",
    id: r.id,
    label: `${r.child.firstName} ${r.child.lastName}`,
    athleteId: (r.athleteId as string | null) ?? null,
  },
  changes: [
    { field: "channel", after: r.channel, class: "public" },
    { field: "sportKey", after: r.sportKey, class: "public" },
    // The medical note is special category and is never copied into the audit trail.
    {
      field: "child",
      after: {
        firstName: r.child.firstName,
        lastName: r.child.lastName,
        dateOfBirth: r.child.dateOfBirth,
        gender: r.child.gender,
      },
      class: "pii",
    },
    // The form answered (key + version only, never an answer).
    ...(r.formKey
      ? [{ field: "form", after: `${r.formKey} v${r.formVersion}`, class: "public" }]
      : []),
    // ACA-2550: the attestation text version agreed to (who and when are the audit's own).
    ...attestationAuditChange(r.guardianAttestation),
  ],
});

/** The family app: the signed-in guardian asks for a place (`registrations.submit`). */
export const submitRegistration = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/registrations" },
  async (req: SubmitRequest): Promise<RegistrationViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "registrations.submit", null);
      // ACA-2550: refused before anything is written while the flag is on.
      const attestation = attestationOrRefuse(
        req.guardianAttestation,
        await guardianAttestationOn(),
        a.userID,
        "family_app",
      );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "submitRegistration",
          key: req.idempotencyKey,
        },
        async () => {
          const scope = await scopeForRequest(a.tenantID, req.preferredTeamId, a);
          const answered = await checkedAnswers(a.tenantID, req.form);
          const orm = await getOrm();
          const { r, view } = await withTenant(orm, a, async (em) => {
            const created = await submit(
              em,
              a.tenantID,
              req,
              "family_app",
              a,
              scope,
              answered,
              attestation,
            );
            return { r: created, view: (await registrationViews(em, [created], a))[0]! };
          });
          await recordAudit(a, a.tenantID, {
            ...submittedAudit(r),
            idempotencyKey: req.idempotencyKey,
          });
          await notifySubmitted(a.tenantID, r);
          return view;
        },
      );
    }),
);

/**
 * The academy's public link. Public: no sign-in by design — the guardian's account is made
 * when the child is waitlisted or placed. Idempotency-Key dedupes double submits.
 */
export const submitPublicRegistration = api(
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "POST",
    path: "/people/public/:tenantId/registrations",
  },
  async (req: SubmitRequest & { tenantId: string }): Promise<{ id: string }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      await limitPublic(req.tenantId, "submit", { email: req.guardian?.email });
      await gate.requireModuleForAcademy("enrollment", req.tenantId);
      await academyName(req.tenantId);
      // ACA-2550: refused before anything is written while the flag is on.
      const attestation = attestationOrRefuse(
        req.guardianAttestation,
        await guardianAttestationOn(),
        null,
        "public_link",
      );
      return idempotent(
        idempotencyStore,
        {
          tenant: req.tenantId,
          actor: "-", // public form: nobody is signed in
          op: "submitPublicRegistration",
          key: req.idempotencyKey,
        },
        async () => {
          const scope = await scopeForRequest(req.tenantId, req.preferredTeamId, null);
          const answered = await checkedAnswers(req.tenantId, req.form);
          const orm = await getOrm();
          const r = await withTenant(orm, { tenantID: req.tenantId }, (em) =>
            submit(
              em,
              req.tenantId,
              { ...req, athleteId: null },
              "public_link",
              null,
              scope,
              answered,
              attestation,
            ),
          );
          await recordSystemAudit(req.tenantId, "Public registration link", {
            ...submittedAudit(r),
            idempotencyKey: req.idempotencyKey,
          });
          await notifySubmitted(req.tenantId, r);
          return { id: r.id };
        },
      );
    }),
);

// --- review -----------------------------------------------------------------------------------

interface RegistrationQueryRequest {
  /** a status, or `open` (submitted + in review + waitlisted) */
  status?: Query<"status">;
  channel?: Query<"channel">;
  sportKey?: Query<"sportKey">;
}

/** `adminRegistrations` — newest first. `registrations.review`. */
export const listRegistrations = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/registrations" },
  async (req: RegistrationQueryRequest): Promise<{ registrations: RegistrationViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "registrations.review", null);
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const where: Record<string, unknown> = {};
        if (req.status === "open") where.status = { $in: OPEN };
        else if (req.status) where.status = req.status;
        if (req.channel) where.channel = req.channel;
        if (req.sportKey) where.sportKey = req.sportKey;
        const rows = await em.find(RegistrationRow, where, {
          orderBy: { submittedAt: "desc" },
          limit: 500,
        });
        return { registrations: await registrationViews(em, rows, a) };
      });
    }),
);

/** `adminRegistration` — the request, the teams it could go to (best fit first), the lead, duplicates. */
export const getRegistration = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/registrations/:id" },
  async ({ id }: { id: string }): Promise<RegistrationDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      requirePermission(a, "registrations.review", null);
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const r = await registrationOr404(em, id);
        const teams = await em.find(
          TeamRefRow,
          {
            sportKey: r.sportKey,
            status: "active",
            seasonStatus: { $nin: ["closed", "archived"] },
          },
          { filters: { scope: false } },
        );
        const placements = [];
        for (const t of teams) placements.push(await placementOption(em, t, r.child.dateOfBirth));
        placements.sort(
          (x, y) =>
            Number(y.teamId === r.preferredTeamId) - Number(x.teamId === r.preferredTeamId) ||
            Number(y.eligible) - Number(x.eligible) ||
            y.free - x.free ||
            x.teamName.localeCompare(y.teamName),
        );
        const lead = r.leadId
          ? await em.findOne(LeadRow, { id: r.leadId as never }, { filters: { scope: false } })
          : null;
        const dup = r.athleteId ? null : await duplicateOf(em, r.child);
        return {
          registration: (await registrationViews(em, [r], a))[0]!,
          placements,
          lead: lead ? { id: lead.id, stage: lead.stage, source: lead.source } : null,
          duplicateOf: dup ? { id: dup.id, name: `${dup.firstName} ${dup.lastName}` } : null,
        };
      });
    }),
);

interface DecideRegistrationRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** start_review | accept | waitlist | decline | withdraw */
  decision: string;
  teamId?: string;
  planId?: string;
  /** Accept only: a promo code for the first invoice (a discount targeting registrations). */
  promoCode?: string;
  reason?: string;
  ageOverride?: boolean;
}

/** The requesting guardian as a resolved guardian (an account is made when they have none). */
async function guardianOf(tenantId: string, r: RegistrationEntity): Promise<ResolvedGuardian> {
  if (r.guardian.userId)
    return {
      userId: r.guardian.userId,
      firstName: r.guardian.firstName,
      lastName: r.guardian.lastName,
      email: r.guardian.email,
      phone: r.guardian.phone,
      isNew: false,
    };
  return resolveGuardian(tenantId, {
    firstName: r.guardian.firstName,
    lastName: r.guardian.lastName,
    email: r.guardian.email,
    phone: r.guardian.phone,
  });
}

/**
 * `decideRegistration` — accept into a team (the child is placed; commerce issues the first
 * invoice), waitlist on a full team, decline with a reason, start review; the family withdraws.
 */
export const decideRegistration = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/registrations/:id/decision",
  },
  async (req: DecideRegistrationRequest): Promise<RegistrationViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      const decisions = ["start_review", "accept", "waitlist", "decline", "withdraw"];
      if (!decisions.includes(req.decision))
        throw coded.invalidArgument("people_unknown_decision", "unknown decision");
      const decision = req.decision as RegistrationDecision;
      if (req.teamId) fromPublicId("team", req.teamId);
      if (req.planId) fromPublicId("plan", req.planId);
      if (req.promoCode && req.promoCode.length > 40)
        throw coded.invalidArgument("people_promo_code_is_too_long", "promo code is too long");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "decideRegistration",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const pre = await withTenant(orm, a, (em) => registrationOr404(em, req.id));
          if (decision === "withdraw") {
            if (pre.guardian.userId !== a.userID && !can(a, "registrations.review", pre.scopePath))
              throw coded.permissionDenied(
                "people_only_family_or_reviewer",
                "only the family or a reviewer can withdraw this request",
              );
          } else if (!can(a, "registrations.review", pre.scopePath))
            throw coded.permissionDenied(
              "people_your_role_cannot_review_registrations",
              "your role can't review registrations",
            );
          const guardian =
            decision === "accept" || decision === "waitlist"
              ? await guardianOf(a.tenantID, pre)
              : null;
          const fx = new Effects(a.tenantID, a);
          const by = await actorOf(a);
          const { r, before, view } = await withTenant(orm, a, async (em) => {
            const reg = await registrationOr404(em, req.id);
            const statusBefore = reg.status;
            if (req.teamId)
              await sweepOffers(em, fx, a.tenantID, req.teamId, new Date(), { autoOffer: false });
            const team = req.teamId
              ? await em.findOne(
                  TeamRefRow,
                  { id: req.teamId as never },
                  { filters: { scope: false } },
                )
              : null;
            if (req.teamId && !team)
              throw coded.notFound("people_team_not_found", "team not found");
            const free = team ? (await placesOf(em, team)).free : 0;
            const why = checkRegistrationDecision(
              { status: reg.status as RegistrationStatus },
              decision,
              {
                teamId: req.teamId ?? null,
                reason: req.reason ?? null,
                teamFull: team ? free === 0 : undefined,
              },
            );
            if (why) throw coded.failedPrecondition("people_failed_precondition", why);
            if (team && team.sportKey !== reg.sportKey)
              throw coded.failedPrecondition(
                "people_is_not_in_requested_programme",
                `${team.name} isn't in the requested programme`,
              );
            // ACA-1912: a decline or withdrawal the rules allow puts the request's kit back on the
            // shelf (compensating movements in the inventory ledger, never a delete). It commits
            // with this decision as a row in the put-back outbox, never as a call to commerce:
            // the relay runs it after the commit (so it also takes kit handed out while this
            // decision ran), retries while commerce is down and alerts on a dead letter. No row
            // when people KNOWS no hand-out was ever started (`kit_state` none, read under the row
            // lock so a hand-out arming now waits and then finds the request closed); unknown or
            // attempted kit still stages one.
            if (
              cancelsWithKit(reg.status, decision, req.reason ?? null) &&
              decisionStagesKitPutBack(await decisionKitState(em, reg.id))
            )
              await stageKitReversal(em, a, reg.id, req.idempotencyKey, "decision");
            const now = new Date();
            if (decision === "accept" && team && guardian) {
              const placed = await placeFor(
                em,
                a,
                fx,
                {
                  team,
                  athleteId: (reg.athleteId as string | null) ?? null,
                  child: reg.child,
                  guardian,
                  planId: req.planId ?? null,
                  promoCode: req.promoCode ?? null,
                  ageOverride: req.ageOverride,
                  source: "registration",
                  sourceId: reg.id,
                  referralCode: reg.referralCode ?? null,
                },
                by,
              );
              const entryId = reg.result?.waitlistEntryId ?? null;
              reg.status = "accepted";
              reg.athleteId = placed.athleteId as never;
              reg.guardian = { ...reg.guardian, userId: guardian.userId };
              reg.result = {
                athleteId: placed.athleteId,
                teamId: team.id,
                enrollmentId: placed.enrollment.id,
                invoiceId: null,
                waitlistEntryId: entryId,
              };
              if (entryId) {
                const e = await em.findOne(
                  WaitlistEntryRow,
                  { id: entryId as never },
                  { filters: { scope: false } },
                );
                if (e && (e.status === "waiting" || e.status === "offered")) {
                  const o = e.offerId
                    ? await em.findOne(
                        OfferRow,
                        { id: e.offerId as never },
                        { filters: { scope: false } },
                      )
                    : null;
                  if (o && o.status === "sent")
                    await closeOffer(
                      em,
                      o,
                      "withdrawn",
                      by,
                      "Placed directly from the registration",
                      now,
                    );
                  e.status = "placed";
                  e.athleteId = placed.athleteId as never;
                  e.updatedAt = now;
                }
              }
              await advanceLead(
                em,
                (reg.leadId as string | null) ?? null,
                "won",
                by,
                `Registered on ${team.name}`,
              );
            } else if (decision === "waitlist" && team && guardian) {
              await saveGuardian(em, a.tenantID, guardian);
              reg.guardian = { ...reg.guardian, userId: guardian.userId };
              const queue = await em.find(
                WaitlistEntryRow,
                { teamId: team.id as never },
                { filters: { scope: false } },
              );
              const onTeam = reg.athleteId
                ? (
                    await em.execute<{ n: number }[]>(
                      "SELECT count(*)::int AS n FROM enrollments WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND athlete_id = ? AND team_id = ? AND ended_on IS NULL",
                      [fromPublicId("athlete", reg.athleteId), fromPublicId("team", team.id)],
                    )
                  )[0]!.n > 0
                : false;
              const clash = checkJoinWaitlist(
                queue.map((e) => ({
                  teamId: e.teamId as never,
                  status: e.status as WaitlistEntry["status"],
                  child: e.child as WaitlistEntry["child"],
                  athleteId: (e.athleteId ?? null) as never,
                })),
                {
                  teamId: team.id,
                  child: reg.child,
                  athleteId: (reg.athleteId as string | null) ?? null,
                },
                onTeam,
              );
              if (clash) throw coded.failedPrecondition("people_failed_precondition", clash);
              const e = em.create(WaitlistEntryRow, {
                id: newPublicId("waitlistEntry"),
                tenantId: a.tenantID as never,
                scopeId: team.scopeId as never,
                scopePath: team.scopePath,
                teamId: team.id as never,
                windowId: team.registrationWindow?.id ?? reg.windowId ?? null,
                registrationId: reg.id as never,
                athleteId: (reg.athleteId ?? null) as never,
                child: {
                  firstName: reg.child.firstName,
                  lastName: reg.child.lastName,
                  dateOfBirth: reg.child.dateOfBirth,
                  gender: reg.child.gender,
                },
                guardianUserId: guardian.userId as never,
                guardianName: `${guardian.firstName} ${guardian.lastName}`,
                priority: await priorityFor(
                  em,
                  guardian.userId,
                  (reg.athleteId as string | null) ?? null,
                ),
                status: "waiting",
                joinedAt: now,
                offerId: null,
                note: null,
                updatedAt: now,
              });
              reg.status = "waitlisted";
              reg.result = {
                athleteId: (reg.athleteId as string | null) ?? null,
                teamId: team.id,
                enrollmentId: null,
                invoiceId: null,
                waitlistEntryId: e.id,
              };
              await markSweepDue(em, a.tenantID, new Date(now.getTime() + 60 * 60_000));
              fx.audit({
                action: "waitlist_entry.saved",
                scopePath: team.scopePath,
                target: {
                  type: "waitlist_entry",
                  id: e.id,
                  label: `${reg.child.firstName} · ${team.name}`,
                  parent: { type: "registration", id: reg.id },
                },
                changes: [{ field: "status", after: "waiting", class: "public" }],
              });
              fx.add(async () => {
                await identity
                  .addMembership({
                    userId: guardian.userId,
                    tenantId: a.tenantID,
                    personas: ["family"],
                  })
                  .catch(() => undefined);
              });
            } else {
              reg.status = registrationStatusAfter(decision);
              if (decision === "decline") reg.declineReason = req.reason!.trim();
              if (decision === "withdraw" && reg.result?.waitlistEntryId) {
                const e = await em.findOne(
                  WaitlistEntryRow,
                  { id: reg.result.waitlistEntryId as never },
                  { filters: { scope: false } },
                );
                if (e && (e.status === "waiting" || e.status === "offered")) {
                  const o = e.offerId
                    ? await em.findOne(
                        OfferRow,
                        { id: e.offerId as never },
                        { filters: { scope: false } },
                      )
                    : null;
                  if (o && o.status === "sent")
                    await closeOffer(em, o, "withdrawn", by, "Request withdrawn", now);
                  e.status = "removed";
                  e.updatedAt = now;
                  await markSweepDue(em, a.tenantID, now);
                }
              }
            }
            if (decision !== "start_review") {
              reg.decidedAt = now;
              reg.decidedByUserId = a.userID as never;
            }
            await em.flush();
            return {
              r: reg,
              before: statusBefore,
              view: (await registrationViews(em, [reg], a))[0]!,
            };
          });
          await fx.run();
          const decided = (
            { accept: "accepted", waitlist: "waitlisted", decline: "declined" } as Record<
              string,
              RegistrationDecidedV1["decision"]
            >
          )[decision];
          const guardianUserId = r.guardian.userId as string | null | undefined;
          if (decided && guardianUserId)
            await registrationDecided.publish({
              version: 1,
              dedupeKey: `registration.${decided}:${r.id}:${r.decidedAt?.toISOString()}`,
              tenantId: a.tenantID,
              registrationId: r.id,
              decision: decided,
              teamName: view.resultTeamName,
              guardianUserId,
              childFirstName: r.child.firstName,
              occurredAt: new Date().toISOString(),
            });
          // A guardian from the public link has no account to notify: they get an email.
          if (decided === "declined") await notifyDeclined(a.tenantID, r);
          await recordAudit(a, a.tenantID, {
            action: "registration.decided",
            scopePath: r.scopePath,
            target: {
              type: "registration",
              id: r.id,
              label: `${r.child.firstName} ${r.child.lastName}`,
              athleteId: (r.athleteId as string | null) ?? null,
            },
            changes: [
              { field: "status", before, after: r.status, class: "public" },
              ...(r.result?.teamId
                ? [{ field: "teamId", after: r.result.teamId, class: "public" }]
                : []),
            ],
            reason: r.declineReason ?? null,
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);
