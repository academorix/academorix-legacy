import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { RETENTION_WINDOWS } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { config } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import type { AuthData } from "#lib/auth-data";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { profileOf } from "../../chat/functions/profile.function";
import { recordAudit } from "../../assistant/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { retentionWindowDays } from "../../data_lifecycle/services/retention-window.service";
import {
  AssistantWorkflowOptInRow,
  AssistantWorkflowRunRow,
} from "../../../database/entities/entities";
import { callerIsMinorAthlete } from "../../ai_consent/functions/minors.function";
import { getOrm } from "../../../database/orm";
import {
  isOptInKind,
  OPT_IN_FLAG,
  OPT_IN_KINDS,
  optInEligible,
  type OptInKind,
} from "../functions/rules.function";

/*
 * A member's own opt-in to the scheduled AI workflows (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md
 * item 9) and to the operator-run term report drafts: nothing runs for anyone who has not asked.
 *
 *   GET /assistant/workflows         each workflow: available here for me, and whether I opted in
 *   PUT /assistant/workflows/:kind   opt in (needs the workflow's flag on, my own eligibility) or
 *                                    out (always allowed: it is the member's own data)
 *
 * The member themself only (user from AuthData, never the body). With the flag off a workflow is
 * `available: false`, opting in is refused and the runner reads nothing for that academy.
 */

type Caller = AuthData & { tenantID: string };

export const WORKFLOW_UNAVAILABLE = "This Academorix AI workflow isn't available here";

export interface AssistantWorkflowWire {
  /** coach_brief | family_weekly | term_report */
  kind: string;
  /** The academy's flag is on and the caller may receive it (server-decided). */
  available: boolean;
  optedIn: boolean;
  /** en | ar | ru — the language it is written in (null when not opted in). */
  locale: string | null;
}

async function flagOn(a: Caller, kind: OptInKind): Promise<boolean> {
  try {
    return (await config.capabilityFlag({ key: OPT_IN_FLAG[kind] }, { authData: a })).on;
  } catch {
    return false;
  }
}

async function availableFor(a: Caller, kind: OptInKind): Promise<boolean> {
  if (!(await flagOn(a, kind))) return false;
  if (!optInEligible(kind, profileOf(a))) return false;
  return !(await callerIsMinorAthlete(a).catch(() => true));
}

async function listFor(a: Caller): Promise<AssistantWorkflowWire[]> {
  const rows = await withTenant(await getOrm(), a, (em) =>
    em.find(AssistantWorkflowOptInRow, { userId: a.userID }),
  );
  const out: AssistantWorkflowWire[] = [];
  for (const kind of OPT_IN_KINDS) {
    const row = rows.find((r) => r.kind === kind);
    out.push({
      kind,
      available: await availableFor(a, kind),
      optedIn: !!row,
      locale: row?.locale ?? null,
    });
  }
  return out;
}

export const assistantWorkflows = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/workflows" },
  async (): Promise<{ workflows: AssistantWorkflowWire[] }> =>
    guard(async () => ({ workflows: await listFor(tenantCaller()) })),
);

interface SetWorkflowRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  kind: string;
  optedIn: boolean;
  /** en | ar | ru (default en): the language the text is written in. */
  locale?: string | null;
}

export const setAssistantWorkflow = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/assistant/workflows/:kind" },
  async (req: SetWorkflowRequest): Promise<AssistantWorkflowWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isOptInKind(req.kind))
        throw coded.notFound("assistant_unknown_workflow", "unknown workflow");
      const kind = req.kind;
      if (typeof req.optedIn !== "boolean")
        throw coded.invalidArgument("assistant_optedin_is_required", "optedIn is required");
      const locale = req.locale ?? "en";
      if (locale !== "en" && locale !== "ar" && locale !== "ru")
        throw coded.invalidArgument(
          "assistant_locale_must_be_en_ar_or_ru",
          "locale must be en, ar or ru",
        );
      if (req.optedIn && !(await availableFor(a, kind)))
        throw coded.failedPrecondition("assistant_workflow_unavailable", WORKFLOW_UNAVAILABLE);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `setAssistantWorkflow:${kind}`,
          key: req.idempotencyKey,
        },
        async () => {
          const changed = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(AssistantWorkflowOptInRow, { userId: a.userID, kind });
            if (!req.optedIn) {
              if (!row) return false;
              em.remove(row);
              await em.flush();
              return true;
            }
            await em.execute(
              "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
              [fromPublicId("tenant", a.tenantID)],
            );
            if (row) {
              if (row.locale === locale) return false;
              em.assign(row, { locale });
            } else
              em.create(AssistantWorkflowOptInRow, {
                id: newPublicId("aiWorkflowOptIn"),
                tenantId: a.tenantID,
                userId: a.userID,
                kind,
                locale,
                createdAt: new Date(),
              });
            await em.flush();
            return true;
          });
          if (changed)
            await recordAudit(a, a.tenantID, {
              action: req.optedIn ? "assistant.workflow_opted_in" : "assistant.workflow_opted_out",
              scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
              target: { type: "ai_workflow", id: kind, label: kind },
              changes: [{ field: "optedIn", after: req.optedIn, class: "internal" }],
            });
          return {
            kind,
            available: await availableFor(a, kind),
            optedIn: req.optedIn,
            locale: req.optedIn ? locale : null,
          };
        },
      );
    }),
);

// --- retention ------------------------------------------------------------------------------------

/** Run rows (ids, a period and a reason word) are kept 90 days, like the drafts they point to. */
export const WORKFLOW_RUN_RETENTION_DAYS =
  RETENTION_WINDOWS["retention.ai.workingCopyDays"].default;

export const purgeOldWorkflowRuns = api(
  { expose: false, method: "POST", path: "/internal/assistant/workflows/purge" },
  async (req: { at?: string }): Promise<{ runs: number }> => {
    const now = req.at ? new Date(req.at) : new Date();
    const cutoff = new Date(
      now.getTime() - (await retentionWindowDays("retention.ai.workingCopyDays")) * 86_400_000,
    );
    const orm = await getOrm();
    // guard-queries: global known_tenants lists every tenant for the cron
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
    let runs = 0;
    for (const r of rows) {
      const tenantID = toPublicId("tenant", r.tenant_id);
      try {
        runs += await withTenant(orm, { tenantID }, (em) =>
          em.nativeDelete(AssistantWorkflowRunRow, { createdAt: { $lt: cutoff } }),
        );
      } catch (e) {
        logError("assistant workflow run purge failed for a tenant", {
          tenant: tenantID,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return { runs };
  },
);

export const purgeOldWorkflowRunsDaily = api(
  { expose: false, method: "POST", path: "/internal/assistant/workflows/purge-daily" },
  async (): Promise<{ runs: number }> => purgeOldWorkflowRuns({}),
);
