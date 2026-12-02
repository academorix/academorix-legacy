import type { SmsProviderView, SmsVerifyResult } from "@academorix/api";
import {
  useSetSmsCredentials,
  useSmsProvider,
  useUpdateSmsProvider,
  useVerifySmsProvider,
} from "@academorix/api/react";
import {
  ACCOUNT_MODELS,
  SMS_PROVIDERS,
  type AccountModel,
  type SmsProviderId,
} from "@academorix/domain";
import { CircleCheck, CircleXmark, Key } from "@gravity-ui/icons";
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
import { useState, type FormEvent } from "react";

import { useT } from "@/components/i18n/i18n";
import { notify } from "@/components/platform/notify";
import { useFieldErrors } from "@/components/platform/use-field-errors";

import { ProviderStatusChip, useErrorText, useFormatDateTime } from "../../marketing/shared";
import { ErrorNote, FormSkeleton } from "../../ui";
import { SettingsCard, SettingsPage } from "../kit";
import { Notice } from "@/components/platform";
import { SmsSenderIdCard } from "./senders-panels";

/*
 * /settings/integrations/sms/settings (spec 048 7.1–7.4, plan §55): the academy's SMS provider —
 * Unifonic or Twilio, Academorix-provided ("managed") or the academy's own account ("byo").
 * Notifications owns the config; Marketing and every other sender only use it. BYO credentials
 * are write-only: the form never shows a stored value, only "set on <date> by <name>" and a
 * Replace action. A provider is used only once verified with a test SMS to the admin's own number.
 */
export function SmsProviderSettingsPage() {
  const t = useT();
  const sms = useSmsProvider();
  return (
    <SettingsPage
      description={t("marketing.sms.helper")}
      itemId="integrations"
      title={t("marketing.sms.title")}
    >
      {sms.isError ? (
        <SettingsCard title={t("marketing.sms.title")}>
          <ErrorNote error={sms.error} onRetry={() => void sms.refetch()} />
        </SettingsCard>
      ) : !sms.data ? (
        <FormSkeleton label={t("marketing.sms.loading")} rows={4} />
      ) : (
        <>
          <SmsProviderCard view={sms.data} />
          <SmsSenderIdCard view={sms.data} />
        </>
      )}
    </SettingsPage>
  );
}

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
  // The credentials have their own permission (ACA-2676): shown, never offered, without it.
  const credsReadOnly = !view.canEditCredentials;

  const [provider, setProvider] = useState<SmsProviderId>(view.provider ?? "unifonic");
  const [model, setModel] = useState<AccountModel>(view.accountModel);
  const [sender, setSender] = useState(view.sender ?? "");
  // New saved values replace the form (adjusted while rendering, not in an effect).
  const savedKey = `${view.provider}|${view.accountModel}|${view.sender}`;
  const [seenSaved, setSeenSaved] = useState(savedKey);
  if (seenSaved !== savedKey) {
    setSeenSaved(savedKey);
    setProvider(view.provider ?? "unifonic");
    setModel(view.accountModel);
    setSender(view.sender ?? "");
  }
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
          <Notice kind="danger" role="alert">
            {t("marketing.sms.pausedBecause", { reason: view.pausedReason })}
          </Notice>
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
            className="space-y-3 rounded-surface border border-separator p-3"
          >
            <h3 className="flex items-center gap-1.5 font-semibold">
              <Key aria-hidden className="size-4" />
              {t("marketing.sms.credentials")}
            </h3>
            <p className="type-small text-muted">{t("marketing.sms.credentialsHint")}</p>
            {view.credentials.set && !credsShown ? (
              <div className="flex flex-wrap items-center gap-3">
                <p className="type-small">
                  {t("marketing.sms.credentialsSet", {
                    time: view.credentials.setAt ? when(view.credentials.setAt) : "—",
                    name: view.credentials.setByName ?? "—",
                  })}
                </p>
                {credsReadOnly ? null : (
                  <Button size="sm" variant="secondary" onPress={() => setReplacing(true)}>
                    {t("marketing.sms.replace")}
                  </Button>
                )}
              </div>
            ) : credsReadOnly ? (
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
            className="space-y-3 rounded-surface border border-separator p-3"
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
              <p aria-live="polite" className="flex items-center gap-2 type-small">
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
