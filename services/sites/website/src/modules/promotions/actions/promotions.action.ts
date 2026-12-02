import { newPublicId, withGlobal } from "@academorix/db";
import { foundingOffer } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import { sameJson } from "../../site_control/functions/canonical.function";
import {
  addChange,
  operatorToRead,
  operatorToWrite,
  reasonOf,
  trail,
  type Operator,
} from "../../site_control/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { ChangeRow, PromotionRow, type PromotionEntity } from "../../../database/entities/entities";
import { billingCatalogueAt } from "../../public_site/actions/billing-catalogue.action";
import { catalogueInForce } from "../../catalogue/services/catalogue-resolver.service";
import { getOrm } from "../../../database/orm";
import {
  placeholderValues,
  promotionCurrencyOf,
  valuesMap,
} from "../functions/placeholders.function";
import { placesLeftOf } from "../functions/public-values.function";
import {
  asLocale,
  PROMOTION_KINDS,
  LIVE_SOURCES,
  TRANSITIONS,
  cleanTargets,
  copyProblems,
  findClashes,
  hrefProblem,
  missingLocales,
  normalizePath,
  shownState,
  submitProblems,
  targetMatches,
  type Copy,
  type LiveSource,
  type RankedPromotion,
  type ShownState,
  type Targets,
} from "../functions/promotion-rule.function";

/*
 * Promotions, operator side. Reads: every operator. Writes: roster capability `website`. Step-up
 * (a fresh second factor) on what changes what a visitor sees: approve, pause, resume, end.
 * Drafts (create, update, submit, reject) are low stakes: nothing a visitor sees changes.
 *
 *   draft -> submitted -> approved (-> paused <-> approved) -> ended, plus rejected(reason).
 *   Approval must come from a DIFFERENT operator than the one who submitted.
 *   Editing a live (approved / paused) promotion creates a NEW draft revision of the same key;
 *   approving that revision takes over from the old one at its start time.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export interface PromotionWire {
  id: string;
  key: string;
  revision: number;
  revisionOf: string | null;
  name: string;
  kind: string;
  copy: Copy;
  linkHref: string;
  targets: Targets;
  startsAt: string | null;
  endsAt: string | null;
  priority: number;
  liveSource: string;
  offerKey: string;
  /** The stored state. */
  state: string;
  /** What it is doing now: scheduled, live or ended are derived from the clock. */
  shownState: ShownState;
  missingLocales: string[];
  rejectionReason: string | null;
  supersededAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  pausedAt: string | null;
  endedAt: string | null;
  endedBy: string | null;
  /** Announcement bars only: whether this one wins where bars overlap, and which ones it overlaps. */
  clash: { winning: boolean; clashesWith: string[] } | null;
  /** The viewer may approve it now (holds `website`, it is submitted, and they did not submit it). */
  canApprove: boolean;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const uid = (v: unknown) => (v ? (v as string) : null);

const ranked = (r: PromotionEntity): RankedPromotion => ({
  id: r.id as string,
  key: r.key,
  kind: r.kind,
  state: r.state,
  priority: r.priority,
  startsAt: r.startsAt ?? null,
  endsAt: r.endsAt ?? null,
  supersededAt: r.supersededAt ?? null,
  targets: r.targets,
});

function wire(
  r: PromotionEntity,
  all: readonly PromotionEntity[],
  viewer: Operator,
  now: Date,
): PromotionWire {
  const clashes = findClashes(all.map(ranked), now);
  const id = r.id as string;
  const asWinner = clashes.find((c) => c.winnerId === id);
  const asLoser = clashes.filter((c) => c.loserIds.includes(id));
  return {
    id,
    key: r.key,
    revision: r.revision,
    revisionOf: uid(r.revisionOf),
    name: r.name,
    kind: r.kind,
    copy: r.copy,
    linkHref: r.linkHref,
    targets: r.targets,
    startsAt: iso(r.startsAt),
    endsAt: iso(r.endsAt),
    priority: r.priority,
    liveSource: r.liveSource,
    offerKey: r.offerKey,
    state: r.state,
    shownState: shownState(ranked(r), now),
    missingLocales: missingLocales(r.copy),
    rejectionReason: r.rejectionReason ?? null,
    supersededAt: iso(r.supersededAt),
    createdBy: uid(r.createdBy),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    submittedBy: uid(r.submittedBy),
    submittedAt: iso(r.submittedAt),
    approvedBy: uid(r.approvedBy),
    approvedAt: iso(r.approvedAt),
    pausedAt: iso(r.pausedAt),
    endedAt: iso(r.endedAt),
    endedBy: uid(r.endedBy),
    clash:
      r.kind !== "announcement_bar" || (!asWinner && asLoser.length === 0)
        ? null
        : {
            winning: !!asWinner && asLoser.length === 0,
            clashesWith: asWinner ? asWinner.loserIds : asLoser.map((c) => c.winnerId),
          },
    canApprove: viewer.canEdit && r.state === "submitted" && uid(r.submittedBy) !== viewer.userId,
  };
}

const notFound = () => coded.notFound("website_not_found", "promotion not found");

async function load(em: EntityManager, id: string): Promise<PromotionEntity> {
  let r: PromotionEntity | null = null;
  try {
    r = await em.findOne(PromotionRow, { id: id as never });
  } catch {
    r = null; // a malformed id is simply not found
  }
  if (!r) throw notFound();
  return r;
}

const invalid = (problems: string[]) =>
  coded.invalidArgument("website_promotion_invalid", problems.slice(0, 6).join("; "));

// --- list / get / history ------------------------------------------------------------------------

export const websitePromotions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/website/operator/promotions",
  },
  async (req: {
    /** draft | submitted | approved | rejected | paused | ended | scheduled | live */
    state?: Query<string>;
    kind?: Query<string>;
    /** Only promotions that target this page path. */
    path?: Query<string>;
    q?: Query<string>;
  }): Promise<{
    promotions: PromotionWire[];
    clashes: { winnerId: string; loserIds: string[] }[];
    canEdit: boolean;
  }> =>
    guard(async () => {
      const o = await operatorToRead();
      const now = new Date();
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(PromotionRow, {}, { orderBy: { key: "asc", revision: "desc" } }),
      );
      const path = req.path ? normalizePath(req.path) : null;
      if (req.path && !path) throw coded.invalidArgument("website_path_invalid", "not a page path");
      const q = req.q?.trim().toLowerCase();
      const out = rows
        .map((r) => wire(r, rows, o, now))
        .filter((w) => !req.state || w.state === req.state || w.shownState === req.state)
        .filter((w) => !req.kind || w.kind === req.kind)
        .filter((w) => !path || targetMatches(w.targets, path))
        .filter((w) => !q || w.name.toLowerCase().includes(q) || w.key.includes(q));
      return { promotions: out, clashes: findClashes(rows.map(ranked), now), canEdit: o.canEdit };
    }),
);

export const websitePromotion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/website/operator/promotions/:id",
  },
  async (req: { id: string }): Promise<PromotionWire> =>
    guard(async () => {
      const o = await operatorToRead();
      return withGlobal(await getOrm(), async (em) => {
        const r = await load(em, req.id);
        return wire(r, await em.find(PromotionRow, {}), o, new Date());
      });
    }),
);

export interface ChangeWire {
  id: string;
  action: string;
  from: string | null;
  to: string | null;
  fields: string[];
  version: number | null;
  reason: string | null;
  actorUserId: string;
  at: string;
}

interface ChangeLike {
  id: unknown;
  action: string;
  fromState?: string | null;
  toState?: string | null;
  fields: string[];
  version?: number | null;
  reason?: string | null;
  actorUserId: unknown;
  at: Date;
}

export const changeWire = (c: ChangeLike): ChangeWire => ({
  id: c.id as string,
  action: c.action,
  from: c.fromState ?? null,
  to: c.toState ?? null,
  fields: c.fields,
  version: c.version ?? null,
  reason: c.reason ?? null,
  actorUserId: c.actorUserId as string,
  at: c.at.toISOString(),
});

export const websitePromotionHistory = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/website/operator/promotions/:id/history",
  },
  async (req: { id: string }): Promise<{ key: string; changes: ChangeWire[] }> =>
    guard(async () => {
      await operatorToRead();
      return withGlobal(await getOrm(), async (em) => {
        const r = await load(em, req.id);
        const rows = await em.find(
          ChangeRow,
          { subject: "promotion", subjectKey: r.key },
          { orderBy: { at: "desc" }, limit: 500 },
        );
        return { key: r.key, changes: rows.map(changeWire) };
      });
    }),
);

// --- create / update -----------------------------------------------------------------------------

export interface PromotionInput {
  name?: string;
  kind?: string;
  copy?: Copy;
  linkHref?: string;
  targets?: Targets;
  startsAt?: string | null;
  endsAt?: string | null;
  priority?: number;
  liveSource?: string;
  offerKey?: string;
}

const date = (v: string | null | undefined, what: string): Date | null => {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime()))
    throw invalid([`${what} is not a date; use ISO format like 2026-12-01T00:00:00Z`]);
  return d;
};

/** Apply an input to a row, checking each field; returns the field names that changed. */
function apply(r: PromotionEntity, input: PromotionInput): string[] {
  const changed: string[] = [];
  const problems: string[] = [];
  let changedNone = false;
  const set = <K extends keyof PromotionInput>(k: K, differs: boolean, fn: () => void) => {
    if (input[k] === undefined || !differs) return;
    fn();
    if (changedNone) changedNone = false;
    else changed.push(k);
  };
  set("name", input.name?.trim() !== r.name, () => {
    const n = (input.name ?? "").trim();
    if (!n || n.length > 120) problems.push("name is 1-120 characters");
    else r.name = n;
  });
  set("kind", input.kind !== r.kind, () => {
    if (!(PROMOTION_KINDS as readonly string[]).includes(input.kind!))
      problems.push(`kind must be ${PROMOTION_KINDS.join(", ")}`);
    else r.kind = input.kind!;
  });
  const source = (input.liveSource ?? r.liveSource) as LiveSource;
  set("liveSource", input.liveSource !== r.liveSource, () => {
    if (!(LIVE_SOURCES as readonly string[]).includes(input.liveSource!))
      problems.push(`liveSource must be ${LIVE_SOURCES.join(", ")}`);
    else r.liveSource = input.liveSource!;
  });
  set("offerKey", input.offerKey !== r.offerKey, () => {
    if (!foundingOffer(input.offerKey))
      problems.push("offerKey is not a founding offer in the price book");
    else r.offerKey = input.offerKey!;
  });
  set("copy", !sameJson(input.copy, r.copy), () => {
    const p = copyProblems(input.copy!, source, [], false);
    if (p.length) problems.push(...p);
    else r.copy = input.copy!;
  });
  if (input.copy === undefined && input.liveSource !== undefined)
    problems.push(...copyProblems(r.copy, source, [], false));
  set("linkHref", input.linkHref !== r.linkHref, () => {
    const p = hrefProblem(input.linkHref!);
    if (p) problems.push(p);
    else r.linkHref = input.linkHref!;
  });
  set("targets", true, () => {
    const c = cleanTargets(input.targets);
    if ("problems" in c) problems.push(...c.problems);
    else if (!sameJson(c.targets, r.targets)) r.targets = c.targets;
    else changedNone = true;
  });
  set("priority", input.priority !== r.priority, () => {
    if (!Number.isInteger(input.priority) || input.priority! < 0 || input.priority! > 1000)
      problems.push("priority is a whole number from 0 to 1000");
    else r.priority = input.priority!;
  });
  if (input.startsAt !== undefined) {
    const d = date(input.startsAt, "startsAt");
    if (d?.getTime() !== r.startsAt?.getTime()) {
      r.startsAt = d;
      changed.push("startsAt");
    }
  }
  if (input.endsAt !== undefined) {
    const d = date(input.endsAt, "endsAt");
    if (d?.getTime() !== r.endsAt?.getTime()) {
      r.endsAt = d;
      changed.push("endsAt");
    }
  }
  if (r.startsAt && r.endsAt && r.endsAt <= r.startsAt)
    problems.push("the end must be after the start");
  if (problems.length) throw invalid(problems);
  return [...new Set(changed)];
}

export const createWebsitePromotion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/promotions",
  },
  async (req: Idem & PromotionInput & { key: string }): Promise<PromotionWire> =>
    guard(async () => {
      const o = await operatorToWrite();
      if (!/^[a-z][a-z0-9_]{2,59}$/.test(req.key ?? ""))
        throw invalid([
          "key is 3-60 characters: lower-case letters, digits and underscores, starting with a letter",
        ]);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `createWebsitePromotion:${o.userId}`,
          key: req.idempotencyKey,
        },
        async () =>
          withGlobal(await getOrm(), async (em) => {
            if (await em.findOne(PromotionRow, { key: req.key }))
              throw coded.failedPrecondition(
                "website_promotion_state",
                `A promotion with the key ${req.key} already exists. Edit it, or choose another key.`,
              );
            const now = new Date();
            const r = em.create(PromotionRow, {
              id: newPublicId("websitePromotion") as never,
              key: req.key,
              revision: 1,
              revisionOf: null,
              name: req.key,
              kind: "announcement_bar",
              copy: {},
              linkHref: "/",
              targets: { mode: "all", groups: [], paths: [], excludePaths: [] },
              startsAt: null,
              endsAt: null,
              priority: 100,
              liveSource: "none",
              offerKey: "founding_2026",
              state: "draft",
              rejectionReason: null,
              supersededAt: null,
              createdBy: o.userId as never,
              createdAt: now,
              updatedAt: now,
              submittedBy: null,
              submittedAt: null,
              approvedBy: null,
              approvedAt: null,
              pausedAt: null,
              endedAt: null,
              endedBy: null,
            } as never) as PromotionEntity;
            const fields = apply(r, req);
            addChange(em, o.userId, {
              subject: "promotion",
              key: r.key,
              id: r.id as string,
              action: "created",
              to: "draft",
              fields,
              version: 1,
            });
            await em.flush();
            await trail(o, {
              subject: "promotion",
              key: r.key,
              action: "created",
              to: "draft",
              fields,
              version: 1,
            });
            return wire(r, await em.find(PromotionRow, {}), o, now);
          }),
      );
    }),
);

export interface PromotionUpdateResult {
  promotion: PromotionWire;
  /** True when the one asked for was live or approved: a new draft revision was created (or reused). */
  newRevision: boolean;
}

export const updateWebsitePromotion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/website/operator/promotions/:id",
  },
  async (req: Idem & PromotionInput & { id: string }): Promise<PromotionUpdateResult> =>
    guard(async () => {
      const o = await operatorToWrite();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `updateWebsitePromotion:${o.userId}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () =>
          withGlobal(await getOrm(), async (em) => {
            const src = await load(em, req.id);
            const now = new Date();
            let target = src;
            let newRevision = false;
            if (src.state === "submitted")
              throw coded.failedPrecondition(
                "website_promotion_state",
                "This promotion is waiting for approval. Reject it (or ask for it to be rejected) before editing.",
              );
            if (!["draft", "rejected"].includes(src.state)) {
              // Live, scheduled, paused, ended: edit a draft REVISION of the same key.
              const open = await em.findOne(PromotionRow, {
                key: src.key,
                state: { $in: ["draft", "submitted", "rejected"] },
              });
              if (open?.state === "submitted")
                throw coded.failedPrecondition(
                  "website_promotion_state",
                  "A newer revision of this promotion is waiting for approval.",
                );
              if (open) target = open;
              else {
                const max = (await em.find(PromotionRow, { key: src.key })).reduce(
                  (m, x) => Math.max(m, x.revision),
                  0,
                );
                target = em.create(PromotionRow, {
                  ...(Object.fromEntries(
                    [
                      "name",
                      "kind",
                      "copy",
                      "linkHref",
                      "targets",
                      "startsAt",
                      "endsAt",
                      "priority",
                      "liveSource",
                      "offerKey",
                    ].map((k) => [k, (src as never as Record<string, unknown>)[k]]),
                  ) as object),
                  id: newPublicId("websitePromotion") as never,
                  key: src.key,
                  revision: max + 1,
                  revisionOf: src.id,
                  state: "draft",
                  rejectionReason: null,
                  supersededAt: null,
                  createdBy: o.userId as never,
                  createdAt: now,
                  updatedAt: now,
                  submittedBy: null,
                  submittedAt: null,
                  approvedBy: null,
                  approvedAt: null,
                  pausedAt: null,
                  endedAt: null,
                  endedBy: null,
                } as never) as PromotionEntity;
              }
              newRevision = true;
            }
            const from = target.state;
            const fields = apply(target, req);
            if (target.state === "rejected") target.state = "draft";
            target.updatedAt = now;
            addChange(em, o.userId, {
              subject: "promotion",
              key: target.key,
              id: target.id as string,
              action: newRevision ? "revision_edited" : "edited",
              from: newRevision ? null : from,
              to: target.state,
              fields,
              version: target.revision,
            });
            await em.flush();
            await trail(o, {
              subject: "promotion",
              key: target.key,
              action: "edited",
              to: target.state,
              fields,
              version: target.revision,
            });
            return {
              promotion: wire(target, await em.find(PromotionRow, {}), o, now),
              newRevision,
            };
          }),
      );
    }),
);

// --- the state machine ---------------------------------------------------------------------------

type Action = keyof typeof TRANSITIONS;

async function transition(
  action: Action,
  req: Idem & { id: string; reason?: string },
  opts: { stepUp: boolean; reason: "required" | "none" },
): Promise<PromotionWire> {
  const o = await operatorToWrite({ stepUp: opts.stepUp });
  const reason = opts.reason === "required" ? reasonOf(req.reason) : null;
  // Authorise before the helper (C-37): a replay never runs the callback. The two-operator rule:
  // the one who submitted a promotion never approves it.
  const submitter =
    action === "approve"
      ? await withGlobal(
          await getOrm(),
          async (em) => (await load(em, req.id)).submittedBy as string | null,
        )
      : null;
  if (action === "approve" && submitter === o.userId)
    throw coded.permissionDenied(
      "website_second_operator_needed",
      "A different operator must approve this: you submitted it. Ask a colleague with the website capability.",
    );
  return idempotent(
    idempotencyStore,
    {
      tenant: null,
      actor: o.userId,
      op: `${action}Promotion:${o.userId}:${req.id}`,
      key: req.idempotencyKey,
    },
    async () =>
      withGlobal(await getOrm(), async (em) => {
        const r = await load(em, req.id);
        const t = TRANSITIONS[action]!;
        if (!t.from.includes(r.state as never))
          throw coded.failedPrecondition(
            "website_promotion_state",
            `A promotion that is ${r.state} cannot be ${action === "end" ? "ended" : `${action}d`}. It must be ${t.from.join(" or ")}.`,
          );
        const now = new Date();
        if (action === "submit") {
          const problems = submitProblems({
            copy: r.copy,
            liveSource: r.liveSource as LiveSource,
            linkHref: r.linkHref,
            startsAt: r.startsAt ?? null,
            endsAt: r.endsAt ?? null,
          });
          if (problems.length) throw invalid(problems);
          r.submittedBy = o.userId as never;
          r.submittedAt = now;
        }
        if (action === "approve") {
          // The two-operator rule, checked above; a promotion submitted again since is judged again.
          if ((r.submittedBy as string | null) !== submitter)
            throw coded.failedPrecondition(
              "website_promotion_state",
              "This promotion was submitted again. Reload it before you approve.",
            );
          r.approvedBy = o.userId as never;
          r.approvedAt = now;
          if (r.revisionOf) {
            // A new revision takes over from its predecessor at its own start (or now, if already past).
            const prev = await em.findOne(PromotionRow, { id: r.revisionOf as never });
            if (prev && ["approved", "paused"].includes(prev.state)) {
              const at = r.startsAt && r.startsAt > now ? r.startsAt : now;
              prev.supersededAt = at;
              addChange(em, o.userId, {
                subject: "promotion",
                key: prev.key,
                id: prev.id as string,
                action: "superseded",
                from: prev.state,
                to: prev.state,
                version: prev.revision,
              });
            }
          }
        }
        if (action === "reject") r.rejectionReason = reason;
        if (action === "pause") r.pausedAt = now;
        if (action === "resume") r.pausedAt = null;
        if (action === "end") {
          r.endedAt = now;
          r.endedBy = o.userId as never;
        }
        const from = r.state;
        r.state = t.to;
        r.updatedAt = now;
        addChange(em, o.userId, {
          subject: "promotion",
          key: r.key,
          id: r.id as string,
          action,
          from,
          to: t.to,
          version: r.revision,
          reason,
        });
        await em.flush();
        await trail(o, {
          subject: "promotion",
          key: r.key,
          action,
          from,
          to: t.to,
          version: r.revision,
        });
        return wire(r, await em.find(PromotionRow, {}), o, now);
      }),
  );
}

export const submitWebsitePromotion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/promotions/:id/submit",
  },
  async (req: Idem & { id: string }): Promise<PromotionWire> =>
    guard(() => transition("submit", req, { stepUp: false, reason: "none" })),
);
export const approveWebsitePromotion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/promotions/:id/approve",
  },
  async (req: Idem & { id: string; reason: string }): Promise<PromotionWire> =>
    guard(() => transition("approve", req, { stepUp: true, reason: "required" })),
);
export const rejectWebsitePromotion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/promotions/:id/reject",
  },
  async (req: Idem & { id: string; reason: string }): Promise<PromotionWire> =>
    guard(() => transition("reject", req, { stepUp: false, reason: "required" })),
);
export const pauseWebsitePromotion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/promotions/:id/pause",
  },
  async (req: Idem & { id: string; reason: string }): Promise<PromotionWire> =>
    guard(() => transition("pause", req, { stepUp: true, reason: "required" })),
);
export const resumeWebsitePromotion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/promotions/:id/resume",
  },
  async (req: Idem & { id: string; reason: string }): Promise<PromotionWire> =>
    guard(() => transition("resume", req, { stepUp: true, reason: "required" })),
);
export const endWebsitePromotion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/promotions/:id/end",
  },
  async (req: Idem & { id: string; reason: string }): Promise<PromotionWire> =>
    guard(() => transition("end", req, { stepUp: true, reason: "required" })),
);

// --- live values for the editor ------------------------------------------------------------------

export interface PlaceholderPreview {
  offerKey: string;
  locale: string;
  currency: string;
  /** What `{price}` etc. resolve to right now, from the catalogue in force and the founding count. A placeholder with no value is absent: the sentence holding it is dropped on the site. */
  values: Record<string, string>;
  /** The founding places left (null = unknown or none: `{placesLeft}` is left out). */
  placesLeft: number | null;
  /** Where the numbers come from: the code price book or an approved version. */
  source: string;
  version: number;
}

export const websitePlaceholders = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/website/operator/placeholders",
  },
  async (req: {
    offerKey?: Query<string>;
    locale?: Query<string>;
    currency?: Query<string>;
  }): Promise<PlaceholderPreview> =>
    guard(async () => {
      await operatorToRead();
      const offerKey = req.offerKey ?? "founding_2026";
      // ACA-2488: the Gulf currencies the site prices in too (QAR, KWD, BHD, OMR), from the price books.
      const currency = promotionCurrencyOf(req.currency);
      const locale = asLocale(req.locale);
      const now = new Date();
      const [{ book, meta }, { versions }] = await Promise.all([
        catalogueInForce(now),
        billingCatalogueAt(now),
      ]);
      if (!book.foundingOffers[offerKey])
        throw coded.invalidArgument(
          "website_promotion_invalid",
          "offerKey is not a founding offer in the catalogue",
        );
      const left = await placesLeftOf(offerKey);
      return {
        offerKey,
        locale,
        currency,
        values: valuesMap(
          placeholderValues(book, offerKey, locale, currency, left, null, { versions, at: now }),
        ),
        placesLeft: left,
        source: meta.source,
        version: meta.version,
      };
    }),
);
