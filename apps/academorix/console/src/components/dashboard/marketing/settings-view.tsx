import type { MarketingSettingsView } from "@academorix/api";
import {
  useMarketingSettings,
  useSmsProvider,
  useUpdateMarketingSettings,
} from "@academorix/api/react";
import { parseClock } from "@academorix/domain";
import { CircleInfo } from "@gravity-ui/icons";
import { Button, Description, FieldError, Input, Label, TextArea, TextField } from "@heroui/react";
import { useMemo, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router";

import { useT } from "@/components/i18n/i18n";
import { ClockField } from "@/components/platform/clock-field";
import { ConfirmPressButton } from "@/components/platform/confirm-press-button";
import { notify } from "@/components/platform/notify";
import { useFieldErrors } from "@/components/platform/use-field-errors";

import { SettingsCard } from "../settings/kit";
import { ErrorNote, PageHeader, FormSkeleton } from "../ui";
import { channelsHrefFor } from "./ads/ads-model";
import { ProviderStatusChip, useErrorText } from "./shared";
import { Notice } from "@/components/platform";

/*
 * /marketing/settings (7.1–7.4): the academy's marketing settings — email sender, consent
 * text (EN / AR; the version is set by the server), quiet hours, frequency cap and approval
 * threshold. The SMS provider is configured under Settings → Integrations (plan §55); this page
 * only shows its status and links there.
 */
export function MarketingSettingsPage() {
  const t = useT();
  const location = useLocation();
  // Meta's sign-in returns here (`?metaAds=`, the server's return address); its card is in Ads.
  const toChannels = channelsHrefFor(location.search);
  const settings = useMarketingSettings();
  const sms = useSmsProvider({ enabled: !toChannels });
  if (toChannels) return <Navigate replace to={toChannels} />;
  return (
    <div className="mx-auto w-full max-w-[760px] space-y-5">
      <PageHeader
        description={t("marketing.settings.pageDescription")}
        title={t("marketing.settings.pageTitle")}
      />
      {settings.isError ? (
        <ErrorNote error={settings.error} onRetry={() => void settings.refetch()} />
      ) : !settings.data ? (
        <FormSkeleton label={t("marketing.settings.loading")} rows={6} />
      ) : (
        <SettingsForm settings={settings.data} />
      )}
      <SettingsCard
        action={sms.data ? <ProviderStatusChip status={sms.data.status} /> : null}
        helper={t("marketing.sms.movedHint")}
        title={t("marketing.sms.title")}
      >
        <Link className="text-link type-small" to={SMS_SETTINGS_HREF}>
          {t("marketing.sms.manage")}
        </Link>
      </SettingsCard>
    </div>
  );
}

/** Where the SMS provider is configured (Settings → Integrations, plan §55). */
export const SMS_SETTINGS_HREF = "/settings/integrations/sms/settings";

// --- marketing settings --------------------------------------------------------------------------

interface Draft {
  emailFromName: string;
  emailReplyTo: string;
  consentEn: string;
  consentAr: string;
  quietStart: string;
  quietEnd: string;
  frequencyCap: string;
  approvalThreshold: string;
}

const toDraft = (s: MarketingSettingsView): Draft => ({
  emailFromName: s.emailFromName,
  emailReplyTo: s.emailReplyTo ?? "",
  consentEn: s.consentText.en,
  consentAr: s.consentText.ar,
  quietStart: s.quietHours.start,
  quietEnd: s.quietHours.end,
  frequencyCap: String(s.frequencyCap),
  approvalThreshold: String(s.approvalThreshold),
});

const clock = (v: string): number | null => {
  try {
    return parseClock(v);
  } catch {
    return null;
  }
};

function SettingsForm({ settings }: { settings: MarketingSettingsView }) {
  const t = useT();
  const errorText = useErrorText();
  const save = useUpdateMarketingSettings();
  const fe = useFieldErrors([
    "emailFromName",
    "emailReplyTo",
    "quietHours.start",
    "quietHours.end",
    "frequencyCap",
    "approvalThreshold",
  ]);
  const initial = useMemo(() => toDraft(settings), [settings]);
  const [d, setD] = useState<Draft>(initial);
  const [serverError, setServerError] = useState<string | null>(null);
  // New saved settings replace the draft (adjusted while rendering, not in an effect).
  const [seenInitial, setSeenInitial] = useState(initial);
  if (seenInitial !== initial) {
    setSeenInitial(initial);
    setD(initial);
  }
  const readOnly = !settings.canEdit;
  const set = (k: keyof Draft) => (v: string) => {
    setD((x) => ({ ...x, [k]: v }));
    // Map draft field to server field path for clearing
    const serverField =
      k === "quietStart" ? "quietHours.start" : k === "quietEnd" ? "quietHours.end" : k;
    fe.clear(serverField);
  };
  const dirty = JSON.stringify(d) !== JSON.stringify(initial);

  // Same bounds as the domain's validatePolicy (legal floor 21:00–07:00), localised here.
  const start = clock(d.quietStart);
  const end = clock(d.quietEnd);
  const cap = Number(d.frequencyCap);
  const threshold = Number(d.approvalThreshold);
  const errors = {
    emailFromName: d.emailFromName.trim() ? null : t("marketing.settings.fromNameRequired"),
    emailReplyTo:
      !d.emailReplyTo.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.emailReplyTo.trim())
        ? null
        : t("marketing.settings.replyToInvalid"),
    quietStart:
      start === null
        ? t("marketing.settings.clockFormat")
        : start < 12 * 60 || start > 21 * 60
          ? t("marketing.settings.quietStartBound")
          : null,
    quietEnd:
      end === null
        ? t("marketing.settings.clockFormat")
        : end < 7 * 60 || end > 12 * 60
          ? t("marketing.settings.quietEndBound")
          : null,
    frequencyCap:
      Number.isInteger(cap) && cap >= 1 && cap <= 7 ? null : t("marketing.settings.capBound"),
    approvalThreshold:
      Number.isInteger(threshold) && threshold >= 1 && threshold <= 100_000
        ? null
        : t("marketing.settings.thresholdBound"),
    consent:
      d.consentEn.trim() && d.consentAr.trim() ? null : t("marketing.settings.consentRequired"),
  };
  const valid = Object.values(errors).every((e) => e === null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || readOnly) return;
    setServerError(null);
    try {
      await save.mutateAsync({
        version: settings.version,
        emailFromName: d.emailFromName.trim(),
        emailReplyTo: d.emailReplyTo.trim() || null,
        consentText: { en: d.consentEn.trim(), ar: d.consentAr.trim() },
        quietHours: { start: d.quietStart, end: d.quietEnd },
        frequencyCap: cap,
        approvalThreshold: threshold,
      });
      notify.success(t("marketing.settings.saved"));
    } catch (err) {
      const rest = fe.capture(err);
      setServerError(rest.length ? rest.join("; ") : errorText(err));
    }
  };

  return (
    <form className="space-y-5" noValidate onSubmit={(e) => void onSubmit(e)}>
      {readOnly ? (
        <p className="type-small flex items-start gap-1.5 text-muted">
          <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("marketing.settings.readOnly")}
        </p>
      ) : null}

      <SettingsCard
        helper={t("marketing.settings.sendersHelper")}
        title={t("marketing.settings.senders")}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            isDisabled={readOnly}
            isInvalid={!!errors.emailFromName || !!fe.errorOf("emailFromName")}
            isRequired
            value={d.emailFromName}
            onChange={set("emailFromName")}
          >
            <Label>{t("marketing.settings.fromName")}</Label>
            <Input maxLength={80} />
            <FieldError>{errors.emailFromName || fe.errorOf("emailFromName")}</FieldError>
          </TextField>
          <TextField
            isDisabled={readOnly}
            isInvalid={!!errors.emailReplyTo || !!fe.errorOf("emailReplyTo")}
            type="email"
            value={d.emailReplyTo}
            onChange={set("emailReplyTo")}
          >
            <Label>{t("marketing.settings.replyTo")}</Label>
            <Input autoComplete="off" />
            <Description>{t("marketing.settings.replyToHint")}</Description>
            <FieldError>{errors.emailReplyTo || fe.errorOf("emailReplyTo")}</FieldError>
          </TextField>
        </div>
      </SettingsCard>

      <SettingsCard
        helper={t("marketing.settings.consentHelper", { version: settings.consentTextVersion })}
        title={t("marketing.settings.consentText")}
      >
        <div className="space-y-3">
          <p className="type-small">
            <span className="text-muted">{t("marketing.settings.consentVersion")}: </span>
            <span className="font-semibold tabular-nums">{settings.consentTextVersion}</span>
          </p>
          <TextField
            isDisabled={readOnly}
            isInvalid={!d.consentEn.trim()}
            value={d.consentEn}
            onChange={set("consentEn")}
          >
            <Label>{t("marketing.settings.consentEn")}</Label>
            <TextArea dir="ltr" lang="en" rows={3} />
          </TextField>
          <TextField
            isDisabled={readOnly}
            isInvalid={!d.consentAr.trim()}
            value={d.consentAr}
            onChange={set("consentAr")}
          >
            <Label>{t("marketing.settings.consentAr")}</Label>
            <TextArea dir="rtl" lang="ar" rows={3} />
          </TextField>
          {errors.consent ? <p className="type-small text-danger">{errors.consent}</p> : null}
          <p className="type-small text-muted">{t("marketing.settings.consentVersionHint")}</p>
        </div>
      </SettingsCard>

      <SettingsCard
        helper={t("marketing.settings.policyHelper", { timezone: settings.timezone })}
        title={t("marketing.settings.policy")}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <ClockField
            errorMessage={errors.quietStart || fe.errorOf("quietHours.start")}
            isDisabled={readOnly}
            isInvalid={!!errors.quietStart || !!fe.errorOf("quietHours.start")}
            label={t("marketing.settings.quietStart")}
            value={d.quietStart}
            onChange={set("quietStart")}
          />
          <ClockField
            errorMessage={errors.quietEnd || fe.errorOf("quietHours.end")}
            isDisabled={readOnly}
            isInvalid={!!errors.quietEnd || !!fe.errorOf("quietHours.end")}
            label={t("marketing.settings.quietEnd")}
            value={d.quietEnd}
            onChange={set("quietEnd")}
          />
          <TextField
            isDisabled={readOnly}
            isInvalid={!!errors.frequencyCap || !!fe.errorOf("frequencyCap")}
            value={d.frequencyCap}
            onChange={set("frequencyCap")}
          >
            <Label>{t("marketing.settings.frequencyCap")}</Label>
            <Input inputMode="numeric" maxLength={1} />
            <Description>{t("marketing.settings.frequencyCapHint")}</Description>
            <FieldError>{errors.frequencyCap || fe.errorOf("frequencyCap")}</FieldError>
          </TextField>
          <TextField
            isDisabled={readOnly}
            isInvalid={!!errors.approvalThreshold || !!fe.errorOf("approvalThreshold")}
            value={d.approvalThreshold}
            onChange={set("approvalThreshold")}
          >
            <Label>{t("marketing.settings.approvalThreshold")}</Label>
            <Input inputMode="numeric" maxLength={6} />
            <Description>{t("marketing.settings.approvalThresholdHint")}</Description>
            <FieldError>{errors.approvalThreshold || fe.errorOf("approvalThreshold")}</FieldError>
          </TextField>
        </div>
      </SettingsCard>

      {serverError ? (
        <Notice kind="danger" role="alert">
          {serverError}
        </Notice>
      ) : null}

      {readOnly ? null : (
        <div className="flex justify-end gap-2">
          {/* Throws away edits you can retype: press twice, no dialog (ui.md, "Confirming"). */}
          <ConfirmPressButton
            armedLabel={t("console.confirmPress.discard")}
            isDisabled={!dirty || save.isPending}
            label={t("marketing.common.discard")}
            variant="secondary"
            onConfirm={() => setD(initial)}
          />
          <Button isDisabled={!dirty || !valid} isPending={save.isPending} type="submit">
            {t("marketing.settings.save")}
          </Button>
        </div>
      )}
    </form>
  );
}
