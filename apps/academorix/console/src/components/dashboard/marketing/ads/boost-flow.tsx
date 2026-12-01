import type { BoostPicture, MetaAdsView } from "@academorix/api";
import {
  useApproveBoost,
  useBoostPictures,
  useCreateBoost,
  useMe,
  useMetaAdsConnection,
  useSubmitBoost,
} from "@academorix/api/react";
import { BOOST_LIMITS, formatMoney, isBoostPromote, type BoostPromote } from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { CircleCheck, CircleXmark, Lock, Picture } from "@gravity-ui/icons";
import { Description, Label, Radio, RadioGroup } from "@heroui/react";
import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router";

import { Notice } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { siteOrigin } from "@/components/website/website-model";
import { useT } from "@/components/i18n/i18n";

import { Field, type FieldValue } from "../../crud";
import { academyToday } from "../../datetime";
import { CreateFlow, defineCreateFlow } from "../../flows";
import type { StepRenderProps } from "../../flows/types";
import { formatDate, formatNumber } from "../../format";
import { useStructure } from "../../refine";
import { ToneChip } from "../../tone-chip";
import { useMarketingPolicy, zonedWallToIso } from "../shared";
import {
  AUDIENCE_AGE_FLOOR,
  PROMOTE_OPTIONS,
  approvalWording,
  audienceChoices,
  audienceProblems,
  chosenAudience,
  budgetProblems,
  emptyBoostFlow,
  flowDays,
  mayStartBoost,
  pictureBlock,
  pictureGate,
  promoteProblems,
  toBoostInput,
  type ApprovalWording,
  type BoostFlowValues,
} from "./ads-model";
import { useOwnApproval } from "./approve-own";
import { BoostPreview } from "./boost-preview";

/*
 * New boost (boards BoostFlowP1, BoostFlowP2): the 760 px drawer over Ads, its own chunk. Four
 * steps and the review: what to promote and its words, the picture (the photo-consent gate: a
 * picture any tagged athlete's consent doesn't cover can't go on), the audience (who sees it: exactly
 * the server's audiences, `boostAudiences`, parents or adults nearby, never one the console makes up;
 * an area around a venue; and the locked under-18 row: every audience starts at 18, never an option),
 * then the total budget and the dates. The live preview beside the drawer draws the advert as it
 * is typed (`boost-preview.tsx`; a Preview segment on narrow screens). The last step follows the
 * server's `boostApproval` for this member (round 2): when they may approve what they send, it says
 * "You submit it, so you approve it" and the button is "Approve and send to Meta" (the boost is made,
 * sent, and approved after "Confirm it's you"; cancelling that leaves it waiting for approval);
 * while the academy requires a second approver, or the member can't approve, it is sent for approval
 * and another member approves it. The academy pays Meta from its own ad account; Academorix never
 * holds ad money.
 */

type Translate = ReturnType<typeof useT>;

interface Venue {
  id: string;
  name: string;
  place: { lat: number; lng: number } | null;
}

interface FlowData {
  meta: MetaAdsView;
  /** The member's own name, for "<name> approves <amount>" (board BoostFlowP2). */
  approverName: string;
  currency: string;
  pictures: readonly BoostPicture[];
  venues: readonly Venue[];
  timeZone: string;
}

type Step = StepRenderProps<BoostFlowValues, FlowData>;

const text = (v: FieldValue): string => (typeof v === "string" ? v : "");
const amount = (v: FieldValue): number | null => (typeof v === "number" ? v : null);

/** The academy's website address, the advert's link to start from (its own page). */
function siteLink(slug: string | null | undefined): string {
  const apex: unknown = import.meta.env.VITE_SITES_APEX;
  const origin = siteOrigin(slug, typeof apex === "string" ? apex : null, null);
  return origin ? `${origin}/` : "https://";
}

// --- step 1: what to promote ----------------------------------------------------------------------

function PromoteStep({ values: v, set, errors, showErrors }: Step) {
  const t = useT();
  const err = (k: string) => (showErrors ? errors[k] : undefined);
  return (
    <div className="space-y-5">
      <RadioGroup
        aria-label={t("marketing.ads.flow.promoteQuestion")}
        className="grid gap-2 sm:grid-cols-2"
        value={v.promote || null}
        onChange={(next) => {
          const hit = PROMOTE_OPTIONS.find((p) => p === next);
          if (hit) set("promote", hit);
        }}
      >
        <Label className="type-small font-semibold sm:col-span-2">
          {t("marketing.ads.flow.promoteQuestion")}
        </Label>
        {PROMOTE_OPTIONS.map((p: BoostPromote) => (
          <Radio className="mt-0! min-w-0" key={p} value={p}>
            <Radio.Content className="flex w-full cursor-pointer items-start gap-3 rounded-surface border border-separator p-3 transition-colors data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft">
              <Radio.Control className="mt-0.5">
                <Radio.Indicator />
              </Radio.Control>
              <span className="min-w-0">
                <Label className="type-small font-semibold">
                  {t(`marketing.ads.promote.${p}`)}
                </Label>
                <Description className="type-caption text-muted">
                  {t(`marketing.ads.flow.promoteHint.${p}`)}
                </Description>
              </span>
            </Radio.Content>
          </Radio>
        ))}
      </RadioGroup>
      {err("promote") ? (
        <p className="type-small text-danger" role="alert">
          {err("promote")}
        </p>
      ) : null}
      <Field
        error={err("name")}
        field={{
          name: "name",
          label: t("marketing.ads.flow.name"),
          kind: "text",
          required: true,
          description: t("marketing.ads.flow.nameHint"),
        }}
        value={v.name}
        onBlur={() => undefined}
        onChange={(x) => set("name", text(x))}
      />
      <Field
        error={err("headline")}
        field={{
          name: "headline",
          label: t("marketing.ads.flow.headline"),
          kind: "text",
          required: true,
          description: t("marketing.ads.flow.headlineHint", {
            count: v.headline.trim().length,
            max: BOOST_LIMITS.headlineMax,
          }),
        }}
        value={v.headline}
        onBlur={() => undefined}
        onChange={(x) => set("headline", text(x))}
      />
      <Field
        error={err("primaryText")}
        field={{
          name: "primaryText",
          label: t("marketing.ads.flow.text"),
          kind: "textarea",
          required: true,
          description: t("marketing.ads.flow.textHint"),
        }}
        value={v.primaryText}
        onBlur={() => undefined}
        onChange={(x) => set("primaryText", text(x))}
      />
      <Field
        error={err("link")}
        field={{
          name: "link",
          label: t("marketing.ads.flow.link"),
          kind: "text",
          required: true,
          description: t("marketing.ads.flow.linkHint"),
        }}
        value={v.link}
        onBlur={() => undefined}
        onChange={(x) => set("link", text(x))}
      />
    </div>
  );
}

// --- step 2: the picture and its consent gate -----------------------------------------------------

function PictureStep({ values: v, data, set }: Step) {
  const t = useT();
  const chosen = data.pictures.find((p) => p.key === v.imageKey) ?? null;
  const gate = pictureGate(chosen);
  return (
    <div className="space-y-4">
      <RadioGroup
        aria-label={t("marketing.ads.flow.pictureTitle")}
        className="grid grid-cols-2 gap-2 sm:grid-cols-3"
        value={v.imageKey || "none"}
        onChange={(next) => set("imageKey", next === "none" ? "" : String(next))}
      >
        <Radio className="mt-0! min-w-0" value="none">
          <Radio.Content className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-surface border border-separator p-3 transition-colors data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft">
            <Picture aria-hidden className="size-6 text-muted" />
            <span className="flex items-center gap-1.5">
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <span className="type-caption font-medium">
                {t("marketing.ads.flow.pictureNone")}
              </span>
            </span>
          </Radio.Content>
        </Radio>
        {data.pictures.map((p, i) => {
          const g = pictureGate(p);
          return (
            <Radio className="mt-0! min-w-0" key={p.key} value={p.key}>
              <Radio.Content className="flex w-full cursor-pointer flex-col gap-2 rounded-surface border border-separator p-2 transition-colors data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft">
                {p.url ? (
                  <img
                    alt={t("marketing.ads.flow.pictureAlt", { n: i + 1 })}
                    className="aspect-[4/3] w-full rounded-control object-cover"
                    src={p.url}
                  />
                ) : (
                  <span className="grid aspect-[4/3] w-full place-items-center rounded-control bg-surface-secondary">
                    <Picture aria-hidden className="size-6 text-muted" />
                  </span>
                )}
                <span className="flex items-center gap-1.5">
                  <Radio.Control>
                    <Radio.Indicator />
                  </Radio.Control>
                  <ToneChip
                    icon={g.ok ? CircleCheck : CircleXmark}
                    label={
                      g.ok
                        ? t("marketing.ads.flow.pictureAllCovered")
                        : t("marketing.ads.flow.pictureNotCovered", { count: g.blocked.length })
                    }
                    tone={g.ok ? "success" : "danger"}
                  />
                </span>
              </Radio.Content>
            </Radio>
          );
        })}
      </RadioGroup>
      {data.pictures.length === 0 ? (
        <p className="type-small text-muted">{t("marketing.ads.flow.pictureEmpty")}</p>
      ) : null}
      {chosen ? (
        <section
          aria-label={t("marketing.ads.flow.pictureCheck")}
          className="space-y-2 rounded-surface border border-separator p-3"
        >
          <h3 className="type-small font-semibold">{t("marketing.ads.flow.pictureCheck")}</h3>
          {chosen.athletes.length === 0 ? (
            <p className="type-small text-muted">{t("marketing.ads.flow.pictureNobody")}</p>
          ) : (
            <ul className="divide-y divide-separator">
              {chosen.athletes.map((a) => (
                <li className="flex items-center justify-between gap-3 py-2" key={a.id}>
                  <span className="type-small" dir="auto">
                    {a.name}
                  </span>
                  <ToneChip
                    icon={a.covered ? CircleCheck : CircleXmark}
                    label={
                      a.covered
                        ? t("marketing.ads.flow.pictureCovered")
                        : t("marketing.ads.flow.pictureNotCoveredOne")
                    }
                    tone={a.covered ? "success" : "danger"}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
      {/* Continue is disabled while this shows (round 2, D3): the notice is its reason in words. */}
      {v.imageKey && (!chosen || !gate.ok) ? (
        <Notice kind="danger" role="alert">
          {!chosen || gate.gone
            ? t("marketing.ads.flow.pictureGone")
            : gate.blocked.length
              ? t("marketing.ads.flow.pictureBlocked", { names: gate.blocked.join(", ") })
              : t("marketing.ads.flow.pictureRefused")}
        </Notice>
      ) : null}
    </div>
  );
}

// --- step 3: the audience, with the locked under-18 row --------------------------------------------

function AudienceStep({ values: v, data, set, errors, showErrors }: Step) {
  const t = useT();
  const placed = data.venues.filter((x) => x.place);
  // Exactly the server's audiences (round 2): the step words them and offers no other.
  const choices = audienceChoices(data.meta.boostAudiences);
  const err = (k: string) => (showErrors ? errors[k] : undefined);
  return (
    <div className="space-y-4">
      <p className="type-small font-semibold">{t("marketing.ads.flow.audienceQuestion")}</p>
      {choices.length === 0 ? (
        <Notice kind="warning">{t("marketing.ads.flow.noAudience")}</Notice>
      ) : (
        <RadioGroup
          aria-label={t("marketing.ads.flow.audienceWho")}
          className="grid gap-2 sm:grid-cols-2"
          value={chosenAudience(v.audience, choices)}
          onChange={(next) => {
            const hit = chosenAudience(next, choices);
            if (hit) set("audience", hit);
          }}
        >
          <Label className="type-small font-semibold sm:col-span-2">
            {t("marketing.ads.flow.audienceWho")}
          </Label>
          {choices.map((c) => (
            <Radio className="mt-0! min-w-0" key={c.id} value={c.id}>
              <Radio.Content className="flex w-full cursor-pointer items-start gap-3 rounded-surface border border-separator p-3 transition-colors data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft">
                <Radio.Control className="mt-0.5">
                  <Radio.Indicator />
                </Radio.Control>
                <span className="min-w-0">
                  <Label className="type-small font-semibold">
                    {t(`marketing.ads.audience.${c.id}`)}
                  </Label>
                  <Description className="type-caption text-muted">
                    {t(`marketing.ads.flow.audienceHint.${c.id}`, { age: c.ageMin })}
                  </Description>
                </span>
              </Radio.Content>
            </Radio>
          ))}
        </RadioGroup>
      )}
      {err("audience") ? (
        <p className="type-small text-danger" role="alert">
          {err("audience")}
        </p>
      ) : null}
      <p className="type-caption text-muted">{t("marketing.ads.flow.audienceNoList")}</p>
      {placed.length === 0 ? (
        <Notice kind="warning">{t("marketing.ads.flow.noVenue")}</Notice>
      ) : null}
      <Field
        error={err("venue")}
        field={{
          name: "venue",
          label: t("marketing.ads.flow.venue"),
          kind: "select",
          required: true,
          description: t("marketing.ads.flow.venueHint"),
          options: placed.map((x) => ({ id: x.id, label: x.name })),
        }}
        value={v.venue || null}
        onBlur={() => undefined}
        onChange={(x) => set("venue", text(x))}
      />
      <Field
        error={err("radiusKm")}
        field={{
          name: "radiusKm",
          label: t("marketing.ads.flow.radius"),
          kind: "number",
          min: BOOST_LIMITS.radiusKmMin,
          max: BOOST_LIMITS.radiusKmMax,
          required: true,
          description: t("marketing.ads.flow.radiusHint", {
            min: BOOST_LIMITS.radiusKmMin,
            max: BOOST_LIMITS.radiusKmMax,
          }),
        }}
        value={v.radiusKm}
        onBlur={() => undefined}
        onChange={(x) => set("radiusKm", amount(x))}
      />
      <div
        aria-label={t("marketing.ads.flow.under18Title", { age: AUDIENCE_AGE_FLOOR })}
        className="flex items-start gap-3 rounded-surface border border-separator bg-surface-secondary p-3"
        role="group"
      >
        <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
        <span className="min-w-0 flex-1">
          <span className="type-small block font-semibold">
            {t("marketing.ads.flow.under18Title", { age: AUDIENCE_AGE_FLOOR })}
          </span>
          <span className="type-small block text-muted">
            {t("marketing.ads.flow.under18Body", { age: AUDIENCE_AGE_FLOOR })}
          </span>
        </span>
        <ToneChip icon={Lock} label={t("marketing.ads.rules.chip")} tone="default" />
      </div>
    </div>
  );
}

// --- the approval, as the server answers it -----------------------------------------------------------

/** "You submit it, so you approve it", or who approves instead (ads-model `approvalWording`). */
function approvalText(
  t: Translate,
  wording: ApprovalWording,
  name: string,
  total: string,
): { title: string; body: string } {
  if (wording === "self")
    return {
      title: t("marketing.ads.flow.selfTitle"),
      body: t("marketing.ads.flow.selfBody", { name, amount: total }),
    };
  return {
    title: t("marketing.ads.detail.approval"),
    body:
      wording === "second_approver"
        ? t("marketing.ads.detail.approveNote")
        : t("marketing.ads.detail.approveNoteApprover"),
  };
}

function ApprovalNote({ data, totalMinor }: { data: FlowData; totalMinor: number | null }) {
  const t = useT();
  const words = approvalText(
    t,
    approvalWording(data.meta.boostApproval),
    data.approverName,
    formatMoney({ amountMinor: totalMinor ?? 0, currency: data.currency }),
  );
  return (
    <Notice kind="info">
      <span className="grid gap-1">
        <b className="font-semibold">{words.title}</b>
        <span>{words.body}</span>
      </span>
    </Notice>
  );
}

// --- step 4: budget and dates -----------------------------------------------------------------------

function BudgetStep({ values: v, data, set, errors, showErrors }: Step) {
  const t = useT();
  const err = (k: string) => (showErrors ? errors[k] : undefined);
  const days = flowDays(v.startsOn, v.endsOn);
  const perDay = v.totalMinor !== null && days > 0 ? Math.floor(v.totalMinor / days) : null;
  return (
    <div className="space-y-4">
      <Field
        error={err("totalMinor")}
        field={{
          name: "totalMinor",
          label: t("marketing.ads.flow.total"),
          kind: "money",
          currency: data.currency,
          required: true,
          description:
            perDay !== null
              ? t("marketing.ads.flow.totalHint", {
                  perDay: formatMoney({ amountMinor: perDay, currency: data.currency }),
                  days,
                })
              : t("marketing.ads.flow.totalHintEmpty"),
        }}
        value={v.totalMinor}
        onBlur={() => undefined}
        onChange={(x) => set("totalMinor", amount(x))}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          error={err("startsOn")}
          field={{
            name: "startsOn",
            label: t("marketing.ads.flow.starts"),
            kind: "date",
            required: true,
          }}
          value={v.startsOn}
          onBlur={() => undefined}
          onChange={(x) => set("startsOn", text(x))}
        />
        <Field
          error={err("endsOn")}
          field={{
            name: "endsOn",
            label: t("marketing.ads.flow.ends"),
            kind: "date",
            required: true,
          }}
          value={v.endsOn}
          onBlur={() => undefined}
          onChange={(x) => set("endsOn", text(x))}
        />
      </div>
      <div className="space-y-3 rounded-surface border border-separator p-3">
        <p className="type-small font-semibold">{t("marketing.ads.flow.paidTitle")}</p>
        <p className="type-small text-muted">
          {t("marketing.ads.flow.paidBody", {
            account: data.meta.adAccount
              ? `${data.meta.adAccount.name} · ${data.meta.adAccount.maskedId}`
              : "",
          })}
        </p>
        <p className="type-small font-semibold">{t("marketing.ads.flow.neverHolds")}</p>
        <p className="type-small text-muted">{t("marketing.ads.flow.neverHoldsBody")}</p>
      </div>
      <ApprovalNote data={data} totalMinor={v.totalMinor} />
    </div>
  );
}

// --- the flow ---------------------------------------------------------------------------------------

function boostFlow(t: Translate, wording: ApprovalWording) {
  return defineCreateFlow<BoostFlowValues, FlowData>({
    id: "m10.boost",
    resource: "boosts",
    tier: "drawer",
    size: "lg",
    module: "M10",
    title: t("marketing.ads.flow.title"),
    description: t("marketing.ads.flow.description"),
    submitLabel:
      wording === "self" ? t("marketing.ads.action.approve") : t("marketing.ads.flow.submit"),
    review: true,
    initialValues: () => emptyBoostFlow("https://"),
    steps: [
      {
        id: "promote",
        title: t("marketing.ads.flow.step.promote"),
        render: (p) => <PromoteStep {...p} />,
        validate: (v) => {
          const e: Record<string, string> = {};
          for (const f of promoteProblems(v)) e[f] = t(`marketing.ads.flow.error.${f}`);
          return e;
        },
        summarize: (v) => [
          {
            label: t("marketing.ads.detail.promote"),
            value: isBoostPromote(v.promote) ? t(`marketing.ads.promote.${v.promote}`) : "",
          },
          { label: t("marketing.ads.flow.name"), value: v.name },
          { label: t("marketing.ads.flow.headline"), value: v.headline },
          { label: t("marketing.ads.flow.text"), value: v.primaryText },
          { label: t("marketing.ads.flow.link"), value: v.link },
        ],
      },
      {
        id: "picture",
        title: t("marketing.ads.flow.step.picture"),
        render: (p) => <PictureStep {...p} />,
        validate: (v, d): Record<string, string> => {
          const chosen = d.pictures.find((p) => p.key === v.imageKey) ?? null;
          if (v.imageKey && !chosen) return { imageKey: t("marketing.ads.flow.pictureGone") };
          return pictureGate(chosen).ok ? {} : { imageKey: t("marketing.ads.flow.error.picture") };
        },
        // Continue waits while the picture can't go in an ad (round 2, D3), with the reason.
        blocked: (v, d) => {
          const why = pictureBlock(v.imageKey, d.pictures);
          return why ? t(`marketing.ads.flow.continueBlocked.${why}`) : null;
        },
        summarize: (v) => [
          {
            label: t("marketing.ads.detail.picture"),
            value: v.imageKey
              ? t("marketing.ads.detail.pictureOk")
              : t("marketing.ads.detail.noPicture"),
          },
        ],
      },
      {
        id: "audience",
        title: t("marketing.ads.flow.step.audience"),
        render: (p) => <AudienceStep {...p} />,
        validate: (v, d) => {
          const e: Record<string, string> = {};
          const placed = (id: string) => d.venues.some((x) => x.id === id && x.place);
          const choices = audienceChoices(d.meta.boostAudiences);
          for (const f of audienceProblems(v, placed, choices)) {
            if (f === "audience") e.audience = t("marketing.ads.flow.error.audience");
            else if (f === "venue") e.venue = t("marketing.ads.flow.error.venue");
            else
              e.radiusKm = t("marketing.ads.flow.error.radius", {
                min: BOOST_LIMITS.radiusKmMin,
                max: BOOST_LIMITS.radiusKmMax,
              });
          }
          return e;
        },
        summarize: (v, d) => {
          const who = chosenAudience(v.audience, audienceChoices(d.meta.boostAudiences));
          return [
            {
              label: t("marketing.ads.flow.audienceWho"),
              value: who
                ? t(`marketing.ads.audience.${who}`)
                : t("marketing.ads.detail.audienceNotChosen"),
            },
            {
              label: t("marketing.ads.detail.audience"),
              value: t("marketing.ads.flow.audienceSummary", {
                venue: d.venues.find((x) => x.id === v.venue)?.name ?? "",
                km: formatNumber(v.radiusKm ?? 0),
                age: AUDIENCE_AGE_FLOOR,
              }),
            },
          ];
        },
      },
      {
        id: "budget",
        title: t("marketing.ads.flow.step.budget"),
        render: (p) => <BudgetStep {...p} />,
        validate: (v, d) => {
          const e: Record<string, string> = {};
          const limits = {
            min: formatNumber(BOOST_LIMITS.dailyBudgetMinMajor),
            max: formatNumber(BOOST_LIMITS.dailyBudgetMaxMajor),
            currency: d.currency,
          };
          for (const f of budgetProblems(v, academyToday(), d.currency)) {
            if (f === "total") e.totalMinor = t("marketing.ads.flow.error.total");
            else if (f === "dailyLow")
              e.totalMinor = t("marketing.ads.flow.error.dailyLow", limits);
            else if (f === "dailyHigh")
              e.totalMinor = t("marketing.ads.flow.error.dailyHigh", limits);
            else if (f === "dates") e.startsOn = t("marketing.ads.flow.error.dates");
            else if (f === "startPast") e.startsOn = t("marketing.ads.flow.error.startPast");
            else if (f === "endBefore") e.endsOn = t("marketing.ads.flow.error.endBefore");
            else e.endsOn = t("marketing.ads.flow.error.tooLong", { max: BOOST_LIMITS.maxDays });
          }
          return e;
        },
        summarize: (v, d) => [
          {
            label: t("marketing.ads.detail.budget"),
            value: t("marketing.ads.flow.budgetSummary", {
              amount: formatMoney({ amountMinor: v.totalMinor ?? 0, currency: d.currency }),
              start: v.startsOn ? formatDate(v.startsOn) : "",
              end: v.endsOn ? formatDate(v.endsOn) : "",
            }),
          },
          { label: t("marketing.ads.detail.paidBy"), value: t("marketing.ads.detail.paidByValue") },
          {
            label: t("marketing.ads.detail.approval"),
            value: approvalText(
              t,
              wording,
              d.approverName,
              formatMoney({ amountMinor: v.totalMinor ?? 0, currency: d.currency }),
            ).body,
          },
        ],
      },
    ],
  });
}

/** `/marketing/ads/new` — the 760 px drawer over Ads. */
export function NewBoostRoute() {
  const t = useT();
  const navigate = useNavigate();
  const { tenant } = useTenant();
  const policy = useMarketingPolicy();
  const meta = useMetaAdsConnection();
  const ready = !!meta.data && mayStartBoost(meta.data);
  const pictures = useBoostPictures({ enabled: ready });
  const structure = useStructure();
  const create = useCreateBoost();
  const submit = useSubmitBoost();
  const approve = useApproveBoost();
  const own = useOwnApproval();
  const me = useMe();
  const link = siteLink(tenant?.slug);
  // The server's answer for this member; until it is read, the boost is only sent for approval.
  const wording: ApprovalWording = meta.data
    ? approvalWording(meta.data.boostApproval)
    : "second_approver";
  const flow = useMemo(() => {
    const f = boostFlow(t, wording);
    return { ...f, initialValues: () => emptyBoostFlow(link) };
  }, [t, link, wording]);
  const user = me.data?.user;
  const approverName = user ? `${user.firstName} ${user.lastName}`.trim() : "";

  // Nothing to boost from yet (Boost off, or no ad account chosen): back to Channels, said once.
  useEffect(() => {
    if (meta.data && !ready) {
      notify.warning(t("marketing.ads.flow.connectFirst"));
      void navigate("/marketing/ads?tab=channels", { replace: true });
    }
  }, [meta.data, ready, navigate, t]);

  const venues: readonly Venue[] = useMemo(
    () =>
      (structure.data?.organizations ?? []).flatMap((o) =>
        o.branches.map((b) => ({
          id: b.branch.scopeId,
          name: b.branch.name,
          place: b.branch.location ?? null,
        })),
      ),
    [structure.data],
  );
  const currency = meta.data?.adAccount?.currency ?? null;
  const data: FlowData | undefined =
    meta.data && ready && currency && pictures.data && structure.data
      ? {
          meta: meta.data,
          approverName,
          currency,
          pictures: pictures.data.items,
          venues,
          timeZone: policy.timezone,
        }
      : undefined;

  return (
    <>
      <CreateFlow
        data={data}
        flow={flow}
        preview={(v, d) => (
          <BoostPreview
            pageName={d.meta.page?.name ?? tenant?.name ?? ""}
            pictures={d.pictures}
            values={v}
          />
        )}
        size="lg"
        onSubmit={async (v, ctx) => {
          if (!data) return;
          const input = toBoostInput(v, {
            idempotencyKey: ctx.idempotencyKey,
            toInstant: (wall) => zonedWallToIso(wall, data.timeZone),
            place: data.venues.find((x) => x.id === v.venue)?.place ?? null,
          });
          if (!input) throw new Error(t("marketing.ads.flow.error.incomplete"));
          const made = await create.mutateAsync(input);
          const sent = await submit.mutateAsync({ boostId: made.id, version: made.version });
          // "You submit it, so you approve it": only when the server says this member may.
          if (sent.approveNeedsStepUp && sent.canApprove) {
            const most = sent.meta
              ? formatMoney({ amountMinor: sent.meta.maxSpendMinor, currency: sent.meta.currency })
              : null;
            try {
              const done = await own.approveOwn(
                {
                  what: t("marketing.ads.stepUp.what", { name: sent.name }),
                  detail: most
                    ? t("marketing.ads.stepUp.detail", { amount: most })
                    : t("marketing.ads.stepUp.detailOwn"),
                },
                (idempotencyKey) =>
                  approve.mutateAsync({ boostId: sent.id, version: sent.version, idempotencyKey }),
              );
              if (done) notify.success(t("marketing.ads.done.approve"));
              else notify.info(t("marketing.ads.flow.madeWaiting"));
            } catch (e) {
              // The boost is made and waits for approval; the refusal says why it didn't go.
              notify.apiError(e);
            }
            return { to: "/marketing/ads" };
          }
          notify.success(t("marketing.ads.flow.made"), {
            description: t(
              sent.secondApproverRequired
                ? "marketing.ads.detail.approveNote"
                : "marketing.ads.detail.approveNoteApprover",
            ),
          });
          return { to: "/marketing/ads" };
        }}
      />
      {own.dialog}
    </>
  );
}
