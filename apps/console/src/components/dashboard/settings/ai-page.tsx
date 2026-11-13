import type { AiSettings } from "@academorix/api";
import { useAiSettings, useUpdateAiSettings } from "@academorix/api/react";
import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { AI_NOTICE_VERSION } from "@academorix/domain";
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
import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { ErrorNote, FormSkeleton } from "../ui";
import { AiAllowancesCard } from "./ai-allowances-card";
import { AiCreditsCards } from "./ai-credits-card";
import { ReadOnlyNote, SettingsPage } from "./kit";

/*
 * Settings → AI (row 20.23): the academy's AI switch, provider and monthly limit — moved out of
 * the Assistant drawer, which now only chats. Everyone can open it and see whether AI is on;
 * owners / admins (settings.tenant.edit, the server's `canManage`) turn it on or off, choose the
 * provider and set the limit. A provider whose secret isn't set says which secret — the value
 * is set by a person in the secret manager, never here. The form is keyed by the saved values,
 * so a save elsewhere resets it. When the notice changed since an admin accepted it
 * (`noticeOutdated`, addendum D3) AI is paused, and the page says so and offers the new notice.
 */

export function AiSettingsPage() {
  const t = useT();
  const q = useAiSettings();
  return (
    <SettingsPage title={t("settings.item.ai")} description={t("settings.item.ai.description")}>
      {q.isPending ? (
        <FormSkeleton label={t("console.settings.loading")} rows={4} />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.canManage ? (
        <AiSettingsCard key={`${q.data.provider}:${q.data.monthlyCap}`} settings={q.data} />
      ) : (
        <ReadOnlyNote>
          {q.data.enabled
            ? t("console.assistant.settings.title")
            : q.data.noticeOutdated
              ? t("console.assistant.settings.noticeChanged")
              : `${t("console.assistant.settings.off")}. ${t("console.assistant.error.askAdmin")}`}
        </ReadOnlyNote>
      )}
      {q.data?.enabled ? <AiCreditsCards canManage={q.data.canManage} /> : null}
      {/* The two allowances (Sidekick, Video Analytics): owners / admins, whatever the AI switch
          says (Video Analytics runs on our own models, not the AI provider). */}
      {q.data?.canManage ? <AiAllowancesCard /> : null}
    </SettingsPage>
  );
}

type Provider = "bedrock" | "anthropic";

function AiSettingsCard({ settings }: { settings: AiSettings }) {
  const t = useT();
  const update = useUpdateAiSettings();
  const [provider, setProvider] = useState<Provider>(
    settings.provider === "bedrock" ? "bedrock" : "anthropic",
  );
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
        provider,
        monthlyCap: capInvalid ? settings.monthlyCap : capValue,
        ...(acceptedNotice ? { acceptedNotice } : {}),
      },
      {
        onSuccess: () => notify.success(t("console.assistant.settings.saved")),
        onError: (e) => notify.danger(errorSentence(e)),
      },
    );

  const chosen = settings.providers.find((p) => p.id === provider);
  return (
    <section
      aria-labelledby="ai-settings-title"
      className="space-y-3 rounded-lg border border-separator px-4 py-3"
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

      <RadioGroup value={provider} onChange={(v) => setProvider(v as Provider)}>
        <Label>{t("console.assistant.settings.provider")}</Label>
        {settings.providers.map((p) => (
          <Radio key={p.id} value={p.id}>
            <Radio.Content>
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <Label>
                {p.id === "anthropic"
                  ? t("console.assistant.settings.anthropic")
                  : t("console.assistant.settings.bedrock")}
              </Label>
              <Description>
                {!p.configured
                  ? t("console.assistant.settings.notConfigured", { secret: p.secretName })
                  : p.modelStatus === "key_rejected"
                    ? t("console.assistant.settings.keyRejected", { secret: p.secretName })
                    : p.modelStatus === "no_credit"
                      ? t("console.assistant.settings.noCredit")
                      : p.modelStatus === "not_callable"
                        ? t("console.assistant.settings.modelUnavailable", { model: p.model })
                        : t("console.assistant.settings.ready")}
              </Description>
            </Radio.Content>
          </Radio>
        ))}
      </RadioGroup>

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
          className="space-y-3 rounded-lg border border-separator bg-surface-secondary px-4 py-3"
          data-testid="ai-notice"
        >
          <h3 className="font-semibold" id="ai-notice-title">
            {t("console.assistant.notice.title")}
          </h3>
          <ul className="type-small list-disc space-y-1.5 ps-5">
            <li>{t("console.assistant.notice.sent")}</li>
            <li>{t("console.assistant.notice.to")}</li>
            <li>{t("console.assistant.notice.children")}</li>
            <li>{t("console.assistant.notice.staff")}</li>
          </ul>
          <Checkbox isSelected={accepted} onChange={setAccepted}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <Label>{t("console.assistant.notice.accept")}</Label>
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
              {t("console.assistant.notice.confirm")}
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
              {t("console.assistant.notice.cancel")}
            </Button>
          </div>
        </section>
      ) : null}
    </section>
  );
}
