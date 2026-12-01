import { useEffectiveSettings, useFlag, useSaveSetting } from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Label, Radio, RadioGroup } from "@heroui/react";
import { useId } from "react";

import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

/*
 * Sidekick settings → Academy → how a person approves a change an outside assistant asks to make
 * (ACA-2723, tenant setting `ai.approvals.mode`, read on the server at every request and press):
 *
 *   elicitation_or_app   the assistant's own approval form (MCP elicitation) or Academorix
 *   app_only             only in Academorix (the approvals card)
 *   off                  outside assistants make no changes
 *
 * Shown only while `ai.approvals.outside` is on for the academy. Whether the caller may change it
 * is the settings service's answer (`editable`, never a client role check); everyone else sees it
 * read-only. A value the server can't read counts as app_only there, and is shown as such here.
 */

const KEY = "ai.approvals.mode";

export const APPROVAL_MODES = ["elicitation_or_app", "app_only", "off"] as const;
export type ApprovalMode = (typeof APPROVAL_MODES)[number];

const LABEL = {
  elicitation_or_app: "setting.option.aiApprovalMode.elicitation_or_app",
  app_only: "setting.option.aiApprovalMode.app_only",
  off: "setting.option.aiApprovalMode.off",
} as const satisfies Record<ApprovalMode, AcademorixMessageKey>;

/** The stored value as a mode; anything else is the strict app_only (as the server reads it). */
export const approvalModeOf = (v: unknown): ApprovalMode =>
  APPROVAL_MODES.find((m) => m === v) ?? "app_only";

export function OutsideApprovalMode() {
  const t = useT();
  const id = useId();
  const on = useFlag("ai.approvals.outside") === true;
  const settings = useEffectiveSettings(on ? "tenant" : null);
  const save = useSaveSetting();
  const entry = settings.data?.entries.find((e) => e.key === KEY);
  if (!on || !entry) return null;
  const value = approvalModeOf(entry.value);
  const editable = entry.editable && !entry.locked;
  return (
    <section
      aria-labelledby={`${id}-l`}
      className="space-y-2 rounded-surface border border-separator px-4 py-3"
      data-testid="sidekick-approval-mode"
    >
      <RadioGroup
        aria-describedby={`${id}-d`}
        aria-labelledby={`${id}-l`}
        isDisabled={!editable || save.isPending}
        value={value}
        onChange={(v) => {
          const next = APPROVAL_MODES.find((m) => m === v);
          if (!next || next === value) return;
          save.mutate(
            { scope: "tenant", key: KEY, value: next },
            {
              onSuccess: () => notify.success(t("console.assistant.approvalMode.saved")),
              onError: (e) => notify.danger(errorSentence(e)),
            },
          );
        }}
      >
        <h3 className="type-small m-0 font-semibold" id={`${id}-l`}>
          {t("setting.ai.approvals.mode")}
        </h3>
        <p className="type-small m-0 text-muted" id={`${id}-d`}>
          {t("setting.ai.approvals.mode.description")}
        </p>
        {APPROVAL_MODES.map((m) => (
          <Radio key={m} value={m}>
            <Radio.Content className="min-h-11 sm:min-h-8">
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <Label>{t(LABEL[m])}</Label>
            </Radio.Content>
          </Radio>
        ))}
      </RadioGroup>
      {editable ? null : (
        <p className="type-caption m-0 text-muted">
          {t("console.assistant.approvalMode.readOnly")}
        </p>
      )}
    </section>
  );
}
