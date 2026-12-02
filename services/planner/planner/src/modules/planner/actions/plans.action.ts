import { newPublicId, withTenant } from "@academorix/db";
import {
  CONCEPT_LINE,
  fitOption,
  type DemandEvidence,
  type PlannedSpace,
  type PlanPlot,
} from "@academorix/venue";
import { LockMode } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Query } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotencyActor, idempotent } from "#lib/idempotency";
import { canPlan, planner, viewer } from "../functions/access.function";
import { planAdvice as adviceFor } from "../functions/advice.function";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  PlanOptionRow,
  PlanRow,
  type Plan,
  type PlanOption,
} from "../../../database/entities/entities";
import {
  NO_EVIDENCE,
  parseAssumptions,
  parseEvidence,
  parseName,
  parseOptions,
  parsePlot,
  type ParsedOption,
} from "../functions/plan-input.function";
import { getOrm } from "../../../database/orm";
import { assertPlansOn, venueOr404 } from "../functions/venue-link.function";

/*
 * Planner by Academorix, row P3 (plan a new venue or a change as a draft) and row P13 (`canPlan`). A plan is the plot, up to
 * three layout options (A, B, C), the academy's own assumptions and its own evidence of demand, kept as a draft with an
 * optimistic version. It holds places, sizes, assumptions and totals; never a child's name or a family's data
 * (PLANNER-BRIEF rule 7), which `plan-input.ts` and `text-guard.ts` enforce before anything is stored.
 *
 * Who may do what is decided in `access.ts` (`canPlan`): owners and admins plan, a branch manager reads, everyone else gets
 * `not_found`. Tenant comes from the session, never from the request. Every output carries the concept line, and each
 * option carries the engine's fit findings (`fitOption`), which never call a layout approved, certified or safe.
 * Audit records hold ids, versions and counts only, never a name, a size or a figure.
 */

export interface PlanPlotWire {
  /** Metres. */
  w: number;
  d: number;
  /** Degrees clockwise from north of the plot's long side; null = not set. */
  bearingDeg: number | null;
}

export interface PlannedSpaceWire {
  /** A kind of space the Planner knows (`football`, `padel`, ...). */
  kind: string;
  name: string;
  /** Metres along the plot's long side, and across. */
  w: number;
  d: number;
  /** How many equal parts it splits into for sessions; absent = not split. */
  parts?: number;
}

export interface PlanFindingWire {
  level: "ok" | "warn" | "refuse";
  message: string;
  /** The rule set it comes from, or null for a guidance line. */
  source: string | null;
  about: string;
}

export interface PlanOptionWire {
  /** "A", "B" or "C". */
  key: string;
  label: string;
  spaces: PlannedSpaceWire[];
  /** The fit checks for this option on the plot, from the engine; the words never say approved, certified or safe. */
  findings: PlanFindingWire[];
}

export interface DemandEvidenceWire {
  waitingList: number;
  enquiries: number;
  hireRequests: number;
  groups?: { label: string; count: number }[];
  period?: string;
}

export interface PlanWire {
  id: string;
  name: string;
  /** draft, opened (it became a live venue) or archived. */
  status: string;
  /** The live venue this plan changes, or null for a new venue. */
  venueId: string | null;
  plot: PlanPlotWire;
  /** The academy's own figures (the engine's `Assumptions`, any subset); money in integer minor units. Typed by the client package. */
  assumptions: unknown;
  evidence: DemandEvidenceWire;
  options: PlanOptionWire[];
  /** The version a change must be made on. */
  version: number;
  createdByUserId: string;
  updatedByUserId: string;
  createdAt: string;
  updatedAt: string;
  /** Whether the caller may change this plan (the server's answer; a screen only hides). */
  canPlan: boolean;
  conceptLine: string;
}

export interface PlanSummaryWire {
  id: string;
  name: string;
  status: string;
  venueId: string | null;
  plot: PlanPlotWire;
  optionKeys: string[];
  version: number;
  updatedAt: string;
  canPlan: boolean;
  conceptLine: string;
}

const byKey = (x: { key: string }, y: { key: string }) => x.key.localeCompare(y.key);

function wire(row: Plan, options: PlanOption[], mayPlan: boolean): PlanWire {
  const plot = row.plot as PlanPlot;
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    venueId: row.venueId ?? null,
    plot: { w: plot.w, d: plot.d, bearingDeg: plot.bearingDeg ?? null },
    assumptions: row.assumptions,
    evidence: row.evidence as DemandEvidence,
    options: [...options].sort(byKey).map((o) => ({
      key: o.key,
      label: o.label,
      spaces: o.spaces as PlannedSpace[],
      findings: fitOption(plot, { key: o.key, label: o.label, spaces: o.spaces as PlannedSpace[] }),
    })),
    version: row.version,
    createdByUserId: row.createdBy,
    updatedByUserId: row.updatedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    canPlan: mayPlan,
    conceptLine: CONCEPT_LINE,
  };
}

const spaceCount = (options: { spaces: unknown[] }[]) =>
  options.reduce((n, o) => n + o.spaces.length, 0);

const notFound = () => coded.notFound("planner_plan_not_found", "plan not found");

async function optionsOf(em: EntityManager, planId: string): Promise<PlanOption[]> {
  return em.find(PlanOptionRow, { planId: planId as never });
}

/** Replace a plan's options with `parsed` (one transaction: the old rows go first, so A, B, C never clash). */
async function replaceOptions(
  em: EntityManager,
  tenantId: string,
  planId: string,
  parsed: ParsedOption[],
): Promise<void> {
  await em.nativeDelete(PlanOptionRow, { planId: planId as never });
  for (const o of parsed)
    em.create(PlanOptionRow, {
      id: newPublicId("venuePlanOption") as never,
      tenantId: tenantId as never,
      planId: planId as never,
      key: o.key,
      label: o.label,
      spaces: o.spaces,
    });
  await em.flush();
}

// --- who may plan (P13) ------------------------------------------------------------------------------

export interface CanPlanWire {
  canPlan: boolean;
  canView: boolean;
}

/**
 * What the caller may do with plans, from the server only (`canPlan` in access.ts). A caller with no right answers false and
 * false (a probe tells nothing about any plan); every other endpoint answers `not_found` to them.
 */
export const canPlanNow = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/planner/can-plan" },
  async (): Promise<CanPlanWire> =>
    guard(async () => {
      return canPlan(tenantCaller());
    }),
);

// --- reads -------------------------------------------------------------------------------------------

export const plans = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/planner/plans" },
  async (req: { includeArchived?: Query<boolean> }): Promise<{ plans: PlanSummaryWire[] }> =>
    guard(async () => {
      const a = viewer();
      const mayPlan = canPlan(a).canPlan;
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const rows = await em.find(
          PlanRow,
          req.includeArchived ? {} : { status: { $ne: "archived" } },
          { orderBy: { updatedAt: "desc" }, limit: 200 },
        );
        const options = rows.length
          ? await em.find(PlanOptionRow, { planId: { $in: rows.map((r) => r.id) as never[] } })
          : [];
        return {
          plans: rows.map((r) => {
            const plot = r.plot as PlanPlot;
            return {
              id: r.id,
              name: r.name,
              status: r.status,
              venueId: r.venueId ?? null,
              plot: { w: plot.w, d: plot.d, bearingDeg: plot.bearingDeg ?? null },
              optionKeys: options
                .filter((o) => o.planId === r.id)
                .map((o) => o.key)
                .sort(),
              version: r.version,
              updatedAt: r.updatedAt.toISOString(),
              canPlan: mayPlan,
              conceptLine: CONCEPT_LINE,
            };
          }),
        };
      });
    }),
);

export const plan = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/planner/plans/:id" },
  async (req: { id: string }): Promise<PlanWire> =>
    guard(async () => {
      const a = viewer();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const row = await em.findOne(PlanRow, { id: req.id as never });
        if (!row) throw notFound();
        return wire(row, await optionsOf(em, row.id), canPlan(a).canPlan);
      });
    }),
);

// --- advice (P6, ACA-1310) ----------------------------------------------------------------------------

export interface PlanAdviceSourceWire {
  /** The rule set or run-off a finding names. */
  source: string;
  /** ISO date its figures were read; null when no rule set holds it. */
  readOn: string | null;
}

export interface PlanAdviceNotRecommendedWire {
  /** "A", "B" or "C". */
  key: string;
  /** Why, with the figure that decides and its source. */
  why: string;
}

export interface PlanAdviceWire {
  planId: string;
  /** The plan version the advice was worked out on. */
  planVersion: number;
  /** The recommended option's key, or null when none is (no evidence, missing figures, or nothing fits). */
  recommended: string | null;
  /** The recommended option's label, or null. */
  recommendedLabel: string | null;
  recommendedWhy: string;
  notRecommended: PlanAdviceNotRecommendedWire[];
  /** Fit-check refusals of every option; `about` starts with the option. Never says approved, certified or safe. */
  refusals: PlanFindingWire[];
  warnings: PlanFindingWire[];
  /** Plain sentences, each with its figure and source; the concept line is last. */
  lines: string[];
  /** The rule of recommendation in words (there is no hidden score). */
  rule: string;
  /** Each source a finding names, with the date its figures were read. */
  sources: PlanAdviceSourceWire[];
  /** Where the plan's own figures come from, as the academy labelled them; null when not set. */
  figuresSource: string | null;
  /** When the plan's figures were last changed (ISO). */
  figuresAsOf: string;
  /** Figures the plan lacks; advice recommends nothing until they are added. Never filled from a sample. */
  missingFigures: string[];
  /** Always true: advice changes nothing, the person approves any change in the Planner. */
  requiresApproval: boolean;
  /** Whether the caller may change this plan (the server's answer). */
  canPlan: boolean;
  conceptLine: string;
}

/** A finding as the wire carries it (a fresh object: nothing else of the engine's leaves). */
const findingWire = (f: PlanFindingWire): PlanFindingWire => ({
  level: f.level,
  message: f.message,
  source: f.source,
  about: f.about,
});

/**
 * The advice for one plan (row P6): the plan is loaded here and `adviseOptions` runs on its stored figures only; nothing is
 * taken from the request but the plan id. Read-only, for whoever may read plans (`viewer`: `planning.view` or
 * `planning.plan`); anyone else gets `not_found`. The Assistant's `planner_advise_options` tool calls this as the caller.
 */
export const planAdvice = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/planner/plans/:id/advice" },
  async (req: { id: string }): Promise<PlanAdviceWire> =>
    guard(async () => {
      const a = viewer();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const row = await em.findOne(PlanRow, { id: req.id as never });
        if (!row) throw notFound();
        const options = await optionsOf(em, row.id);
        const advice = adviceFor({
          plot: row.plot as PlanPlot,
          options: options.map((o) => ({
            key: o.key,
            label: o.label,
            spaces: o.spaces as PlannedSpace[],
          })),
          assumptions: row.assumptions,
          evidence: (row.evidence as DemandEvidence | null) ?? null,
        });
        const picked = options.find((o) => o.key === advice.recommended);
        return {
          planId: row.id,
          planVersion: row.version,
          recommended: advice.recommended,
          recommendedLabel: picked ? picked.label : null,
          recommendedWhy: advice.recommendedWhy,
          notRecommended: advice.notRecommended.map((n) => ({ key: n.key, why: n.why })),
          refusals: advice.refusals.map(findingWire),
          warnings: advice.warnings.map(findingWire),
          lines: advice.lines,
          rule: advice.rule,
          sources: advice.sources.map((s) => ({ source: s.source, readOn: s.readOn })),
          figuresSource: advice.figuresSource,
          figuresAsOf: row.updatedAt.toISOString(),
          missingFigures: advice.missingFigures,
          requiresApproval: true,
          canPlan: canPlan(a).canPlan,
          conceptLine: CONCEPT_LINE,
        };
      });
    }),
);

// --- writes ------------------------------------------------------------------------------------------

export interface CreatePlanRequest {
  idempotencyKey: string;
  /** The academy's words for the plan; holds no person. */
  name: string;
  /** The live venue this plan changes; omit or null for a new venue. */
  venueId?: string | null;
  /** `{ w, d, bearingDeg? }` in metres and degrees. */
  plot: unknown;
  /** Any subset of the engine's `Assumptions`; money in integer minor units. */
  assumptions?: unknown;
  /** `{ waitingList, enquiries, hireRequests, groups?, period? }`: the academy's own counts. */
  evidence?: unknown;
  /** Up to three options: `[{ key: "A" | "B" | "C", label, spaces: [{ kind, name, w, d, parts? }] }]`. */
  options?: unknown;
}

export const createPlan = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/planner/plans" },
  async (req: CreatePlanRequest): Promise<PlanWire> =>
    guard(async () => {
      const a = planner();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createPlan",
          key: req.idempotencyKey,
        },
        async () => {
          const name = parseName(req.name);
          const plot = parsePlot(req.plot);
          const assumptions = parseAssumptions(req.assumptions ?? {});
          const evidence = req.evidence === undefined ? NO_EVIDENCE : parseEvidence(req.evidence);
          const options = parseOptions(req.options ?? []);
          const venue = req.venueId ? await venueOr404(a, req.venueId) : null;
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const id = newPublicId("venuePlan");
            const now = new Date();
            const row = em.create(PlanRow, {
              id: id as never,
              tenantId: a.tenantID as never,
              venueId: (venue?.id ?? null) as never,
              name,
              status: "draft",
              plot,
              assumptions,
              evidence,
              createdBy: a.userID as never,
              updatedBy: a.userID as never,
              createdAt: now,
              updatedAt: now,
              version: 1,
            });
            await em.flush();
            await replaceOptions(em, a.tenantID, id, options);
            return wire(row, await optionsOf(em, id), true);
          });
          await recordAudit(a, a.tenantID, {
            action: "venue_plan.created",
            scopePath: venue?.scopePath ?? a.grantedPaths[0] ?? "root",
            target: { type: "venue_plan", id: out.id },
            changes: [
              { field: "options", after: options.length, class: "public" },
              { field: "spaces", after: spaceCount(options), class: "public" },
              { field: "venueLinked", after: venue !== null, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

export interface UpdatePlanRequest {
  idempotencyKey: string;
  id: string;
  /** The version the change was made on; another one answers `aborted` (reload and try again). */
  version: number;
  name?: string;
  /** The live venue this plan changes; null to make it a new venue again. */
  venueId?: string | null;
  plot?: unknown;
  assumptions?: unknown;
  evidence?: unknown;
  /** When given, replaces every option (a plan has at most A, B and C). */
  options?: unknown;
}

/** Plan fields a change touched, by name only (audit). */
const FIELDS = ["name", "venueId", "plot", "assumptions", "evidence", "options"] as const;

export const updatePlan = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/planner/plans/:id" },
  async (req: UpdatePlanRequest): Promise<PlanWire> =>
    guard(async () => {
      const a = planner();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updatePlan",
          key: req.idempotencyKey,
        },
        async () => {
          // Everything is checked before the plan is touched, so a bad change leaves it as it was.
          const name = req.name === undefined ? undefined : parseName(req.name);
          const plot = req.plot === undefined ? undefined : parsePlot(req.plot);
          const assumptions =
            req.assumptions === undefined ? undefined : parseAssumptions(req.assumptions);
          const evidence = req.evidence === undefined ? undefined : parseEvidence(req.evidence);
          const options = req.options === undefined ? undefined : parseOptions(req.options);
          const venue = req.venueId ? await venueOr404(a, req.venueId) : null;
          const orm = await getOrm();
          const changed = FIELDS.filter((f) => req[f] !== undefined);
          let scopePath = venue?.scopePath ?? a.grantedPaths[0] ?? "root";
          const out = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(
              PlanRow,
              { id: req.id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            if (!row) throw notFound();
            if (row.version !== req.version)
              throw coded.aborted(
                "planner_plan_changed_while_you_were_editing",
                "this plan changed while you were editing",
              );
            if (row.status !== "draft")
              throw coded.failedPrecondition(
                "planner_plan_is_not_a_draft",
                "only a draft plan can be changed",
              );
            if (name !== undefined) row.name = name;
            if (req.venueId !== undefined) row.venueId = (venue?.id ?? null) as never;
            if (plot !== undefined) row.plot = plot;
            if (assumptions !== undefined) row.assumptions = assumptions;
            if (evidence !== undefined) row.evidence = evidence;
            row.updatedBy = a.userID as never;
            row.updatedAt = new Date();
            row.version += 1;
            await em.flush();
            if (options !== undefined) await replaceOptions(em, a.tenantID, row.id, options);
            if (!venue) scopePath = a.grantedPaths[0] ?? "root";
            return wire(row, await optionsOf(em, row.id), true);
          });
          await recordAudit(a, a.tenantID, {
            action: "venue_plan.updated",
            scopePath,
            target: { type: "venue_plan", id: out.id },
            changes: [
              { field: "version", before: req.version, after: out.version, class: "public" },
              { field: "changed", after: changed, class: "public" },
              ...(options
                ? [
                    { field: "options", after: options.length, class: "public" },
                    { field: "spaces", after: spaceCount(options), class: "public" },
                  ]
                : []),
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

export interface ArchivePlanRequest {
  idempotencyKey: string;
  id: string;
  /** The version the person saw. */
  version: number;
}

export const archivePlan = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/planner/plans/:id/archive" },
  async (req: ArchivePlanRequest): Promise<PlanWire> =>
    guard(async () => {
      const a = planner();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "archivePlan",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          let archivedNow = false;
          const out = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(
              PlanRow,
              { id: req.id as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            if (!row) throw notFound();
            await assertPlansOn(a, row.venueId ? String(row.venueId) : null, notFound);
            if (row.version !== req.version)
              throw coded.aborted(
                "planner_plan_changed_while_you_were_editing",
                "this plan changed while you were editing",
              );
            // Archiving an archived plan changes nothing (the same answer, no new version).
            if (row.status !== "archived") {
              row.status = "archived";
              row.updatedBy = a.userID as never;
              row.updatedAt = new Date();
              row.version += 1;
              archivedNow = true;
              await em.flush();
            }
            return wire(row, await optionsOf(em, row.id), true);
          });
          if (archivedNow)
            await recordAudit(a, a.tenantID, {
              action: "venue_plan.archived",
              scopePath: a.grantedPaths[0] ?? "root",
              target: { type: "venue_plan", id: out.id },
              changes: [
                { field: "version", before: req.version, after: out.version, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return out;
        },
      );
    }),
);
