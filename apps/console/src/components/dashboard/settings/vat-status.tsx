import { isApiError } from "@academorix/api";
import { useBusinessEntities, useSetEntityVatStatus, useVatStatus } from "@academorix/api/react";
import {
  formatMoney,
  normaliseVatNumber,
  vatNumberValid,
  vatRegistrable,
  type BusinessEntity,
} from "@academorix/domain";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  Radio,
  RadioGroup,
  TextField,
} from "@heroui/react";
import { useEffect, useId, useState } from "react";
import { Link } from "react-router";

import { roleCan } from "@academorix/iam";

import { notify, Notice } from "@/components/platform";
import { useConsoleSession } from "@/lib/console-session";
import { errorSentence } from "@/components/platform/notify";
import { useI18n } from "@/lib/i18n";

import { formatDate } from "../format";

/*
 * The VAT answer (money audit D-B1, owner decision 2026-11-12): "Is this business registered for
 * VAT?" Two answers: "Not registered for VAT yet" (`not_registered`, a valid answer that clears the
 * reminder) or "Registered" with the tax number and the day VAT applies from. `unconfirmed` is never
 * offered: it only means "not answered yet". The server keeps issued invoices unchanged and is the
 * judge of the number; this screen warns before a date earlier than the last issued invoice.
 *
 *   VatAnswerFields   controlled fields, used by the onboarding fees step and the card below
 *   VatStatusCard     Settings, Invoicing: the academy's invoicing entity, saved on its own
 *   VatReminders      the console banner ("Confirm your VAT status") and the gentle threshold note
 */

export type VatAnswer = "not_registered" | "registered";

export interface VatAnswerValue {
  status: VatAnswer | null;
  number: string;
  effectiveFrom: string;
}

/** Today in the browser's calendar (YYYY-MM-DD); the server defaults to the academy's own day. */
export const todayIso = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Whether the answer is complete enough to send (the server checks the number again). */
export function vatAnswerReady(country: string, v: VatAnswerValue): boolean {
  if (!vatRegistrable(country)) return true;
  if (v.status === "not_registered") return true;
  if (v.status !== "registered") return false;
  return vatNumberValid(country, v.number) && /^\d{4}-\d{2}-\d{2}$/.test(v.effectiveFrom);
}

/** The request body for `setEntityVatStatus` from a ready answer. */
export function vatAnswerInput(country: string, v: VatAnswerValue) {
  if (!vatRegistrable(country) || v.status !== "registered")
    return { status: "not_registered" as const };
  return {
    status: "registered" as const,
    vatNumber: normaliseVatNumber(v.number),
    effectiveFrom: v.effectiveFrom,
  };
}

export function VatAnswerFields({
  country,
  value,
  onChange,
  lastInvoiceIssuedOn = null,
  serverNumberError = null,
}: {
  country: string;
  value: VatAnswerValue;
  onChange: (v: VatAnswerValue) => void;
  /** The newest issued invoice: a date before it gets a warning (issued invoices never change). */
  lastInvoiceIssuedOn?: string | null;
  serverNumberError?: string | null;
}) {
  const { t } = useI18n();
  const [touched, setTouched] = useState(false);
  if (!vatRegistrable(country))
    return (
      <p className="type-small text-muted">
        {t("console.vat.noVatCountry", {
          country: t.dynamic(`console.signup.country.${country}`, country),
        })}
      </p>
    );
  const registered = value.status === "registered";
  const numberBad =
    registered && (touched || value.number.length > 0) && !vatNumberValid(country, value.number);
  const early =
    registered &&
    !!lastInvoiceIssuedOn &&
    !!value.effectiveFrom &&
    value.effectiveFrom < lastInvoiceIssuedOn;
  return (
    <div className="space-y-3">
      <RadioGroup
        aria-label={t("console.vat.question")}
        className="grid gap-2 sm:grid-cols-2"
        value={value.status ?? ""}
        onChange={(v) =>
          onChange({
            ...value,
            status: v as VatAnswer,
            effectiveFrom: value.effectiveFrom || todayIso(),
          })
        }
      >
        <Label>{t("console.vat.question")}</Label>
        {(["not_registered", "registered"] as const).map((s) => (
          <Radio
            key={s}
            className="mt-0! w-full rounded-lg border border-separator data-[selected=true]:border-accent"
            value={s}
          >
            <Radio.Content className="w-full items-start gap-3 p-3">
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="type-small font-medium">{t(`console.vat.answer.${s}`)}</span>
                <span className="type-caption text-muted">{t(`console.vat.answerHint.${s}`)}</span>
              </span>
            </Radio.Content>
          </Radio>
        ))}
      </RadioGroup>
      {registered ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            isRequired
            isInvalid={numberBad || serverNumberError !== null}
            value={value.number}
            onBlur={() => setTouched(true)}
            onChange={(n) => onChange({ ...value, number: n })}
          >
            <Label>{t("console.onb.fees.taxNumber")}</Label>
            <Input dir="ltr" inputMode="text" />
            <Description>{t.dynamic(`console.onb.fees.vatFormat.${country}`, "")}</Description>
            <FieldError>{serverNumberError ?? t("console.onb.fees.taxNumberInvalid")}</FieldError>
          </TextField>
          <TextField
            isRequired
            value={value.effectiveFrom}
            onChange={(d) => onChange({ ...value, effectiveFrom: d })}
          >
            <Label>{t("console.vat.effectiveFrom")}</Label>
            <Input dir="ltr" type="date" />
            <Description>{t("console.vat.effectiveFromHint")}</Description>
          </TextField>
        </div>
      ) : null}
      {early && lastInvoiceIssuedOn ? (
        <Notice data-testid="vat-early-date" kind="warning" role="alert">
          {t("console.vat.earlyWarning", { date: formatDate(lastInvoiceIssuedOn) })}
        </Notice>
      ) : null}
    </div>
  );
}

const answerOf = (e: BusinessEntity | undefined): VatAnswerValue => ({
  status:
    e?.vatStatus === "registered"
      ? "registered"
      : e?.vatStatus === "not_registered"
        ? "not_registered"
        : null,
  number: e?.vatNumber ?? "",
  effectiveFrom: e?.vatEffectiveFrom ?? "",
});

/**
 * Settings, Invoicing: the VAT answer for the academy's invoicing entity (the one the server says
 * invoices are issued through). Owners / admins / finance (`finance.manage` reads the status).
 */
export function VatStatusCard({ entity: given }: { entity?: BusinessEntity } = {}) {
  const { t } = useI18n();
  const status = useVatStatus();
  const entities = useBusinessEntities(!given);
  const save = useSetEntityVatStatus();
  const titleId = useId();
  const entity = given ?? entities.data?.find((e) => e.id === status.data?.entityId);
  // The last-issued date is known for the academy's invoicing entity only.
  const lastIssued =
    entity && entity.id === status.data?.entityId ? status.data.lastInvoiceIssuedOn : null;
  const saved = answerOf(entity);
  // The edit starts from what is saved, and follows it when it changes (a save, another tab).
  const [draft, setDraft] = useState<{ from: string; value: VatAnswerValue } | null>(null);
  const savedKey = JSON.stringify(saved);
  const value = draft && draft.from === savedKey ? draft.value : saved;
  const setValue = (v: VatAnswerValue) => setDraft({ from: savedKey, value: v });
  const [serverNumberError, setServerNumberError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = !!entity;
  // The banner links here (`#vat-status`): bring the card into view once it renders.
  useEffect(() => {
    if (shown && !given && window.location.hash === "#vat-status")
      document.getElementById("vat-status")?.scrollIntoView({ block: "start" });
  }, [shown, given]);
  if (!entity || entity.status !== "active") return null;
  const country = entity.country;
  const dirty = JSON.stringify(value) !== savedKey && value.status !== null;
  const submit = async () => {
    setError(null);
    setServerNumberError(null);
    try {
      await save.mutateAsync({ id: entity.id, ...vatAnswerInput(country, value) });
      notify.success(t("console.vat.saved"));
    } catch (e) {
      const field = isApiError(e, "invalid_argument")
        ? e.details.find((d) => d.field === "vatNumber")
        : undefined;
      if (field) setServerNumberError(field.message);
      else setError(errorSentence(e));
    }
  };
  return (
    <section
      aria-labelledby={titleId}
      className="space-y-3 rounded-lg border border-separator bg-surface p-4"
      id={given ? undefined : "vat-status"}
    >
      <div className="space-y-0.5">
        <h2 className="font-semibold" id={titleId}>
          {t("console.vat.title")}
        </h2>
        <p className="type-small text-muted">
          {t("console.vat.helper", { name: entity.legalName })}
        </p>
      </div>
      <VatAnswerFields
        country={country}
        lastInvoiceIssuedOn={lastIssued}
        serverNumberError={serverNumberError}
        value={value}
        onChange={(v) => {
          setServerNumberError(null);
          setValue(v);
        }}
      />
      {error ? (
        <p className="type-small text-danger" role="alert">
          {error}
        </p>
      ) : null}
      {vatRegistrable(country) ? (
        <Button
          isDisabled={!dirty || !vatAnswerReady(country, value)}
          isPending={save.isPending}
          size="sm"
          onPress={() => void submit()}
        >
          {t("console.vat.save")}
        </Button>
      ) : null}
    </section>
  );
}

/**
 * The console's VAT reminders, for the people who may answer (the caller passes `enabled` from the
 * role map; the server answers only `finance.manage`). "Confirm your VAT status" while the entity
 * has not answered; a gentler note when invoicing nears the registration threshold. No legal
 * conclusion: "check with your accountant".
 */
export function VatReminders({ enabled }: { enabled: boolean }) {
  const { t } = useI18n();
  const status = useVatStatus({ enabled });
  const s = status.data;
  if (!enabled || !s?.entityId) return null;
  if (s.vatStatusNeedsConfirming)
    return (
      <Notice
        actions={
          <Link
            className="type-small font-medium text-accent underline"
            to="/settings/invoicing#vat-status"
          >
            {t("console.vat.banner.action")}
          </Link>
        }
        data-testid="vat-confirm-banner"
        kind="warning"
        layout="banner"
        title={t("console.vat.banner.title")}
      >
        {t("console.vat.banner.body")}
      </Notice>
    );
  if (s.vatThresholdNear)
    return (
      <Notice
        actions={
          <Link
            className="type-small font-medium text-accent underline"
            to="/settings/invoicing#vat-status"
          >
            {t("console.vat.threshold.action")}
          </Link>
        }
        data-testid="vat-threshold-note"
        kind="info"
        layout="banner"
        title={t("console.vat.threshold.title")}
      >
        {s.threshold && s.invoicedLast12Months
          ? t("console.vat.threshold.bodyAmounts", {
              invoiced: formatMoney(s.invoicedLast12Months),
              threshold: formatMoney(s.threshold),
            })
          : t("console.vat.threshold.body")}
      </Notice>
    );
  return null;
}

/** The shell's mount: only roles that may answer read the status (the server re-checks). */
export function VatBanner() {
  const role = useConsoleSession().me?.consoleRole ?? null;
  return <VatReminders enabled={roleCan(role, "finance.manage")} />;
}
