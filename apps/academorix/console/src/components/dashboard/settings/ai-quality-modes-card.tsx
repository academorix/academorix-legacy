import type { AssistantQualityMode, AssistantQualityModesView } from "@academorix/domain";
import { useAiQualityModes, useUpdateAiQualityModes } from "@academorix/api/react";
import { Lock } from "@gravity-ui/icons";
import { clsx } from "clsx";
import { useState } from "react";

import { ChoiceCards, type ChoiceCardOption } from "@/components/platform/choice-cards";
import { errorSentence, notify } from "@/components/platform/notify";
import { SettingSwitch } from "@/components/platform/setting-switch";
import { useT } from "@/components/i18n/i18n";

import { ToneChip } from "../tone-chip";
import { ErrorNote, FormSkeleton } from "../ui";
import {
  changedCount,
  draftOf,
  modeDescriptionKey,
  modeLabelKey,
  modeTraitRows,
  modesOf,
  qualityModesSave,
  type QualityModesDraft,
} from "./ai-quality-modes-model";
import { ContextualSaveBar, SettingsCard } from "./kit";

/*
 * Settings → AI → Assistant modes (AI-L7, ACA-1515; console-direction boards SettingsAssistantModes,
 * LightSettingsAssistantModes, SettingsAssistantModesPhone). The Assistant's quality as named modes,
 * Fast, Balanced and Smart, never a model name: the academy's default mode (`ChoiceCards`, each card
 * with its speed, quality and cost on a three-step scale) and the lock for every member
 * (`SettingSwitch`). Owners / admins edit (the server's `canManage`); everyone else reads the
 * academy's choice. Changes wait for the contextual save bar; the server checks and audits the save.
 * Shown only while the server says modes are on (`features.qualityModes`); the server refuses
 * otherwise. Relative words only: what a question costs is the ledger's, never promised here.
 */

export function AiQualityModesCard() {
  const t = useT();
  const q = useAiQualityModes();
  if (q.isPending) return <FormSkeleton label={t("console.settings.loading")} rows={3} />;
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  // Keyed by the saved values, so a save elsewhere resets the draft.
  return <ModesEditor key={`${q.data.academyDefault}:${q.data.locked}`} view={q.data} />;
}

function ModesEditor({ view }: { view: AssistantQualityModesView }) {
  const t = useT();
  const update = useUpdateAiQualityModes();
  const saved = draftOf(view);
  const [draft, setDraft] = useState<QualityModesDraft>(saved);
  const change = qualityModesSave(saved, draft);

  const save = () => {
    if (!change) return;
    update.mutate(change, {
      onSuccess: () => notify.success(t("console.ai.modes.saved")),
      onError: (e) => notify.danger(errorSentence(e)),
    });
  };

  const options: ChoiceCardOption<AssistantQualityMode>[] = modesOf(view).map((m) => ({
    id: m,
    label: t(modeLabelKey(m)),
    description: t(modeDescriptionKey(m)),
    preview: <ModeTraits mode={m} />,
  }));

  return (
    <>
      <SettingsCard
        action={
          view.locked ? (
            <ToneChip icon={Lock} label={t("console.ai.modes.setByAcademy")} tone="default" />
          ) : null
        }
        helper={t("console.ai.modes.helper")}
        title={t("console.ai.modes.title")}
      >
        <div className="space-y-4" data-testid="ai-quality-modes">
          <p className="type-small text-muted">{t("console.ai.modes.description")}</p>
          <ChoiceCards<AssistantQualityMode>
            ariaLabel={t("console.ai.modes.default")}
            className="max-sm:grid-cols-1"
            isDisabled={!view.canManage}
            options={options}
            value={draft.academyDefault}
            onChange={(academyDefault) => setDraft((d) => ({ ...d, academyDefault }))}
          />
          {view.canManage ? (
            <SettingSwitch
              description={t("console.ai.modes.lockHelp")}
              icon={Lock}
              isSelected={draft.locked}
              label={t("console.ai.modes.lock")}
              onChange={(locked) => setDraft((d) => ({ ...d, locked }))}
            />
          ) : (
            <p className="type-small flex items-center gap-1.5 text-muted" role="note">
              <Lock aria-hidden className="size-3.5 shrink-0" />
              {view.locked ? t("console.ai.modes.readOnlyLocked") : t("console.ai.modes.readOnly")}
            </p>
          )}
        </div>
      </SettingsCard>
      {view.canManage ? (
        <ContextualSaveBar
          count={changedCount(saved, draft)}
          dirty={change !== null}
          helper={t("console.ai.modes.saveHelper")}
          saving={update.isPending}
          onDiscard={() => setDraft(saved)}
          onSave={save}
        />
      ) : null}
    </>
  );
}

/**
 * A card's preview: speed, quality and cost on a three-step meter with the word for each level.
 * Decorative (the card's label and description carry the meaning), drawn from tokens only.
 */
function ModeTraits({ mode }: { mode: AssistantQualityMode }) {
  const t = useT();
  return (
    <span className="flex flex-col gap-2 p-2.5">
      {modeTraitRows(mode).map((r) => (
        <span key={r.trait} className="flex flex-col gap-1">
          <span className="type-caption flex items-baseline justify-between gap-2">
            <span className="text-muted">{t(r.labelKey)}</span>
            <span className="truncate font-medium">{t(r.wordKey)}</span>
          </span>
          <span className="grid grid-cols-3 gap-0.5">
            {[1, 2, 3].map((step) => (
              <span
                key={step}
                className={clsx(
                  "h-1 rounded-full",
                  step <= r.level ? "bg-accent" : "bg-surface-tertiary",
                )}
              />
            ))}
          </span>
        </span>
      ))}
    </span>
  );
}
