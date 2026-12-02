import { PageState } from "@/components/platform/page-states";
import type { PersonConsentView } from "@academorix/api";
import { usePersonMarketingConsent, useRecordMarketingConsent } from "@academorix/api/react";
import { MAX_SINGLE_SEND_RECIPIENTS, type Id, type MarketingChannel } from "@academorix/domain";
import { CircleCheck, CircleMinus, CircleXmark, Ban } from "@gravity-ui/icons";
import { Button, Checkbox, Description, Input, Label, TextField } from "@heroui/react";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router";

import { useCanOpen } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";
import { InlineDisclosure } from "@/components/platform/disclosure-section";
import { notify } from "@/components/platform/notify";

import type { SingleSendSeed } from "./campaign-wizard";
import { CheckList, useChannelLabel, useErrorText, useFormatDateTime } from "./shared";
import { Notice } from "@/components/platform";

/*
 * Marketing on the household drawer: the "Send marketing message" single send (2.9 — the same
 * wizard without the audience step, to the household's guardians only, consent still checked
 * by the server) and per-guardian marketing consent (6.6): what each guardian answered, with the
 * history. ACA-2584 (CTO ruling, FIG-88): marketing consent is never on paper and never given by
 * staff, so staff can only record a STOP request the person made (in person or by phone): channels,
 * optional evidence, a tick that the person asked. The person opts in themselves. Hidden unless the
 * role can open /marketing.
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
      className="space-y-3 rounded-surface border border-separator p-3"
      data-testid="marketing-consent"
    >
      <p className="font-semibold">{name}</p>
      <PageState
        error={q.error}
        isPending={!q.data}
        label={t("marketing.consent.loading")}
        onRetry={() => void q.refetch()}
        rows={2}
      >
        {q.data ? <ConsentBody view={q.data} /> : null}
      </PageState>
    </div>
  );
}

function ConsentBody({ view }: { view: PersonConsentView }) {
  const t = useT();
  const channel = useChannelLabel();
  const when = useFormatDateTime();
  const errorText = useErrorText();
  const record = useRecordMarketingConsent();
  const [capturing, setCapturing] = useState(false);
  const [asked, setAsked] = useState(false);
  // Only the channels the person is opted in on can be stopped.
  const stoppable = view.channels.filter((c) => c.value === "opt_in").map((c) => c.channel);
  const [channels, setChannels] = useState<MarketingChannel[]>([]);
  const [evidence, setEvidence] = useState("");

  const reset = () => {
    setCapturing(false);
    setAsked(false);
    setChannels([]);
    setEvidence("");
  };

  const submit = async () => {
    try {
      await record.mutateAsync({
        userId: view.userId,
        channels,
        value: "opt_out",
        source: "console_staff",
        textVersion: view.consentText.version,
        evidence: evidence.trim() || null,
      });
      notify.success(t("marketing.consent.stopRecorded"));
      reset();
    } catch (e) {
      notify.danger(t("marketing.consent.recordFailed"), { description: errorText(e) });
    }
  };

  return (
    <div className="space-y-3">
      {view.marketingBlocker ? (
        <Notice kind="danger" icon={Ban}>
          {t("marketing.consent.blocked", { reason: view.marketingBlocker })}
        </Notice>
      ) : null}
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {view.channels.map((c) => {
          const I = VALUE_ICON[c.value];
          return (
            <li key={c.channel} className="flex items-start gap-1.5 type-small">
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

      <p className="type-small text-muted">{t("marketing.consent.staffStopOnly")}</p>
      {capturing ? (
        <div className="space-y-3 rounded-surface border border-separator bg-surface p-3">
          <CheckList<MarketingChannel>
            label={t("marketing.consent.channels")}
            options={stoppable.map((c) => ({ id: c, label: channel(c) }))}
            value={channels}
            onChange={setChannels}
          />
          <TextField value={evidence} onChange={setEvidence}>
            <Label>{t("marketing.consent.evidence")}</Label>
            <Input maxLength={120} />
            <Description>{t("marketing.consent.evidenceHint")}</Description>
          </TextField>
          <Checkbox isSelected={asked} onChange={setAsked}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <Label>{t("marketing.consent.declined")}</Label>
            </Checkbox.Content>
          </Checkbox>
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="secondary" onPress={reset}>
              {t("marketing.common.cancel")}
            </Button>
            <Button
              isDisabled={!asked || channels.length === 0}
              isPending={record.isPending}
              size="sm"
              onPress={() => void submit()}
            >
              {t("marketing.consent.recordStop")}
            </Button>
          </div>
        </div>
      ) : stoppable.length ? (
        <Button size="sm" variant="secondary" onPress={() => setCapturing(true)}>
          {t("marketing.consent.captureStop")}
        </Button>
      ) : null}

      {view.history.length ? (
        <InlineDisclosure
          className="type-small"
          label={t("marketing.consent.history", { count: view.history.length })}
          triggerClassName="font-medium"
        >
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
        </InlineDisclosure>
      ) : null}
    </div>
  );
}
