import {
  ageOn,
  buildCertificate,
  certificateShareDecision,
  checkAwardIssue,
  parseAwardAutoRule,
  shareableCertificate,
  validateAwardTemplate,
  type AwardKind,
  type CertificateAccent,
  type SportKey,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { rootOf } from "./api-pathways.action";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  AwardRow,
  AwardTemplateRow,
  DevTenantRow,
  type AwardRec,
  type AwardTemplateRec,
  type DevAthlete,
} from "../../../database/entities/entities";
import { awardIssued } from "../../../infra/topics";
import {
  activeEnrollments,
  athleteOr404,
  athletesById,
  canOnTeam,
  canSeeAthlete,
  isStaffView,
  loadViewer,
  mayHave,
  nameOf,
  teamsById,
  visibleAthleteOr404,
  type Caller,
  type Em,
  type Viewer,
} from "../functions/model.function";
import { getOrm } from "../../../database/orm";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import type {
  AwardAutoRuleWire,
  AwardShareWire,
  AwardTemplateViewWire,
  AwardViewWire,
  CertificatesPdfWire,
  CertificateViewWire,
  CertificateWire,
} from "../functions/wire.function";
import {
  renderCertificatesPdf,
  type CertificateLetterhead,
} from "../../pdf/functions/certificates-pdf.function";
import {
  letterheadLogo,
  letterheadOf,
} from "../../../../../../pay/commerce/src/modules/pdf/functions/invoice-document.function";
import type { ActionContext } from "#lib/kit/action";
import { gate } from "../functions/gate.function";
import { callerName } from "./caller-name";

const canManageAwards = (a: Caller) => mayHave(a, "awards.manage");

async function academyName(em: Em): Promise<string> {
  return (await em.findOne(DevTenantRow, {}))?.academyName ?? "Academy";
}

const templateWire = (t: AwardTemplateRec, issued: number): AwardTemplateViewWire => ({
  id: t.id,
  kind: t.kind,
  name: t.name,
  description: t.description,
  sportKey: t.sportKey ?? null,
  levels: [...t.levels],
  oncePerPeriod: t.oncePerPeriod,
  certificate: { ...t.certificate },
  active: t.active,
  updatedAt: t.updatedAt.toISOString(),
  issuedCount: issued,
  autoRule: (t.autoRule ?? null) as AwardAutoRuleWire | null,
});

const issuedOn = (d: Date) =>
  d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

function certificateOf(t: AwardTemplateRec, x: AwardRec, athlete: DevAthlete, academy: string) {
  return buildCertificate({
    template: {
      name: t.name,
      certificate: { ...t.certificate, accent: t.certificate.accent as CertificateAccent },
    },
    award: {
      id: x.id as never,
      level: x.level ?? null,
      period: x.period ?? null,
      issuedAt: x.issuedAt.toISOString(),
    },
    athlete,
    academyName: academy,
    issuedOn: issuedOn(x.issuedAt),
  });
}

/** The minors consent rule: a minor's certificate leaves the app only with photo consent. */
const shareDecision = (athlete: DevAthlete) =>
  certificateShareDecision({
    age: ageOn(athlete.dateOfBirth),
    guardianConsent: athlete.photoConsent,
  });

async function awardViews(em: Em, v: Viewer, rows: AwardRec[]): Promise<AwardViewWire[]> {
  const templates = new Map(
    (
      await em.find(AwardTemplateRow, {
        id: { $in: [...new Set(rows.map((x) => x.templateId))] as never[] },
      })
    ).map((t) => [t.id as string, t]),
  );
  const athletes = await athletesById(
    em,
    rows.map((x) => x.athleteId),
  );
  const teams = await teamsById(
    em,
    rows.flatMap((x) => (x.teamId ? [x.teamId] : [])),
  );
  const academy = await academyName(em);
  return rows.flatMap((x) => {
    const t = templates.get(x.templateId);
    const athlete = athletes.get(x.athleteId);
    if (!t || !athlete) return [];
    const d = shareDecision(athlete);
    return [
      {
        id: x.id,
        templateId: x.templateId,
        athleteId: x.athleteId,
        teamId: x.teamId ?? null,
        level: x.level ?? null,
        period: x.period ?? null,
        reason: x.reason ?? null,
        issuedAt: x.issuedAt.toISOString(),
        issuedBy: x.issuedBy ?? null,
        revokedAt: x.revokedAt?.toISOString() ?? null,
        revokedReason: x.revokedReason ?? null,
        templateName: t.name,
        kind: t.kind,
        athleteName: nameOf(athlete),
        teamName: x.teamId ? (teams.get(x.teamId)?.name ?? null) : null,
        issuedByName: x.issuedByName,
        certificate: certificateOf(t, x, athlete, academy) as CertificateViewWire,
        share: {
          allowed: d.allowed && !x.revokedAt,
          minor: d.minor,
          reason: x.revokedAt ? "This award was revoked" : d.allowed ? null : d.reason,
        },
        can: { revoke: !x.revokedAt && v.staff && canManageAwards(v.a) },
      },
    ];
  });
}

async function visibleAward(em: Em, v: Viewer, id: string): Promise<AwardRec> {
  const x = await em.findOne(AwardRow, { id: id as never });
  if (!x || !canSeeAthlete(v, x.athleteId, await activeEnrollments(em, [x.athleteId])))
    throw coded.notFound("development_award_not_found", "award not found");
  return x;
}

// --- endpoints ----------------------------------------------------------------------------------

/** Input checks of `awardTemplates`: the generated wrapper runs them after the permission check. */
export function prepareAwardTemplates(a: ActionContext["a"]) {
  if (!isStaffView(a))
    throw coded.permissionDenied(
      "development_award_templates_are_for_academy_staff",
      "Award templates are for academy staff",
    );
}

/** The body of `awardTemplates`: the generated wrapper does the session, the permission, the transaction. */
export async function awardTemplatesHandler(
  { em }: ActionContext,
  _prepared: ReturnType<typeof prepareAwardTemplates>,
): Promise<{ templates: AwardTemplateViewWire[] }> {
  const rows = await em.find(AwardTemplateRow, {}, { orderBy: { name: "asc" } });
  const live = await em.find(AwardRow, { revokedAt: null });
  return {
    templates: rows.map((t) => templateWire(t, live.filter((x) => x.templateId === t.id).length)),
  };
}

interface SaveTemplateRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id?: string;
  kind: string;
  name: string;
  description: string;
  sportKey: string | null;
  levels: string[];
  oncePerPeriod: boolean;
  certificate: CertificateWire;
  active?: boolean;
  /** Row 2.34: issue by itself on an attendance streak, an achieved goal or a passed grading;
   *  null clears it; omitted keeps the template's current rule. */
  autoRule?: AwardAutoRuleWire | null;
}

export const saveAwardTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/development/award-templates",
  },
  async (req: SaveTemplateRequest): Promise<AwardTemplateViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("awards", a.tenantID);
      if (!canManageAwards(a))
        throw coded.permissionDenied(
          "development_only_owners_admins_and_branch_managers_can",
          "Only owners, admins and branch managers can edit award templates",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveAwardTemplate",
          key: req.idempotencyKey,
        },
        async () => {
          const levels = req.levels.map((l) => l.trim()).filter(Boolean);
          const errors = validateAwardTemplate({
            name: req.name,
            kind: req.kind as AwardKind,
            levels,
            certificate: {
              ...req.certificate,
              accent: req.certificate.accent as CertificateAccent,
            },
          });
          const first = Object.values(errors)[0];
          if (first) throw coded.invalidArgument("development_api_awards_invalid_input", first);
          const autoRule = parseAwardAutoRule(req.autoRule);
          if (typeof autoRule === "string")
            throw coded.invalidArgument("development_api_awards_invalid_input", autoRule);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            let t = req.id ? await em.findOne(AwardTemplateRow, { id: req.id as never }) : null;
            if (req.id && !t)
              throw coded.notFound("development_template_not_found", "template not found");
            const fields = {
              kind: req.kind,
              name: req.name.trim(),
              description: req.description.trim(),
              sportKey: req.sportKey,
              levels,
              oncePerPeriod: req.oncePerPeriod,
              certificate: { ...req.certificate, title: req.certificate.title.trim() },
              active: req.active ?? t?.active ?? true,
              updatedAt: new Date(),
              autoRule: req.autoRule === undefined ? (t?.autoRule ?? null) : autoRule,
            };
            if (t) Object.assign(t, fields);
            else
              t = em.create(AwardTemplateRow, {
                id: newPublicId("awardTemplate"),
                tenantId: a.tenantID as never,
                ...fields,
              });
            await em.flush();
            const issued = await em.count(AwardRow, { templateId: t.id as never, revokedAt: null });
            return templateWire(t, issued);
          });
          await recordAudit(a, a.tenantID, {
            action: "award_template.saved",
            scopePath: rootOf(a),
            target: { type: "award_template", id: out.id, label: out.name },
            changes: [{ field: "autoRule", after: out.autoRule, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

/** Awards the caller may see; families see live awards only (staff see revoked ones too). */
export const awards = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/development/awards" },
  async (req: {
    athleteId?: Query<"athleteId">;
    templateId?: Query<"templateId">;
  }): Promise<{ awards: AwardViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("awards", a.tenantID);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        // An unknown or other-tenant athlete is not_found for every role, never an empty list.
        if (req.athleteId) await visibleAthleteOr404(em, v, req.athleteId);
        const where: Record<string, unknown> = {};
        if (req.athleteId) where.athleteId = req.athleteId;
        if (req.templateId) where.templateId = req.templateId;
        if (!v.staff) where.revokedAt = null;
        const rows = await em.find(AwardRow, where, { orderBy: { issuedAt: "desc" }, limit: 500 });
        const ens = await activeEnrollments(
          em,
          rows.map((x) => x.athleteId),
        );
        return {
          awards: await awardViews(
            em,
            v,
            rows.filter((x) => canSeeAthlete(v, x.athleteId, ens)),
          ),
        };
      });
    }),
);

interface IssueAwardRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  templateId: string;
  athleteId: string;
  teamId?: string | null;
  level?: string | null;
  period?: string | null;
  reason?: string | null;
}

/** The athlete's coaches (`awards.issue` own-teams) or academy staff. */
export const issueAward = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/development/awards" },
  async (req: IssueAwardRequest): Promise<AwardViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("awards", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "issueAward",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const athlete = await athleteOr404(em, req.athleteId);
            const ens = await activeEnrollments(em, [athlete.id]);
            if (!v.staff || !canSeeAthlete(v, athlete.id, ens))
              throw coded.notFound("development_athlete_not_found", "athlete not found");
            const teams = await teamsById(
              em,
              ens.map((e) => e.teamId),
            );
            if (![...teams.values()].some((t) => canOnTeam(a, "awards.issue", t)))
              throw coded.permissionDenied(
                "development_only_athlete_s_coaches_or_academy",
                "Only the athlete's coaches or academy admins can issue awards",
              );
            const t = await em.findOne(AwardTemplateRow, { id: req.templateId as never });
            if (!t)
              throw coded.notFound(
                "development_award_template_not_found",
                "award template not found",
              );
            const existing = await em.find(AwardRow, { athleteId: athlete.id as never });
            const why = checkAwardIssue(
              {
                id: t.id as never,
                kind: t.kind as AwardKind,
                levels: t.levels,
                oncePerPeriod: t.oncePerPeriod,
                active: t.active,
                sportKey: (t.sportKey ?? null) as SportKey | null,
                name: t.name,
              },
              {
                level: req.level ?? null,
                period: req.period?.trim() || null,
                athleteSports: ens.map((e) => e.sportKey as SportKey),
              },
              existing.map((x) => ({
                templateId: x.templateId as never,
                level: x.level ?? null,
                period: x.period ?? null,
                revokedAt: x.revokedAt?.toISOString() ?? null,
              })),
            );
            if (why) throw coded.failedPrecondition("development_api_awards_not_allowed_now", why);
            if (req.teamId && !ens.some((e) => e.teamId === req.teamId))
              throw coded.invalidArgument(
                "development_athlete_is_not_in_that_team",
                "The athlete isn't in that team",
              );
            const teamId =
              req.teamId ??
              (t.sportKey
                ? (ens.find((e) => e.sportKey === t.sportKey)?.teamId ?? null)
                : (ens[0]?.teamId ?? null));
            const x = em.create(AwardRow, {
              id: newPublicId("award"),
              tenantId: a.tenantID as never,
              templateId: t.id,
              athleteId: athlete.id,
              teamId: (teamId ?? null) as never,
              level: req.level ?? null,
              period: req.period?.trim() || null,
              reason: req.reason?.trim() || null,
              issuedAt: new Date(),
              issuedBy: a.userID as never,
              issuedByName: await callerName(a),
              revokedAt: null,
              revokedReason: null,
              autoKey: null,
            });
            await em.flush();
            const team = teamId ? teams.get(teamId) : undefined;
            return {
              view: (await awardViews(em, v, [x]))[0]!,
              scopePath: team?.scopePath ?? rootOf(a),
            };
          });
          await awardIssued.publish({
            version: 1,
            dedupeKey: `award-issued:${out.view.id}`,
            tenantId: a.tenantID,
            kind: "issued",
            awardId: out.view.id,
            athleteId: out.view.athleteId,
            templateName: out.view.templateName,
            level: out.view.level,
            occurredAt: out.view.issuedAt,
          });
          await recordAudit(a, a.tenantID, {
            action: "award.issued",
            scopePath: out.scopePath,
            target: {
              type: "award",
              id: out.view.id,
              label: `${out.view.templateName} · ${out.view.athleteName}`,
              athleteId: out.view.athleteId,
            },
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, out.scopePath, "award", out.view.id, "create"),
            ),
          );
          return out.view;
        },
      );
    }),
);

interface RevokeAwardRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  awardId: string;
  reason: string;
}

export const revokeAward = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/development/awards/:awardId/revoke",
  },
  async (req: RevokeAwardRequest): Promise<AwardViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("awards", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "revokeAward",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const view = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const x = await visibleAward(em, v, req.awardId);
            if (!v.staff || !canManageAwards(a))
              throw coded.permissionDenied(
                "development_only_owners_admins_and_branch_managers_can_2",
                "Only owners, admins and branch managers can revoke awards",
              );
            if (x.revokedAt)
              throw coded.failedPrecondition("development_already_revoked", "Already revoked");
            if (!req.reason.trim())
              throw coded.invalidArgument("development_give_reason", "Give a reason");
            x.revokedAt = new Date();
            x.revokedReason = req.reason.trim();
            await em.flush();
            return (await awardViews(em, v, [x]))[0]!;
          });
          await awardIssued.publish({
            version: 1,
            dedupeKey: `award-revoked:${view.id}`,
            tenantId: a.tenantID,
            kind: "revoked",
            awardId: view.id,
            athleteId: view.athleteId,
            templateName: view.templateName,
            level: view.level,
            occurredAt: view.revokedAt!,
          });
          await recordAudit(a, a.tenantID, {
            action: "award.revoked",
            scopePath: rootOf(a),
            target: {
              type: "award",
              id: view.id,
              label: view.athleteName,
              athleteId: view.athleteId,
            },
            reason: view.revokedReason,
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(recordChange(a.tenantID, rootOf(a), "award", view.id, "archive")),
          );
          return view;
        },
      );
    }),
);

/** The body of `shareAward`: the generated wrapper does the session, the permission, the transaction. */
export async function shareAwardHandler(
  { a, em }: ActionContext,
  req: { awardId: string },
): Promise<AwardShareWire> {
  const { awardId } = req;

  const v = await loadViewer(em, a);
  const x = await visibleAward(em, v, awardId);
  if (x.revokedAt)
    throw coded.failedPrecondition("development_this_award_was_revoked", "This award was revoked");
  const athlete = await athleteOr404(em, x.athleteId);
  const t = (await em.findOne(AwardTemplateRow, { id: x.templateId as never }))!;
  const d = shareDecision(athlete);
  if (!d.allowed)
    throw coded.failedPrecondition("development_api_awards_not_allowed_now", d.reason);
  const cert = shareableCertificate(
    certificateOf(t, x, athlete, await academyName(em)),
    athlete,
    d,
  );
  return {
    certificate: cert as CertificateViewWire,
    text: [cert.title, cert.body, `${cert.academyName} · ${cert.issuedOn} · #${cert.code}`].join(
      "\n",
    ),
  };
}

// --- Match Day milestones (plan ai-full-scope §16) ------------------------------------------------

/**
 * Grants a match milestone award (the academy's template per milestone, created on first use),
 * from development's match-events subscriber. The caller records `milestone_awards` (once per
 * athlete / kind / fixture) and publishes `award-issued` with `celebration: true` after commit.
 */
export async function grantMilestoneAward(
  em: Em,
  tenantId: string,
  input: {
    athleteId: string;
    teamId: string | null;
    label: string;
    reason: string;
    issuedBy: string;
    at: Date;
  },
): Promise<{ awardId: string; templateName: string }> {
  let t = await em.findOne(AwardTemplateRow, { name: input.label, kind: "milestone" });
  if (!t)
    t = em.create(AwardTemplateRow, {
      id: newPublicId("awardTemplate"),
      tenantId: tenantId as never,
      kind: "milestone",
      name: input.label,
      description: "Granted automatically from the match log.",
      sportKey: null,
      levels: [],
      oncePerPeriod: false,
      certificate: {
        title: input.label,
        body: "{name} reached this milestone at {academy} on {date}.",
        accent: "gold",
      },
      active: true,
      updatedAt: input.at,
    });
  const award = em.create(AwardRow, {
    id: newPublicId("award"),
    tenantId: tenantId as never,
    templateId: t.id,
    athleteId: input.athleteId as never,
    teamId: (input.teamId ?? null) as never,
    level: null,
    period: null,
    reason: input.reason,
    issuedAt: input.at,
    issuedBy: input.issuedBy as never,
    issuedByName: "Academorix",
    revokedAt: null,
    revokedReason: null,
  });
  return { awardId: award.id as string, templateName: t.name };
}

const MAX_EXPORT = 200;

/**
 * Spec 057 V.19 (ACA-2517): the academy letterhead for the certificates, from the same
 * `brandingFor` answer the invoice reads; only an entitled academy gets one (logo bytes only from
 * our own brand-assets copy). An unreachable branding read or logo prints the plain name line.
 */
async function certificateLetterhead(tenantId: string): Promise<CertificateLetterhead | null> {
  const branding = await tenancy
    .brandingFor({ tenantId })
    .then((r) => r.branding)
    .catch(() => null);
  const letterhead = letterheadOf(branding);
  if (!letterhead) return null;
  return { ...letterhead, logo: await letterheadLogo(branding) };
}

interface CertificatesPdfRequest {
  /** The awards to print, or every live award matching the filters below. */
  awardIds?: string[];
  templateId?: string;
  athleteId?: string;
  teamId?: string;
}

/**
 * Row 2.34: live certificates as one printable PDF (one page each), for the academy to print
 * and hand out. Academy staff only — award managers, or the coaches of each award's team
 * (`awards.issue`); anything outside the caller's reach is left out. At most 200 per file.
 * Each page carries the academy letterhead when the academy has one (spec 057 V.19).
 * Built in memory, never stored; the export is audited (count only, never a name).
 */
export const exportCertificatesPdf = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/development/awards/certificates/pdf",
  },
  async (req: CertificatesPdfRequest): Promise<CertificatesPdfWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("awards", a.tenantID);
      if (!isStaffView(a))
        throw coded.permissionDenied(
          "development_certificates_are_printed_by_staff",
          "Certificates are printed by staff",
        );
      if (req.awardIds && req.awardIds.length > MAX_EXPORT)
        throw coded.invalidArgument(
          "development_print_at_most_certificates_at_time",
          `Print at most ${MAX_EXPORT} certificates at a time`,
        );
      const orm = await getOrm();
      const out = await withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        if (req.athleteId) await visibleAthleteOr404(em, v, req.athleteId);
        const where: Record<string, unknown> = { revokedAt: null };
        if (req.awardIds?.length) where.id = { $in: req.awardIds };
        if (req.templateId) where.templateId = req.templateId;
        if (req.athleteId) where.athleteId = req.athleteId;
        if (req.teamId) where.teamId = req.teamId;
        const rows = await em.find(AwardRow, where, {
          orderBy: { issuedAt: "desc" },
          limit: MAX_EXPORT,
        });
        const ens = await activeEnrollments(
          em,
          rows.map((x) => x.athleteId),
        );
        const teams = await teamsById(em, [
          ...rows.flatMap((x) => (x.teamId ? [x.teamId] : [])),
          ...ens.map((e) => e.teamId),
        ]);
        const manager = canManageAwards(a);
        const allowed = rows.filter((x) => {
          if (!canSeeAthlete(v, x.athleteId, ens)) return false;
          if (manager) return true;
          const teamIds = x.teamId
            ? [x.teamId]
            : ens.filter((e) => e.athleteId === x.athleteId).map((e) => e.teamId);
          return teamIds.some((id) => {
            const t = teams.get(id);
            return !!t && canOnTeam(a, "awards.issue", t);
          });
        });
        if (!allowed.length)
          throw coded.notFound("development_no_certificates_to_print", "No certificates to print");
        const views = await awardViews(em, v, allowed);
        return { certs: views.map((x) => x.certificate) };
      });
      const bytes = await renderCertificatesPdf(out.certs, await certificateLetterhead(a.tenantID));
      await recordAudit(a, a.tenantID, {
        action: "award.certificates_exported",
        scopePath: rootOf(a),
        target: { type: "award", id: out.certs[0]!.awardId, label: "Certificates" },
        changes: [{ field: "count", after: out.certs.length, class: "public" }],
      });
      const day = new Date().toISOString().slice(0, 10);
      return {
        filename: `certificates-${day}.pdf`,
        contentType: "application/pdf",
        content: Buffer.from(bytes).toString("base64"),
        count: out.certs.length,
      };
    }),
);
