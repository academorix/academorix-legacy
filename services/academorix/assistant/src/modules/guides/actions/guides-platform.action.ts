import { ILLUSTRATION_NAMES } from "@academorix/brand/illustrations";
import { withGlobal } from "@academorix/db";
import {
  GUIDE_MANIFEST,
  validatePlatformTour,
  type PlatformTour,
  type PlatformTourApp,
  type PlatformTourRecord,
  type PlatformTourSlide,
} from "@academorix/domain";
import { CONSOLE_ROLE_KEYS } from "@academorix/iam";
import type { InferEntity } from "@mikro-orm/core";
import { api, type Header, type Query } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { support } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { caller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import { requireOperatorStepUp, validOperatorReason } from "#lib/operator-authority";
import {
  OPERATOR_FACTOR_REQUIRED,
  OPERATOR_ENROLMENT_INCOMPLETE,
  OPERATOR_SESSION_EXPIRED,
  OPERATOR_SESSION_LOCKED,
  operatorFactorPresent,
  operatorSessionBlock,
} from "#lib/support-access";
import { idempotencyStore } from "../../../infra/cache";
import { AssistantPlatformGuideRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { PLATFORM_TOURS_SEED } from "../../assistant/generated/platform-tours-seed";

/*
 * Platform tours (HARDCODED-SCAN-PLAN move 3, ACA-1540): the `/assistant/guides` store gains a
 * PLATFORM scope. A platform tour is one of the console's section stories, a mobile story, a
 * What's new release or the welcome tour; Ops edits its slides, one brand picture per slide, the
 * order, the audience and the on / off switch (apps/academorix/ops, Tours). The words are stored in
 * English and Arabic (more languages arrive from the translation job). Table
 * `assistant_platform_guides` is GLOBAL by design (platform content, no tenant); access is
 * code-enforced here.
 *
 *   GET  /assistant/guides/platform        the tours of one app, for any signed-in person of an
 *                                          academy (no AI flag: tours are product, not AI). The apps
 *                                          merge them over their code catalogues; no row = the code.
 *                                          A switched-off tour is served too, as `enabled: false` with
 *                                          no slides (its words may be an unreleased draft), so the
 *                                          apps hide it instead of playing the code's tour.
 *   GET  /assistant/operator/guides        every tour as Ops sees it: the code seed overlaid with the
 *                                          stored rows (every operator reads)
 *   PUT  /assistant/operator/guides/:id    save one tour (`platform_config` + a fresh second factor + a
 *                                          reason; trail row with field names only)
 *   POST /assistant/operator/guides/:id/reset   delete the row: the app shows its code tour again
 *   POST /assistant/operator/guide-seed    store every code tour that has no row yet (never overwrites)
 *
 * The four operator routes carry `tags: ["operator-system"]` (OPERATOR_SYSTEM_TAG): platform content belongs to no academy, so the
 * Impersonation Middleware lets an operator outside a support session through (they answer `not_found`
 * to everyone who is not an operator, and nothing here reads an academy's data).
 *
 * The code (`generated/platform-tours-seed.ts`, from `pnpm academorix gen tours-seed`) is the SEED and the
 * FALLBACK, so a screen is never empty. A save checks the tour (`validatePlatformTour`), the picture
 * against the brand illustration set (shapes only, never words), the spotlight against the guide map
 * and the audience against the app's roles.
 */

/** The roster capability that lets an operator change platform content (flags, announcements, tours). */
export const TOURS_CAPABILITY = "platform_config";

const PICTURES: ReadonlySet<string> = new Set(ILLUSTRATION_NAMES);
const MOBILE_PERSONAS: readonly string[] = ["coach", "family", "athlete"];

const anchorsFor = (app: PlatformTourApp): ReadonlySet<string> =>
  new Set(
    Object.entries(GUIDE_MANIFEST)
      .filter(([, e]) => e.apps.includes(app))
      .map(([id]) => id),
  );

const appOf = (v: unknown): PlatformTourApp => {
  if (v === "console" || v === "mobile") return v;
  throw coded.invalidArgument(
    "assistant_app_must_be_console_or_mobile",
    "app must be console or mobile",
  );
};

const clean = (s: PlatformTourSlide): PlatformTourSlide => ({
  key: s.key,
  picture: s.picture,
  scene: s.scene,
  spotlight: s.spotlight,
  text: Object.fromEntries(
    Object.entries(s.text).map(([loc, t]) => [loc, { title: t!.title, body: t!.body ?? "" }]),
  ) as PlatformTourSlide["text"],
  keys: s.keys ? { title: s.keys.title, body: s.keys.body } : null,
  cta: s.cta
    ? s.cta.kind === "route"
      ? {
          id: s.cta.id,
          kind: "route",
          href: s.cta.href,
          label: { ...s.cta.label },
          labelKey: s.cta.labelKey ?? null,
        }
      : {
          id: s.cta.id,
          kind: "action",
          action: s.cta.action,
          label: { ...s.cta.label },
          labelKey: s.cta.labelKey ?? null,
        }
    : null,
});

/**
 * A tour an operator wants saved, checked and reduced to the known fields: the shape rules, every
 * picture in the brand set, every spotlight in the guide map of its app, every audience role a role
 * of that app. Throws invalid_argument (`assistant_platform_guide_invalid`). Pure.
 */
export function checkPlatformGuide(
  raw: unknown,
  opts: {
    pictures?: ReadonlySet<string>;
    anchors?: (app: PlatformTourApp) => ReadonlySet<string>;
    roles?: (app: PlatformTourApp) => readonly string[];
  } = {},
): PlatformTour {
  const pictures = opts.pictures ?? PICTURES;
  const app = (raw as { app?: unknown } | null)?.app;
  if (app !== "console" && app !== "mobile")
    throw coded.invalidArgument(
      "assistant_platform_guide_invalid",
      "app must be console or mobile",
    );
  const anchors = (opts.anchors ?? anchorsFor)(app);
  const problem = validatePlatformTour(raw, { pictures, anchors });
  if (problem) throw coded.invalidArgument("assistant_platform_guide_invalid", problem);
  const t = raw as PlatformTour;
  const roles = (opts.roles ?? ((a) => (a === "console" ? CONSOLE_ROLE_KEYS : MOBILE_PERSONAS)))(
    app,
  );
  const stray = t.audience.find((r) => !roles.includes(r));
  if (stray)
    throw coded.invalidArgument(
      "assistant_platform_guide_invalid",
      `"${stray}" is not a ${app} role`,
    );
  return {
    id: t.id,
    kind: t.kind,
    app: t.app,
    surface: t.surface,
    version: t.version,
    module: t.module,
    audience: [...t.audience],
    order: t.order,
    enabled: t.enabled,
    href: t.href,
    release: t.release
      ? { number: t.release.number, version: t.release.version, date: t.release.date }
      : null,
    slides: t.slides.map(clean),
  };
}

type Row = InferEntity<typeof AssistantPlatformGuideRow>;

const tourOf = (r: Row): PlatformTour => ({
  id: r.id,
  kind: r.kind as PlatformTour["kind"],
  app: r.app as PlatformTourApp,
  surface: r.surface,
  version: r.version,
  module: r.module ?? null,
  audience: r.audience,
  order: r.sortOrder,
  enabled: r.enabled,
  href: r.href ?? null,
  release: r.release ?? null,
  slides: r.slides,
});

/**
 * The tours as Ops sees them: the code seed with every stored row laid over it (a row wins), then
 * rows that are not in the seed (a tour an operator added). Ordered by app, then `order`. Pure.
 */
export function overlayTours(
  seed: readonly PlatformTour[],
  rows: readonly { tour: PlatformTour; updatedAt: Date }[],
): PlatformTourRecord[] {
  const stored = new Map(rows.map((r) => [r.tour.id, r]));
  const out: PlatformTourRecord[] = seed.map((s) => {
    const r = stored.get(s.id);
    stored.delete(s.id);
    return r
      ? { ...r.tour, stored: true, updatedAt: r.updatedAt.toISOString() }
      : { ...s, stored: false, updatedAt: null };
  });
  for (const r of stored.values())
    out.push({ ...r.tour, stored: true, updatedAt: r.updatedAt.toISOString() });
  return out.sort(
    (a, b) => a.app.localeCompare(b.app) || a.order - b.order || a.id.localeCompare(b.id),
  );
}

const FIELDS = [
  "kind",
  "surface",
  "version",
  "module",
  "audience",
  "order",
  "enabled",
  "href",
  "release",
  "slides",
] as const satisfies readonly (keyof PlatformTour)[];

/** The names of the fields that differ between two versions of a tour (never their values). */
export function changedFields(a: PlatformTour | null, b: PlatformTour): string[] {
  if (!a) return ["created"];
  return FIELDS.filter((f) => JSON.stringify(a[f]) !== JSON.stringify(b[f]));
}

// ── the operator's gate (same rules as the website's: sites/website/src/modules/site_control/services/authority.service.ts) ─────────────

/** An operator as the platform-content gates see them (Ops > Tours, Ops > AI > Assistant apps). */
export interface PlatformOperator {
  auth: AuthData;
  userId: string;
  canEdit: boolean;
}

/** Any operator with a satisfied, unlocked, unexpired session (everyone else: `not_found`). */
export async function operatorToRead(): Promise<PlatformOperator> {
  const a = caller();
  if (a.operator !== true || a.actingFor) throw coded.notFound("assistant_not_found", "not found");
  if (!operatorFactorPresent(a))
    throw coded.permissionDenied("operator_factor_not_satisfied", OPERATOR_FACTOR_REQUIRED);
  const block = operatorSessionBlock(a);
  if (block === "idle")
    throw coded.permissionDenied("operator_session_locked", OPERATOR_SESSION_LOCKED);
  if (block === "expired")
    throw coded.permissionDenied("operator_session_expired", OPERATOR_SESSION_EXPIRED);
  if (block === "enrol")
    throw coded.permissionDenied("operator_enrolment_incomplete", OPERATOR_ENROLMENT_INCOMPLETE);
  const { capabilities } = await support.operatorCapabilities({ userId: a.userID });
  return { auth: a, userId: a.userID, canEdit: capabilities.includes(TOURS_CAPABILITY) };
}

/** `platform_config` first (anyone without it gets `not_found`), then the fresh second factor. */
export async function operatorToWrite(): Promise<PlatformOperator> {
  const o = await operatorToRead();
  if (!o.canEdit) throw coded.notFound("assistant_not_found", "not found");
  requireOperatorStepUp(o.auth);
  return o;
}

/** The operator trail: ids, field names and states, never a tour's words. A failure is logged, never thrown. */
async function trail(o: PlatformOperator, action: string, body: string): Promise<void> {
  try {
    await support.recordOperatorAction(
      {
        tenantId: null,
        action: `assistant.platform_guide_${action}`,
        body: body.slice(0, 1900),
        key: "assistant.platform_guide",
      },
      { authData: o.auth },
    );
  } catch (e) {
    logError("assistant: platform guide change not in the operator trail", {
      operator: o.userId,
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}

// ── endpoints ───────────────────────────────────────────────────────────────────────────────────

export const platformGuides = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/guides/platform" },
  async (req: { app: Query<"app"> }): Promise<{ tours: PlatformTour[] }> =>
    guard(async () => {
      const a = caller();
      if (a.principal === "authority") throw coded.notFound("principal_not_allowed", "not found");
      const app = appOf(req.app);
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(AssistantPlatformGuideRow, { app }, { orderBy: { sortOrder: "asc" } }),
      );
      // Off is served so the apps can hide the tour; its words never leave the server.
      return { tours: rows.map((r) => (r.enabled ? tourOf(r) : { ...tourOf(r), slides: [] })) };
    }),
);

export const operatorPlatformGuides = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/assistant/operator/guides",
    tags: ["operator-system"], // OPERATOR_SYSTEM_TAG (Encore wants a literal)
  },
  async (): Promise<{ tours: PlatformTourRecord[]; canEdit: boolean }> =>
    guard(async () => {
      const o = await operatorToRead();
      const rows = await withGlobal(await getOrm(), (em) => em.find(AssistantPlatformGuideRow, {}));
      return {
        tours: overlayTours(
          PLATFORM_TOURS_SEED,
          rows.map((r) => ({ tour: tourOf(r), updatedAt: r.updatedAt })),
        ),
        canEdit: o.canEdit,
      };
    }),
);

interface SavePlatformGuideRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  tour: PlatformTour;
  reason: string;
}

export const savePlatformGuide = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/assistant/operator/guides/:id",
    tags: ["operator-system"], // OPERATOR_SYSTEM_TAG (Encore wants a literal)
  },
  async (req: SavePlatformGuideRequest): Promise<PlatformTourRecord> =>
    guard(async () => {
      const o = await operatorToWrite();
      validOperatorReason(req.reason);
      const tour = checkPlatformGuide(req.tour);
      if (tour.id !== req.id)
        throw coded.invalidArgument(
          "assistant_platform_guide_invalid",
          "the tour's id must match the address",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `savePlatformGuide:${o.userId}:${tour.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const saved = await withGlobal(await getOrm(), async (em) => {
            const existing = await em.findOne(AssistantPlatformGuideRow, { id: tour.id });
            const previous = existing
              ? tourOf(existing)
              : (PLATFORM_TOURS_SEED.find((s) => s.id === tour.id) ?? null);
            const values = {
              kind: tour.kind,
              app: tour.app,
              surface: tour.surface,
              version: tour.version,
              module: tour.module,
              audience: tour.audience,
              sortOrder: tour.order,
              enabled: tour.enabled,
              href: tour.href,
              release: tour.release,
              slides: tour.slides,
              updatedBy: o.userId as never,
              updatedAt: now,
            };
            const written = existing
              ? Object.assign(existing, values)
              : em.create(AssistantPlatformGuideRow, { id: tour.id, createdAt: now, ...values });
            await em.flush();
            return { row: written, before: previous };
          });
          const { row, before } = saved;
          const fields = changedFields(before, tour);
          await trail(
            o,
            "saved",
            `tour ${tour.id}; version ${tour.version}; ${tour.enabled ? "on" : "off"}; fields: ${fields.join(", ") || "none"}`,
          );
          return { ...tourOf(row), stored: true, updatedAt: row.updatedAt.toISOString() };
        },
      );
    }),
);

export const resetPlatformGuide = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/operator/guides/:id/reset",
    tags: ["operator-system"], // OPERATOR_SYSTEM_TAG (Encore wants a literal)
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    reason: string;
  }): Promise<{ tour: PlatformTourRecord | null }> =>
    guard(async () => {
      const o = await operatorToWrite();
      validOperatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `resetPlatformGuide:${o.userId}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          await withGlobal(await getOrm(), async (em) => {
            const r = await em.findOne(AssistantPlatformGuideRow, { id: req.id });
            if (!r)
              throw coded.notFound(
                "assistant_platform_guide_not_found",
                "no saved copy of that tour",
              );
            em.remove(r);
            await em.flush();
          });
          await trail(o, "reset", `tour ${req.id}; back to the app's own tour`);
          // A tour that is not in the code is gone; one that is shows its code version again.
          const seed = PLATFORM_TOURS_SEED.find((s) => s.id === req.id);
          return { tour: seed ? { ...seed, stored: false, updatedAt: null } : null };
        },
      );
    }),
);

export const seedPlatformGuides = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/operator/guide-seed",
    tags: ["operator-system"], // OPERATOR_SYSTEM_TAG (Encore wants a literal)
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    reason: string;
  }): Promise<{ added: number; total: number }> =>
    guard(async () => {
      const o = await operatorToWrite();
      validOperatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `seedPlatformGuides:${o.userId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const added = await withGlobal(await getOrm(), async (em) => {
            const have = new Set((await em.find(AssistantPlatformGuideRow, {})).map((r) => r.id));
            let n = 0;
            for (const t of PLATFORM_TOURS_SEED) {
              if (have.has(t.id)) continue;
              em.create(AssistantPlatformGuideRow, {
                id: t.id,
                kind: t.kind,
                app: t.app,
                surface: t.surface,
                version: t.version,
                module: t.module,
                audience: t.audience,
                sortOrder: t.order,
                enabled: t.enabled,
                href: t.href,
                release: t.release,
                slides: t.slides,
                updatedBy: o.userId as never,
                createdAt: now,
                updatedAt: now,
              });
              n += 1;
            }
            await em.flush();
            return n;
          });
          await trail(o, "seeded", `${added} of ${PLATFORM_TOURS_SEED.length} code tours stored`);
          return { added, total: PLATFORM_TOURS_SEED.length };
        },
      );
    }),
);
