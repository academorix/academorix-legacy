import {
  boostApprovalView,
  boostMaxSpendMinor,
  boostPictureCheck,
  boostShownStatus,
  isBoostAudience,
  isBoostPromote,
  judgeBoostApproval,
  isMarketingChannel,
  META_AGE_MIN,
  validateBoostDraft,
  validateBoostMeta,
  validateContent,
  type AudienceFilters,
  type BoostArea,
  type BoostMetaPart,
  type MarketingChannel,
  type MarketingContent,
} from "@academorix/domain";
import { fromPublicId, pageLimit } from "@academorix/db";
import { APIError, api, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { people } from "~encore/clients";

import { can, requirePermission } from "../../../../../../platform/service-kit/authz";
import { coded, guard, withCode } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { STEP_UP_REQUIRED } from "../../../../../../platform/service-kit/step-up";
import { cleanFilters, evaluate } from "../../campaigns/services/audiences.service";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { boostImageKeyOf } from "./boost-picture-key";
import {
  boostApprovalOf,
  secondApproverRequired,
  stepUpReference,
  type StepUpReference,
} from "./boost-approval";
import {
  attachOwnCampaign,
  BoostAccountChanged,
  createOwnCampaign,
  insertBoost,
  kickDispatch,
  launchOnMeta,
  listBoosts,
  loadBoost,
  moveBoost,
  pictureConsent,
  refreshResults,
  RESULTS_FRESH_MS,
  setBoostOnMeta,
  syncTenantBoosts,
  updateBoostDraft,
  type BoostRecord,
  type BoostWrite,
} from "./boost-core";
import { idempotencyStore } from "../../../infra/cache";
import { knownTenants } from "../../campaigns/services/campaigns.service";
import { gate } from "../../marketing/functions/gate.function";
import {
  loadMetaConnection,
  metaReady,
  MetaReconnectRequired,
  sweepMetaStates,
} from "./meta-ads-core";
import { assertAdsApp, boostOn, metaAdsOn } from "./meta-ads-gates";
import {
  inTenant,
  me,
  namesOf,
  rootOf,
  type Caller,
} from "../../campaigns/services/shared.service";
import {
  boostPictureLinks,
  boostPictureRow,
  boostPictureRows,
  consentsFor,
  type BoostPictureRow,
} from "./site-images.action";
import type {
  BoostDetailWire,
  BoostListWire,
  BoostPictureWire,
  BoostPicturesWire,
  BoostSummaryWire,
} from "./wire-boost";

/*
 * Boost (ACA-1521, ideas bank B5): one guided flow, never an ads manager. Reads need
 * `marketing.view`; writes `marketing.manage`; approval `marketing.approve`, because approving
 * spends the academy's money on Meta and sends to its members. Round 2 (CTO ruling 29 Nov, the
 * approved board): the member who made or sent a boost may approve it themselves ONLY after a step-up
 * (their second factor proved in the last few minutes, lib/step-up.ts), each own approval with its own
 * step-up, audited with the step-up's reference (boost-approval.ts). The academy's setting "Require a
 * second approver for boosts" (off by default) restores the two-person rule of campaigns (2.6): while
 * it is on, an own boost is refused even with a step-up. The rule is domain `judgeBoostApproval`; the
 * console words the approval from the server's answers (`canApprove`, `approveNeedsStepUp`,
 * `secondApproverRequired`, `approval`).
 *
 * Switches, all the server's own: the marketing module, `marketing.boost` per academy (Ops, off by
 * default), and for the Meta part `marketing.metaAds` (Ops, off by default), the Ads connector
 * add-on and a ready connection (account + page). Pause, end and cancel are never gated: an academy
 * can always stop spending. Every write carries an Idempotency-Key and leaves an audit event.
 *
 * Who sees an advert is one of the server's two audiences (round 2, domain `BoostAudience`):
 * `guardians_nearby` (parents in the area) or `adults_18_plus` (adults in the area), both Meta's own
 * targeting inside the circle around the venue and both from 18. Any other value is refused with
 * `marketing_boost_invalid_input`; no age is ever taken from a request, and no member list or
 * audience made from the academy's data is ever sent to Meta.
 *
 * The advert's picture is a picture of the academy's media: every athlete tagged in it needs photo
 * consent that covers advertising. A draft may hold any picture of the media; sending it for
 * approval, approving it, the launch itself, running it again and the hourly check each refuse or
 * stop it while one tagged athlete is not covered (the server's check; the console only shows it).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const view = (a: Caller) => requirePermission(a, "marketing.view", null);
const manage = (a: Caller) => requirePermission(a, "marketing.manage", null);

async function requireBoost(a: Caller): Promise<void> {
  if (!(await boostOn(a.tenantID)))
    throw coded.failedPrecondition(
      "marketing_boost_switched_off",
      "Boost isn't switched on for this academy",
    );
}

/** The Meta part's switches for the caller's academy; returns the ready connection's currency. */
async function requireMetaReady(a: Caller): Promise<string> {
  if (!(await metaAdsOn(a.tenantID)))
    throw coded.failedPrecondition(
      "marketing_meta_ads_switched_off",
      "The Meta ad-account connector isn't switched on for this academy",
    );
  await assertAdsApp(a);
  const c = await inTenant(a, (em) => loadMetaConnection(em));
  if (!c || !metaReady(c) || !c.adAccountCurrency)
    throw coded.failedPrecondition(
      "marketing_boost_meta_not_ready",
      "Connect the Meta ad account and pick the account and page first",
    );
  return c.adAccountCurrency;
}

const reload = () =>
  coded.aborted("marketing_boost_changed_reload", "The boost changed — reload and try again");

const notFound = () => coded.notFound("marketing_boost_not_found", "boost not found");

function metaUnreachable(): APIError {
  return withCode(
    APIError.unavailable("Meta didn't answer — try again, or stop the advert in Meta Ads Manager"),
    "marketing_boost_meta_unreachable",
  );
}

const accountChanged = () =>
  coded.failedPrecondition(
    "marketing_boost_account_changed",
    "This advert runs in another ad account — stop it in Meta Ads Manager",
  );

const pictureRefused = (gone: boolean) =>
  gone
    ? coded.failedPrecondition(
        "marketing_boost_picture_missing",
        "The advert's picture was removed from your media — choose another picture",
      )
    : coded.failedPrecondition(
        "marketing_boost_picture_consent",
        "A tagged athlete's photo consent doesn't cover advertising — choose another picture",
      );

/** Refuse unless every athlete tagged in the advert's picture is covered now (no picture: fine). */
async function requirePictureConsent(a: Caller, imageKey: string | null | undefined) {
  const check = await pictureConsent(a.tenantID, imageKey);
  if (!check.ok) throw pictureRefused(check.gone);
}

const reconnect = () =>
  coded.failedPrecondition(
    "marketing_meta_ads_reconnect",
    "Meta access ended — stop the advert in Meta Ads Manager and connect the ad account again",
  );

// --- wire --------------------------------------------------------------------------------------------

function summary(b: BoostRecord): BoostSummaryWire {
  const review = b.meta ? b.metaReview : null;
  return {
    id: b.id,
    name: b.name,
    state: b.state,
    shownStatus: boostShownStatus(b.state, b.meta !== null, review),
    metaReview: review,
    promote: b.meta?.promote ?? null,
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    onMeta: b.meta !== null,
    ownChannels: b.ownChannels,
    results: b.meta
      ? {
          spendMinor: b.spendMinor,
          currency: b.meta.currency,
          impressions: b.impressions,
          clicks: b.clicks,
          reach: b.reach,
          signUps: b.signUps,
          updatedAt: b.resultsAt,
        }
      : null,
    createdAt: b.createdAt,
    version: b.version,
  };
}

/** Athletes' names for the academy's staff (people answers at most 200; a miss shows no name). */
async function athleteNames(ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { athletes } = await people
    .athleteSummaries({ ids: [...new Set(ids)].slice(0, 200) })
    .catch(() => ({ athletes: [] }));
  return new Map(athletes.map((x) => [x.id, `${x.firstName} ${x.lastName}`.trim()]));
}

/**
 * Pictures as the picture step shows them: the photo-consent check of each (read now; a failed read
 * is a no) with the tagged athletes' names, and five-minute thumbnail links.
 */
async function picturesWire(
  a: Caller,
  rows: readonly BoostPictureRow[],
): Promise<BoostPictureWire[]> {
  const tagged = [...new Set(rows.flatMap((r) => r.declaration.athletes))];
  const [covered, names, links] = await Promise.all([
    consentsFor(a.tenantID, tagged).catch(() => new Map<string, boolean>()),
    athleteNames(tagged),
    boostPictureLinks(a.tenantID, rows, 480).catch(() => new Map<string, string>()),
  ]);
  return rows.map((r) => {
    const check = boostPictureCheck(r.declaration, (id) => covered.get(id) === true);
    return {
      key: r.key,
      people: r.declaration.people,
      ok: check.ok,
      athletes: check.athletes.map((x) => ({
        id: x.id,
        name: names.get(x.id) ?? "",
        covered: x.covered,
      })),
      url: links.get(r.key) ?? null,
      gone: false,
    };
  });
}

/** The advert's picture as the boost's detail shows it, or null without one. */
async function pictureOf(
  a: Caller,
  imageKey: string | null | undefined,
): Promise<BoostPictureWire | null> {
  if (!imageKey) return null;
  const row = await inTenant(a, (em) => boostPictureRow(em, imageKey));
  if (!row)
    return { key: imageKey, people: "none", ok: false, athletes: [], url: null, gone: true };
  const [wire] = await picturesWire(a, [row]);
  return wire ?? null;
}

async function detail(a: Caller, b: BoostRecord): Promise<BoostDetailWire> {
  const [names, picture, required] = await Promise.all([
    namesOf([b.createdBy, b.submittedBy, b.approvedBy]),
    pictureOf(a, b.meta?.imageKey),
    secondApproverRequired(a.tenantID),
  ]);
  const approval = boostApprovalView({
    state: b.state,
    approver: a.userID,
    createdBy: b.createdBy,
    submittedBy: b.submittedBy,
    mayApprove: can(a, "marketing.approve", null),
    secondApproverRequired: required,
  });
  // A member identity can't name answers "A member" (as campaigns, imports and the library do), so
  // a step someone took never shows a blank name; no one took it: "".
  const name = (id: string | null) => (id ? (names.get(id) ?? "A member") : "");
  return {
    ...summary(b),
    meta: b.meta
      ? {
          promote: b.meta.promote ?? null,
          audience: isBoostAudience(b.meta.audience) ? b.meta.audience : null,
          ageMin: META_AGE_MIN,
          imageKey: b.meta.imageKey ?? null,
          headline: b.meta.headline,
          primaryText: b.meta.primaryText,
          link: b.meta.link,
          area: b.meta.area,
          dailyBudgetMinor: b.meta.dailyBudgetMinor,
          currency: b.meta.currency,
          maxSpendMinor: boostMaxSpendMinor(b.meta.dailyBudgetMinor, b.startsAt, b.endsAt),
        }
      : null,
    ownContent: b.ownContent,
    ownAudience: b.ownAudience,
    campaignId: b.campaignId,
    failureReason: b.failureReason,
    pauseReason: b.pauseReason,
    createdByName: name(b.createdBy),
    submittedByName: name(b.submittedBy),
    approvedByName: name(b.approvedBy),
    submittedAt: b.submittedAt,
    approvedAt: b.approvedAt,
    launchedAt: b.launchedAt,
    pausedAt: b.pausedAt,
    endedAt: b.endedAt,
    picture,
    canManage: can(a, "marketing.manage", null),
    canApprove: approval.canApprove,
    approveNeedsStepUp: approval.approveNeedsStepUp,
    secondApproverRequired: required,
  };
}

async function mustLoad(a: Caller, id: string): Promise<BoostRecord> {
  const b = await inTenant(a, (em) => loadBoost(em, id));
  if (!b) throw notFound();
  return b;
}

// --- input -------------------------------------------------------------------------------------------

interface BoostMetaInput {
  /** trial · event · open_day · post */
  promote?: string;
  /**
   * Who sees the advert: guardians_nearby · adults_18_plus (the server's two audiences; anything
   * else is refused). There is no age field: every audience starts at 18.
   */
  audience?: string;
  /** A picture of the academy's media (`img_…`), or null / absent for none. */
  imageKey?: string | null;
  headline: string;
  primaryText: string;
  link: string;
  area: BoostArea;
  /** Integer minor units per day of the connected ad account's currency (set by the server). */
  dailyBudgetMinor: number;
}

interface BoostInputWire extends Idem {
  name: string;
  /** ISO 8601. */
  startsAt: string;
  /** ISO 8601. */
  endsAt: string;
  /** The paid Meta part, or null / absent for own channels only. */
  meta?: BoostMetaInput | null;
  /** email · push · in_app · sms */
  ownChannels?: string[];
  ownContent?: MarketingContent | null;
  ownAudience?: AudienceFilters | null;
}

/** Check a draft as the server sees it; the Meta currency is the connected account's, never the client's. */
async function checkInput(a: Caller, req: BoostInputWire): Promise<BoostWrite> {
  const raw = req.ownChannels ?? [];
  const channels: MarketingChannel[] = raw.filter(isMarketingChannel);
  if (channels.length !== raw.length)
    throw coded.invalidArgument(
      "marketing_boost_invalid_input",
      "Channels are email, push, in-app or SMS",
    );
  let meta: BoostMetaPart | null = null;
  if (req.meta) {
    const currency = await requireMetaReady(a);
    const promote = req.meta.promote;
    if (promote !== undefined && !isBoostPromote(promote))
      throw coded.invalidArgument("marketing_boost_invalid_input", "Pick what the advert promotes");
    // One of the server's two audiences, or refused: a forged or unknown value never gets stored.
    const audience = req.meta.audience;
    if (!isBoostAudience(audience))
      throw coded.invalidArgument("marketing_boost_invalid_input", "Pick who sees the advert");
    // A malformed key or another kind of id (a staff photo `stf_…`) is invalid input, before any
    // lookup; a well-formed `img_…` key that is not in this academy's media is picture_missing. A
    // draft may hold any picture of the media (the check is shown, and enforced at send).
    const picked = boostImageKeyOf(req.meta.imageKey);
    if (picked.kind === "invalid")
      throw coded.invalidArgument(
        "marketing_boost_invalid_input",
        "Choose a picture from your academy's media",
      );
    const imageKey = picked.kind === "key" ? picked.key : null;
    if (imageKey && !(await inTenant(a, (em) => boostPictureRow(em, imageKey))))
      throw pictureRefused(true);
    meta = {
      ...(promote !== undefined ? { promote } : {}),
      audience,
      imageKey,
      headline: String(req.meta.headline ?? "").trim(),
      primaryText: String(req.meta.primaryText ?? "").trim(),
      link: String(req.meta.link ?? "").trim(),
      area: {
        latitude: Number(req.meta.area?.latitude),
        longitude: Number(req.meta.area?.longitude),
        radiusKm: Number(req.meta.area?.radiusKm),
      },
      dailyBudgetMinor: Number(req.meta.dailyBudgetMinor),
      currency,
    };
  }
  const draft = {
    name: String(req.name ?? "").trim(),
    startsAt: String(req.startsAt ?? ""),
    endsAt: String(req.endsAt ?? ""),
    meta,
    ownChannels: channels,
  };
  const problems = validateBoostDraft(draft, new Date());
  if (problems[0]) throw coded.invalidArgument("marketing_boost_invalid_input", problems[0]);
  let ownContent: MarketingContent | null = null;
  let ownAudience: AudienceFilters | null = null;
  if (channels.length) {
    if (!req.ownContent || typeof req.ownContent !== "object" || !req.ownContent.default)
      throw coded.invalidArgument(
        "marketing_boost_invalid_input",
        "Write the message for your channels",
      );
    const contentProblems = validateContent(req.ownContent);
    if (contentProblems[0])
      throw coded.invalidArgument("marketing_boost_invalid_input", contentProblems[0]);
    ownContent = req.ownContent;
    // A boost goes to an audience, never to a hand-picked household (that is a single send).
    ownAudience = cleanFilters(req.ownAudience ? { ...req.ownAudience, userIds: [] } : null);
  }
  return {
    name: draft.name,
    startsAt: new Date(draft.startsAt).toISOString(),
    endsAt: new Date(draft.endsAt).toISOString(),
    meta,
    ownChannels: channels,
    ownContent,
    ownAudience,
  };
}

// --- reads -------------------------------------------------------------------------------------------

/** `GET /marketing/boosts` — the academy's boosts, newest first. `marketing.view`. */
export const boosts = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/boosts" },
  async (req: { limit?: Query<number> }): Promise<BoostListWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      const [items, available, approval] = await Promise.all([
        inTenant(a, (em) => listBoosts(em, pageLimit(req.limit, 50))),
        boostOn(a.tenantID),
        boostApprovalOf(a),
      ]);
      return {
        available,
        canManage: can(a, "marketing.manage", null),
        approval,
        items: items.map(summary),
      };
    }),
);

/** `GET /marketing/boosts/:boostId` — one boost; a running advert's counts are refreshed. */
export const boost = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/boosts/:boostId" },
  async (req: { boostId: string }): Promise<BoostDetailWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      let b = await mustLoad(a, req.boostId);
      const stale = !b.resultsAt || Date.now() - Date.parse(b.resultsAt) > RESULTS_FRESH_MS;
      if (b.state === "active" && b.meta && stale) b = await refreshResults(a.tenantID, b);
      return detail(a, b);
    }),
);

/**
 * `GET /marketing/boost-pictures` — the academy's ready pictures for an advert, newest first, each
 * with its photo-consent check now (who is tagged, whose consent covers advertising) and a
 * five-minute thumbnail link. `marketing.view` and Boost switched on.
 */
export const boostPictures = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/boost-pictures" },
  async (): Promise<BoostPicturesWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      await requireBoost(a);
      const rows = await inTenant(a, (em) => boostPictureRows(em, 24));
      return { items: await picturesWire(a, rows) };
    }),
);

// --- writes ------------------------------------------------------------------------------------------

/** `POST /marketing/boosts` — a draft. `marketing.manage`. */
export const createBoost = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/marketing/boosts" },
  async (req: BoostInputWire): Promise<BoostDetailWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      await requireBoost(a);
      const w = await checkInput(a, req);
      const id = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createBoost",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const made = await insertBoost(em, w, a.userID);
            await recordAudit(a, a.tenantID, {
              action: "boost.created",
              scopePath: rootOf(a),
              target: { type: "boost", id: made, label: w.name },
              changes: [
                { field: "onMeta", after: w.meta !== null, class: "public" },
                { field: "audience", after: w.meta?.audience ?? null, class: "public" },
                { field: "ownChannels", after: w.ownChannels, class: "public" },
                {
                  field: "dailyBudgetMinor",
                  after: w.meta?.dailyBudgetMinor ?? null,
                  class: "public",
                },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return made;
          }),
      );
      return detail(a, await mustLoad(a, id));
    }),
);

interface BoostPatchWire extends BoostInputWire {
  boostId: string;
  version: number;
}

/** `PATCH /marketing/boosts/:boostId` — replace a draft's words. `marketing.manage`. */
export const updateBoost = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/marketing/boosts/:boostId",
  },
  async (req: BoostPatchWire): Promise<BoostDetailWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      await requireBoost(a);
      const w = await checkInput(a, req);
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateBoost",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const b = await loadBoost(em, req.boostId);
            if (!b) throw notFound();
            if (b.state !== "draft")
              throw coded.failedPrecondition(
                "marketing_boost_not_a_draft",
                "Only a draft can be changed",
              );
            if (!(await updateBoostDraft(em, b.id, req.version, w))) throw reload();
            await recordAudit(a, a.tenantID, {
              action: "boost.updated",
              scopePath: rootOf(a),
              target: { type: "boost", id: b.id, label: w.name },
              changes: [
                {
                  field: "onMeta",
                  before: b.meta !== null,
                  after: w.meta !== null,
                  class: "public",
                },
                {
                  field: "audience",
                  before: b.meta?.audience ?? null,
                  after: w.meta?.audience ?? null,
                  class: "public",
                },
                {
                  field: "ownChannels",
                  before: b.ownChannels,
                  after: w.ownChannels,
                  class: "public",
                },
                {
                  field: "dailyBudgetMinor",
                  before: b.meta?.dailyBudgetMinor ?? null,
                  after: w.meta?.dailyBudgetMinor ?? null,
                  class: "public",
                },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return { ok: true };
          }),
      );
      return detail(a, await mustLoad(a, req.boostId));
    }),
);

interface TransitionWire extends Idem {
  boostId: string;
  version: number;
}

/**
 * `PUT /marketing/boosts/:boostId/submit` — ask for approval. The draft is checked again (the
 * switches, the connection, the dates, and that someone in the audience has opted in on the chosen
 * channels). `marketing.manage`.
 */
export const submitBoost = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/boosts/:boostId/submit",
  },
  async (req: TransitionWire): Promise<BoostDetailWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      await requireBoost(a);
      const b = await mustLoad(a, req.boostId);
      if (b.version !== req.version) throw reload();
      if (b.state !== "draft")
        throw coded.failedPrecondition(
          "marketing_boost_not_a_draft",
          "Only a draft can be sent for approval",
        );
      if (b.meta) {
        const currency = await requireMetaReady(a);
        if (currency !== b.meta.currency)
          throw coded.failedPrecondition(
            "marketing_boost_account_changed",
            "The ad account changed — edit the boost's budget and save it again",
          );
        await requirePictureConsent(a, b.meta.imageKey);
      }
      const problems = validateBoostDraft(
        {
          name: b.name,
          startsAt: b.startsAt,
          endsAt: b.endsAt,
          meta: b.meta,
          ownChannels: b.ownChannels,
        },
        new Date(),
      );
      if (problems[0]) throw coded.invalidArgument("marketing_boost_invalid_input", problems[0]);
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "submitBoost",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            if (b.ownChannels.length && b.ownAudience) {
              const ev = await evaluate(
                em,
                cleanFilters({ ...b.ownAudience, userIds: [] }),
                b.ownChannels,
                a,
              );
              if (ev.pairs.length === 0)
                throw coded.failedPrecondition(
                  "marketing_boost_no_one_opted_in",
                  "No one in this audience has opted in on the chosen channels",
                );
            }
            const moved = await moveBoost(em, b.id, ["draft"], "submitted", req.version, {
              submitted_by: fromPublicId("user", a.userID),
              submitted_at: new Date().toISOString(),
            });
            if (!moved) throw reload();
            await recordAudit(a, a.tenantID, {
              action: "boost.submitted",
              scopePath: rootOf(a),
              target: { type: "boost", id: b.id, label: b.name },
              changes: [{ field: "state", before: "draft", after: "submitted", class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
            return { ok: true };
          }),
      );
      return detail(a, await mustLoad(a, b.id));
    }),
);

/** `PUT /marketing/boosts/:boostId/return` — send a waiting boost back to its author. `marketing.approve`. */
export const returnBoost = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/boosts/:boostId/return",
  },
  async (req: TransitionWire): Promise<BoostDetailWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      requirePermission(a, "marketing.approve", null);
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "returnBoost",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const b = await loadBoost(em, req.boostId);
            if (!b) throw notFound();
            if (b.state !== "submitted")
              throw coded.failedPrecondition(
                "marketing_boost_not_waiting_for_approval",
                "This boost isn't waiting for approval",
              );
            if (
              !(await moveBoost(em, b.id, ["submitted"], "draft", req.version, {
                submitted_by: null,
                submitted_at: null,
              }))
            )
              throw reload();
            await recordAudit(a, a.tenantID, {
              action: "boost.returned",
              scopePath: rootOf(a),
              target: { type: "boost", id: b.id, label: b.name },
              changes: [{ field: "state", before: "submitted", after: "draft", class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
            return { ok: true };
          }),
      );
      return detail(a, await mustLoad(a, req.boostId));
    }),
);

/** `PUT /marketing/boosts/:boostId/cancel` — a draft or a waiting boost; nothing ran. `marketing.manage`. */
export const cancelBoost = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/boosts/:boostId/cancel",
  },
  async (req: TransitionWire): Promise<BoostDetailWire> =>
    guard(async () => {
      const a = me();
      manage(a);
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelBoost",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const b = await loadBoost(em, req.boostId);
            if (!b) throw notFound();
            if (b.state !== "draft" && b.state !== "submitted")
              throw coded.failedPrecondition(
                "marketing_boost_cannot_cancel_now",
                "Only a draft or a boost waiting for approval can be cancelled",
              );
            if (!(await moveBoost(em, b.id, ["draft", "submitted"], "cancelled", req.version)))
              throw reload();
            await recordAudit(a, a.tenantID, {
              action: "boost.cancelled",
              scopePath: rootOf(a),
              target: { type: "boost", id: b.id, label: b.name },
              changes: [{ field: "state", before: b.state, after: "cancelled", class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
            return { ok: true };
          }),
      );
      return detail(a, await mustLoad(a, req.boostId));
    }),
);

const notWaiting = () =>
  coded.failedPrecondition(
    "marketing_boost_not_waiting_for_approval",
    "This boost isn't waiting for approval",
  );

const anotherMember = () =>
  coded.permissionDenied(
    "marketing_boost_another_member_must_approve",
    "Your academy requires a second approver: another member must approve a boost you made or sent",
  );

/** The existing step-up refusal: the console's "Confirm it's you" dialog opens on its code. */
const stepUpRequired = () => coded.permissionDenied("step_up_required", STEP_UP_REQUIRED);

/** Postgres' answer when the step-up reference was already spent (migration 55's unique index). */
const stepUpSpent = (e: unknown): boolean =>
  e instanceof Error && e.message.includes("boosts_approval_step_up_once");

/**
 * Who may approve this boost now (domain `judgeBoostApproval`): the server's own reads of the
 * academy's setting and the session's step-up, never a request field. Returns the step-up to record,
 * and whether the approver made or sent the boost.
 */
async function approvalOrRefuse(
  a: Caller,
  b: BoostRecord,
): Promise<{ own: boolean; stepUp: StepUpReference | null }> {
  const stepUp = stepUpReference(a);
  const verdict = judgeBoostApproval({
    state: b.state,
    approver: a.userID,
    createdBy: b.createdBy,
    submittedBy: b.submittedBy,
    mayApprove: can(a, "marketing.approve", null),
    secondApproverRequired: await secondApproverRequired(a.tenantID),
    freshStepUp: stepUp !== null,
  });
  if (verdict.ok) return { own: verdict.own, stepUp };
  if (verdict.refusal === "not_waiting") throw notWaiting();
  if (verdict.refusal === "another_member") throw anotherMember();
  if (verdict.refusal === "step_up") throw stepUpRequired();
  throw coded.permissionDenied("missing_permission", "missing permission marketing.approve");
}

/**
 * Everything an approval needs before the claim, in order: the version the member saw, who may
 * approve (and whether a step-up is needed or the academy requires a second approver), the dates,
 * and for a Meta boost the ad account and the picture's consent.
 */
async function readyToApprove(
  a: Caller,
  b: BoostRecord,
  version: number,
): Promise<{ own: boolean; stepUp: StepUpReference | null }> {
  if (b.version !== version) throw reload();
  const approval = await approvalOrRefuse(a, b);
  if (Date.parse(b.endsAt) <= Date.now())
    throw coded.failedPrecondition(
      "marketing_boost_dates_passed",
      "This boost's end date has passed — send it back and pick new dates",
    );
  if (b.meta) {
    const problems = validateBoostMeta(b.meta);
    if (problems[0]) throw coded.invalidArgument("marketing_boost_invalid_input", problems[0]);
    const currency = await requireMetaReady(a);
    if (currency !== b.meta.currency)
      throw coded.failedPrecondition(
        "marketing_boost_account_changed",
        "The ad account changed — send the boost back to edit its budget",
      );
    await requirePictureConsent(a, b.meta.imageKey);
  }
  return approval;
}

/**
 * `PUT /marketing/boosts/:boostId/approve` — `marketing.approve`. A member who neither made nor sent
 * the boost approves it as before; the member who made or sent it only after a step-up (a fresh
 * second factor, `step_up_required` otherwise), never while the academy requires a second approver
 * (`marketing_boost_another_member_must_approve`). Claims the boost (submitted → launching, once),
 * makes the advert in the academy's ad account and the own-channel campaign, then → active. Audited
 * (`boost.approved`: the approver, the moment and the step-up's reference, moment and way). A Meta
 * refusal leaves it `failed` with the reason (nothing half-made spends: meta-ads-graph.ts deletes
 * what it made). A repeat with the same Idempotency-Key replays the answer (the boost as it is now);
 * another key on a boost already approved is refused as stale.
 */
export const approveBoost = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/boosts/:boostId/approve",
  },
  async (req: TransitionWire): Promise<BoostDetailWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      requirePermission(a, "marketing.approve", null);
      await requireBoost(a);
      const b = await mustLoad(a, req.boostId);
      // The role and the boost's academy are checked above; the version, state, step-up, dates,
      // ad account and consent checks run inside, so a repeat with the same key replays this
      // member's own answer (approving moved the version on twice: launching, then active) instead
      // of being refused as stale. A first request, or one with another key, runs every check
      // before the claim; a refused request stores nothing, so its retry runs them again.
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "approveBoost",
          key: req.idempotencyKey,
        },
        async () => {
          const { own: selfApproval, stepUp } = await readyToApprove(a, b, req.version);
          // An own approval asks the setting once more just before the claim (it may have been
          // turned on during the checks above); the step-up's reference is spent by the claim itself.
          if (selfApproval && (await secondApproverRequired(a.tenantID))) throw anotherMember();
          const approvedAt = new Date().toISOString();
          const claimed = await inTenant(a, async (em) => {
            let ok: boolean;
            try {
              ok = await moveBoost(em, b.id, ["submitted"], "launching", req.version, {
                approved_by: fromPublicId("user", a.userID),
                approved_at: approvedAt,
                approval_step_up: selfApproval ? (stepUp?.id ?? null) : null,
              });
            } catch (e) {
              // This step-up already approved another boost: each own approval needs its own.
              if (stepUpSpent(e)) throw stepUpRequired();
              throw e;
            }
            if (!ok) return false;
            await recordAudit(a, a.tenantID, {
              action: "boost.approved",
              scopePath: rootOf(a),
              target: { type: "boost", id: b.id, label: b.name },
              changes: [
                { field: "state", before: "submitted", after: "launching", class: "public" },
                { field: "approvedAt", after: approvedAt, class: "public" },
                {
                  field: "approval",
                  after: selfApproval ? "own_after_step_up" : "another_member",
                  class: "public",
                },
                { field: "stepUpId", after: stepUp?.id ?? null, class: "public" },
                { field: "stepUpAt", after: stepUp?.at ?? null, class: "public" },
                { field: "stepUpWay", after: stepUp?.way ?? null, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return true;
          });
          if (!claimed) throw reload();
          const launched = await launchOnMeta(a.tenantID, b);
          // A disconnect or a switch going off stopped the launch before its advert was switched on
          // (what Meta made was deleted). A stop usually failed the boost already; when the switch-on
          // was refused with no stop to move the row (the connection changed under the launch), it
          // is moved here, at once, instead of waiting for the hourly stuck check.
          if (!launched.ok && launched.reason === "stopped") {
            const why = "The launch stopped before it finished";
            const failed = await inTenant(a, (em) =>
              moveBoost(em, b.id, ["launching"], "failed", null, { failure_reason: why }),
            );
            if (failed)
              await recordAudit(a, a.tenantID, {
                action: "boost.failed",
                scopePath: rootOf(a),
                target: { type: "boost", id: b.id, label: b.name },
                changes: [
                  { field: "state", before: "launching", after: "failed", class: "public" },
                ],
                reason: why,
                idempotencyKey: req.idempotencyKey,
              });
            throw reload();
          }
          if (!launched.ok) {
            const why =
              launched.reason === "reconnect"
                ? "Meta access ended: connect the ad account again"
                : launched.reason === "picture"
                  ? "The picture's photo consent no longer covers advertising, or the picture was removed: choose another picture"
                  : launched.reason === "audience"
                    ? "Pick who sees the advert, then send the boost again"
                    : "Meta refused the advert: check the ad account in Meta and try again";
            await inTenant(a, (em) =>
              moveBoost(em, b.id, ["launching"], "failed", null, { failure_reason: why }),
            );
            await recordAudit(a, a.tenantID, {
              action: "boost.failed",
              scopePath: rootOf(a),
              target: { type: "boost", id: b.id, label: b.name },
              changes: [{ field: "state", before: "launching", after: "failed", class: "public" }],
              reason: why,
              idempotencyKey: req.idempotencyKey,
            });
            return { ok: false };
          }
          // Active first: a disconnect, a switch going off or the hourly check may have stopped the
          // launch meanwhile (launching → failed). Then the advert just made must not run, and no
          // message to members is scheduled.
          const activated = await inTenant(a, (em) =>
            moveBoost(em, b.id, ["launching"], "active", null, {
              launched_at: new Date().toISOString(),
              meta_ad_account_id: launched.meta?.accountId ?? null,
              meta_campaign_id: launched.meta?.campaignId ?? null,
              meta_adset_id: launched.meta?.adSetId ?? null,
              meta_creative_id: launched.meta?.creativeId ?? null,
              meta_ad_id: launched.meta?.adId ?? null,
            }),
          );
          if (!activated) {
            // With the token the launch holds: a disconnect may have purged the stored one.
            await launched.stop().catch((e: unknown) =>
              warn("boost stopped while launching: pause on meta failed", {
                error: e instanceof Error ? e.name : "unknown",
              }),
            );
            throw reload();
          }
          let own: { campaignId: string | null; recipients: number } = {
            campaignId: null,
            recipients: 0,
          };
          let ownProblem: string | null = null;
          try {
            own = await inTenant(a, (em) =>
              createOwnCampaign(em, a, { ...b, approvedBy: a.userID }),
            );
          } catch (e) {
            ownProblem = "The message to your members could not be scheduled";
            warn("boost own-channel campaign failed", {
              error: e instanceof Error ? e.name : "unknown",
            });
          }
          if (own.campaignId || ownProblem)
            await inTenant(a, (em) => attachOwnCampaign(em, b.id, own.campaignId, ownProblem));
          await recordAudit(a, a.tenantID, {
            action: "boost.launched",
            scopePath: rootOf(a),
            target: { type: "boost", id: b.id, label: b.name },
            changes: [
              { field: "state", before: "launching", after: "active", class: "public" },
              { field: "onMeta", after: launched.meta !== null, class: "public" },
              { field: "ownRecipients", after: own.recipients, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          if (own.campaignId) await kickDispatch(a.tenantID);
          return { ok: true };
        },
      );
      return detail(a, await mustLoad(a, b.id));
    }),
);

/** Stop the advert on Meta, answering the member's refusals in words. */
async function setOnMetaOrRefuse(
  a: Caller,
  b: BoostRecord,
  status: "ACTIVE" | "PAUSED" | "ARCHIVED",
): Promise<void> {
  try {
    await setBoostOnMeta(a.tenantID, b, status);
  } catch (e) {
    if (e instanceof MetaReconnectRequired) throw reconnect();
    if (e instanceof BoostAccountChanged) throw accountChanged();
    warn("boost status on meta failed", { status, error: e instanceof Error ? e.name : "unknown" });
    throw metaUnreachable();
  }
}

/**
 * `PUT /marketing/boosts/:boostId/pause` — stop the advert spending. Never gated by a switch or the
 * add-on: an academy can always stop. `marketing.manage`.
 */
export const pauseBoost = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/boosts/:boostId/pause",
  },
  async (req: TransitionWire): Promise<BoostDetailWire> =>
    guard(async () => {
      const a = me();
      manage(a);
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "pauseBoost",
          key: req.idempotencyKey,
        },
        async () => {
          const b = await mustLoad(a, req.boostId);
          if (b.version !== req.version) throw reload();
          if (b.state !== "active")
            throw coded.failedPrecondition(
              "marketing_boost_cannot_pause_now",
              "Only a running boost can be paused",
            );
          await setOnMetaOrRefuse(a, b, "PAUSED");
          const moved = await inTenant(a, (em) =>
            moveBoost(em, b.id, ["active"], "paused", req.version, {
              pause_reason: "member",
              paused_by: fromPublicId("user", a.userID),
              paused_at: new Date().toISOString(),
            }),
          );
          if (!moved) throw reload();
          await recordAudit(a, a.tenantID, {
            action: "boost.paused",
            scopePath: rootOf(a),
            target: { type: "boost", id: b.id, label: b.name },
            changes: [{ field: "state", before: "active", after: "paused", class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return { ok: true };
        },
      );
      return detail(a, await mustLoad(a, req.boostId));
    }),
);

/**
 * `PUT /marketing/boosts/:boostId/resume` — run a paused boost again. Every switch is asked again
 * (Boost, the connector, the add-on, a ready connection). `marketing.manage`.
 */
export const resumeBoost = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/boosts/:boostId/resume",
  },
  async (req: TransitionWire): Promise<BoostDetailWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      await requireBoost(a);
      const b = await mustLoad(a, req.boostId);
      if (b.version !== req.version) throw reload();
      if (b.state !== "paused")
        throw coded.failedPrecondition(
          "marketing_boost_cannot_resume_now",
          "Only a paused boost can run again",
        );
      if (Date.parse(b.endsAt) <= Date.now())
        throw coded.failedPrecondition(
          "marketing_boost_dates_passed",
          "This boost's end date has passed",
        );
      if (b.meta) {
        const currency = await requireMetaReady(a);
        if (currency !== b.meta.currency) throw accountChanged();
        // Paused because a family took the consent back, or not: it runs again only while every
        // tagged athlete is covered now.
        await requirePictureConsent(a, b.meta.imageKey);
      }
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "resumeBoost",
          key: req.idempotencyKey,
        },
        async () => {
          await setOnMetaOrRefuse(a, b, "ACTIVE");
          const moved = await inTenant(a, (em) =>
            moveBoost(em, b.id, ["paused"], "active", req.version, {
              pause_reason: null,
              paused_by: null,
              paused_at: null,
            }),
          );
          if (!moved) throw reload();
          await recordAudit(a, a.tenantID, {
            action: "boost.resumed",
            scopePath: rootOf(a),
            target: { type: "boost", id: b.id, label: b.name },
            changes: [{ field: "state", before: "paused", after: "active", class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return { ok: true };
        },
      );
      return detail(a, await mustLoad(a, req.boostId));
    }),
);

/** `PUT /marketing/boosts/:boostId/end` — end a running or paused boost for good. `marketing.manage`. */
export const endBoost = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/boosts/:boostId/end",
  },
  async (req: TransitionWire): Promise<BoostDetailWire> =>
    guard(async () => {
      const a = me();
      manage(a);
      await idempotent(
        idempotencyStore,
        { tenant: a.tenantID, actor: idempotencyActor(a), op: "endBoost", key: req.idempotencyKey },
        async () => {
          const b = await mustLoad(a, req.boostId);
          if (b.version !== req.version) throw reload();
          if (b.state !== "active" && b.state !== "paused")
            throw coded.failedPrecondition(
              "marketing_boost_cannot_end_now",
              "Only a running or paused boost can end",
            );
          // A paused advert spends nothing; archiving it is tidiness, so only a running one must answer.
          if (b.state === "active") await setOnMetaOrRefuse(a, b, "ARCHIVED");
          else await setBoostOnMeta(a.tenantID, b, "ARCHIVED").catch(() => undefined);
          const fresh = await refreshResults(a.tenantID, b);
          const moved = await inTenant(a, (em) =>
            moveBoost(em, b.id, ["active", "paused"], "ended", req.version, {
              ended_at: new Date().toISOString(),
            }),
          );
          if (!moved) throw reload();
          await recordAudit(a, a.tenantID, {
            action: "boost.ended",
            scopePath: rootOf(a),
            target: { type: "boost", id: b.id, label: b.name },
            changes: [
              { field: "state", before: b.state, after: "ended", class: "public" },
              { field: "spendMinor", after: fresh.spendMinor, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return { ok: true };
        },
      );
      return detail(a, await mustLoad(a, req.boostId));
    }),
);

// --- the hourly check --------------------------------------------------------------------------------

/**
 * `POST /internal/marketing/boost-sync` — the hourly check (cron below): every academy with a
 * running boost; and the OAuth state sweep. Internal.
 */
export const runBoostSync = api(
  { expose: false, method: "POST", path: "/internal/marketing/boost-sync" },
  async (): Promise<{ academies: number; statesSwept: number }> => {
    let academies = 0;
    // Every academy, the demo ones too: this check only stops, ends and counts.
    for (const tenantId of await knownTenants()) {
      try {
        await syncTenantBoosts(tenantId);
        academies++;
      } catch (e) {
        warn("boost sync failed for an academy", {
          error: e instanceof Error ? e.name : "unknown",
        });
      }
    }
    const statesSwept = await sweepMetaStates();
    return { academies, statesSwept };
  },
);
