import type { AssistantQualityMode, AssistantQualityModesView } from "@academorix/domain";
import { Lock } from "@gravity-ui/icons";

import { useT } from "@/components/i18n/i18n";

import { ViewSegment } from "../layout/view-segment";
import { ToneChip } from "../tone-chip";

/*
 * The Assistant's mode on the prompt input (AI-L7, ACA-1515; console-direction SettingsAssistantModes,
 * the composer in its preview): Fast · Balanced · Smart as a segment, never a model name. Shown only
 * while the server says `features.qualityModes`. While the academy locks its mode the segment gives
 * way to a chip naming the academy's mode with the lock icon and "Set by your academy", so the
 * person sees why there is no choice (icon + words, never colour alone). The server decides the
 * mode of every question again and refuses one the academy locked out.
 */
export function QualityModePicker({
  view,
  value,
  isDisabled,
  onChange,
}: {
  view: AssistantQualityModesView;
  value: AssistantQualityMode;
  isDisabled?: boolean;
  onChange: (mode: AssistantQualityMode) => void;
}) {
  const t = useT();
  if (view.locked || !view.canChoose)
    return (
      <span data-testid="assistant-quality-mode-locked">
        <ToneChip
          icon={Lock}
          label={t("console.assistant.mode.locked", {
            mode: t(`console.ai.modes.mode.${view.academyDefault}`),
          })}
          tone="default"
        />
      </span>
    );
  return (
    <span data-testid="assistant-quality-mode">
      <ViewSegment<AssistantQualityMode>
        ariaLabel={t("console.assistant.mode.label")}
        options={view.modes.map((m) => ({
          id: m,
          label: t(`console.ai.modes.mode.${m}`),
          isDisabled,
        }))}
        size="sm"
        value={value}
        onChange={onChange}
      />
    </span>
  );
}
