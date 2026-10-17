import type { MarketingSettingsView, SmsProviderView, SmsVerifyResult } from "@academorix/api";
import {
  useMarketingSettings,
  useSetSmsCredentials,
  useSmsProvider,
  useUpdateMarketingSettings,
  useUpdateSmsProvider,
  useVerifySmsProvider,
} from "@academorix/api/react";
import {
  ACCOUNT_MODELS,
  parseClock,
  SMS_PROVIDERS,
  type AccountModel,
  type SmsProviderId,
} from "@academorix/domain";
import { CircleCheck, CircleInfo, CircleXmark, Key } from "@gravity-ui/icons";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  Radio,
  RadioGroup,
  TextArea,
  TextField,
} from "@heroui/react";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { useT } from "@/lib/i18n";
import { notify } from "@/components/platform/notify";
import { useFieldErrors } from "@/components/platform/use-field-errors";

import { SettingsCard } from "../settings/kit";
import { ErrorNote, PageHeader, FormSkeleton } from "../ui";
import { ProviderStatusChip, useErrorText, useFormatDateTime } from "./shared";

/*
 * /marketing/settings (7.1–7.4): the academy's marketing settings — email sender, consent
 * text (EN / AR; the version is set by the server), quiet hours, frequency cap and approval
 * threshold — and the SMS provider: Unifonic or Twilio, Academorix-provided ("managed") or
 * the academy's own account ("byo"). BYO credentials are write-only: the form never shows a
 * stored value, only "set on <date> by <name>" and a Replace action. A provider is used only
 * once verified with a test SMS to the admin's own number.
 */
export function MarketingSettingsPage() {
  const t = useT();
  const settings = useMarketingSettings();
  const sms = useSmsProvider();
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
      {sms.isError ? (
        <SettingsCard title={t("marketing.sms.title")}>
          <ErrorNote error={sms.error} onRetry={() => void sms.refetch()} />
        </SettingsCard>
      ) : !sms.data ? (
        <FormSkeleton label={t("marketing.sms.loading")} rows={4} />
      ) : (
        <SmsProviderCard view={sms.data} />
      )}
    </div>
  );
}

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
  useEffect(() => setD(initial), [initial]);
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
          <TextField
            isDisabled={readOnly}
            isInvalid={!!errors.quietStart || !!fe.errorOf("quietHours.start")}
            value={d.quietStart}
            onChange={set("quietStart")}
          >
            <Label>{t("marketing.settings.quietStart")}</Label>
            <Input inputMode="numeric" maxLength={5} placeholder="21:00" />
            <FieldError>{errors.quietStart || fe.errorOf("quietHours.start")}</FieldError>
          </TextField>
          <TextField
            isDisabled={readOnly}
            isInvalid={!!errors.quietEnd || !!fe.errorOf("quietHours.end")}
            value={d.quietEnd}
            onChange={set("quietEnd")}
          >
            <Label>{t("marketing.settings.quietEnd")}</Label>
            <Input inputMode="numeric" maxLength={5} placeholder="08:00" />
            <FieldError>{errors.quietEnd || fe.errorOf("quietHours.end")}</FieldError>
          </TextField>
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
        <p
          className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground"
          role="alert"
        >
          {serverError}
        </p>
      ) : null}

      {readOnly ? null : (
        <div className="flex justify-end gap-2">
          <Button
            isDisabled={!dirty || save.isPending}
            variant="secondary"
            onPress={() => setD(initial)}
          >
            {t("marketing.common.discard")}
          </Button>
          <Button isDisabled={!dirty || !valid} isPending={save.isPending} type="submit">
            {t("marketing.settings.save")}
          </Button>
        </div>
      )}
    </form>
  );
}

// --- SMS provider (notifications owns the config) ------------------------------------------------

const E164 = /^\+[1-9]\d{6,14}$/;

function SmsProviderCard({ view }: { view: SmsProviderView }) {
  const t = useT();
  const errorText = useErrorText();
  const when = useFormatDateTime();
  const update = useUpdateSmsProvider();
  const setCreds = useSetSmsCredentials();
  const verify = useVerifySmsProvider();
  const fe = useFieldErrors(["provider", "accountModel", "sender", "testNumber"]);
  const readOnly = !view.canEdit;

  const [provider, setProvider] = useState<SmsProviderId>(view.provider ?? "unifonic");
  const [model, setModel] = useState<AccountModel>(view.accountModel);
  const [sender, setSender] = useState(view.sender ?? "");
  useEffect(() => {
    setProvider(view.provider ?? "unifonic");
    setModel(view.accountModel);
    setSender(view.sender ?? "");
  }, [view.provider, view.accountModel, view.sender]);
  const configDirty =
    provider !== view.provider || model !== view.accountModel || sender !== (view.sender ?? "");

  // Write-only credentials: values live only in this form until submitted, then are cleared.
  const [replacing, setReplacing] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const fields = view.credentialFields.find((f) => f.provider === provider)?.fields ?? [];
  const credsShown = !view.credentials.set || replacing || provider !== view.provider;
  const credsComplete = fields.every((f) => (values[f.name] ?? "").trim().length > 0);

  const [testNumber, setTestNumber] = useState("");
  const [verifyResult, setVerifyResult] = useState<SmsVerifyResult | null>(null);

  const saveConfig = async () => {
    try {
      await update.mutateAsync({
        version: view.version,
        provider,
        accountModel: model,
        sender: sender.trim(),
      });
      notify.success(t("marketing.sms.saved"));
    } catch (e) {
      const rest = fe.capture(e);
      notify.danger(t("marketing.sms.saveFailed"), {
        description: rest.length ? rest.join("; ") : errorText(e),
      });
    }
  };
  const saveCreds = async (e: FormEvent) => {
    e.preventDefault();
    if (!credsComplete) return;
    try {
      await setCreds.mutateAsync({ provider, values });
      setValues({});
      setReplacing(false);
      notify.success(t("marketing.sms.credentialsSaved"));
    } catch (err) {
      const rest = fe.capture(err);
      notify.danger(t("marketing.sms.saveFailed"), {
        description: rest.length ? rest.join("; ") : errorText(err),
      });
    }
  };
  const runVerify = async () => {
    setVerifyResult(null);
    try {
      setVerifyResult(await verify.mutateAsync({ testNumber: testNumber.trim() }));
    } catch (e) {
      const rest = fe.capture(e);
      notify.danger(t("marketing.sms.verifyFailed"), {
        description: rest.length ? rest.join("; ") : errorText(e),
      });
    }
  };

  return (
    <SettingsCard
      action={<ProviderStatusChip status={view.status} />}
      helper={t("marketing.sms.helper")}
      title={t("marketing.sms.title")}
    >
      <div className="space-y-5">
        {view.status === "paused" && view.pausedReason ? (
          <p
            className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground"
            role="alert"
          >
            {t("marketing.sms.pausedBecause", { reason: view.pausedReason })}
          </p>
        ) : null}
        {view.verifiedAt ? (
          <p className="type-small text-muted">
            {t("marketing.sms.verifiedAt", { time: when(view.verifiedAt) })}
          </p>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <RadioGroup
            isDisabled={readOnly}
            value={provider}
            onChange={(v) => setProvider(v as SmsProviderId)}
          >
            <Label>{t("marketing.sms.provider")}</Label>
            {SMS_PROVIDERS.map((p) => (
              <Radio key={p} value={p}>
                <Radio.Content>
                  <Radio.Control>
                    <Radio.Indicator />
                  </Radio.Control>
                  <Label>{t(`marketing.sms.providerName.${p}`)}</Label>
                </Radio.Content>
              </Radio>
            ))}
          </RadioGroup>
          <RadioGroup
            isDisabled={readOnly}
            value={model}
            onChange={(v) => setModel(v as AccountModel)}
          >
            <Label>{t("marketing.sms.accountModel")}</Label>
            {ACCOUNT_MODELS.map((m) => (
              <Radio key={m} value={m}>
                <Radio.Content>
                  <Radio.Control>
                    <Radio.Indicator />
                  </Radio.Control>
                  <Label>{t(`marketing.sms.model.${m}`)}</Label>
                  <Description>{t(`marketing.sms.model.${m}.hint`)}</Description>
                </Radio.Content>
              </Radio>
            ))}
          </RadioGroup>
        </div>

        <TextField isDisabled={readOnly} value={sender} onChange={setSender}>
          <Label>{t(`marketing.sms.sender.${provider}`)}</Label>
          <Input autoComplete="off" maxLength={64} />
          <Description>{t(`marketing.sms.senderHint.${provider}`)}</Description>
        </TextField>

        {model === "managed" ? (
          <p className="type-small flex items-start gap-1.5">
            {view.managedAvailable[provider] ? (
              <CircleCheck aria-hidden className="mt-0.5 size-3.5 shrink-0 text-success" />
            ) : (
              <CircleXmark aria-hidden className="mt-0.5 size-3.5 shrink-0 text-danger" />
            )}
            {view.managedAvailable[provider]
              ? t("marketing.sms.managedAvailable", {
                  provider: t(`marketing.sms.providerName.${provider}`),
                })
              : t("marketing.sms.managedUnavailable", {
                  provider: t(`marketing.sms.providerName.${provider}`),
                })}
            <span className="text-muted"> · {t("marketing.sms.creditsPhase2")}</span>
          </p>
        ) : null}

        {readOnly ? null : (
          <div className="flex justify-end">
            <Button
              isDisabled={!configDirty || !sender.trim()}
              isPending={update.isPending}
              variant="secondary"
              onPress={() => void saveConfig()}
            >
              {t("marketing.sms.saveConfig")}
            </Button>
          </div>
        )}

        {model === "byo" ? (
          <section
            aria-label={t("marketing.sms.credentials")}
            className="space-y-3 rounded-md border border-separator p-3"
          >
            <h3 className="flex items-center gap-1.5 font-semibold">
              <Key aria-hidden className="size-4" />
              {t("marketing.sms.credentials")}
            </h3>
            <p className="type-small text-muted">{t("marketing.sms.credentialsHint")}</p>
            {view.credentials.set && !credsShown ? (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm">
                  {t("marketing.sms.credentialsSet", {
                    time: view.credentials.setAt ? when(view.credentials.setAt) : "—",
                    name: view.credentials.setByName ?? "—",
                  })}
                </p>
                {readOnly ? null : (
                  <Button size="sm" variant="secondary" onPress={() => setReplacing(true)}>
                    {t("marketing.sms.replace")}
                  </Button>
                )}
              </div>
            ) : readOnly ? (
              <p className="type-small text-muted">{t("marketing.sms.credentialsNotSet")}</p>
            ) : (
              <form
                autoComplete="off"
                className="space-y-3"
                noValidate
                onSubmit={(e) => void saveCreds(e)}
              >
                {fields.map((f) => (
                  <TextField
                    key={f.name}
                    isRequired
                    type={f.secret ? "password" : "text"}
                    value={values[f.name] ?? ""}
                    onChange={(v) => setValues((x) => ({ ...x, [f.name]: v }))}
                  >
                    <Label>{f.label}</Label>
                    <Input autoComplete={f.secret ? "new-password" : "off"} spellCheck={false} />
                  </TextField>
                ))}
                <div className="flex flex-wrap justify-end gap-2">
                  {replacing ? (
                    <Button
                      variant="secondary"
                      onPress={() => {
                        setValues({});
                        setReplacing(false);
                      }}
                    >
                      {t("marketing.common.cancel")}
                    </Button>
                  ) : null}
                  <Button isDisabled={!credsComplete} isPending={setCreds.isPending} type="submit">
                    {t("marketing.sms.saveCredentials")}
                  </Button>
                </div>
              </form>
            )}
          </section>
        ) : null}

        {readOnly ? null : (
          <section
            aria-label={t("marketing.sms.verify")}
            className="space-y-3 rounded-md border border-separator p-3"
          >
            <h3 className="font-semibold">{t("marketing.sms.verify")}</h3>
            <div className="flex flex-wrap items-end gap-3">
              <TextField
                className="w-64"
                isInvalid={testNumber.length > 0 && !E164.test(testNumber.trim())}
                type="tel"
                value={testNumber}
                onChange={setTestNumber}
              >
                <Label>{t("marketing.sms.testNumber")}</Label>
                <Input autoComplete="tel" dir="ltr" inputMode="tel" placeholder="+9715…" />
                <Description>{t("marketing.sms.testNumberHint")}</Description>
                <FieldError>{t("marketing.sms.testNumberInvalid")}</FieldError>
              </TextField>
              <Button
                isDisabled={!E164.test(testNumber.trim()) || view.status === "unconfigured"}
                isPending={verify.isPending}
                onPress={() => void runVerify()}
              >
                {t("marketing.sms.verifyAction")}
              </Button>
            </div>
            {verifyResult ? (
              <p aria-live="polite" className="flex items-center gap-2 text-sm">
                <ProviderStatusChip status={verifyResult.status} />
                {verifyResult.message}
              </p>
            ) : null}
          </section>
        )}
      </div>
    </SettingsCard>
  );
}
