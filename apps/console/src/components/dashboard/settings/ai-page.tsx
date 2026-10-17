import type { AiSettings } from "@academorix/api";
import { useAiSettings, useUpdateAiSettings } from "@academorix/api/react";
import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Description, Input, Label, Radio, RadioGroup, TextField } from "@heroui/react";
import { useState } from "react";

import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { ErrorNote, FormSkeleton } from "../ui";
import { ReadOnlyNote, SettingsPage } from "./kit";

/*
 * Settings → AI (row 20.23): the academy's AI switch, provider and monthly limit — moved out of
 * the Assistant drawer, which now only chats. Everyone can open it and see whether AI is on;
 * owners / admins (settings.tenant.edit, the server's `canManage`) turn it on or off, choose the
 * provider and set the limit. A provider whose secret isn't set says which secret — the value
 * is set by a person in the secret manager, never here. The form is keyed by the saved values,
 * so a save elsewhere resets it.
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
            : `${t("console.assistant.settings.off")}. ${t("console.assistant.error.askAdmin")}`}
        </ReadOnlyNote>
      )}
    </SettingsPage>
  );
}

type Provider = "bedrock" | "anthropic";

function AiSettingsCard({ settings }: { settings: AiSettings }) {
  const t = useT();
  const update = useUpdateAiSettings();
  const [provider, setProvider] = useState<Provider>(
    settings.provider === "anthropic" ? "anthropic" : "bedrock",
  );
  const [cap, setCap] = useState(settings.monthlyCap === null ? "" : String(settings.monthlyCap));

  const capValue = cap.trim() === "" ? null : Number(cap);
  const capInvalid = capValue !== null && (!Number.isInteger(capValue) || capValue < 0);

  const save = (enabled: boolean) =>
    update.mutate(
      { enabled, provider, monthlyCap: capInvalid ? settings.monthlyCap : capValue },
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
        <h2 className="font-semibold" id="ai-settings-title">
          {settings.enabled
            ? t("console.assistant.settings.title")
            : t("console.assistant.settings.off")}
        </h2>
        <p className="type-small text-muted">{t("console.assistant.settings.offBody")}</p>
      </div>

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
                {p.configured
                  ? t("console.assistant.settings.ready")
                  : t("console.assistant.settings.notConfigured", { secret: p.secretName })}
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
        ) : (
          <Button
            className="min-h-11 sm:min-h-9"
            isDisabled={capInvalid}
            isPending={update.isPending}
            size="sm"
            onPress={() => save(true)}
          >
            {t("console.assistant.settings.turnOn")}
          </Button>
        )}
      </div>
    </section>
  );
}
