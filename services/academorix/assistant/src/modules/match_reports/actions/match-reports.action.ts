import { matchReportFacts, matchReportReadyIntent, type MatchReportRole } from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { ai, competition, config, notifications, people } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { authAs } from "#lib/synthetic-auth";
import { aiAllowedAthletes } from "../../ai_consent/functions/ai-consent.function";
import { recordAudit } from "../../assistant/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  ASSISTANT_LOCALES,
  systemPrompt,
  userPrompt,
  type AssistantLocale,
} from "../../capabilities/functions/capabilities.function";
import { checkDraft } from "../../capabilities/functions/checks.function";
import type { BuiltContext } from "../../assistant/functions/context.function";
import { saveDraft } from "../../drafts/actions/drafts.action";
import { MatchReportRow } from "../../../database/entities/entities";
import { reportInput, staffOf } from "../functions/match-context.function";
import {
  assertNotMinorAthlete,
  callerIsMinorAthlete,
  isMinorAthlete,
} from "../../ai_consent/functions/minors.function";
import {
  reportConcernsMinor,
  reportRetainUntil,
} from "../../data_lifecycle/actions/match-report-retention.action";
import { getOrm } from "../../../database/orm";
import { assertAiResidency } from "../../ai_consent/functions/policy/residency-api";

/*
 * Match Day M2 (plan ai-full-scope §16): AI around a match, from competition's event log.
 *
 *   match.halftime-points   the coach's half-time talk points (`/assistant/run`, `ai.match.halfTime`)
 *   POST /assistant/match-reports/generate      after the confirmed full time, the coach asks for the
 *                                               per-role drafts: coach, owner, each consented child's
 *                                               guardians (in the family's language), athletes 18+ (self)
 *   GET  /assistant/match-reports               staff: the fixture's drafts / the approval queue;
 *                                               families: approved reports of their own children;
 *                                               medical staff: the non-AI injury follow-up list
 *   POST /assistant/match-reports/:id/approve   a coach approves (may edit); families get "report ready"
 *   POST /assistant/match-reports/:id/discard
 *
 * Every endpoint answers not_found while `ai.match.reports` is off. The facts are the pure allow-list
 * in `@academorix/domain` match/report-facts.ts: never an injury, a card, the coach's note or the
 * opponent's name; children by first name, only with Academorix AI consent (C9); no AI for athletes
 * under 18 or medical / safeguarding staff (C10, role rule). Generation runs as the coach through
 * `ai.generate` (the academy's switch, limits, metering, audit). Tenant from AuthData only.
 */

export const HALFTIME_FLAG = "ai.match.halfTime";
export const REPORTS_FLAG = "ai.match.reports";
/** Below the engine's per-user limit (20 a minute): one call generates at most this many drafts. */
const MAX_PER_CALL = 16;
const MAX_BODY = 4_000;

const FAMILY_ROLES: ReadonlySet<string> = new Set(["guardian", "athlete"]);
const flagOn = async (key: string) => (await config.capabilityFlag({ key })).on;
const notFound = () => coded.notFound("assistant_match_report_not_found", "match report not found");

const TASK: Record<MatchReportRole, string> = {
  coach:
    "Write the coach's match report from the facts: the result, how the goals came, substitutions, minutes and who fell short of the fair-minutes target, and two ideas for the next session. Plain paragraphs and at most 4 bullet points, under 220 words.",
  guardian:
    "Write a short, warm match report for this child's family: the team's result and what the child did (started or came on, minutes, goals, assists). Positive-first, specific, no comparison with other children, never name the opponent. Under 120 words.",
  athlete:
    "Write a short match report addressed to the athlete (second person): the team's result and their own match (minutes, goals, assists) and one thing to build on. Positive-first and specific. Under 120 words.",
  owner:
    "Write a two-sentence result summary for the academy owner: the result and whether the team met its fair-minutes target (how many of the squad reached it).",
};

// --- wire -------------------------------------------------------------------------------------------

export interface MatchReportWire {
  id: string;
  fixtureId: string;
  teamName: string;
  /** coach | guardian | athlete | owner */
  role: string;
  subjectAthleteId: string | null;
  locale: string;
  body: string;
  /** draft | approved | discarded */
  status: string;
  /** Always true: the apps show the AI-generated label. */
  aiGenerated: boolean;
  createdAt: string;
  approvedAt: string | null;
}

export interface InjuryFollowUpWire {
  athleteId: string;
  name: string | null;
  minute: number;
}

export interface MatchReportsWire {
  reports: MatchReportWire[];
  /** Medical staff only: the match's injury flags to follow up (no AI). */
  injuryFollowUp: InjuryFollowUpWire[];
  /** The caller may approve or discard these drafts (the team's coaches). */
  canApprove: boolean;
  /** Drafts still to generate (a second generate call continues). */
  remaining: number;
}

const wireOf = (r: {
  id: unknown;
  fixtureId: unknown;
  teamName: string;
  role: string;
  subjectAthleteId: unknown;
  locale: string;
  body: string;
  status: string;
  createdAt: Date;
  approvedAt?: Date | null;
}): MatchReportWire => ({
  id: r.id as string,
  fixtureId: r.fixtureId as string,
  teamName: r.teamName,
  role: r.role,
  subjectAthleteId: (r.subjectAthleteId as string | null) ?? null,
  locale: r.locale,
  body: r.body,
  status: r.status,
  aiGenerated: true,
  createdAt: r.createdAt.toISOString(),
  approvedAt: r.approvedAt ? r.approvedAt.toISOString() : null,
});

const asLocale = (v: string | null | undefined): AssistantLocale => {
  const l = (v ?? "").slice(0, 2).toLowerCase();
  if (!ASSISTANT_LOCALES.some((x) => x === l))
    throw coded.invalidArgument(
      "assistant_locale_must_be_en_ar_or_ru",
      "locale must be en, ar or ru",
    );
  return l as AssistantLocale;
};

// --- generate ---------------------------------------------------------------------------------------

interface GenerateRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  fixtureId: string;
  /** The coach's and owner's report language. */
  locale: string;
  /** Families' languages (en | ar | ru); defaults to `locale`. */
  familyLocales?: string[];
}

export const generateMatchReports = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/match-reports/generate",
  },
  async (req: GenerateRequest): Promise<MatchReportsWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await flagOn(REPORTS_FLAG))) throw notFound();
      await assertNotMinorAthlete(); // C10 + role rule: medical staff get no AI
      // ACA-2747: the academy's data region before any read or model call (aiResidencyVerdict).
      await assertAiResidency(a, "capability");
      const locale = asLocale(req.locale);
      const family = [
        ...new Set((req.familyLocales?.length ? req.familyLocales : [locale]).map(asLocale)),
      ];
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "generateMatchReports",
          key: req.idempotencyKey,
        },
        async () => {
          const s = await staffOf(req.fixtureId);
          if (!s) throw notFound();
          if (!s.manage)
            throw coded.permissionDenied(
              "assistant_only_this_teams_coaches_draft_match_reports",
              "Only this team's coaches draft match reports",
            );
          if (!s.confirmed)
            throw coded.failedPrecondition(
              "assistant_confirm_full_time_first",
              "Confirm full time first",
            );
          const f = await competition.matchFacts({
            tenantId: a.tenantID,
            fixtureId: req.fixtureId,
            squadNames: true,
          });
          const consented = await aiAllowedAthletes(f.squad);
          const input = reportInput(f, consented);
          const jobs: { role: MatchReportRole; subject: string | null; locale: AssistantLocale }[] =
            [
              { role: "coach", subject: null, locale },
              { role: "owner", subject: null, locale },
            ];
          for (const id of f.squad)
            if (consented.has(id))
              for (const l of family) jobs.push({ role: "guardian", subject: id, locale: l });
          // Athletes 18+ with their own login: decided from their own record (people), never the client.
          for (const s2 of f.selfLinked) {
            if (!consented.has(s2.athleteId)) continue;
            const { age } = await people.selfAthleteAge({
              authData: authAs({ tenantID: a.tenantID, userID: s2.userId, name: "Assistant" }),
            });
            if (age !== null && !isMinorAthlete(age, true))
              jobs.push({ role: "athlete", subject: s2.athleteId, locale });
          }
          const orm = await getOrm();
          const existing = await withTenant(orm, a, (em) =>
            em.find(MatchReportRow, { fixtureId: req.fixtureId as never }),
          );
          const key = (j: { role: string; subject: string | null; locale: string }) =>
            `${j.role}:${j.subject ?? ""}:${j.locale}`;
          const have = new Map(
            existing.map((r) => [
              key({
                role: r.role,
                subject: (r.subjectAthleteId as string | null) ?? null,
                locale: r.locale,
              }),
              r,
            ]),
          );
          // Approved reports stay as they are; drafts and discarded ones may be drafted again.
          const todo = jobs
            .map((j) => ({ j, facts: matchReportFacts(j.role, input, j.subject) }))
            .filter((x) => x.facts && have.get(key(x.j))?.status !== "approved")
            .filter((x) => !have.get(key(x.j)) || have.get(key(x.j))?.status === "discarded");
          const now = todo.slice(0, MAX_PER_CALL);
          for (const { j, facts } of now) {
            const capability = `match.report.${j.role}`;
            const ctx: BuiltContext = { facts, records: f.events.length };
            const prompt = userPrompt(TASK[j.role], ctx, null);
            const res = await ai.generate({
              capability,
              system: systemPrompt(j.locale),
              prompt,
              maxOutputTokens: j.role === "coach" ? 700 : 400,
              contextRecords: ctx.records,
            });
            const checks = checkDraft(res.text, prompt, j.locale, 1);
            const draftId = await saveDraft(a, {
              capability,
              subjectKind: "fixture",
              subjectId: req.fixtureId,
              locale: j.locale,
              status: checks.pass ? "generated" : "held",
              content: checks.pass ? res.text : "",
              checks,
              model: res.model,
              callId: res.id,
            });
            if (!checks.pass) continue;
            await withTenant(orm, a, async (em) => {
              const prev = await em.findOne(MatchReportRow, {
                fixtureId: req.fixtureId as never,
                role: j.role,
                subjectAthleteId: (j.subject ?? null) as never,
                locale: j.locale,
              });
              const at = new Date();
              if (prev) {
                prev.body = res.text.slice(0, MAX_BODY);
                prev.draftId = draftId as never;
                prev.status = "draft";
                prev.createdBy = a.userID as never;
                prev.updatedAt = at;
              } else
                em.create(MatchReportRow, {
                  id: newPublicId("matchReportDraft"),
                  tenantId: a.tenantID as never,
                  fixtureId: req.fixtureId as never,
                  teamId: f.teamId as never,
                  teamName: f.teamName,
                  role: j.role,
                  subjectAthleteId: (j.subject ?? null) as never,
                  locale: j.locale,
                  draftId: draftId as never,
                  body: res.text.slice(0, MAX_BODY),
                  status: "draft",
                  createdBy: a.userID as never,
                  createdAt: at,
                  approvedBy: null,
                  approvedAt: null,
                  retainUntil: null,
                  updatedAt: at,
                });
              await em.flush();
            });
          }
          const rows = await withTenant(orm, a, (em) =>
            em.find(
              MatchReportRow,
              { fixtureId: req.fixtureId as never },
              { orderBy: { createdAt: "asc" } },
            ),
          );
          return {
            reports: rows.map(wireOf),
            injuryFollowUp: [],
            canApprove: true,
            remaining: Math.max(0, todo.length - now.length),
          };
        },
      );
    }),
);

// --- read -------------------------------------------------------------------------------------------

export const matchReports = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/match-reports" },
  async (req: { fixtureId?: string }): Promise<MatchReportsWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await flagOn(REPORTS_FLAG))) throw notFound();
      const orm = await getOrm();
      const fixtureId = req.fixtureId?.trim() || null;
      // Staff of the fixture: every draft of it.
      if (fixtureId) {
        const s = await staffOf(fixtureId);
        if (s?.manage) {
          const rows = await withTenant(orm, a, (em) =>
            em.find(
              MatchReportRow,
              { fixtureId: fixtureId as never },
              { orderBy: { createdAt: "asc" } },
            ),
          );
          return { reports: rows.map(wireOf), injuryFollowUp: [], canApprove: true, remaining: 0 };
        }
        // Medical staff covering the team: the injury follow-up list, no AI text.
        const f = await competition
          .matchFacts({ tenantId: a.tenantID, fixtureId, squadNames: true })
          .catch(() => null);
        if (f && can(a, "medical.status.read", f.scopePath) && !s?.manage) {
          const names = new Map(f.names.map((n) => [n.athleteId, n.firstName]));
          const injuryFollowUp = f.events
            .filter((e) => e.kind === "injury_flag" && !e.voidedAt && e.athleteId)
            .map((e) => ({
              athleteId: e.athleteId!,
              name: names.get(e.athleteId!) ?? null,
              minute: e.minute,
            }));
          return { reports: [], injuryFollowUp, canApprove: false, remaining: 0 };
        }
      }
      // The console's approval queue: drafts on fixtures the caller coaches.
      if (!fixtureId && a.grants.some((g) => !!g.role && !FAMILY_ROLES.has(g.role))) {
        const drafts = await withTenant(orm, a, (em) =>
          em.find(
            MatchReportRow,
            { status: "draft" },
            { orderBy: { createdAt: "desc" }, limit: 200 },
          ),
        );
        const fixtures = [...new Set(drafts.map((r) => r.fixtureId as string))].slice(0, 20);
        const mine = new Set<string>();
        for (const id of fixtures) if ((await staffOf(id))?.manage) mine.add(id);
        return {
          reports: drafts.filter((r) => mine.has(r.fixtureId as string)).map(wireOf),
          injuryFollowUp: [],
          canApprove: mine.size > 0,
          remaining: 0,
        };
      }
      // Families: approved reports of their own children; an athlete 18+ their own (per fixture).
      const none = { reports: [], injuryFollowUp: [], canApprove: false, remaining: 0 };
      if (!fixtureId) return none;
      const rel = (
        await competition
          .matchFacts({ tenantId: a.tenantID, fixtureId, relationOf: a.userID })
          .catch(() => null)
      )?.relation;
      const kids = new Set(rel?.children ?? []);
      const self = rel?.selfAthleteId && !(await callerIsMinorAthlete()) ? rel.selfAthleteId : null;
      if (!kids.size && !self) return none;
      const rows = await withTenant(orm, a, (em) =>
        em.find(
          MatchReportRow,
          {
            status: "approved",
            fixtureId: fixtureId as never,
            $or: [
              ...(kids.size
                ? [{ role: "guardian", subjectAthleteId: { $in: [...kids] as never[] } }]
                : []),
              ...(self ? [{ role: "athlete", subjectAthleteId: self as never }] : []),
            ],
          },
          { orderBy: { approvedAt: "desc" }, limit: 50 },
        ),
      );
      return { reports: rows.map(wireOf), injuryFollowUp: [], canApprove: false, remaining: 0 };
    }),
);

// --- approve / discard ------------------------------------------------------------------------------

async function decide(
  id: string,
  idempotencyKey: string,
  verdict: "approved" | "discarded",
  body: string | null,
): Promise<MatchReportWire> {
  const a = tenantCaller();
  if (!(await flagOn(REPORTS_FLAG))) throw notFound();
  return idempotent(
    idempotencyStore,
    {
      tenant: a.tenantID,
      actor: idempotencyActor(a),
      op: `matchReport.${verdict}`,
      key: idempotencyKey,
    },
    async () => {
      const orm = await getOrm();
      const row = await withTenant(orm, a, (em) => em.findOne(MatchReportRow, { id: id as never }));
      if (!row) throw notFound();
      const s = await staffOf(row.fixtureId as string);
      if (!s) throw notFound();
      if (!s.manage)
        throw coded.permissionDenied(
          "assistant_only_this_teams_coaches_approve_match_reports",
          "Only this team's coaches approve match reports",
        );
      if (row.status !== "draft")
        throw coded.failedPrecondition(
          "assistant_this_report_was_already",
          `This report was already ${row.status}`,
        );
      const text = body?.trim();
      if (text !== undefined && text !== null && (!text || text.length > MAX_BODY))
        throw coded.invalidArgument(
          "assistant_keep_report_between_1_and_characters",
          `Keep the report between 1 and ${MAX_BODY} characters`,
        );
      // The retention period is fixed now, from the server's dates of birth (people), never the client.
      let concernsMinor = true;
      if (verdict === "approved") {
        const squad =
          row.role === "guardian" || row.role === "athlete"
            ? []
            : (
                await competition.matchFacts({
                  tenantId: a.tenantID,
                  fixtureId: row.fixtureId as string,
                })
              ).squad;
        concernsMinor = await reportConcernsMinor(
          row.role,
          (row.subjectAthleteId as string | null) ?? null,
          squad,
        );
      }
      const saved = await withTenant(orm, a, async (em) => {
        const r = await em.findOneOrFail(MatchReportRow, { id: id as never });
        const at = new Date();
        r.status = verdict;
        if (text) r.body = text;
        if (verdict === "approved") {
          r.approvedBy = a.userID as never;
          r.approvedAt = at;
          r.retainUntil = reportRetainUntil(at, concernsMinor);
        }
        r.updatedAt = at;
        await em.flush();
        return wireOf(r);
      });
      const f = await competition.matchFacts({
        tenantId: a.tenantID,
        fixtureId: saved.fixtureId,
        audienceOf: saved.subjectAthleteId,
      });
      await recordAudit(a, a.tenantID, {
        action: verdict === "approved" ? "match_report.approved" : "match_report.discarded",
        scopePath: f.scopePath,
        target: {
          type: "fixture",
          id: saved.fixtureId,
          label: saved.teamName,
          ...(saved.subjectAthleteId ? { athleteId: saved.subjectAthleteId } : {}),
        },
        changes: [
          { field: "role", after: saved.role, class: "internal" },
          { field: "edited", after: text ? "yes" : "no", class: "internal" },
        ],
        idempotencyKey,
      });
      if (verdict === "approved" && f.audience) {
        const to =
          saved.role === "guardian"
            ? f.audience.guardianUserIds
            : saved.role === "athlete" && f.audience.selfUserId
              ? [f.audience.selfUserId]
              : [];
        const at = new Date().toISOString();
        const intents = to.map((recipientUserId) =>
          matchReportReadyIntent({
            recipientUserId,
            fixtureId: saved.fixtureId,
            reportId: saved.id,
            athleteId: saved.subjectAthleteId,
            teamName: f.teamName,
            at,
          }),
        );
        if (intents.length)
          try {
            await notifications.emitIntents(
              { intents: intents as never },
              { authData: authAs({ tenantID: a.tenantID, name: "Assistant" }) },
            );
          } catch (e) {
            warn("match report ready push not delivered", { error: String(e) });
          }
      }
      return saved;
    },
  );
}

export const approveMatchReport = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/match-reports/:id/approve",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    /** The coach's edited text; the draft as written when absent. */
    body?: string | null;
  }): Promise<MatchReportWire> =>
    guard(() => decide(req.id, req.idempotencyKey, "approved", req.body ?? null)),
);

export const discardMatchReport = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/match-reports/:id/discard",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<MatchReportWire> =>
    guard(() => decide(req.id, req.idempotencyKey, "discarded", null)),
);
