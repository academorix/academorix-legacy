import type { CommerceSettings } from "@academorix/api";
import { useCommerceSettings, useUpdateCommerceSettings } from "@academorix/api/react";
import { ArrowRight } from "@gravity-ui/icons";
import { toast } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import type { FieldValue, FormField, FormValues } from "../crud/types";
import {
  ContextualSaveBar,
  ReadOnlyNote,
  SettingsCard,
  SettingsFields,
  SettingsPage,
} from "../settings/kit";
import { ErrorNote, RowsSkeleton } from "../ui";
import { errorText, fieldErrors } from "./kit";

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
    suspendAfterDays: s.dunning.suspendAfterDays,
    prorateFirstPeriod: s.prorateFirstPeriod,
    maxInstalments: s.maxInstalments,
    makeUpNever: s.makeUpCreditExpiryDays === null,
    makeUpCreditExpiryDays: s.makeUpCreditExpiryDays,
  };
}

const num = (v: FieldValue) => (typeof v === "number" ? v : 0);

function toPatch(v: Values, currency: string): Partial<Omit<CommerceSettings, "currency" | "can">> {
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
      suspendAfterDays: num(v.suspendAfterDays),
    },
    prorateFirstPeriod: v.prorateFirstPeriod === true,
    maxInstalments: num(v.maxInstalments),
    makeUpCreditExpiryDays: v.makeUpNever === true ? null : num(v.makeUpCreditExpiryDays),
  };
}

/** Which server field group maps onto which form field. */
const ERROR_FIELD: Record<string, string> = {
  refundApprovalThreshold: "refundApprovalThreshold",
  sibling: "secondChildPct",
  freeze: "freezeMin",
  dunning: "suspendAfterDays",
  maxInstalments: "maxInstalments",
  makeUpCreditExpiryDays: "makeUpCreditExpiryDays",
};

export function MembershipsSettingsPage() {
  const q = useCommerceSettings();
  const update = useUpdateCommerceSettings();
  const [draft, setDraft] = useState<Values>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const baseline = useMemo(() => (q.data ? toValues(q.data) : null), [q.data]);
  const values = useMemo(() => ({ ...baseline, ...draft }), [baseline, draft]);
  const dirty = baseline
    ? Object.keys(draft).some((k) => JSON.stringify(draft[k]) !== JSON.stringify(baseline[k]))
    : false;

  const title = "Memberships & discounts";
  if (q.isError)
    return (
      <SettingsPage title={title}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </SettingsPage>
    );
  if (!q.data || !baseline)
    return (
      <SettingsPage title={title}>
        <RowsSkeleton label="Loading settings" rows={6} />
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
      if (num(values[k]) < 0 || num(values[k]) > 50) e[k] = "0–50%.";
    if (parseList(String(values.reminderDays ?? "")) === null)
      e.reminderDays = "Whole days, comma separated (e.g. -3, 0, 3).";
    if (parseList(String(values.retryDays ?? "")) === null)
      e.retryDays = "Whole days, comma separated.";
    if (num(values.freezeMin) > num(values.freezeMax)) e.freezeMax = "At least the minimum.";
    return e;
  };

  const save = async () => {
    const e = localErrors();
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      await update.mutateAsync({ patch: toPatch(values, s.currency) });
      setDraft({});
      toast.success(`${title} saved`);
    } catch (err) {
      const fe = fieldErrors(err);
      const mapped: Record<string, string> = {};
      for (const [k, m] of Object.entries(fe)) mapped[ERROR_FIELD[k] ?? k] = m;
      setErrors(mapped);
      toast.danger("Couldn't save", { description: errorText(err) });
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
      description="How memberships, discounts, refunds and late payments work across the academy."
      title={title}
    >
      {!editable ? (
        <ReadOnlyNote>View only — owners and admins can change these rules.</ReadOnlyNote>
      ) : null}
      <SettingsCard
        helper="Staff refunds above this amount wait for a second person. Family requests always need approval."
        title="Refund approval"
      >
        {card([
          {
            name: "refundApprovalThreshold",
            label: "Approval threshold",
            kind: "money",
            currency: s.currency,
          },
        ])}
      </SettingsCard>
      <SettingsCard
        action={
          <Link
            className="type-small inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
            to="/discounts"
          >
            Promo codes <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </Link>
        }
        helper="Applied to memberships and session packs, by child order in the household (the first child pays full)."
        title="Sibling discount"
      >
        {card([
          { name: "secondChildPct", label: "Second child (%)", kind: "number", min: 0, max: 50 },
          {
            name: "thirdPlusPct",
            label: "Third child and more (%)",
            kind: "number",
            min: 0,
            max: 50,
          },
        ])}
      </SettingsCard>
      <SettingsCard
        helper="Families can pause a membership; the period end and next bill move out by the frozen days."
        title="Freeze policy"
      >
        {card([
          { name: "freezeMin", label: "Shortest freeze (days)", kind: "number", min: 1 },
          { name: "freezeMax", label: "Longest freeze (days)", kind: "number", min: 1 },
          { name: "freezeYear", label: "Days per rolling year", kind: "number", min: 1 },
          { name: "freezeNotice", label: "Notice (days)", kind: "number", min: 0 },
        ])}
      </SettingsCard>
      <SettingsCard
        helper="Days relative to the due date (negative = before). Card retries only apply with autopay."
        title="Dunning schedule"
      >
        {card([
          {
            name: "reminderDays",
            label: "Reminders on days",
            kind: "text",
            placeholder: "-3, 0, 3, 7",
          },
          {
            name: "retryDays",
            label: "Retry the card on days",
            kind: "text",
            placeholder: "1, 3, 7",
          },
          {
            name: "suspendAfterDays",
            label: "Suspend after (days)",
            kind: "number",
            min: 3,
            max: 90,
            description: "A final notice goes out two days before.",
          },
        ])}
      </SettingsCard>
      <SettingsCard title="Billing">
        {card([
          {
            name: "prorateFirstPeriod",
            label: "Pro-rate the first period",
            kind: "switch",
            wide: true,
            description: "A membership that starts mid-period is charged only for the days left.",
          },
          {
            name: "maxInstalments",
            label: "Most instalments in a plan",
            kind: "number",
            min: 2,
            max: 12,
          },
        ])}
      </SettingsCard>
      <SettingsCard helper="Credit given for a missed or cancelled session." title="Make-up credit">
        {card([
          { name: "makeUpNever", label: "Never expires", kind: "switch", wide: true },
          {
            name: "makeUpCreditExpiryDays",
            label: "Expires after (days)",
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
