import {
  isTermReviewAudience,
  isTermReviewFormat,
  reportRange,
  termReviewCsv,
  termReviewFilename,
  termReviewTable,
  type TermReview,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { development } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import {
  guardNamedOutput,
  needView,
  reasonChanges,
  reportNode,
  rootOf,
  storeFor,
  type Caller,
} from "../../digests/actions/endpoints.action";
import { recordAudit } from "../../reports/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { athleteAttendance, cleanFilters, type Store } from "../../reports/services/engine.service";
import { getOrm } from "../../../database/orm";
import type {
  ReportExportReasonWire,
  ReportFiltersWire,
  TermReviewAthletesWire,
  TermReviewExportWire,
  TermReviewWire,
} from "../../reports/functions/wire.function";
import { gate } from "../../reports/functions/gate.function";

/*
 * The term review (row 2.33): one athlete's term or season on a page — attendance rate,
 * assessments and card change, goals set / achieved, awards and shared coach notes.
 *
 * Attendance comes from this service's own read models (fed through `/internal/reports/*`),
 * limited to the teams the caller's grants cover: an athlete outside them answers `not_found`.
 * The development half is read from the development service's internal endpoint — never its
 * database — and is family-visible by construction (shared notes only); `audience: "family"`
 * also drops the card numbers where the academy hides them for the athlete's age, so the copy
 * can be handed to a family as it is. `reports.view` to read; CSV / PDF needs `reports.export`
 * and is audited as `report.exported` with ids and counts only.
 *
 * ACA-3228 (flag `reports.exportGuard`): a term review names its athlete, so its CSV and its PDF
 * copy both go through the reason step (a reason, then a passkey or app code proved in the last
 * 10 minutes), and the reason is kept on the `report.exported` record.
 */

interface TermReviewQuery {
  athleteId: string;
  period: Query<"period">;
  from?: Query<"from">;
  to?: Query<"to">;
  /** staff (default) | family. */
  audience?: Query<"audience">;
}

interface TermReviewExportRequest {
  athleteId: string;
  period: string;
  from?: string;
  to?: string;
  audience?: string;
  /** csv | pdf (the console prints the returned review to PDF). */
  format: string;
  /** Why the member needs it (ACA-3228): the review names its athlete. */
  reason?: ReportExportReasonWire;
  idempotencyKey: Header<"Idempotency-Key">;
}

const audienceOf = (v: string | undefined) => {
  const audience = v ?? "staff";
  if (!isTermReviewAudience(audience))
    throw coded.invalidArgument(
      "reports_audience_must_be_staff_or_family",
      "audience must be staff or family",
    );
  return audience;
};

const filtersOf = (q: { period: string; from?: string; to?: string }): ReportFiltersWire => ({
  period: q.period,
  ...(q.from ? { from: q.from } : {}),
  ...(q.to ? { to: q.to } : {}),
});

/** Attendance from the caller's visible store; `not_found` for an athlete outside it. */
function attendanceHalf(s: Store, athleteId: string, f: ReportFiltersWire, now: Date) {
  const filters = cleanFilters(s, f);
  const report = athleteAttendance(s, athleteId, filters, now);
  return { report, range: reportRange(filters, now) };
}

async function build(
  a: Caller,
  q: { athleteId: string; period: string; from?: string; to?: string; audience?: string },
  now: Date,
): Promise<TermReviewWire> {
  const audience = audienceOf(q.audience);
  const orm = await getOrm();
  const { report, range } = await withTenant(orm, a, async (em) =>
    attendanceHalf(await storeFor(em, a), q.athleteId, filtersOf(q), now),
  );
  // Only after the grants check above: development is asked about an athlete the caller may see.
  const dev = await development.termReviewInternal({
    tenantId: a.tenantID,
    athleteId: q.athleteId,
    from: range.from,
    to: range.to,
    audience,
  });
  const x = report.summary;
  return {
    athlete: { id: report.athlete.id, name: report.athlete.name },
    teams: report.teams,
    audience,
    range,
    generatedAt: now.toISOString(),
    attendance: {
      sessions: x.sessions,
      present: x.present,
      late: x.late,
      absent: x.absent,
      excused: x.excused,
      rate: x.rate,
    },
    numbersHidden: dev.numbersHidden,
    card: dev.card,
    goals: dev.goals,
    awards: dev.awards,
    notes: dev.notes,
  };
}

/** Athletes the caller may open a term review for: on a team under their grants, by name. */
export const termReviewAthletes = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/reports/term-review/athletes",
  },
  async (): Promise<TermReviewAthletesWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      needView(a);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const s = await storeFor(em, a);
        const teams = new Map<string, Set<string>>();
        for (const e of s.enrollments) {
          if (e.endedOn !== null) continue;
          const name = s.teams.get(e.teamId)?.name;
          if (!name) continue;
          const mine = teams.get(e.athleteId) ?? new Set<string>();
          mine.add(name);
          teams.set(e.athleteId, mine);
        }
        return {
          athletes: [...teams]
            .map(([id, names]) => ({
              id,
              name: s.athletes.get(id)?.name ?? "",
              teams: [...names].sort(),
            }))
            .filter((x) => x.name !== "")
            .sort((x, y) => x.name.localeCompare(y.name) || x.id.localeCompare(y.id)),
        };
      });
    }),
);

export const termReview = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/reports/athletes/:athleteId/term-review",
  },
  async (q: TermReviewQuery): Promise<TermReviewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      needView(a);
      return build(a, q, new Date());
    }),
);

/**
 * The review as CSV, or the review itself for the console's PDF print. `reports.export`;
 * audited as `report.exported` (athlete id, range, format, audience, row count — no content).
 * ACA-3228 (flag `reports.exportGuard`): both formats need a reason and a fresh passkey or app
 * code (`guardNamedOutput`); the reason rides on the audit record.
 */
export const exportTermReview = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/reports/athletes/:athleteId/term-review/export",
  },
  async (req: TermReviewExportRequest): Promise<TermReviewExportWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      needView(a);
      if (!can(a, "reports.export", reportNode(a, "reports.export")))
        throw coded.permissionDenied(
          "reports_your_role_cannot_export_reports",
          "Your role can't export reports",
        );
      const format = req.format;
      if (!isTermReviewFormat(format))
        throw coded.invalidArgument(
          "reports_format_must_be_csv_or_pdf",
          "format must be csv or pdf",
        );
      const reason = await guardNamedOutput(a, req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "exportTermReview",
          key: req.idempotencyKey,
        },
        async () => {
          const review = await build(a, req, new Date());
          const rows = termReviewTable(review as TermReview).rows.length;
          await recordAudit(a, a.tenantID, {
            action: "report.exported",
            scopePath: rootOf(a),
            target: {
              type: "report",
              id: `term_review:${review.athlete.id}:${review.range.from}:${review.range.to}`,
              label: "Term review",
            },
            changes: [
              { field: "format", after: format, class: "internal" },
              { field: "audience", after: review.audience, class: "internal" },
              { field: "rows", after: rows, class: "internal" },
              ...reasonChanges(reason ?? undefined),
            ],
            // ACA-3228: why the member needed a copy that names the athlete.
            reason: reason?.text ?? null,
            idempotencyKey: req.idempotencyKey,
          });
          return {
            filename: termReviewFilename(review.athlete.id, review.range as never, format),
            format,
            csv: format === "csv" ? termReviewCsv(review as TermReview) : null,
            rows,
            review,
          };
        },
      );
    }),
);
