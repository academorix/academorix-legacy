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
import { api, APIError, type Header, type Query } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { rootOf } from "./api-pathways";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  AwardRow,
  AwardTemplateRow,
  DevTenantRow,
  type AwardRec,
  type AwardTemplateRec,
  type DevAthlete,
} from "./entities";
import { awardIssued } from "./events";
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
} from "./model";
import { getOrm } from "./orm";
import { recordChanged } from "../../platform/live/events";
import type {
  AwardAutoRuleWire,
  AwardShareWire,
  AwardTemplateViewWire,
  AwardViewWire,
  CertificatesPdfWire,
  CertificateViewWire,
  CertificateWire,
} from "./wire";
import { renderCertificatesPdf } from "./pdf/certificates-pdf";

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
    throw APIError.notFound("award not found");
  return x;
}

// --- endpoints ----------------------------------------------------------------------------------

export const awardTemplates = api(
  { expose: true, auth: true, method: "GET", path: "/development/award-templates" },
  async (): Promise<{ templates: AwardTemplateViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isStaffView(a)) throw APIError.permissionDenied("Award templates are for academy staff");
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const rows = await em.find(AwardTemplateRow, {}, { orderBy: { name: "asc" } });
        const live = await em.find(AwardRow, { revokedAt: null });
        return {
          templates: rows.map((t) =>
            templateWire(t, live.filter((x) => x.templateId === t.id).length),
          ),
        };
      });
    }),
);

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
  { expose: true, auth: true, method: "POST", path: "/development/award-templates" },
  async (req: SaveTemplateRequest): Promise<AwardTemplateViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "saveAwardTemplate", key: req.idempotencyKey },
        async () => {
          if (!canManageAwards(a))
            throw APIError.permissionDenied(
              "Only owners, admins and branch managers can edit award templates",
            );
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
          if (first) throw APIError.invalidArgument(first);
          const autoRule = parseAwardAutoRule(req.autoRule);
          if (typeof autoRule === "string") throw APIError.invalidArgument(autoRule);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            let t = req.id ? await em.findOne(AwardTemplateRow, { id: req.id as never }) : null;
            if (req.id && !t) throw APIError.notFound("template not found");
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
  { expose: true, auth: true, method: "GET", path: "/development/awards" },
  async (req: {
    athleteId?: Query<"athleteId">;
    templateId?: Query<"templateId">;
  }): Promise<{ awards: AwardViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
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
        if (req.athleteId && !canSeeAthlete(v, req.athleteId, ens))
          throw APIError.notFound("athlete not found");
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
  { expose: true, auth: true, method: "POST", path: "/development/awards" },
  async (req: IssueAwardRequest): Promise<AwardViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "issueAward", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const athlete = await athleteOr404(em, req.athleteId);
            const ens = await activeEnrollments(em, [athlete.id]);
            if (!v.staff || !canSeeAthlete(v, athlete.id, ens))
              throw APIError.notFound("athlete not found");
            const teams = await teamsById(
              em,
              ens.map((e) => e.teamId),
            );
            if (![...teams.values()].some((t) => canOnTeam(a, "awards.issue", t)))
              throw APIError.permissionDenied(
                "Only the athlete's coaches or academy admins can issue awards",
              );
            const t = await em.findOne(AwardTemplateRow, { id: req.templateId as never });
            if (!t) throw APIError.notFound("award template not found");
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
            if (why) throw APIError.failedPrecondition(why);
            if (req.teamId && !ens.some((e) => e.teamId === req.teamId))
              throw APIError.invalidArgument("The athlete isn't in that team");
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
              issuedByName: a.displayName,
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
  { expose: true, auth: true, method: "PUT", path: "/development/awards/:awardId/revoke" },
  async (req: RevokeAwardRequest): Promise<AwardViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "revokeAward", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const view = await withTenant(orm, a, async (em) => {
            const v = await loadViewer(em, a);
            const x = await visibleAward(em, v, req.awardId);
            if (!v.staff || !canManageAwards(a))
              throw APIError.permissionDenied(
                "Only owners, admins and branch managers can revoke awards",
              );
            if (x.revokedAt) throw APIError.failedPrecondition("Already revoked");
            if (!req.reason.trim()) throw APIError.invalidArgument("Give a reason");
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

/** The shareable certificate — `failed_precondition` for a minor without photo consent. */
export const shareAward = api(
  { expose: true, auth: true, method: "GET", path: "/development/awards/:awardId/share" },
  async ({ awardId }: { awardId: string }): Promise<AwardShareWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        const x = await visibleAward(em, v, awardId);
        if (x.revokedAt) throw APIError.failedPrecondition("This award was revoked");
        const athlete = await athleteOr404(em, x.athleteId);
        const t = (await em.findOne(AwardTemplateRow, { id: x.templateId as never }))!;
        const d = shareDecision(athlete);
        if (!d.allowed) throw APIError.failedPrecondition(d.reason);
        const cert = shareableCertificate(
          certificateOf(t, x, athlete, await academyName(em)),
          athlete,
          d,
        );
        return {
          certificate: cert as CertificateViewWire,
          text: [
            cert.title,
            cert.body,
            `${cert.academyName} · ${cert.issuedOn} · #${cert.code}`,
          ].join("\n"),
        };
      });
    }),
);

const MAX_EXPORT = 200;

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
 * Built in memory, never stored; the export is audited (count only, never a name).
 */
export const exportCertificatesPdf = api(
  { expose: true, auth: true, method: "POST", path: "/development/awards/certificates/pdf" },
  async (req: CertificatesPdfRequest): Promise<CertificatesPdfWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isStaffView(a)) throw APIError.permissionDenied("Certificates are printed by staff");
      if (req.awardIds && req.awardIds.length > MAX_EXPORT)
        throw APIError.invalidArgument(`Print at most ${MAX_EXPORT} certificates at a time`);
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
        if (!allowed.length) throw APIError.notFound("No certificates to print");
        const views = await awardViews(em, v, allowed);
        return { certs: views.map((x) => x.certificate) };
      });
      const bytes = await renderCertificatesPdf(out.certs);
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
