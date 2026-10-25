import type { PersonConsentView } from "@academorix/api";
import { usePersonMarketingConsent, useRecordMarketingConsent } from "@academorix/api/react";
import {
  MARKETING_CHANNELS,
  MAX_SINGLE_SEND_RECIPIENTS,
  type Id,
  type MarketingChannel,
} from "@academorix/domain";
import { CircleCheck, CircleMinus, CircleXmark, Ban } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  Description,
  Input,
  Label,
  Radio,
  RadioGroup,
  TextField,
} from "@heroui/react";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router";

import { useCanOpen } from "@/lib/access";
import { useI18n, useT } from "@/lib/i18n";
import { notify } from "@/components/platform/notify";

import { ErrorNote, RowsSkeleton } from "../ui";
import type { SingleSendSeed } from "./campaign-wizard";
import { CheckList, useChannelLabel, useErrorText, useFormatDateTime } from "./shared";

/*
 * Marketing on the household drawer: the "Send marketing message" single send (2.9 — the same
 * wizard without the audience step, to the household's guardians only, consent still checked
 * by the server) and per-guardian consent capture (6.6 — checkbox against the shown text
 * version, channels, source, optional evidence; history below). Hidden unless the role can
 * open /marketing.
 */

/** Opens the single-send wizard for these guardians, or null when marketing is not open. */
export function useSendMarketingMessage() {
  const canOpen = useCanOpen();
  const navigate = useNavigate();
  const allowed = canOpen("/marketing/campaigns");
  const open = useCallback(
    (household: { name: string; guardianUserIds: readonly string[] }) => {
      const single: SingleSendSeed = {
        userIds: household.guardianUserIds.slice(0, MAX_SINGLE_SEND_RECIPIENTS),
        label: household.name,
      };
      void navigate("/marketing/campaigns/new", { state: { single } });
    },
    [navigate],
  );
  return allowed ? open : null;
}

/** Whether the household drawer shows marketing consent at all. */
export function useMarketingOpen(): boolean {
  return useCanOpen()("/marketing/campaigns");
}

const VALUE_ICON = { opt_in: CircleCheck, opt_out: CircleXmark, none: CircleMinus } as const;

export function MarketingConsentCard({ userId, name }: { userId: Id<"user">; name: string }) {
  const t = useT();
  const q = usePersonMarketingConsent(userId);
  return (
    <div
      className="space-y-3 rounded-md border border-separator p-3"
      data-testid="marketing-consent"
    >
      <p className="font-semibold">{name}</p>
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <RowsSkeleton label={t("marketing.consent.loading")} rows={2} />
      ) : (
        <ConsentBody view={q.data} />
      )}
    </div>
  );
}

function ConsentBody({ view }: { view: PersonConsentView }) {
  const t = useT();
  const { locale } = useI18n();
  const channel = useChannelLabel();
  const when = useFormatDateTime();
  const errorText = useErrorText();
  const record = useRecordMarketingConsent();
  const [capturing, setCapturing] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [value, setValue] = useState<"opt_in" | "opt_out">("opt_in");
  const [channels, setChannels] = useState<MarketingChannel[]>([]);
  const [source, setSource] = useState<"registration" | "console_staff">("console_staff");
  const [evidence, setEvidence] = useState("");
  const text =
    locale === "ar"
      ? view.consentText.ar
      : locale === "ru"
        ? view.consentText.ru || view.consentText.en
        : view.consentText.en;

  const reset = () => {
    setCapturing(false);
    setAgreed(false);
    setChannels([]);
    setEvidence("");
    setValue("opt_in");
  };

  const submit = async () => {
    try {
      await record.mutateAsync({
        userId: view.userId,
        channels,
        value,
        source,
        textVersion: view.consentText.version,
        evidence: evidence.trim() || null,
      });
      notify.success(t("marketing.consent.recorded"));
      reset();
    } catch (e) {
      notify.danger(t("marketing.consent.recordFailed"), { description: errorText(e) });
    }
  };

  return (
    <div className="space-y-3">
      {view.marketingBlocker ? (
        <p className="type-small flex items-start gap-1.5 rounded-sm bg-danger-soft px-2 py-1.5 text-danger-soft-foreground">
          <Ban aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("marketing.consent.blocked", { reason: view.marketingBlocker })}
        </p>
      ) : null}
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {view.channels.map((c) => {
          const I = VALUE_ICON[c.value];
          return (
            <li key={c.channel} className="flex items-start gap-1.5 text-sm">
              <I
                aria-hidden
                className={`mt-0.5 size-4 shrink-0 ${c.value === "opt_in" ? "text-success" : c.value === "opt_out" ? "text-danger" : "text-muted"}`}
              />
              <span>
                {channel(c.channel)}: {t(`marketing.consent.value.${c.value}`)}
                {c.changedAt ? (
                  <span className="type-small block text-muted">
                    {when(c.changedAt)}
                    {c.textVersion
                      ? ` · ${t("marketing.consent.version", { version: c.textVersion })}`
                      : ""}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>

      {capturing ? (
        <div className="space-y-3 rounded-md bg-surface-secondary p-3">
          <blockquote
            className="text-sm whitespace-pre-line"
            lang={locale === "ar" ? "ar" : locale === "ru" && view.consentText.ru ? "ru" : "en"}
          >
            {text}
          </blockquote>
          <p className="type-small text-muted">
            {t("marketing.consent.version", { version: view.consentText.version })}
          </p>
          <RadioGroup
            orientation="horizontal"
            value={value}
            onChange={(v) => setValue(v as "opt_in" | "opt_out")}
          >
            <Label>{t("marketing.consent.choice")}</Label>
            {(["opt_in", "opt_out"] as const).map((v) => (
              <Radio key={v} value={v}>
                <Radio.Content>
                  <Radio.Control>
                    <Radio.Indicator />
                  </Radio.Control>
                  <Label>{t(`marketing.consent.choice.${v}`)}</Label>
                </Radio.Content>
              </Radio>
            ))}
          </RadioGroup>
          <CheckList<MarketingChannel>
            label={t("marketing.consent.channels")}
            options={MARKETING_CHANNELS.map((c) => ({ id: c, label: channel(c) }))}
            value={channels}
            onChange={setChannels}
          />
          <RadioGroup
            orientation="horizontal"
            value={source}
            onChange={(v) => setSource(v as "registration" | "console_staff")}
          >
            <Label>{t("marketing.consent.source")}</Label>
            {(["registration", "console_staff"] as const).map((s) => (
              <Radio key={s} value={s}>
                <Radio.Content>
                  <Radio.Control>
                    <Radio.Indicator />
                  </Radio.Control>
                  <Label>{t(`marketing.consent.source.${s}`)}</Label>
                </Radio.Content>
              </Radio>
            ))}
          </RadioGroup>
          <TextField value={evidence} onChange={setEvidence}>
            <Label>{t("marketing.consent.evidence")}</Label>
            <Input maxLength={120} />
            <Description>{t("marketing.consent.evidenceHint")}</Description>
          </TextField>
          <Checkbox isSelected={agreed} onChange={setAgreed}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <Label>
                {value === "opt_in"
                  ? t("marketing.consent.agreed")
                  : t("marketing.consent.declined")}
              </Label>
            </Checkbox.Content>
          </Checkbox>
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="secondary" onPress={reset}>
              {t("marketing.common.cancel")}
            </Button>
            <Button
              isDisabled={!agreed || channels.length === 0}
              isPending={record.isPending}
              size="sm"
              onPress={() => void submit()}
            >
              {t("marketing.consent.record")}
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="secondary" onPress={() => setCapturing(true)}>
          {t("marketing.consent.capture")}
        </Button>
      )}

      {view.history.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">
            {t("marketing.consent.history", { count: view.history.length })}
          </summary>
          <ol className="mt-2 space-y-1.5">
            {view.history.map((h) => (
              <li key={h.id} className="type-small">
                <time className="text-muted" dateTime={h.at}>
                  {when(h.at)}
                </time>{" "}
                · {channel(h.channel)} · {t(`marketing.consent.record.${h.value}`)} ·{" "}
                {t(`marketing.consent.source.${h.source}`)}
                {h.textVersion
                  ? ` · ${t("marketing.consent.version", { version: h.textVersion })}`
                  : ""}
                {h.actorName ? ` · ${h.actorName}` : ""}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </div>
  );
}
