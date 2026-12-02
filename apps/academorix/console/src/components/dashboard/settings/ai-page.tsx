import type { AiSettings } from "@academorix/api";
import {
  useAiSettings,
  useAssistantAvailability,
  useCheckAiProvider,
  useFlag,
  useUpdateAiSettings,
} from "@academorix/api/react";
import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import {
  AI_NOTICE_VERSION,
  FAMILY_CONSENT_DOCUMENTS,
  aiProviderNeedsCheck,
  aiProviderStatusKind,
  familyConsentDocumentUrl,
} from "@academorix/domain";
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
import { useState } from "react";

import { AiMark } from "@/components/platform/ai-mark";
import { ExternalLink } from "@/components/platform/external-link";
import { errorSentence, notify } from "@/components/platform/notify";
import { useI18n, useT, useTn } from "@/components/i18n/i18n";

import { ErrorNote, FormSkeleton } from "../ui";
import { AiAllowancesCard } from "./ai-allowances-card";
import { AiChannelPreviewCard } from "./ai/channel-preview";
import { AiCreditsCards } from "./ai-credits-card";
import { AiQualityModesCard } from "./ai-quality-modes-card";
import { readAiSettings } from "./ai-settings-model";
import { AiVideoOutsideUsCard } from "./ai-video-outside-us-card";
import { AiSkewGuard, AiSkewNote } from "./ai-skew-note";
import { ReadOnlyNote, SettingsPage } from "./kit";

/*
 * Settings → AI (row 20.23): the academy's AI switch, provider and monthly limit — moved out of
 * the Assistant drawer, which now only chats. Everyone can open it and see whether AI is on;
 * owners / admins (settings.tenant.edit, the server's `canManage`) turn it on or off and set the
 * limit. The provider choice (Platform default · Claude API · Amazon Bedrock) shows only when the
 * server says so (`canChooseProvider`: the operator allows Bedrock); otherwise the provider in
 * effect is shown read-only and a save keeps what is stored. The model, the Bedrock Region and the
 * capability notes (web search, image understanding and prompt caching are the Claude API's) come
 * from the server, read-only. A provider whose secret isn't set says which secret — the value is
 * set by a person in the secret manager, never here. The form is keyed by the saved values, so a
 * save elsewhere resets it. When the notice changed since an admin accepted it
 * (`noticeOutdated`, addendum D3) AI is paused, and the page says so and offers the new notice.
 * Below it, match video AI outside the US (`ai-video-outside-us-card.tsx`, ACA-2499): its own
 * switch and words dialog, saved apart from this form.
 * Everyone who opens the page reads how long each provider keeps requests (`AiRetentionNote`,
 * ACA-2892) with a link to the published sub-processor list.
 * ACA-2554 gate (CTO, 2 Dec 2026): while the operator gate `ai.provider.anthropicAthleteData` is off
 * (the server's Member Config says so; nothing here decides it), a line under the Claude API choice
 * says athlete data stays on Amazon Bedrock in Sweden (EU) whichever provider is chosen; the choice
 * still steers every other request (`console.assistant.settings.provider.athleteDataNote`).
 */

export function AiSettingsPage() {
  const t = useT();
  const tn = useTn();
  const q = useAiSettings();
  // The server's answer is read through `readAiSettings`: an older or newer API can leave a field
  // out, and the page shows a "reload" note for an answer it can't read instead of crashing (ACA-2087).
  const read = q.data ? readAiSettings(q.data) : null;
  const settings = read?.kind === "ok" ? read.settings : null;
  // Assistant modes (ACA-1515): only while the server says they are on for this academy.
  const availability = useAssistantAvailability(!!settings?.enabled);
  const modesOn = availability.data?.features?.qualityModes === true;
  return (
    <SettingsPage title={t("settings.item.ai")} description={tn("settings.item.ai.description")}>
      {q.isPending ? (
        <FormSkeleton label={t("console.settings.loading")} rows={4} />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !settings ? (
        <AiSkewNote />
      ) : settings.canManage ? (
        <AiSettingsCard
          key={`${settings.providerChoice}:${settings.monthlyCap}`}
          settings={settings}
        />
      ) : (
        <ReadOnlyNote>
          {settings.enabled
            ? t("console.assistant.settings.title")
            : settings.noticeOutdated
              ? t("console.assistant.settings.noticeChanged")
              : `${t("console.assistant.settings.off")}. ${t("console.assistant.error.askAdmin")}`}
        </ReadOnlyNote>
      )}
      {/* Match video AI outside the US (ACA-2499): everyone sees the state, owners / admins change
          it after accepting its words. */}
      {settings ? <AiVideoOutsideUsCard settings={settings} /> : null}
      {settings ? <AiRetentionNote /> : null}
      {/* The cards below read their own queries; a card that meets an answer it can't read shows the
          same note instead of taking the page down. */}
      {settings?.enabled && modesOn ? (
        <AiSkewGuard>
          <AiQualityModesCard />
        </AiSkewGuard>
      ) : null}
      {settings?.enabled ? (
        <AiSkewGuard>
          <AiCreditsCards canManage={settings.canManage} />
        </AiSkewGuard>
      ) : null}
      {/* The two allowances (Sidekick, Video Analytics): owners / admins, whatever the AI switch
          says (Video Analytics runs on our own models, not the AI provider). */}
      {settings?.canManage ? (
        <AiSkewGuard>
          <AiAllowancesCard />
        </AiSkewGuard>
      ) : null}
      {/* How an answer reads in each chat app that is switched on (ACA-2731, `ai.channels.*`):
          owners / admins; nothing shows while every channel flag is off. */}
      {settings?.canManage ? <AiChannelPreviewCard /> : null}
    </SettingsPage>
  );
}

/** The published sub-processor list (DPA Annex C), the one public list the consent step links to. */
const SUB_PROCESSORS_PATH =
  FAMILY_CONSENT_DOCUMENTS.find((d) => d.kind === "sub_processors")?.path ?? "/legal/dpa#annex-c";

/**
 * How long each AI provider keeps a request (ACA-2892, CTO 30 Nov 2026), said plainly to everyone
 * who opens Settings → AI: the Claude API keeps requests for Anthropic's standard retention period
 * (Anthropic declined zero data retention); Amazon Bedrock does not pass them to the company that
 * makes the model; a request that uses athlete information runs on Amazon Bedrock only (ACA-2554
 * gate: the academy's Claude API choice does not carry it while the gate is off). Links to the
 * sub-processor list. Facts only, no promise.
 */
function AiRetentionNote() {
  const { t, locale } = useI18n();
  return (
    <section
      aria-labelledby="ai-retention-title"
      className="type-small space-y-1.5 rounded-surface border border-separator px-4 py-3"
      data-testid="ai-retention-note"
    >
      <h2 className="font-semibold" id="ai-retention-title">
        {t("console.assistant.settings.retention.title")}
      </h2>
      <ul className="list-disc space-y-0.5 ps-5 text-muted">
        <li>{t("console.assistant.settings.retention.claudeApi")}</li>
        <li>{t("console.assistant.settings.retention.amazonBedrock")}</li>
        <li>{t("console.assistant.settings.retention.athleteData")}</li>
      </ul>
      <ExternalLink
        className="type-small"
        data-testid="ai-retention-sub-processors"
        href={familyConsentDocumentUrl(SUB_PROCESSORS_PATH, locale)}
      >
        {t("console.assistant.settings.retention.subProcessors")}
      </ExternalLink>
    </section>
  );
}

type Choice = "default" | "anthropic" | "bedrock";
type ProviderInfo = AiSettings["providers"][number];

const asChoice = (v: string | null | undefined): Choice =>
  v === "anthropic" || v === "bedrock" ? v : "default";

function useProviderName() {
  const t = useT();
  return (id: string | null | undefined) =>
    id === "bedrock"
      ? t("console.assistant.settings.bedrock")
      : t("console.assistant.settings.anthropic");
}

/**
 * The provider's status line — the server's answer only: the secret, then the model status
 * recorded from the last real call or check (`aiProviderStatusKind`). "Ready" only after one that
 * worked; nothing recorded yet reads "Not checked yet".
 */
function statusText(t: ReturnType<typeof useT>, p: ProviderInfo): string {
  switch (aiProviderStatusKind(p)) {
    case "not_configured":
      return t("console.assistant.settings.notConfigured", { secret: p.secretName });
    case "key_rejected":
      return t("console.assistant.settings.keyRejected", { secret: p.secretName });
    case "no_credit":
      return t("console.assistant.settings.noCredit");
    case "model_unavailable":
      return t("console.assistant.settings.modelUnavailable", { model: p.model });
    case "ready":
      return t("console.assistant.settings.ready");
    default:
      return t("console.assistant.settings.notChecked");
  }
}

/** Model and Region (read-only) and what the provider can't do (the capability matrix). */
function ProviderDetails({ info }: { info: ProviderInfo }) {
  const t = useT();
  const missing = [
    info.features.webSearch ? null : t("console.assistant.settings.note.webSearch"),
    info.features.vision ? null : t("console.assistant.settings.note.vision"),
    info.features.promptCaching ? null : t("console.assistant.settings.note.caching"),
  ].filter((x): x is string => x !== null);
  return (
    <div
      className="type-small space-y-1 rounded-surface border border-separator bg-surface px-3 py-2"
      data-testid="ai-provider-details"
    >
      <p>{t("console.assistant.settings.model", { model: info.model })}</p>
      {info.region ? (
        <p>{t("console.assistant.settings.region", { region: info.region })}</p>
      ) : null}
      {missing.length ? (
        <ul className="list-disc space-y-0.5 ps-5 text-muted">
          {missing.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      ) : null}
      <p className="text-muted">{t("console.assistant.settings.note.text")}</p>
    </div>
  );
}

function AiSettingsCard({ settings }: { settings: AiSettings }) {
  const t = useT();
  const tn = useTn();
  const name = useProviderName();
  const update = useUpdateAiSettings();
  const check = useCheckAiProvider();
  const [choice, setChoice] = useState<Choice>(asChoice(settings.providerChoice));
  // The operator gate as the server resolved it (Member Config flags); the server enforces it.
  const athleteDataOnClaude = useFlag("ai.provider.anthropicAthleteData") === true;
  const [cap, setCap] = useState(settings.monthlyCap === null ? "" : String(settings.monthlyCap));

  // Turning AI on: the notice is shown and must be accepted (recorded server-side).
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [accepted, setAccepted] = useState(false);

  const capValue = cap.trim() === "" ? null : Number(cap);
  const capInvalid = capValue !== null && (!Number.isInteger(capValue) || capValue < 0);

  const save = (enabled: boolean, acceptedNotice?: string) =>
    update.mutate(
      {
        enabled,
        // Only while the choice is offered; otherwise the server keeps what is stored.
        ...(settings.canChooseProvider ? { provider: choice } : {}),
        monthlyCap: capInvalid ? settings.monthlyCap : capValue,
        ...(acceptedNotice ? { acceptedNotice } : {}),
      },
      {
        onSuccess: () => notify.success(t("console.assistant.settings.saved")),
        onError: (e) => notify.danger(errorSentence(e)),
      },
    );

  // The provider a save would run on: the chosen one, or the platform default for "default".
  const runsOn = settings.canChooseProvider
    ? choice === "default"
      ? settings.defaultProvider
      : choice
    : settings.provider;
  const chosen = settings.providers.find((p) => p.id === runsOn);
  return (
    <section
      aria-labelledby="ai-settings-title"
      className="space-y-3 rounded-surface border border-separator px-4 py-3"
      data-testid="ai-settings"
    >
      <div className="space-y-1">
        <h2 className="flex items-center gap-1.5 font-semibold" id="ai-settings-title">
          <AiMark size={16} />
          {settings.enabled
            ? t("console.assistant.settings.title")
            : t("console.assistant.settings.off")}
        </h2>
        <p className="type-small text-muted">{t("console.assistant.settings.offBody")}</p>
      </div>

      {/* The notice changed since an admin accepted it (addendum D3): AI is paused until the new
          version is accepted. Icon + text, never colour alone. */}
      {!settings.enabled && settings.noticeOutdated ? (
        <p
          className="type-small inline-flex items-start gap-1.5 text-warning"
          data-testid="ai-notice-outdated"
          role="note"
        >
          <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
          {t("console.assistant.settings.noticeChanged")}
        </p>
      ) : null}

      {settings.canChooseProvider ? (
        <RadioGroup value={choice} onChange={(v) => setChoice(asChoice(v))}>
          <Label>{t("console.assistant.settings.provider")}</Label>
          {settings.choices.map((c) => {
            const info = settings.providers.find(
              (p) => p.id === (c === "default" ? settings.defaultProvider : c),
            );
            return (
              <Radio key={c} value={c}>
                <Radio.Content>
                  <Radio.Control>
                    <Radio.Indicator />
                  </Radio.Control>
                  <Label>
                    {c === "default"
                      ? t("console.assistant.settings.default", {
                          provider: name(settings.defaultProvider),
                        })
                      : name(c)}
                  </Label>
                  {info ? <Description>{statusText(t, info)}</Description> : null}
                  {c === "anthropic" && !athleteDataOnClaude ? (
                    <Description data-testid="ai-athlete-data-note">
                      {t("console.assistant.settings.provider.athleteDataNote")}
                    </Description>
                  ) : null}
                </Radio.Content>
              </Radio>
            );
          })}
        </RadioGroup>
      ) : (
        <div className="space-y-0.5">
          <p className="font-medium">{t("console.assistant.settings.provider")}</p>
          <p className="type-small">
            {t("console.assistant.settings.providerFixed", { provider: name(settings.provider) })}
          </p>
          {chosen ? <p className="type-small text-muted">{statusText(t, chosen)}</p> : null}
        </div>
      )}

      {settings.capabilityProviders.length > 0 ? (
        <div className="space-y-0.5" data-testid="ai-provider-exceptions">
          <p className="type-small">{t("console.assistant.settings.exceptions")}</p>
          <ul className="type-small space-y-0.5">
            {settings.capabilityProviders.map((c) => (
              <li key={c.capability} className="flex justify-between gap-2">
                <code dir="ltr">{c.capability}</code>
                <span>{name(c.provider)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {chosen ? <ProviderDetails info={chosen} /> : null}

      {/* Owners / admins check the provider in effect now (once a minute; no credit). */}
      {settings.canManage && chosen && chosen.configured ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            aria-label={t("console.assistant.settings.checkNowLabel")}
            className="min-h-11 sm:min-h-9"
            isPending={check.isPending}
            size="sm"
            variant={aiProviderNeedsCheck(aiProviderStatusKind(chosen)) ? "primary" : "secondary"}
            onPress={() =>
              check.mutate(
                {},
                {
                  onSuccess: (r) =>
                    r.result.status === "callable"
                      ? notify.success(t("console.assistant.settings.checkedReady"))
                      : notify.warning(t("console.assistant.settings.checkedProblem")),
                  onError: (e) => notify.danger(errorSentence(e)),
                },
              )
            }
          >
            {t("console.assistant.settings.checkNow")}
          </Button>
          <p className="type-small text-muted">{t("console.assistant.settings.checkNowHint")}</p>
        </div>
      ) : null}

      <TextField isInvalid={capInvalid} value={cap} onChange={setCap}>
        <Label>{t("console.assistant.settings.cap")}</Label>
        <Input inputMode="numeric" />
        <Description>{t("console.assistant.settings.capHint")}</Description>
      </TextField>

      {settings.usage ? (
        <p className="type-small text-muted">
          {t("console.assistant.settings.usage", { calls: settings.usage.calls })}
        </p>
      ) : null}

      {chosen && !chosen.configured ? (
        <p className="type-small inline-flex items-start gap-1.5 text-warning" role="note">
          <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
          {t("console.assistant.settings.notConfigured", { secret: chosen.secretName })}
        </p>
      ) : chosen &&
        (chosen.modelStatus === "not_callable" ||
          chosen.modelStatus === "key_rejected" ||
          chosen.modelStatus === "no_credit") ? (
        <p className="type-small inline-flex items-start gap-1.5 text-warning" role="note">
          <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
          {chosen.modelStatus === "key_rejected"
            ? t("console.assistant.settings.keyRejected", { secret: chosen.secretName })
            : chosen.modelStatus === "no_credit"
              ? t("console.assistant.settings.noCredit")
              : t("console.assistant.settings.modelUnavailable", { model: chosen.model })}
        </p>
      ) : settings.enabled ? (
        <p className="type-small inline-flex items-center gap-1.5" role="status">
          <CircleCheck aria-hidden className="size-4 text-(--mark)" />
          {t("console.assistant.settings.on")}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {settings.enabled ? (
          <>
            <Button
              className="min-h-11 sm:min-h-9"
              isDisabled={capInvalid}
              isPending={update.isPending}
              size="sm"
              onPress={() => save(true)}
            >
              {t("console.assistant.settings.save")}
            </Button>
            <Button
              className="min-h-11 sm:min-h-9"
              isPending={update.isPending}
              size="sm"
              variant="secondary"
              onPress={() => save(false)}
            >
              {t("console.assistant.settings.turnOff")}
            </Button>
          </>
        ) : noticeOpen ? null : (
          <Button
            className="min-h-11 sm:min-h-9"
            isDisabled={capInvalid}
            size="sm"
            onPress={() => setNoticeOpen(true)}
          >
            {settings.noticeOutdated
              ? t("console.assistant.settings.reviewNotice")
              : t("console.assistant.settings.turnOn")}
          </Button>
        )}
      </div>

      {!settings.enabled && noticeOpen ? (
        <section
          aria-labelledby="ai-notice-title"
          className="space-y-3 rounded-surface border border-separator bg-surface px-4 py-3"
          data-testid="ai-notice"
        >
          <h3 className="font-semibold" id="ai-notice-title">
            {tn("console.assistant.notice.title")}
          </h3>
          <ul className="type-small list-disc space-y-1.5 ps-5">
            <li>{tn("console.assistant.notice.sent")}</li>
            <li>{tn("console.assistant.notice.to")}</li>
            <li>{tn("console.assistant.notice.children")}</li>
            <li>{tn("console.assistant.notice.staff")}</li>
          </ul>
          <Checkbox isSelected={accepted} onChange={setAccepted}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <Label>{tn("console.assistant.notice.accept")}</Label>
            </Checkbox.Content>
          </Checkbox>
          <div className="flex flex-wrap gap-2">
            <Button
              className="min-h-11 sm:min-h-9"
              isDisabled={!accepted || capInvalid}
              isPending={update.isPending}
              size="sm"
              onPress={() => save(true, AI_NOTICE_VERSION)}
            >
              {tn("console.assistant.notice.confirm")}
            </Button>
            <Button
              className="min-h-11 sm:min-h-9"
              size="sm"
              variant="secondary"
              onPress={() => {
                setNoticeOpen(false);
                setAccepted(false);
              }}
            >
              {tn("console.assistant.notice.cancel")}
            </Button>
          </div>
        </section>
      ) : null}
    </section>
  );
}
