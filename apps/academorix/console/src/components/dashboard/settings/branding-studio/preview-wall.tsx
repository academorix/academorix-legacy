import type { ThemeOutput } from "@academorix/theming";

import { useI18n } from "@/components/i18n/i18n";

import { SettingsCard } from "../kit";
import { ConsoleSample } from "../branding-editor/console-sample";
import { ParentSample } from "../branding-editor/phone-samples";
import type { PreviewMode } from "../branding-editor/preview-frame";
import type { SampleWords } from "../branding-editor/sample-words";

/*
 * The preview wall (R1-28): the unsaved brand on a console surface and on the family app card,
 * light and dark side by side, so a colour that only works in one mode shows at once. Composed
 * from the same samples the preview pane draws; each paints its own tokens from `output`.
 */
export function PreviewWall({
  output,
  academyName,
  words,
}: {
  output: ThemeOutput;
  academyName: string;
  words: SampleWords;
}) {
  const { t } = useI18n();
  return (
    <SettingsCard
      helper={t("console.brand.r128.wall.helper")}
      title={t("console.brand.r128.wall.title")}
    >
      <div className="grid gap-5 lg:grid-cols-2" data-testid="preview-wall">
        {(["light", "dark"] as const satisfies readonly PreviewMode[]).map((mode) => (
          <section
            key={mode}
            aria-label={t(`console.brand.r128.wall.${mode}`)}
            className="min-w-0 space-y-3"
          >
            <h3 className="type-small font-medium">{t(`console.brand.r128.wall.${mode}`)}</h3>
            <div className="space-y-1.5">
              <p className="type-caption text-muted">{t("console.brand.r128.wall.console")}</p>
              <ConsoleSample academyName={academyName} mode={mode} output={output} words={words} />
            </div>
            <div className="space-y-1.5">
              <p className="type-caption text-muted">{t("console.brand.r128.wall.family")}</p>
              <ParentSample academyName={academyName} mode={mode} output={output} words={words} />
            </div>
          </section>
        ))}
      </div>
    </SettingsCard>
  );
}
