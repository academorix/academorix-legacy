import {
  GUIDE_MANIFEST,
  GuidePlanWire,
  missingAnchors,
  type GuideManifestEntry,
  type GuidePlan,
  type UiApp,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { InferEntity } from "@mikro-orm/core";
import { api, type Header, type Query } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import { academyRootOf, can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotencyActor, idempotent } from "#lib/idempotency";
import { recordAudit } from "../../assistant/functions/audit-publish.function";
import type { GuideWire } from "../../chat/functions/blocks.function";
import { idempotencyStore } from "../../../infra/cache";
import { guidesOn } from "../../chat/services/chat-agent.service";
import { specialTerms } from "../../capabilities/functions/checks.function";
import { AssistantSavedGuideRow } from "../../../database/entities/entities";
import { callerIsMinorAthlete } from "../../ai_consent/functions/minors.function";
import { getOrm } from "../../../database/orm";
import { aiRoleExcluded } from "../../ai_consent/functions/role-rule.function";

/*
 * Saved AI guides (plan ai-full-scope §15): staff save a good AI guide as a curated walkthrough
 * after reviewing it, and every member can replay it from the guide player. Behind `ai.guides`
 * (off everywhere by default; off = both endpoints answer not_found).
 *
 *   POST /assistant/guides   save a reviewed guide (owners / admins: `settings.tenant.edit`, the
 *                            people who look after the academy's walkthroughs)
 *   GET  /assistant/guides   the academy's saved guides for one app, each already narrowed to
 *                            the caller: steps needing a permission they lack are dropped, and a
 *                            step whose anchor left the manifest is dropped with the guide marked
 *                            stale
 *
 * A guide holds route ids, anchor names, label keys and short lines; no record ids, no children's
 * names, never the page's markup. Saving checks every anchor against the build-time manifest
 * (packages/academorix/cli/src/core/scripts/gen/guide-anchors-gen.script.mjs) and the lines against the special-category words.
 * Tenant from the session only; another academy's guide never appears (RLS).
 *
 * The PLATFORM scope of the same store (tours Ops manages for every academy: stories, What's new,
 * the welcome tour) lives in guides-platform.ts: `GET /assistant/guides/platform` and the operator
 * routes under `/assistant/operator/guides`. It is not an AI feature, so it has no `ai.guides` gate.
 */

type Caller = AuthData & { tenantID: string; userID: string };

/** The people who curate the academy's walkthroughs. */
export const GUIDE_CURATOR_PERMISSION = "settings.tenant.edit";
export const SAVED_GUIDES_MAX = 50;

export interface SavedGuideWire {
  id: string;
  app: UiApp;
  title: string;
  guide: GuideWire;
  /** Steps were dropped because their anchors are gone (the guide needs a curator's look). */
  stale: boolean;
  createdAt: string;
}

const appOf = (v: unknown): UiApp => {
  if (v === "console" || v === "mobile") return v;
  throw coded.invalidArgument(
    "assistant_app_must_be_console_or_mobile",
    "app must be console or mobile",
  );
};

async function assertOpen(a: Caller): Promise<void> {
  if (!(await guidesOn(a)) || aiRoleExcluded(a.grants) || (await callerIsMinorAthlete()))
    throw coded.notFound("assistant_not_found", "not found");
}

/**
 * A stored guide as this caller may follow it: steps whose anchor is gone, belongs to the other
 * app or needs a permission the caller lacks are dropped. Pure (guides.test.ts).
 */
export function guideFor(
  plan: GuidePlan,
  app: UiApp,
  holds: (permission: string) => boolean,
  manifest: Readonly<Record<string, GuideManifestEntry>> = GUIDE_MANIFEST,
): { guide: GuidePlan; stale: boolean } {
  let stale = false;
  const steps = plan.steps.filter((s) => {
    if (!s.anchor) return true;
    const e = Object.hasOwn(manifest, s.anchor) ? manifest[s.anchor] : undefined;
    if (!e) {
      stale = true;
      return false;
    }
    return e.apps.includes(app) && (!e.permission || holds(e.permission));
  });
  return { guide: { title: plan.title, steps }, stale };
}

/**
 * A guide a curator wants saved, checked: the wire shape, every anchor in the manifest and in
 * this app, no special-category words. Throws invalid_argument. Pure.
 */
export function checkSavedGuide(
  raw: unknown,
  app: UiApp,
  manifest: Readonly<Record<string, GuideManifestEntry>> = GUIDE_MANIFEST,
): GuidePlan {
  const r = GuidePlanWire.safeParse(raw);
  if (!r.success)
    throw coded.invalidArgument(
      "assistant_not_guide_up_to_8_steps_from",
      "not a guide: up to 8 steps from the guide map",
    );
  const plan = r.data as GuidePlan;
  const missing = missingAnchors(plan, manifest);
  if (missing.length)
    throw coded.invalidArgument(
      "assistant_unknown_guide_anchors",
      `unknown guide anchors: ${missing.slice(0, 5).join(", ")}`,
    );
  if (plan.steps.some((s) => s.anchor && !manifest[s.anchor]!.apps.includes(app)))
    throw coded.invalidArgument("assistant_step_is_not_in_app", `a step is not in the ${app} app`);
  const words = [plan.title, ...plan.steps.map((s) => s.text ?? "")].join("\n");
  if (specialTerms(words).length)
    throw coded.invalidArgument(
      "assistant_leave_health_and_safeguarding_out_of_guide",
      "leave health and safeguarding out of a guide",
    );
  return plan;
}

const wire = (
  r: InferEntity<typeof AssistantSavedGuideRow>,
  holds: (p: string) => boolean,
): SavedGuideWire => {
  const app = appOf(r.app);
  const { guide, stale } = guideFor(r.plan as GuidePlan, app, holds);
  return {
    id: r.id,
    app,
    title: r.title,
    guide: guide as GuideWire,
    stale,
    createdAt: r.createdAt.toISOString(),
  };
};

const holdsFor = (a: Caller) => (permission: string) =>
  can(a, permission as Parameters<typeof can>[1], null);

interface SaveGuideRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  app: string;
  guide: GuideWire;
}

export const saveGuide = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/assistant/guides" },
  async (req: SaveGuideRequest): Promise<{ guide: SavedGuideWire }> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      await assertOpen(a);
      // A saved guide is the academy's: curated on the academy root, never on a branch (ACA-2649).
      if (!can(a, GUIDE_CURATOR_PERMISSION, academyRootOf(a)))
        throw coded.permissionDenied(
          "assistant_only_academys_owners_and_admins_save_guides",
          "only the academy's owners and admins save guides",
        );
      const app = appOf(req.app);
      const plan = checkSavedGuide(req.guide, app);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `saveGuide:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const row = await withTenant(await getOrm(), { tenantID: a.tenantID }, async (em) => {
            const n = await em.count(AssistantSavedGuideRow, { archivedAt: null });
            if (n >= SAVED_GUIDES_MAX)
              throw coded.resourceExhausted(
                "assistant_at_most_saved_guides",
                `at most ${SAVED_GUIDES_MAX} saved guides`,
              );
            // Member erasure visits every academy listed here (created_by is cleared there).
            await em.execute(
              "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
              [fromPublicId("tenant", a.tenantID)],
            );
            const created = em.create(AssistantSavedGuideRow, {
              id: newPublicId("aiSavedGuide"),
              tenantId: a.tenantID,
              app,
              title: plan.title,
              plan: plan as GuideWire,
              createdBy: a.userID,
              createdAt: new Date(),
              archivedAt: null,
            });
            await em.flush();
            return created;
          });
          await recordAudit(a, a.tenantID, {
            action: "assistant.guide_saved",
            scopePath: a.grantedPaths[0]?.split(".")[0] ?? "academy",
            target: { type: "ai_saved_guide", id: row.id, label: row.title },
            changes: [
              { field: "app", after: app, class: "internal" },
              { field: "steps", after: plan.steps.length, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return { guide: wire(row, holdsFor(a)) };
        },
      );
    }),
);

export const savedGuides = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/guides" },
  async (req: { app: Query<"app"> }): Promise<{ guides: SavedGuideWire[] }> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      await assertOpen(a);
      const app = appOf(req.app);
      const rows = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
        em.find(
          AssistantSavedGuideRow,
          { app, archivedAt: null },
          { orderBy: { createdAt: "desc" }, limit: SAVED_GUIDES_MAX },
        ),
      );
      const holds = holdsFor(a);
      return {
        guides: rows.map((r) => wire(r, holds)).filter((g) => g.guide.steps.length > 0),
      };
    }),
);
