import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { RequirementStatus } from "@academorix/domain";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error as logError, info } from "encore.dev/log";
import { verification } from "~encore/clients";

import { caller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { authAs } from "../../../../../service-kit/synthetic-auth";
import type { RegisterLedgerWire } from "../../../../../verification/src/modules/verification/actions/register";
import type {
  LegacyItem,
  LegacyReview,
} from "../../../../../verification/src/modules/verification/actions/register-domain";
import { getOrm } from "../../../database/orm";
import {
  ITEM_COLUMNS,
  legacyItemCount,
  loadRequirementsInput,
  rootPathOf,
  type ItemDbRow,
} from "../../requirements/services/requirements-store.service";

/*
 * The move of ACA-2165's items into the one requirements register (ACA-2586). Before, the review items an
 * academy owes lived here (`requirement_items` and the append-only `requirement_reviews`); now they are
 * rows of the register in the verification service. A database cannot reach another's, so this service
 * hands its rows over, one academy at a time, through `verification.registerAdopt` (idempotent: each item
 * is counted by its old id), and removes its copy only once the register has accounted for every item:
 * adopted, already there, or empty (an item nobody ever sent, which is the absence of a row, not a
 * requirement). A failure leaves the rows in place and the next run tries again.
 *
 * A cron runs it every ten minutes until nothing is left; `opsRequirementsAdoption` shows where it
 * stands and the register's own counts (the before / after check: nothing lost, nothing counted twice).
 */

interface LegacyItemDbRow extends ItemDbRow {
  updated_at: Date;
}

interface LegacyReviewDbRow {
  id: string;
  item_id: string;
  attempt: number;
  action: string;
  actor_user_id: string;
  reason: string | null;
  at: Date;
}

const STATUSES: readonly RequirementStatus[] = [
  "todo",
  "in_review",
  "changes_requested",
  "rejected",
  "done",
];
const statusOf = (v: string): RequirementStatus | null => STATUSES.find((s) => s === v) ?? null;

type ReviewAction = LegacyReview["action"];
const ACTIONS: readonly ReviewAction[] = ["submitted", "approve", "ask_again", "reject"];
const actionOf = (v: string): ReviewAction | null => ACTIONS.find((a) => a === v) ?? null;

const iso = (d: Date): string => new Date(d).toISOString();

/** One academy's legacy rows as the register's hand-over shape (public ids, ISO times). */
export function legacyItems(
  items: readonly LegacyItemDbRow[],
  reviews: readonly LegacyReviewDbRow[],
): LegacyItem[] {
  const out: LegacyItem[] = [];
  for (const i of items) {
    const status = statusOf(i.status);
    if (!status) {
      logError("tenancy: a legacy requirement item has an unknown status", { id: i.id });
      continue;
    }
    out.push({
      id: toPublicId("requirementItem", i.id),
      key: i.key,
      status,
      fileIds: (i.file_ids ?? []).map((u) => toPublicId("file", u)),
      numberLast4: i.number_last4,
      text: i.text,
      submittedBy: i.submitted_by ? toPublicId("user", i.submitted_by) : null,
      submittedAt: i.submitted_at ? iso(i.submitted_at) : null,
      decidedBy: i.decided_by ? toPublicId("user", i.decided_by) : null,
      decidedAt: i.decided_at ? iso(i.decided_at) : null,
      decisionReason: i.decision_reason,
      attempt: Number(i.attempt),
      updatedAt: iso(i.updated_at),
      reviews: reviews.flatMap((r) => {
        const action = actionOf(r.action);
        return r.item_id === i.id && action
          ? [
              {
                id: toPublicId("requirementReview", r.id),
                attempt: Number(r.attempt),
                action,
                actorUserId: toPublicId("user", r.actor_user_id),
                reason: r.reason,
                at: iso(r.at),
              },
            ]
          : [];
      }),
    });
  }
  return out;
}

export interface AdoptTally {
  /** Academies whose legacy rows were handed over this run. */
  academies: number;
  adopted: number;
  existing: number;
  skippedEmpty: number;
  supersededRows: number;
  /** Legacy items removed once accounted for. */
  removed: number;
}

/** Hand one academy's legacy items to the register and remove them once it has accounted for each. */
export async function adoptAcademy(tenantUuid: string): Promise<AdoptTally> {
  const tenantId = toPublicId("tenant", tenantUuid);
  const orm = await getOrm();
  const read = await withTenant(orm, { tenantID: tenantId }, async (em) => ({
    items: await em.execute<LegacyItemDbRow[]>(
      `SELECT ${ITEM_COLUMNS}, updated_at FROM requirement_items WHERE tenant_id = ?::uuid ORDER BY key`,
      [tenantUuid],
    ),
    reviews: await em.execute<LegacyReviewDbRow[]>(
      `SELECT id::text AS id, item_id::text AS item_id, attempt, action,
              actor_user_id::text AS actor_user_id, reason, at
         FROM requirement_reviews WHERE tenant_id = ?::uuid ORDER BY at, id`,
      [tenantUuid],
    ),
    rootPath: await rootPathOf(em),
  }));
  const items = legacyItems(read.items, read.reviews);
  const tally: AdoptTally = {
    academies: 1,
    adopted: 0,
    existing: 0,
    skippedEmpty: 0,
    supersededRows: 0,
    removed: 0,
  };
  if (items.length === 0) return tally;
  const done = await verification.registerAdopt(
    { rootPath: read.rootPath, items },
    { authData: authAs({ tenantID: tenantId, name: "Requirements adoption" }) },
  );
  tally.adopted = done.adopted;
  tally.existing = done.existing;
  tally.skippedEmpty = done.skippedEmpty;
  tally.supersededRows = done.supersededRows;
  // Every item must be accounted for before the copy goes: nothing may be lost.
  if (
    done.adopted + done.existing + done.skippedEmpty !== items.length ||
    items.length !== read.items.length
  )
    throw new Error(
      `requirements adoption: ${items.length} legacy items handed over, ${done.adopted + done.existing + done.skippedEmpty} accounted for; kept`,
    );
  const ids = read.items.map((i) => i.id);
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    // The trail is append-only; the trigger lets it go only with this flag (migration 74).
    await em.execute("select set_config('app.requirement_adopted', 'on', true)");
    await em.execute(
      `DELETE FROM requirement_reviews WHERE tenant_id = ?::uuid AND item_id = ANY(?::uuid[])`,
      [tenantUuid, `{${ids.join(",")}}`],
    );
    await em.execute(
      `DELETE FROM requirement_items WHERE tenant_id = ?::uuid AND id = ANY(?::uuid[])`,
      [tenantUuid, `{${ids.join(",")}}`],
    );
  });
  tally.removed = items.length;
  return tally;
}

/** How many academies are read at a time (each is its own transaction pair). */
const ACADEMIES_PER_BATCH = 20;
/** A run keeps taking batches until nothing is left or this long has passed; the next run goes on. */
const RUN_BUDGET_MS = 40_000;

/** The next academies with old items, leaving out those already tried this run (so a failing one never starves the rest). */
async function nextAcademies(tried: readonly string[]): Promise<{ tenant_id: string }[]> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>(
      `SELECT DISTINCT tenant_id::text AS tenant_id FROM requirement_items
        WHERE tenant_id <> ALL(?::uuid[]) ORDER BY tenant_id LIMIT ?`,
      [`{${tried.join(",")}}`, ACADEMIES_PER_BATCH],
    );
  });
}

/**
 * Before a read that decides "verified" (the Requirements page, the go-live gate, a decision's word back):
 * hand the caller's own academy's old items over now, so the register is whole when it is read. A failure
 * is logged and leaves the rows where they are; `loadRequirementsInput` then treats the register as unknown
 * and nothing writes `verified_at` from it.
 */
export async function adoptCallersLegacyItems(
  a: Parameters<typeof loadRequirementsInput>[0],
): Promise<void> {
  try {
    if ((await legacyItemCount(a)) === 0) return;
    await adoptAcademy(fromPublicId("tenant", a.tenantID));
  } catch (e) {
    logError("tenancy: requirement items of the caller's academy not handed to the register", {
      tenantId: a.tenantID,
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}

/** `loadRequirementsInput`, after the caller's academy's old items were handed to the register. */
export async function loadRequirementsInputAdopted(
  ...args: Parameters<typeof loadRequirementsInput>
): Promise<Awaited<ReturnType<typeof loadRequirementsInput>>> {
  await adoptCallersLegacyItems(args[0]);
  return loadRequirementsInput(...args);
}

export async function adoptLegacyItems(): Promise<AdoptTally & { remaining: number }> {
  const total: AdoptTally = {
    academies: 0,
    adopted: 0,
    existing: 0,
    skippedEmpty: 0,
    supersededRows: 0,
    removed: 0,
  };
  let failed = 0;
  const tried: string[] = [];
  const startedAt = Date.now();
  for (;;) {
    const tenants = await nextAcademies(tried);
    if (tenants.length === 0) break;
    for (const { tenant_id } of tenants) {
      tried.push(tenant_id);
      try {
        const t = await adoptAcademy(tenant_id);
        total.academies += t.academies;
        total.adopted += t.adopted;
        total.existing += t.existing;
        total.skippedEmpty += t.skippedEmpty;
        total.supersededRows += t.supersededRows;
        total.removed += t.removed;
      } catch (e) {
        failed++;
        logError("tenancy: requirement items of an academy not handed to the register yet", {
          tenantId: toPublicId("tenant", tenant_id),
          error: e instanceof Error ? e.constructor.name : "error",
        });
      }
    }
    if (Date.now() - startedAt > RUN_BUDGET_MS) break;
  }
  const remaining = await legacyItemsLeft();
  if (total.academies > 0 || failed > 0)
    info("tenancy: requirement items handed to the register", { ...total, failed, remaining });
  return { ...total, remaining };
}

async function legacyItemsLeft(): Promise<number> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    const [r] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM requirement_items`,
    );
    return Number(r?.n ?? 0);
  });
}

/** Internal: the cron's endpoint. */
export const adoptRequirementItems = api(
  { expose: false, method: "POST", path: "/internal/tenancy/requirements/adopt" },
  async (): Promise<AdoptTally & { remaining: number }> => adoptLegacyItems(),
);

export const _requirementsAdopt = new CronJob("tenancy-requirements-adopt", {
  title: "Requirements: hand the old review items to the one register",
  schedule: "*/10 * * * *",
  endpoint: adoptRequirementItems,
});

export interface RequirementsAdoptionWire {
  /** Old items not handed over yet (0 once the move is finished). */
  legacyItemsLeft: number;
  /** The register's own counts: rows, current rows, where they came from, double counts (must be 0). */
  register: RegisterLedgerWire;
  /** Nothing left to move and nothing counted twice. */
  complete: boolean;
}

/** `POST /internal/ops/tenancy/requirements/adoption` — where the move stands (the support service gates the operator). */
export const opsRequirementsAdoption = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/ops/tenancy/requirements/adoption",
  },
  async (): Promise<RequirementsAdoptionWire> =>
    guard(async () => {
      const a = caller();
      if (a.operator !== true || a.actingFor)
        throw coded.notFound("tenancy_requirements_item_not_found", "not found");
      const [left, register] = await Promise.all([
        legacyItemsLeft(),
        verification.registerLedger(),
      ]);
      return {
        legacyItemsLeft: left,
        register,
        complete: left === 0 && register.doubleCounted === 0,
      };
    }),
);
