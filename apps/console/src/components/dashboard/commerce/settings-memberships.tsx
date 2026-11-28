import type { CommerceSettings, CommerceSettingsPatch } from "@academorix/api";
import { notify } from "@/components/platform";
import { useCommerceSettings, useUpdateCommerceSettings } from "@academorix/api/react";
import { ArrowRight } from "@gravity-ui/icons";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { useT } from "@/lib/i18n";

import type { FieldValue, FormField, FormValues } from "../crud";
import {
  ContextualSaveBar,
  ReadOnlyNote,
  SettingsCard,
  SettingsFields,
  SettingsPage,
} from "../settings/kit";
import { ErrorNote, FormSkeleton } from "../ui";
import { fieldErrors, useCommerceToasts } from "./kit";
import { fieldHelp } from "../help/registry";

/*
 * Settings → Memberships & discounts (/settings/memberships): the academy-wide commerce
 * rules — refund approval threshold, sibling discount, freeze policy, dunning schedule,
 * pro-rating, max instalments, make-up credit expiry — edited in place with the
 * settings shell's contextual save bar. `can.edit` comes from the server.
 */

type Values = Record<string, FieldValue>;

const pctToBps = (p: number | null) => Math.round((p ?? 0) * 100);
const listText = (xs: readonly number[]) => xs.join(", ");
function parseList(s: string): number[] | null {
  const parts = s.split(/[,\s]+/).filter(Boolean);
  const out = parts.map((x) => Number(x));
  return out.every((n) => Number.isInteger(n)) ? out : null;
}

function toValues(s: CommerceSettings): Values {
  return {
    refundApprovalThreshold: s.refundApprovalThreshold.amountMinor,
    secondChildPct: s.sibling.secondChildBps / 100,
    thirdPlusPct: s.sibling.thirdPlusBps / 100,
    freezeMin: s.freeze.minDays,
    freezeMax: s.freeze.maxDays,
    freezeYear: s.freeze.maxDaysPerYear,
    freezeNotice: s.freeze.noticeDays,
    reminderDays: listText(s.dunning.reminderDays),
    retryDays: listText(s.dunning.retryDays),
    graceDays: s.graceDays,
    autopayNoticeDays: s.dunning.autopayNoticeDays ?? 3,
    prorateFirstPeriod: s.prorateFirstPeriod,
    maxInstalments: s.maxInstalments,
    makeUpNever: s.makeUpCreditExpiryDays === null,
    makeUpCreditExpiryDays: s.makeUpCreditExpiryDays,
    planRecommendations: s.planRecommendations,
  };
}

const num = (v: FieldValue) => (typeof v === "number" ? v : 0);

function toPatch(v: Values, currency: string): CommerceSettingsPatch {
  return {
    refundApprovalThreshold: { amountMinor: num(v.refundApprovalThreshold), currency },
    sibling: {
      secondChildBps: pctToBps(num(v.secondChildPct)),
      thirdPlusBps: pctToBps(num(v.thirdPlusPct)),
    },
    freeze: {
      minDays: num(v.freezeMin),
      maxDays: num(v.freezeMax),
      maxDaysPerYear: num(v.freezeYear),
      noticeDays: num(v.freezeNotice),
    },
    dunning: {
      reminderDays: parseList(String(v.reminderDays ?? "")) ?? [],
      retryDays: parseList(String(v.retryDays ?? "")) ?? [],
      autopayNoticeDays: num(v.autopayNoticeDays),
    },
    graceDays: num(v.graceDays),
    prorateFirstPeriod: v.prorateFirstPeriod === true,
    maxInstalments: num(v.maxInstalments),
    makeUpCreditExpiryDays: v.makeUpNever === true ? null : num(v.makeUpCreditExpiryDays),
    planRecommendations: v.planRecommendations === true,
  };
}

/** Which server field group maps onto which form field. */
const ERROR_FIELD: Record<string, string> = {
  refundApprovalThreshold: "refundApprovalThreshold",
  sibling: "secondChildPct",
  freeze: "freezeMin",
  dunning: "reminderDays",
  graceDays: "graceDays",
  maxInstalments: "maxInstalments",
  makeUpCreditExpiryDays: "makeUpCreditExpiryDays",
};

export function MembershipsSettingsPage() {
  const t = useT();
  const { errorText } = useCommerceToasts();
  const q = useCommerceSettings();
  const update = useUpdateCommerceSettings();
  const [draft, setDraft] = useState<Values>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const baseline = useMemo(() => (q.data ? toValues(q.data) : null), [q.data]);
  const values = useMemo(() => ({ ...baseline, ...draft }), [baseline, draft]);
  const dirty = baseline
    ? Object.keys(draft).some((k) => JSON.stringify(draft[k]) !== JSON.stringify(baseline[k]))
    : false;

  const title = t("console.commerce.settings.memberships.title");
  if (q.isError)
    return (
      <SettingsPage editing="academy-wide" title={title}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </SettingsPage>
    );
  if (!q.data || !baseline)
    return (
      <SettingsPage editing="academy-wide" title={title}>
        <FormSkeleton label={t("console.commerce.settings.memberships.loading")} rows={6} />
      </SettingsPage>
    );

  const s = q.data;
  const editable = s.can.edit;
  const set = (name: string, v: FieldValue) => {
    setDraft((d) => ({ ...d, [name]: v }));
    setErrors((e) => ({ ...e, [name]: "" }));
  };

  const localErrors = (): Record<string, string> => {
    const e: Record<string, string> = {};
    for (const k of ["secondChildPct", "thirdPlusPct"])
      if (num(values[k]) < 0 || num(values[k]) > 50)
        e[k] = t("console.commerce.settings.memberships.error.pct");
    if (parseList(String(values.reminderDays ?? "")) === null)
      e.reminderDays = t("console.commerce.settings.memberships.error.reminderDays");
    if (parseList(String(values.retryDays ?? "")) === null)
      e.retryDays = t("console.commerce.settings.memberships.error.retryDays");
    if (num(values.freezeMin) > num(values.freezeMax))
      e.freezeMax = t("console.commerce.settings.memberships.error.freezeMax");
    return e;
  };

  const save = async () => {
    const e = localErrors();
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      await update.mutateAsync({ patch: toPatch(values, s.currency) });
      setDraft({});
      notify.success(t("console.commerce.settings.memberships.toast.saved"));
    } catch (err) {
      const fe = fieldErrors(err);
      const mapped: Record<string, string> = {};
      for (const [k, m] of Object.entries(fe)) mapped[ERROR_FIELD[k] ?? k] = m;
      setErrors(mapped);
      notify.danger(t("console.commerce.settings.memberships.toast.couldntSave"), {
        description: errorText(err),
      });
    }
  };

  const card = (fields: readonly FormField<FormValues>[]) => (
    <SettingsFields
      disabled={!editable}
      errors={errors}
      fields={fields}
      values={values as never}
      onChange={set}
    />
  );

  return (
    <SettingsPage
      description={t("console.commerce.settings.memberships.description")}
      // The academy's commerce rules (`PATCH /commerce/admin/settings`, no scope).
      editing="academy-wide"
      title={title}
    >
      {!editable ? (
        <ReadOnlyNote>{t("console.commerce.settings.memberships.readOnly")}</ReadOnlyNote>
      ) : null}
      {/* One home per thing (backlog E9): plans are edited on the fee plans page (linked below);
          this page keeps the academy's defaults. */}
      <SettingsCard
        action={
          <Link
            className="type-small inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
            to="/finance/memberships/fee-plans"
          >
            {t("console.commerce.settings.memberships.catalogue.link")}{" "}
            <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </Link>
        }
        helper={t("console.commerce.settings.memberships.catalogue.helper")}
        title={t("console.commerce.settings.memberships.catalogue.title")}
      >
        <p className="type-small text-muted">
          {t("console.commerce.settings.memberships.catalogue.body")}
        </p>
      </SettingsCard>
      {/* Spec 058 E.26: prices moved to Settings › Pricing (versioned, scheduled). */}
      <SettingsCard
        action={
          <Link
            className="type-small inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
            to="/finance/pricing"
          >
            {t("console.commerce.settings.memberships.pricesMoved.link")}{" "}
            <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </Link>
        }
        helper={t("console.commerce.settings.memberships.pricesMoved.helper")}
        title={t("console.commerce.settings.memberships.pricesMoved.title")}
      />
      <SettingsCard
        helper={t("console.commerce.settings.memberships.refund.helper")}
        title={t("console.commerce.settings.memberships.refund.title")}
      >
        {card([
          {
            name: "refundApprovalThreshold",
            help: fieldHelp("membershipSettings", "refundApprovalThreshold"),
            label: t("console.commerce.settings.memberships.refund.threshold"),
            kind: "money",
            currency: s.currency,
          },
        ])}
      </SettingsCard>
      <SettingsCard
        action={
          <Link
            className="type-small inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
            to="/commerce/discounts"
          >
            {t("console.commerce.settings.memberships.sibling.promoCodes")}{" "}
            <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </Link>
        }
        helper={t("console.commerce.settings.memberships.sibling.helper")}
        title={t("console.commerce.settings.memberships.sibling.title")}
      >
        {card([
          {
            name: "secondChildPct",
            help: fieldHelp("membershipSettings", "secondChildPct"),
            label: t("console.commerce.settings.memberships.sibling.second"),
            kind: "number",
            min: 0,
            max: 50,
          },
          {
            name: "thirdPlusPct",
            label: t("console.commerce.settings.memberships.sibling.thirdPlus"),
            kind: "number",
            min: 0,
            max: 50,
          },
        ])}
      </SettingsCard>
      <SettingsCard
        helper={t("console.commerce.settings.memberships.freeze.helper")}
        title={t("console.commerce.settings.memberships.freeze.title")}
      >
        {card([
          {
            name: "freezeMin",
            label: t("console.commerce.settings.memberships.freeze.min"),
            kind: "number",
            min: 1,
          },
          {
            name: "freezeMax",
            help: fieldHelp("membershipSettings", "freezeMax"),
            label: t("console.commerce.settings.memberships.freeze.max"),
            kind: "number",
            min: 1,
          },
          {
            name: "freezeYear",
            help: fieldHelp("membershipSettings", "freezeYear"),
            label: t("console.commerce.settings.memberships.freeze.year"),
            kind: "number",
            min: 1,
          },
          {
            name: "freezeNotice",
            label: t("console.commerce.settings.memberships.freeze.notice"),
            kind: "number",
            min: 0,
          },
        ])}
      </SettingsCard>
      <SettingsCard
        helper={t("console.commerce.settings.memberships.dunning.helper")}
        title={t("console.commerce.settings.memberships.dunning.title")}
      >
        {card([
          {
            name: "reminderDays",
            label: t("console.commerce.settings.memberships.dunning.reminders"),
            kind: "text",
            placeholder: "-3, 0, 3, 7",
          },
          {
            name: "retryDays",
            help: fieldHelp("membershipSettings", "retryDays"),
            label: t("console.commerce.settings.memberships.dunning.retries"),
            kind: "text",
            placeholder: "1, 3, 7",
          },
          {
            name: "graceDays",
            help: fieldHelp("membershipSettings", "graceDays"),
            label: t("setting.commerce.dunning.graceDays"),
            kind: "number",
            min: 0,
            max: 60,
            description: t("setting.commerce.dunning.graceDays.description"),
          },
          {
            name: "autopayNoticeDays",
            label: t("console.commerce.settings.memberships.dunning.autopayNotice"),
            kind: "number",
            min: 1,
            max: 14,
            description: t("console.commerce.settings.memberships.dunning.autopayNoticeHint"),
          },
        ])}
      </SettingsCard>
      <SettingsCard title={t("console.commerce.settings.memberships.billing.title")}>
        {card([
          {
            name: "prorateFirstPeriod",
            help: fieldHelp("membershipSettings", "prorateFirstPeriod"),
            label: t("console.commerce.settings.memberships.billing.prorate"),
            kind: "switch",
            wide: true,
            description: t("console.commerce.settings.memberships.billing.prorateHint"),
          },
          {
            name: "maxInstalments",
            label: t("console.commerce.settings.memberships.billing.maxInstalments"),
            kind: "number",
            min: 2,
            max: 12,
          },
          {
            name: "planRecommendations",
            label: t("console.commerce.settings.memberships.billing.recommendations"),
            kind: "switch",
            wide: true,
            description: t("console.commerce.settings.memberships.billing.recommendationsHint"),
          },
        ])}
      </SettingsCard>
      <SettingsCard
        helper={t("console.commerce.settings.memberships.makeUp.helper")}
        title={t("console.commerce.settings.memberships.makeUp.title")}
      >
        {card([
          {
            name: "makeUpNever",
            label: t("console.commerce.settings.memberships.makeUp.never"),
            kind: "switch",
            wide: true,
          },
          {
            name: "makeUpCreditExpiryDays",
            help: fieldHelp("membershipSettings", "makeUpCreditExpiryDays"),
            label: t("console.commerce.settings.memberships.makeUp.expires"),
            kind: "number",
            min: 7,
            max: 730,
            hidden: (v) => v.makeUpNever === true,
          },
        ])}
      </SettingsCard>
      <ContextualSaveBar
        dirty={dirty}
        saving={update.isPending}
        onDiscard={() => {
          setDraft({});
          setErrors({});
        }}
        onSave={() => void save()}
      />
    </SettingsPage>
  );
}
