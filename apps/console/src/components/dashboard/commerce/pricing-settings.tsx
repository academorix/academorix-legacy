import { PageState } from "@/components/platform/page-states";
import type {
  CreditRuleVersion,
  BookingPolicyVersion,
  PriceTerms,
  PriceVersion,
  PricingOffer,
} from "@academorix/api";
import {
  useArchiveCreditRule,
  useArchivePaygRate,
  useArchivePolicyVersion,
  useArchivePriceVersion,
  useCommerceSettings,
  useCreateMembershipPlan,
  useCreatePaygRate,
  useCreateSessionPack,
  useCreditRules,
  useBookingPolicyVersions,
  usePriceVersions,
  usePricingOffers,
  usePublishCreditRule,
  usePublishPolicyVersion,
  usePublishPriceVersion,
} from "@academorix/api/react";
import { BOOKING_POLICY_LIMITS, formatMoney, money, type BookingPolicy } from "@academorix/domain";
import { Button } from "@heroui/react";
import { ArrowRight } from "@gravity-ui/icons";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform";
import { SummaryTable } from "@/components/platform/summary-table";
import { useT } from "@/lib/i18n";

import type { FieldValue, FormField, FormValues } from "../crud";
import { DrawerFacts, OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import {
  changedPolicyFields,
  laterVersionFrom,
  offerSentence,
  policySentences,
  priceChange,
} from "../memberships/finance-r163-model";
import { TwoStepDrawer } from "../memberships/two-step-drawer";
import { ReadOnlyNote, SettingsCard, SettingsFields, SettingsPage } from "../settings/kit";
import { ErrorNote, FormSkeleton } from "../ui";
import { NoAccess, useCommerceToasts } from "./kit";
import { academyToday } from "../datetime";
import { useAcademyDefaults } from "@/lib/use-academy-defaults";
import { ArchiveButton } from "./archive-button";
import {
  ALLOWANCE_MODES,
  CYCLE_ANCHORS,
  allowanceModeOf,
  badPolicyNumbers,
  firstCyclePreview,
  hiddenForMode,
  planTermsProblem,
  policyVersionOn,
  sentTermsFor,
  versionInEffectOn,
} from "./pricing-terms-model";

/*
 * Spec 058 E.26 — Settings › Pricing and Settings › Booking policies (pricing.manage).
 *
 *   Pricing: plans, packs and pay-as-you-go rates, each with its version timeline (current,
 *   scheduled, past, archived) and "Schedule a new price" (a new append-only version from an
 *   effective date — never an edit); PAYG rates are added / archived here; credit-cost rules
 *   (units a session costs from a pack) are versioned the same way.
 *   Booking policies: the versions a booking locks (cancel window, late cancel / no-show /
 *   excused / academy cancel, hold, credit expiry, parent override, extras mode, unpaid PAYG and
 *   the PAYG mode), published from an effective date over today's booking.* defaults.
 *
 * Prices left Settings › Memberships for this page. The server decides who may do what; a
 * `permission_denied` read shows the no-access note instead of the page.
 */

type T = ReturnType<typeof useT>;
const today = () => academyToday();
const denied = (e: unknown) => (e as { code?: string } | null)?.code === "permission_denied";

type VersionState = "current" | "scheduled" | "past" | "archived";

function versionState(
  v: { effectiveFrom: string; effectiveUntil: string | null; archivedAt: string | null },
  current: string | null,
  id: string,
): VersionState {
  if (v.archivedAt) return "archived";
  if (current === id) return "current";
  if (v.effectiveFrom > today()) return "scheduled";
  return "past";
}

const STATE_KEY = {
  current: "console.pricing.state.current",
  scheduled: "console.pricing.state.scheduled",
  past: "console.pricing.state.past",
  archived: "console.pricing.state.archived",
} as const;

function termsLine(t: T, kind: PricingOffer["kind"], v: PriceVersion): string {
  if (kind === "pack")
    return t("console.pricing.terms.pack", {
      credits: v.terms.credits ?? 0,
      days: v.terms.validityDays ?? 0,
    });
  if (kind === "plan" && v.terms.allowanceMode === "weekly_frequency" && v.terms.sessionsPerWeek)
    return t("console.pricing.terms.planWeek", { sessions: v.terms.sessionsPerWeek });
  if (kind === "plan" && v.terms.sessionsPerCycle)
    return t("console.pricing.terms.plan", { sessions: v.terms.sessionsPerCycle });
  return "";
}

// ─── A plan's allowance mode (spec 058 §3; CTO decision on ACA-1105) ─────────────────────────

/** 0 = Sunday … 6 = Saturday, the way plan terms spell `allowedDays`. */
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;
const weekdayName = (t: T, d: number) =>
  t.dynamic(`console.commerce.discounts.weekday.${d}`, String(d));
const dayList = (v: FieldValue): number[] =>
  Array.isArray(v) ? (v as readonly string[]).map(Number) : [];
/** Hides a plan field that only the other allowance mode has. */
const modeHides = (field: string) => (v: FormValues) =>
  hiddenForMode(field, allowanceModeOf(v.allowanceMode));
/** The form-level error key for a bad term that has no field on the form. */
const TERMS_ERROR = "_terms";
/** offerTerms()'s message for the field it names, in the reader's language. */
const termsProblemText = (t: T, p: { field: string; message: string }) =>
  t.dynamic(`console.pricing.allowance.bad.${p.field}`, p.message);

/**
 * The plan review's allowance lines: only the chosen mode's (the session count is already in
 * "What it includes"; a weekly plan adds its days and the cut-week rule), then for both modes the
 * cycle anchor, the firstCycle() preview for a member joining on the start day, grace days and
 * the extra-session policy a booking on that day locks.
 */
function planReviewFacts(
  t: T,
  terms: PriceTerms,
  fromDay: string,
  ctx: { prorateFirstPeriod: boolean | null; extras: string },
): { label: string; value: string; wide?: boolean }[] {
  const mode = allowanceModeOf(terms.allowanceMode);
  const anchor = terms.cycleAnchor ?? "calendar_month";
  const days = terms.allowedDays ?? [];
  const preview = firstCyclePreview({
    startsOn: fromDay,
    anchor,
    months: null,
    prorateFirstPeriod: ctx.prorateFirstPeriod === true,
  });
  const first = preview
    ? t(
        !preview.partial
          ? "console.pricing.allowance.firstFull"
          : ctx.prorateFirstPeriod === null
            ? "console.pricing.allowance.firstPartial"
            : preview.prorated
              ? "console.pricing.allowance.firstProrated"
              : "console.pricing.allowance.firstFullCharge",
        { date: fromDay, start: preview.cycleStart },
      )
    : null;
  return [
    {
      label: t("console.pricing.allowance.modeLabel"),
      value: t(`console.pricing.allowance.mode.${mode}`),
    },
    ...(mode === "weekly_frequency"
      ? [
          {
            label: t("console.pricing.allowance.allowedDays"),
            value: days.length
              ? days.map((d) => weekdayName(t, d)).join(", ")
              : t("console.pricing.allowance.anyDay"),
          },
          {
            label: t("console.pricing.allowance.edgeLabel"),
            value: t("console.pricing.allowance.edgeRule"),
            wide: true,
          },
        ]
      : []),
    {
      label: t("console.pricing.allowance.anchorLabel"),
      value: t(`console.pricing.allowance.anchor.${anchor}`),
    },
    ...(first
      ? [{ label: t("console.pricing.allowance.firstLabel"), value: first, wide: true }]
      : []),
    {
      label: t("console.pricing.allowance.graceDays"),
      value: t("console.policies.days", { count: terms.graceDays ?? 0 }),
    },
    { label: t("console.policies.field.extrasMode"), value: ctx.extras },
  ];
}

// ─── Settings › Pricing ──────────────────────────────────────────────────────────────────────

export function PricingSettingsPage() {
  const t = useT();
  const offers = usePricingOffers();
  const rules = useCreditRules();
  const settings = useCommerceSettings();
  const [timeline, setTimeline] = useState<PricingOffer | null>(null);
  const [schedule, setSchedule] = useState<PricingOffer | null>(null);
  const [newRate, setNewRate] = useState(false);
  const [newOffer, setNewOffer] = useState<"plan" | "pack" | null>(null);
  const [rule, setRule] = useState<{ ruleId: string | null; units: number } | null>(null);
  const academyCurrency = useAcademyDefaults().currency;
  const title = t("console.pricing.title");

  if (offers.isError && denied(offers.error))
    return (
      <SettingsPage editing="academy-wide" itemId="pricing" title={title}>
        <NoAccess what={t("console.pricing.noAccessWhat")} />
      </SettingsPage>
    );
  if (offers.isError)
    return (
      <SettingsPage editing="academy-wide" itemId="pricing" title={title}>
        <ErrorNote error={offers.error} onRetry={() => void offers.refetch()} />
      </SettingsPage>
    );
  const list = offers.data ?? [];
  const currency =
    settings.data?.currency ?? list.find((o) => o.current)?.current?.currency ?? academyCurrency;
  const byKind = (k: PricingOffer["kind"]) => list.filter((o) => o.kind === k);

  return (
    // The academy's price book (`POST /commerce/admin/pricing/…`, pricing.manage, no scope).
    <SettingsPage
      description={t("console.pricing.description")}
      editing="academy-wide"
      itemId="pricing"
      title={title}
    >
      {!offers.data ? (
        <FormSkeleton label={t("console.pricing.loading")} rows={6} />
      ) : (
        (["plan", "pack", "payg"] as const).map((k) => (
          <SettingsCard
            key={k}
            action={
              k === "payg" ? (
                <Button size="sm" variant="secondary" onPress={() => setNewRate(true)}>
                  {t("console.pricing.rate.add")}
                </Button>
              ) : (
                <Button size="sm" variant="secondary" onPress={() => setNewOffer(k)}>
                  {t(`console.pricing.${k}.add`)}
                </Button>
              )
            }
            helper={t(`console.pricing.kind.${k}.helper`)}
            title={t(`console.pricing.kind.${k}.title`)}
          >
            <OfferTable offers={byKind(k)} onSchedule={setSchedule} onTimeline={setTimeline} />
          </SettingsCard>
        ))
      )}
      <SettingsCard
        action={
          <Button size="sm" variant="secondary" onPress={() => setRule({ ruleId: null, units: 1 })}>
            {t("console.pricing.rules.add")}
          </Button>
        }
        helper={t("console.pricing.rules.helper")}
        title={t("console.pricing.rules.title")}
      >
        <PageState
          error={rules.error}
          isPending={!rules.data}
          onRetry={() => void rules.refetch()}
          rows={2}
        >
          {rules.data ? (
            <CreditRules
              rules={rules.data}
              onVersion={(ruleId, units) => setRule({ ruleId, units })}
            />
          ) : null}
        </PageState>
      </SettingsCard>
      <TimelineDrawer offer={timeline} onClose={() => setTimeline(null)} />
      <ScheduleDrawer
        currency={currency}
        offer={schedule ? (list.find((o) => o.id === schedule.id) ?? schedule) : null}
        onClose={() => setSchedule(null)}
      />
      <RateDrawer isOpen={newRate} onClose={() => setNewRate(false)} />
      <NewOfferDrawer currency={currency} kind={newOffer} onClose={() => setNewOffer(null)} />
      <RuleDrawer rule={rule} onClose={() => setRule(null)} />
    </SettingsPage>
  );
}

function OfferTable({
  offers,
  onTimeline,
  onSchedule,
}: {
  offers: readonly PricingOffer[];
  onTimeline: (o: PricingOffer) => void;
  onSchedule: (o: PricingOffer) => void;
}) {
  const t = useT();
  const archive = useArchivePaygRate();
  const { toastError } = useCommerceToasts();
  if (!offers.length)
    return <EmptyState title={t("console.pricing.none")} why={t("console.pricing.noneWhy")} />;
  return (
    <SummaryTable
      caption={t("console.pricing.tableCaption")}
      columns={[
        {
          id: "name",
          header: t("console.pricing.col.name"),
          cell: (o) => {
            // No published version, no terms to put in words (never a made-up "0 sessions").
            const words = o.current ? offerSentence(o.kind, o.current.terms) : null;
            return (
              <span className="block min-w-0">
                <span className={o.active ? "" : "text-muted"}>
                  {o.name}
                  {o.active ? "" : ` · ${t("console.pricing.inactive")}`}
                </span>
                {words ? (
                  <span className="type-small block text-muted">
                    {t.dynamic(words.key, words.key, words.params)}
                  </span>
                ) : null}
              </span>
            );
          },
        },
        {
          id: "price",
          header: t("console.pricing.col.price"),
          align: "end",
          cell: (o) => (
            <span className="tabular-nums">
              {o.current
                ? formatMoney(money(o.current.priceMinor, o.current.currency))
                : t("console.pricing.noPrice")}
            </span>
          ),
        },
        {
          id: "since",
          header: t("console.pricing.col.since"),
          cell: (o) => o.current?.effectiveFrom ?? "—",
        },
        {
          id: "next",
          header: t("console.pricing.col.next"),
          cell: (o) =>
            o.scheduled[0]
              ? t("console.pricing.nextPrice", {
                  price: formatMoney(money(o.scheduled[0].priceMinor, o.scheduled[0].currency)),
                  date: o.scheduled[0].effectiveFrom,
                })
              : "—",
        },
        {
          id: "actions",
          header: t("console.pricing.col.actions"),
          align: "end",
          cell: (o) => (
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="ghost" onPress={() => onTimeline(o)}>
                {t("console.pricing.timeline")}
              </Button>
              <Button size="sm" variant="secondary" onPress={() => onSchedule(o)}>
                {t("console.pricing.schedule")}
              </Button>
              {o.kind === "payg" && o.active ? (
                <Button
                  isPending={archive.isPending}
                  size="sm"
                  variant="danger-soft"
                  onPress={() =>
                    archive
                      .mutateAsync({ id: o.id })
                      .then(() => notify.success(t("console.pricing.rate.archived")))
                      .catch((e: unknown) => toastError(e))
                  }
                >
                  {t("console.pricing.archive")}
                </Button>
              ) : null}
            </div>
          ),
        },
      ]}
      getRowId={(o) => o.id}
      rows={offers}
    />
  );
}

function TimelineDrawer({ offer, onClose }: { offer: PricingOffer | null; onClose: () => void }) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.pricing.timeline")}
      isOpen={offer !== null}
      size="lg"
      onOpenChange={(o) => !o && onClose()}
    >
      {offer ? <Timeline offer={offer} /> : null}
    </OverlaySheet>
  );
}

function Timeline({ offer }: { offer: PricingOffer }) {
  const t = useT();
  const q = usePriceVersions(offer.id);
  const archive = useArchivePriceVersion();
  const { toastError } = useCommerceToasts();
  return (
    <ResourceDrawer hideCancel subtitle={offer.name} title={t("console.pricing.timeline")}>
      <PageState error={q.error} isPending={!q.data} onRetry={() => void q.refetch()} rows={3}>
        {q.data ? (
          !q.data.length ? (
            <EmptyState
              title={t("console.pricing.noVersions")}
              why={t("console.pricing.noVersionsWhy")}
            />
          ) : (
            <SummaryTable
              caption={t("console.pricing.timeline")}
              columns={[
                { id: "v", header: t("console.pricing.col.version"), cell: (v) => `v${v.version}` },
                {
                  id: "state",
                  header: t("console.pricing.col.state"),
                  cell: (v) => t(STATE_KEY[versionState(v, offer.current?.id ?? null, v.id)]),
                },
                {
                  id: "from",
                  header: t("console.pricing.col.from"),
                  cell: (v) =>
                    v.effectiveUntil ? `${v.effectiveFrom} → ${v.effectiveUntil}` : v.effectiveFrom,
                },
                {
                  id: "price",
                  header: t("console.pricing.col.price"),
                  align: "end",
                  cell: (v) => formatMoney(money(v.priceMinor, v.currency)),
                },
                {
                  id: "terms",
                  header: t("console.pricing.col.terms"),
                  cell: (v) => termsLine(t, offer.kind, v) || "—",
                },
                {
                  id: "archive",
                  header: t("console.pricing.col.actions"),
                  align: "end",
                  cell: (v) =>
                    v.archivedAt ? null : (
                      <ArchiveButton
                        isPending={archive.isPending}
                        onConfirm={() =>
                          archive
                            .mutateAsync({ id: v.id })
                            .then(() => notify.success(t("console.pricing.versionArchived")))
                            .catch((e: unknown) => toastError(e))
                        }
                      />
                    ),
                },
              ]}
              getRowId={(v) => v.id}
              rows={q.data}
            />
          )
        ) : null}
      </PageState>
    </ResourceDrawer>
  );
}

function ScheduleDrawer({
  offer,
  currency,
  onClose,
}: {
  offer: PricingOffer | null;
  currency: string;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.pricing.schedule")}
      isOpen={offer !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {offer ? <ScheduleForm currency={offer.current?.currency ?? currency} offer={offer} /> : null}
    </OverlaySheet>
  );
}

function ScheduleForm({ offer, currency }: { offer: PricingOffer; currency: string }) {
  const t = useT();
  const layer = useOverlayLayer();
  const publish = usePublishPriceVersion();
  // Read only, for the plan review: the first-cycle preview and the extra-session policy.
  const commerce = useCommerceSettings();
  const policies = useBookingPolicyVersions();
  const { errorText } = useCommerceToasts();
  const cur = offer.current;
  const [values, setValues] = useState<FormValues>({
    effectiveFrom: today(),
    effectiveUntil: "",
    priceMinor: cur?.priceMinor ?? 0,
    allowanceMode: cur?.terms.allowanceMode ?? "fixed_cycle",
    sessionsPerCycle: cur?.terms.sessionsPerCycle ?? null,
    sessionsPerWeek: cur?.terms.sessionsPerWeek ?? null,
    allowedDays: (cur?.terms.allowedDays ?? []).map(String),
    cycleAnchor: cur?.terms.cycleAnchor ?? "calendar_month",
    graceDays: cur?.terms.graceDays ?? 0,
    reserveOnBooking: cur?.terms.reserveOnBooking ?? true,
    credits: cur?.terms.credits ?? null,
    validityDays: cur?.terms.validityDays ?? null,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (name: string, v: FieldValue) => {
    setValues((x) => ({ ...x, [name]: v }));
    setErrors((e) => ({ ...e, [name]: "" }));
  };
  const fields: FormField<FormValues>[] = [
    { name: "effectiveFrom", label: t("console.pricing.form.from"), kind: "date", required: true },
    {
      name: "effectiveUntil",
      label: t("console.pricing.form.until"),
      kind: "date",
      description: t("console.pricing.form.untilHint"),
    },
    {
      name: "priceMinor",
      label: t("console.pricing.form.price"),
      kind: "money",
      currency,
      wide: true,
    },
    ...(offer.kind === "plan"
      ? ([
          {
            name: "allowanceMode",
            label: t("console.pricing.allowance.modeLabel"),
            kind: "select",
            options: ALLOWANCE_MODES.map((m) => ({
              id: m,
              label: t(`console.pricing.allowance.mode.${m}`),
            })),
            description: t("console.pricing.allowance.modeHint"),
            wide: true,
          },
          {
            name: "sessionsPerCycle",
            label: t("console.pricing.form.sessionsPerCycle"),
            kind: "number",
            min: 1,
            max: 100,
            hidden: modeHides("sessionsPerCycle"),
          },
          {
            name: "sessionsPerWeek",
            label: t("console.pricing.allowance.sessionsPerWeek"),
            kind: "number",
            min: 1,
            max: 14,
            hidden: modeHides("sessionsPerWeek"),
          },
          {
            name: "allowedDays",
            label: t("console.pricing.allowance.allowedDays"),
            kind: "multiselect",
            options: WEEKDAYS.map((d) => ({ id: String(d), label: weekdayName(t, d) })),
            description: t("console.pricing.allowance.edgeRule"),
            hidden: modeHides("allowedDays"),
          },
          {
            name: "cycleAnchor",
            label: t("console.pricing.allowance.anchorLabel"),
            kind: "select",
            options: CYCLE_ANCHORS.map((a) => ({
              id: a,
              label: t(`console.pricing.allowance.anchor.${a}`),
            })),
          },
          {
            name: "graceDays",
            label: t("console.pricing.allowance.graceDays"),
            kind: "number",
            min: 0,
            max: 365,
            description: t("console.pricing.allowance.graceHint"),
          },
          {
            name: "reserveOnBooking",
            label: t("console.pricing.form.reserveOnBooking"),
            kind: "switch",
            wide: true,
          },
        ] as FormField<FormValues>[])
      : offer.kind === "pack"
        ? ([
            {
              name: "credits",
              label: t("console.pricing.form.credits"),
              kind: "number",
              min: 1,
              max: 500,
            },
            {
              name: "validityDays",
              label: t("console.pricing.form.validityDays"),
              kind: "number",
              min: 1,
              max: 730,
            },
          ] as FormField<FormValues>[])
        : []),
  ];
  const num = (v: FieldValue) => (typeof v === "number" ? v : null);
  /** Step one: field errors; true when the form may go to the review. */
  const check = () => {
    const e: Record<string, string> = {};
    const from = String(values.effectiveFrom ?? "");
    if (!from) e.effectiveFrom = t("console.pricing.form.fromRequired");
    else if (from < today()) e.effectiveFrom = t("console.pricing.form.fromPast");
    const until = String(values.effectiveUntil ?? "");
    if (until && until <= from) e.effectiveUntil = t("console.pricing.form.untilAfter");
    if ((num(values.priceMinor) ?? -1) < 0) e.priceMinor = t("console.pricing.form.priceRequired");
    if (offer.kind === "pack" && !num(values.credits))
      e.credits = t("console.pricing.form.creditsRequired");
    // A plan's terms pass the domain's own check (offerTerms) or the review never opens.
    const problem = offer.kind === "plan" ? planTermsProblem(sentTerms) : null;
    if (problem) {
      const onForm = fields.some((f) => f.name === problem.field && !f.hidden?.(values));
      e[onForm ? problem.field : TERMS_ERROR] = termsProblemText(t, problem);
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };
  // The terms the request sends, built once: the review's "What it includes" words come from this
  // same object, never from other values (lead verdict Y6).
  const sentTerms = sentTermsFor(offer.kind, cur?.terms ?? null, {
    allowanceMode: allowanceModeOf(values.allowanceMode),
    sessionsPerCycle: num(values.sessionsPerCycle),
    sessionsPerWeek: num(values.sessionsPerWeek),
    allowedDays: dayList(values.allowedDays ?? null),
    cycleAnchor:
      values.cycleAnchor === "subscription_start" ? "subscription_start" : "calendar_month",
    graceDays: num(values.graceDays ?? null),
    reserveOnBooking: values.reserveOnBooking === true,
    credits: num(values.credits),
    validityDays: num(values.validityDays),
  });
  const save = async () => {
    const from = String(values.effectiveFrom ?? "");
    const until = String(values.effectiveUntil ?? "");
    // Save stays blocked while offerTerms() refuses the plan's terms (the server runs it too).
    const problem = offer.kind === "plan" ? planTermsProblem(sentTerms) : null;
    if (problem) {
      notify.danger(t("console.pricing.toast.failed"), {
        description: termsProblemText(t, problem),
      });
      return;
    }
    try {
      await publish.mutateAsync({
        offerId: offer.id,
        effectiveFrom: from,
        effectiveUntil: until || null,
        priceMinor: num(values.priceMinor) ?? 0,
        currency,
        ...(sentTerms ? { terms: sentTerms } : {}),
        ...(cur ? { eligibility: cur.eligibility } : {}),
      });
      notify.success(
        from === today()
          ? t("console.pricing.toast.published")
          : t("console.pricing.toast.scheduled", { date: from }),
      );
      layer.forceClose();
    } catch (err) {
      notify.danger(t("console.pricing.toast.failed"), { description: errorText(err) });
    }
  };
  const nextMinor = num(values.priceMinor) ?? 0;
  const fromDay = String(values.effectiveFrom ?? "");
  // The price this one replaces on its day: today's, or a later version already scheduled.
  const replaced = versionInEffectOn(cur, offer.scheduled, fromDay);
  const change = priceChange(replaced?.priceMinor ?? null, nextMinor);
  const untilDay = String(values.effectiveUntil ?? "");
  const words = offerSentence(offer.kind, sentTerms);
  // From the server's own list of scheduled versions: a later one replaces this price on its day.
  const laterOn = laterVersionFrom(offer.scheduled, fromDay, untilDay);
  // The booking policy a booking on the start day locks (the academy defaults with none).
  const policyOnDay = policies.data
    ? (policyVersionOn(policies.data.versions, fromDay)?.terms ?? policies.data.settings)
    : null;
  const planFacts =
    offer.kind === "plan" && sentTerms
      ? planReviewFacts(t, sentTerms, fromDay, {
          prorateFirstPeriod: commerce.data?.prorateFirstPeriod ?? null,
          extras: policyOnDay
            ? policyValue(t, "extrasMode", policyOnDay.extrasMode)
            : t("console.pricing.allowance.extrasUnknown"),
        })
      : [];
  return (
    <TwoStepDrawer
      check={check}
      confirmLabel={
        fromDay === today()
          ? t("console.finance.r163.price.confirmNow")
          : t("console.finance.r163.price.confirmLater", { date: fromDay })
      }
      id="pricing-schedule"
      isDirty
      isPending={publish.isPending}
      nextLabel={t("console.finance.r163.price.toReview")}
      review={
        <>
          <p className="type-small">
            {t(
              offer.kind === "plan"
                ? replaced
                  ? "console.finance.r163.price.reviewPlan"
                  : "console.finance.r163.price.reviewPlanFirst"
                : change?.direction === "up"
                  ? "console.finance.r163.price.reviewUp"
                  : change?.direction === "down"
                    ? "console.finance.r163.price.reviewDown"
                    : change?.direction === "same"
                      ? "console.finance.r163.price.reviewSame"
                      : "console.finance.r163.price.reviewFirst",
              {
                name: offer.name,
                price: formatMoney(money(nextMinor, currency)),
                date: fromDay,
                was: replaced ? formatMoney(money(replaced.priceMinor, replaced.currency)) : "",
                delta: change ? formatMoney(money(Math.abs(change.deltaMinor), currency)) : "",
              },
            )}
          </p>
          {laterOn ? (
            <p className="type-small">
              {t("console.finance.r163.price.laterVersion", { date: laterOn })}
            </p>
          ) : null}
          <DrawerFacts
            items={[
              { label: t("console.pricing.col.name"), value: offer.name },
              {
                label: t("console.finance.r163.price.today"),
                value: (
                  <span className="tabular-nums">
                    {cur ? formatMoney(money(cur.priceMinor, cur.currency)) : "—"}
                  </span>
                ),
              },
              {
                label: t("console.finance.r163.price.new"),
                value: (
                  <span className="tabular-nums">{formatMoney(money(nextMinor, currency))}</span>
                ),
              },
              {
                label: t("console.finance.r163.price.from"),
                value: <span className="tabular-nums">{fromDay}</span>,
              },
              {
                label: t("console.finance.r163.price.gives"),
                value: t.dynamic(words.key, words.key, words.params),
                wide: true,
              },
              ...planFacts,
              ...(laterOn
                ? [
                    {
                      label: t("console.finance.r163.price.laterLabel"),
                      value: <span className="tabular-nums">{laterOn}</span>,
                    },
                  ]
                : []),
              ...(untilDay
                ? [
                    {
                      label: t("console.finance.r163.price.until"),
                      value: <span className="tabular-nums">{untilDay}</span>,
                    },
                  ]
                : []),
            ]}
          />
          <p className="type-small text-muted">
            {/* A plan is never billed from its price version (lead verdict Y6): say only what happens. */}
            {offer.kind === "plan"
              ? t("console.finance.r163.price.reachPlan")
              : t("console.finance.r163.price.reach")}
          </p>
        </>
      }
      stepLabels={[
        t("console.finance.r163.price.stepPrice"),
        t("console.finance.r163.step.review"),
      ]}
      subtitle={offer.name}
      title={t("console.pricing.schedule")}
      onConfirm={save}
    >
      <p className="type-small text-muted">{t("console.pricing.form.appendOnly")}</p>
      {errors[TERMS_ERROR] ? (
        <p className="type-small text-danger" role="alert">
          {errors[TERMS_ERROR]}
        </p>
      ) : null}
      <SettingsFields errors={errors} fields={fields} values={values as never} onChange={set} />
    </TwoStepDrawer>
  );
}

function RateDrawer({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.pricing.rate.add")}
      isOpen={isOpen}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {isOpen ? <RateForm /> : null}
    </OverlaySheet>
  );
}

function RateForm() {
  const t = useT();
  const layer = useOverlayLayer();
  const create = useCreatePaygRate();
  const { errorText } = useCommerceToasts();
  const [values, setValues] = useState<FormValues>({ name: "", kind: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const name = String(values.name ?? "").trim();
    if (!name) return setErrors({ name: t("console.pricing.rate.nameRequired") });
    try {
      const kind = String(values.kind ?? "").trim();
      await create.mutateAsync({ name, ...(kind ? { selector: { kind } } : {}) });
      notify.success(t("console.pricing.rate.added"));
      layer.forceClose();
    } catch (err) {
      notify.danger(t("console.pricing.toast.failed"), { description: errorText(err) });
    }
  };
  return (
    <ResourceDrawer
      primary={{
        label: t("console.pricing.rate.add"),
        onPress: () => void save(),
        isPending: create.isPending,
      }}
      title={t("console.pricing.rate.add")}
    >
      <OverlayForm id="pricing-rate" isDirty={!!values.name} onSubmit={() => void save()}>
        <p className="type-small mb-4 text-muted">{t("console.pricing.rate.hint")}</p>
        <SettingsFields
          errors={errors}
          fields={[
            {
              name: "name",
              label: t("console.pricing.rate.name"),
              kind: "text",
              required: true,
              wide: true,
            },
            {
              name: "kind",
              label: t("console.pricing.rate.kind"),
              kind: "text",
              description: t("console.pricing.rate.kindHint"),
              wide: true,
            },
          ]}
          values={values as never}
          onChange={(n, v) => {
            setValues((x) => ({ ...x, [n]: v }));
            setErrors({});
          }}
        />
      </OverlayForm>
    </ResourceDrawer>
  );
}

const CADENCES = ["monthly", "termly", "annual"] as const;

function NewOfferDrawer({
  kind,
  currency,
  onClose,
}: {
  kind: "plan" | "pack" | null;
  currency: string;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={kind ? t(`console.pricing.${kind}.add`) : ""}
      isOpen={kind !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {kind ? <NewOfferForm currency={currency} kind={kind} /> : null}
    </OverlaySheet>
  );
}

/** Settings › Pricing › New plan / New pack: the server checks the permission and the values. */
function NewOfferForm({ kind, currency }: { kind: "plan" | "pack"; currency: string }) {
  const t = useT();
  const layer = useOverlayLayer();
  const createPlan = useCreateMembershipPlan();
  const createPack = useCreateSessionPack();
  const pending = kind === "plan" ? createPlan.isPending : createPack.isPending;
  const { errorText } = useCommerceToasts();
  const [values, setValues] = useState<FormValues>({
    name: "",
    cadence: "monthly",
    priceMinor: 0,
    sessions: null,
    description: "",
    active: true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (name: string, v: FieldValue) => {
    setValues((x) => ({ ...x, [name]: v }));
    setErrors((e) => ({ ...e, [name]: "" }));
  };
  const fields: FormField<FormValues>[] = [
    {
      name: "name",
      label: t(`console.pricing.${kind}.name`),
      kind: "text",
      required: true,
      wide: true,
    },
    ...(kind === "plan"
      ? ([
          {
            name: "cadence",
            label: t("console.pricing.plan.cadence"),
            kind: "select",
            options: CADENCES.map((c) => ({
              id: c,
              label: t(`console.pricing.plan.cadence.${c}`),
            })),
          },
        ] as FormField<FormValues>[])
      : ([
          {
            name: "sessions",
            label: t("console.pricing.pack.sessions"),
            kind: "number",
            min: 1,
            max: 500,
            required: true,
          },
        ] as FormField<FormValues>[])),
    {
      name: "priceMinor",
      label: t("console.pricing.form.price"),
      kind: "money",
      currency,
      required: true,
    },
    {
      name: "description",
      label: t("console.pricing.new.description"),
      kind: "textarea",
      wide: true,
    },
    { name: "active", label: t("console.pricing.new.active"), kind: "switch", wide: true },
  ];
  const save = async () => {
    const e: Record<string, string> = {};
    const name = String(values.name ?? "").trim();
    if (!name) e.name = t(`console.pricing.${kind}.nameRequired`);
    const price = typeof values.priceMinor === "number" ? values.priceMinor : -1;
    if (price < 0) e.priceMinor = t("console.pricing.form.priceRequired");
    const sessions = typeof values.sessions === "number" ? values.sessions : 0;
    if (kind === "pack" && sessions < 1) e.sessions = t("console.pricing.pack.sessionsRequired");
    setErrors(e);
    if (Object.keys(e).length) return;
    const common = {
      name,
      priceMinor: price,
      currency,
      description: String(values.description ?? "").trim(),
      active: values.active !== false,
    };
    try {
      if (kind === "plan")
        await createPlan.mutateAsync({
          ...common,
          cadence: CADENCES.find((c) => c === values.cadence) ?? "monthly",
        });
      else await createPack.mutateAsync({ ...common, sessions });
      notify.success(t(`console.pricing.${kind}.added`));
      layer.forceClose();
    } catch (err) {
      notify.danger(t("console.pricing.toast.failed"), { description: errorText(err) });
    }
  };
  return (
    <ResourceDrawer
      primary={{
        label: t(`console.pricing.${kind}.add`),
        onPress: () => void save(),
        isPending: pending,
      }}
      title={t(`console.pricing.${kind}.add`)}
    >
      <OverlayForm id="pricing-new-offer" isDirty={!!values.name} onSubmit={() => void save()}>
        <p className="type-small mb-4 text-muted">{t(`console.pricing.${kind}.hint`)}</p>
        <SettingsFields errors={errors} fields={fields} values={values as never} onChange={set} />
      </OverlayForm>
    </ResourceDrawer>
  );
}

function CreditRules({
  rules,
  onVersion,
}: {
  rules: readonly CreditRuleVersion[];
  onVersion: (ruleId: string, units: number) => void;
}) {
  const t = useT();
  const archive = useArchiveCreditRule();
  const { toastError } = useCommerceToasts();
  // The newest live version of each rule (the list is newest first).
  const latest = useMemo(() => {
    const seen = new Map<string, CreditRuleVersion>();
    for (const r of rules) if (!r.archivedAt && !seen.has(r.ruleId)) seen.set(r.ruleId, r);
    return [...seen.values()];
  }, [rules]);
  if (!latest.length)
    return (
      <EmptyState
        title={t("console.pricing.rules.none")}
        why={t("console.pricing.rules.noneWhy")}
      />
    );
  return (
    <SummaryTable
      caption={t("console.pricing.rules.title")}
      columns={[
        {
          id: "applies",
          header: t("console.pricing.rules.appliesTo"),
          cell: (r) => r.selector.kind ?? r.selector.scopePath ?? t("console.pricing.rules.any"),
        },
        {
          id: "units",
          header: t("console.pricing.rules.units"),
          align: "end",
          cell: (r) => r.units,
        },
        {
          id: "from",
          header: t("console.pricing.col.from"),
          cell: (r) => `v${r.version} · ${r.effectiveFrom}`,
        },
        {
          id: "actions",
          header: t("console.pricing.col.actions"),
          align: "end",
          cell: (r) => (
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="secondary" onPress={() => onVersion(r.ruleId, r.units)}>
                {t("console.pricing.rules.newVersion")}
              </Button>
              <Button
                isPending={archive.isPending}
                size="sm"
                variant="danger-soft"
                onPress={() =>
                  archive
                    .mutateAsync({ id: r.ruleId })
                    .then(() => notify.success(t("console.pricing.rules.archived")))
                    .catch((e: unknown) => toastError(e))
                }
              >
                {t("console.pricing.archive")}
              </Button>
            </div>
          ),
        },
      ]}
      getRowId={(r) => r.ruleId}
      rows={latest}
    />
  );
}

function RuleDrawer({
  rule,
  onClose,
}: {
  rule: { ruleId: string | null; units: number } | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.pricing.rules.title")}
      isOpen={rule !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {rule ? <RuleForm rule={rule} /> : null}
    </OverlaySheet>
  );
}

function RuleForm({ rule }: { rule: { ruleId: string | null; units: number } }) {
  const t = useT();
  const layer = useOverlayLayer();
  const publish = usePublishCreditRule();
  const { errorText } = useCommerceToasts();
  const [values, setValues] = useState<FormValues>({
    kind: "",
    units: rule.units,
    effectiveFrom: today(),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const units = typeof values.units === "number" ? values.units : 0;
    const from = String(values.effectiveFrom ?? "");
    const e: Record<string, string> = {};
    if (!Number.isInteger(units) || units < 1 || units > 100)
      e.units = t("console.pricing.rules.unitsBad");
    if (!from || from < today()) e.effectiveFrom = t("console.pricing.form.fromPast");
    setErrors(e);
    if (Object.keys(e).length) return;
    const kind = String(values.kind ?? "").trim();
    try {
      await publish.mutateAsync({
        ruleId: rule.ruleId,
        units,
        effectiveFrom: from,
        ...(rule.ruleId || !kind ? {} : { selector: { kind } }),
      });
      notify.success(t("console.pricing.rules.saved"));
      layer.forceClose();
    } catch (err) {
      notify.danger(t("console.pricing.toast.failed"), { description: errorText(err) });
    }
  };
  const fields: FormField<FormValues>[] = [
    ...(rule.ruleId
      ? []
      : ([
          {
            name: "kind",
            label: t("console.pricing.rate.kind"),
            kind: "text",
            description: t("console.pricing.rules.kindHint"),
            wide: true,
          },
        ] as FormField<FormValues>[])),
    { name: "units", label: t("console.pricing.rules.units"), kind: "number", min: 1, max: 100 },
    { name: "effectiveFrom", label: t("console.pricing.form.from"), kind: "date", required: true },
  ];
  return (
    <ResourceDrawer
      primary={{
        label: t("console.pricing.rules.publish"),
        onPress: () => void save(),
        isPending: publish.isPending,
      }}
      title={rule.ruleId ? t("console.pricing.rules.newVersion") : t("console.pricing.rules.add")}
    >
      <OverlayForm id="pricing-rule" isDirty onSubmit={() => void save()}>
        <SettingsFields
          errors={errors}
          fields={fields}
          values={values as never}
          onChange={(n, v) => {
            setValues((x) => ({ ...x, [n]: v }));
            setErrors((x) => ({ ...x, [n]: "" }));
          }}
        />
      </OverlayForm>
    </ResourceDrawer>
  );
}

// ─── Settings › Booking policies ─────────────────────────────────────────────────────────────

function policyValue(t: T, k: keyof BookingPolicy, v: BookingPolicy[keyof BookingPolicy]): string {
  if (typeof v === "boolean") return v ? t("console.policies.yes") : t("console.policies.no");
  if (typeof v === "number")
    return k === "cancelWindowHours"
      ? t("console.policies.hours", { count: v })
      : k === "holdMinutes"
        ? t("console.policies.minutes", { count: v })
        : t("console.policies.days", { count: v });
  return t.dynamic(`console.policies.value.${v}`, String(v));
}

/** The version in effect today: the newest unarchived one starting on or before today. */
function inEffect(versions: readonly BookingPolicyVersion[]): BookingPolicyVersion | null {
  const d = today();
  return (
    [...versions]
      .filter(
        (v) => !v.archivedAt && v.effectiveFrom <= d && (!v.effectiveUntil || v.effectiveUntil > d),
      )
      .sort((a, b) =>
        a.effectiveFrom === b.effectiveFrom
          ? b.version - a.version
          : a.effectiveFrom < b.effectiveFrom
            ? 1
            : -1,
      )[0] ?? null
  );
}

export function BookingPoliciesPage() {
  const t = useT();
  const q = useBookingPolicyVersions();
  const archive = useArchivePolicyVersion();
  const { toastError } = useCommerceToasts();
  const [publishing, setPublishing] = useState(false);
  const title = t("console.policies.title");
  if (q.isError)
    return (
      <SettingsPage editing="academy-wide" itemId="booking-policies" title={title}>
        {denied(q.error) ? (
          <NoAccess what={t("console.policies.noAccessWhat")} />
        ) : (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        )}
      </SettingsPage>
    );
  if (!q.data)
    return (
      <SettingsPage editing="academy-wide" itemId="booking-policies" title={title}>
        <FormSkeleton label={t("console.policies.loading")} rows={6} />
      </SettingsPage>
    );
  const { versions, settings } = q.data;
  const current = inEffect(versions);
  const shown = current?.terms ?? settings;
  return (
    <SettingsPage
      actions={
        <Button size="sm" variant="primary" onPress={() => setPublishing(true)}>
          {t("console.policies.publish")}
        </Button>
      }
      description={t("console.policies.description")}
      // The academy-wide booking policy (`POST /commerce/admin/pricing/policies`, sent without a
      // programme scope path).
      editing="academy-wide"
      itemId="booking-policies"
      title={title}
    >
      <SettingsCard
        action={
          <Link
            className="type-small inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
            to="/settings/payments"
          >
            {t("console.policies.defaults")}{" "}
            <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </Link>
        }
        helper={
          current
            ? t("console.policies.inEffectHelper", {
                version: current.version,
                date: current.effectiveFrom,
              })
            : t("console.policies.noVersionHelper")
        }
        title={t("console.policies.inEffect")}
      >
        <PolicyWords policy={shown} />
      </SettingsCard>
      <SettingsCard
        helper={t("console.policies.timelineHelper")}
        title={t("console.policies.timeline")}
      >
        {!versions.length ? (
          <EmptyState title={t("console.policies.none")} why={t("console.policies.noneWhy")} />
        ) : (
          <SummaryTable
            caption={t("console.policies.timeline")}
            columns={[
              { id: "v", header: t("console.pricing.col.version"), cell: (v) => `v${v.version}` },
              {
                id: "state",
                header: t("console.pricing.col.state"),
                cell: (v) => t(STATE_KEY[versionState(v, current?.id ?? null, v.id)]),
              },
              { id: "from", header: t("console.pricing.col.from"), cell: (v) => v.effectiveFrom },
              {
                id: "summary",
                header: t("console.policies.summary"),
                cell: (v) =>
                  t("console.policies.summaryLine", {
                    hours: v.terms.cancelWindowHours,
                    late: policyValue(t, "lateCancel", v.terms.lateCancel),
                    extras: policyValue(t, "extrasMode", v.terms.extrasMode),
                  }),
              },
              {
                id: "archive",
                header: t("console.pricing.col.actions"),
                align: "end",
                cell: (v) =>
                  v.archivedAt ? null : (
                    <ArchiveButton
                      isPending={archive.isPending}
                      onConfirm={() =>
                        archive
                          .mutateAsync({ id: v.id })
                          .then(() => notify.success(t("console.pricing.versionArchived")))
                          .catch((e: unknown) => toastError(e))
                      }
                    />
                  ),
              },
            ]}
            getRowId={(v) => v.id}
            rows={versions}
          />
        )}
      </SettingsCard>
      <ReadOnlyNote>{t("console.policies.lockedNote")}</ReadOnlyNote>
      <OverlaySheet
        ariaLabel={t("console.policies.publish")}
        isOpen={publishing}
        size="md"
        onOpenChange={(o) => !o && setPublishing(false)}
      >
        {publishing ? <PolicyForm base={shown} /> : null}
      </OverlaySheet>
    </SettingsPage>
  );
}

/** The booking policy as sentences a parent could read, one per rule. */
function PolicyWords({ policy, changed }: { policy: BookingPolicy; changed?: readonly string[] }) {
  const t = useT();
  const rows = policySentences(policy);
  const order = [
    "cancelWindowHours",
    "lateCancel",
    "noShow",
    "excused",
    "excusedMakeUp",
    "academyCancel",
    "holdMinutes",
    "creditExpiryDays",
    "parentOverride",
    "extrasMode",
    "paygUnpaid",
    "paygMode",
  ];
  return (
    <ul className="divide-y divide-separator">
      {rows.map((s, i) => {
        const isChanged = changed?.includes(order[i]!) ?? false;
        return (
          <li key={s.key} className="type-small flex items-start gap-2 py-2">
            <span className="min-w-0 flex-1">{t.dynamic(s.key, s.key, s.params)}</span>
            {isChanged ? (
              <span className="type-label shrink-0 font-semibold text-accent-soft-foreground">
                {t("console.finance.r163.policy.changed")}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function PolicyForm({ base }: { base: BookingPolicy }) {
  const t = useT();
  const layer = useOverlayLayer();
  const publish = usePublishPolicyVersion();
  const { errorText } = useCommerceToasts();
  const [values, setValues] = useState<FormValues>({ effectiveFrom: today(), ...base });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const opts = (ids: readonly string[]) =>
    ids.map((id) => ({ id, label: t.dynamic(`console.policies.value.${id}`, id) }));
  const fields: FormField<FormValues>[] = [
    {
      name: "effectiveFrom",
      label: t("console.pricing.form.from"),
      kind: "date",
      required: true,
      wide: true,
    },
    {
      name: "cancelWindowHours",
      label: t("console.policies.field.cancelWindowHours"),
      kind: "number",
      min: 0,
      max: 168,
    },
    {
      name: "holdMinutes",
      label: t("console.policies.field.holdMinutes"),
      kind: "number",
      min: 1,
      max: 60,
    },
    {
      name: "lateCancel",
      label: t("console.policies.field.lateCancel"),
      kind: "select",
      options: opts(["release", "forfeit"]),
    },
    {
      name: "noShow",
      label: t("console.policies.field.noShow"),
      kind: "select",
      options: opts(["release", "forfeit"]),
    },
    {
      name: "excused",
      label: t("console.policies.field.excused"),
      kind: "select",
      options: opts(["release", "forfeit"]),
    },
    {
      name: "academyCancel",
      label: t("console.policies.field.academyCancel"),
      description: t("console.policies.field.academyCancelHint"),
      kind: "select",
      options: opts(["release", "make_up"]),
    },
    {
      name: "creditExpiryDays",
      label: t("console.policies.field.creditExpiryDays"),
      kind: "number",
      min: 1,
      max: 730,
    },
    {
      name: "extrasMode",
      label: t("console.policies.field.extrasMode"),
      kind: "select",
      options: opts(["preauthorized", "review", "strict"]),
    },
    {
      name: "paygUnpaid",
      label: t("console.policies.field.paygUnpaid"),
      kind: "select",
      options: opts(["block", "permit"]),
    },
    {
      name: "paygMode",
      label: t("console.policies.field.paygMode"),
      kind: "select",
      options: opts(["online", "on_arrival", "invoice_after"]),
    },
    {
      name: "excusedMakeUp",
      label: t("console.policies.field.excusedMakeUp"),
      kind: "switch",
      wide: true,
    },
    {
      name: "parentOverride",
      label: t("console.policies.field.parentOverride"),
      kind: "switch",
      wide: true,
    },
  ];
  const check = () => {
    const from = String(values.effectiveFrom ?? "");
    const e: Record<string, string> = {};
    if (!from || from < today()) e.effectiveFrom = t("console.pricing.form.fromPast");
    // A blank or out-of-range number is never read back as a policy in the review.
    for (const name of badPolicyNumbers(values)) {
      const { min, max } = BOOKING_POLICY_LIMITS[name as keyof typeof BOOKING_POLICY_LIMITS];
      e[name] = t("console.money.fu.policy.number", { min, max });
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };
  const save = async () => {
    const from = String(values.effectiveFrom ?? "");
    const { effectiveFrom: _from, ...terms } = values;
    try {
      const v = await publish.mutateAsync({
        effectiveFrom: from,
        terms: terms as Partial<BookingPolicy>,
      });
      notify.success(
        t("console.policies.published", { version: v.version, date: v.effectiveFrom }),
      );
      layer.forceClose();
    } catch (err) {
      notify.danger(t("console.pricing.toast.failed"), { description: errorText(err) });
    }
  };
  const { effectiveFrom: fromDay, ...rest } = values;
  const next = { ...base, ...rest } as BookingPolicy;
  const changed = changedPolicyFields(base, next);
  return (
    <TwoStepDrawer
      check={check}
      confirmLabel={t("console.policies.publish")}
      id="policy-publish"
      isDirty
      isPending={publish.isPending}
      nextLabel={t("console.finance.r163.policy.toReview")}
      review={
        <>
          <p className="type-small">
            {changed.length
              ? t("console.finance.r163.policy.reviewChanged", {
                  count: changed.length,
                  date: String(fromDay ?? ""),
                })
              : t("console.finance.r163.policy.reviewSame", { date: String(fromDay ?? "") })}
          </p>
          <PolicyWords changed={changed} policy={next} />
          <p className="type-small text-muted">{t("console.policies.lockedNote")}</p>
        </>
      }
      stepLabels={[
        t("console.finance.r163.policy.stepRules"),
        t("console.finance.r163.step.review"),
      ]}
      title={t("console.policies.publish")}
      onConfirm={save}
    >
      <p className="type-small text-muted">{t("console.policies.publishHint")}</p>
      <SettingsFields
        errors={errors}
        fields={fields}
        values={values as never}
        onChange={(n, v) => {
          setValues((x) => ({ ...x, [n]: v }));
          setErrors((x) => ({ ...x, [n]: "" }));
        }}
      />
    </TwoStepDrawer>
  );
}
