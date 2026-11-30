import {
  useAiPermissions,
  useEffectiveSettings,
  useSaveSetting,
  useSetAiPermissions,
} from "@academorix/api/react";
import type { AiPermissionPreset } from "@academorix/domain";
import { Button, Description, Label, Radio, RadioGroup } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { AiMark } from "@/components/platform/ai-mark";
import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import {
  CONSENT_CHOICES,
  CONSENT_KEY,
  canSaveConsent,
  consentGate,
  consentSelection,
  type ConsentGate,
} from "./assistant-consent-model";

/*
 * The first-open choice (R1-09): Read only / Read and act / Custom. Asked once per person.
 *
 * What it does: sets `ai.permissions`' preset through `PUT /assistant/permissions` (the server
 * validates, audits and reads that preset on every turn: nothing here decides what the Assistant
 * may do), then records the answer in the user-scope setting `ai.consent.answeredAt`. Both live
 * on the server, so the question is not asked again on another device or after a reload. The
 * preset is saved first: if it fails nothing is marked answered and the question stays.
 */

/** Where the question stands for this person (reads the server's answers). */
export function useAssistantConsent(input: {
  enforced: boolean | undefined;
  unavailable: boolean;
}): { gate: ConsentGate; error: unknown; retry: () => void } {
  const user = useEffectiveSettings(input.unavailable || !input.enforced ? null : "user");
  const answeredAt = user.data?.entries.find((e) => e.key === CONSENT_KEY)?.value;
  const gate = consentGate({
    enforced: input.enforced,
    unavailable: input.unavailable,
    pending: user.isPending,
    failed: user.isError,
    answeredAt,
  });
  return { gate, error: user.error, retry: () => void user.refetch() };
}

const LABEL = {
  read_only: "console.assistant.consent.option.read_only",
  ask_first: "console.assistant.consent.option.ask_first",
  custom: "console.assistant.consent.option.custom",
} as const;
const HINT = {
  read_only: "console.assistant.consent.option.read_only.hint",
  ask_first: "console.assistant.consent.option.ask_first.hint",
  custom: "console.assistant.consent.option.custom.hint",
} as const;

export function AssistantConsent({
  onCustom,
  onSettings,
}: {
  /** Custom was saved: open the area-by-area switches. */
  onCustom: () => void;
  /** Leave for the full settings page. */
  onSettings?: () => void;
}) {
  const t = useT();
  const current = useAiPermissions(true);
  const setPermissions = useSetAiPermissions();
  const save = useSaveSetting();
  const settings = useEffectiveSettings("user");
  const [picked, setPicked] = useState<AiPermissionPreset | null>(null);
  const [failed, setFailed] = useState(false);
  // Nothing is pre-chosen: the option shown is the pick or the server's own preset, none while loading.
  const form = {
    loadedPreset: current.data?.preset,
    picked,
    settingsLoaded: settings.isSuccess,
  };
  const value = consentSelection(form);
  const ready = canSaveConsent(form);
  const busy = setPermissions.isPending || save.isPending;

  const submit = async () => {
    if (!value || !ready) return;
    setFailed(false);
    try {
      await setPermissions.mutateAsync({ preset: value });
      await save.mutateAsync({
        scope: "user",
        key: CONSENT_KEY,
        value: new Date().toISOString(),
      });
      if (value === "custom") onCustom();
    } catch (e) {
      setFailed(true);
      notify.danger(errorSentence(e));
    }
  };

  return (
    <section
      aria-labelledby="assistant-consent-title"
      className="flex flex-col gap-4 px-4 py-5"
      data-testid="assistant-consent"
    >
      <span
        aria-hidden
        className="grid size-10 place-items-center rounded-surface bg-surface-secondary text-(--mark)"
      >
        <AiMark size={18} />
      </span>
      <div className="space-y-1">
        <h3 className="type-h3 m-0" id="assistant-consent-title">
          {t("console.assistant.consent.title")}
        </h3>
        <p className="type-small m-0 text-muted">{t("console.assistant.consent.body")}</p>
      </div>
      <RadioGroup
        aria-label={t("console.assistant.consent.legend")}
        data-testid="assistant-consent-choice"
        isDisabled={busy}
        value={value ?? ""}
        onChange={(v) => setPicked(v as AiPermissionPreset)}
      >
        {CONSENT_CHOICES.map((p) => (
          <Radio key={p} value={p}>
            <Radio.Content className="min-h-11 sm:min-h-8">
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <Label>{t(LABEL[p as keyof typeof LABEL])}</Label>
              <Description>{t(HINT[p as keyof typeof HINT])}</Description>
            </Radio.Content>
          </Radio>
        ))}
      </RadioGroup>
      {failed ? (
        <p className="type-small m-0 text-danger" role="alert">
          {t("console.assistant.consent.failed")}
        </p>
      ) : null}
      {settings.isError ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="type-small m-0 text-danger" role="alert">
            {t("console.assistant.consent.settingsFailed")}
          </p>
          <Button size="sm" variant="secondary" onPress={() => void settings.refetch()}>
            {t("console.assistant.consent.settingsRetry")}
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          className="min-h-11 sm:min-h-9"
          data-testid="assistant-consent-save"
          isDisabled={!ready}
          isPending={busy}
          onPress={() => void submit()}
        >
          {t("console.assistant.consent.save")}
        </Button>
        <Link
          className="type-small text-accent underline-offset-2 hover:underline"
          to="/settings/ai"
          onClick={onSettings}
        >
          {t("console.assistant.consent.settings")}
        </Link>
      </div>
    </section>
  );
}
