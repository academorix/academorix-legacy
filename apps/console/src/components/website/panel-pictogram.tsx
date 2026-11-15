import type { PictogramName } from "@academorix/brand/pictograms";

import { EntityCombobox } from "@/components/dashboard/pickers";
import { Pictogram } from "@/components/dashboard/pictogram";
import { useT } from "@/lib/i18n";

/*
 * A highlight's pictogram (canvas SiteSectionsText "Features, with pictograms"): one of the
 * brand's own pictograms, drawn on the site beside the highlight's title. Optional; the picker
 * lists the general set (never a sport's own mark, which belongs to the sport registry), each with
 * its picture and name, searchable.
 */

export const FEATURE_PICTOGRAMS = [
  "programme-team",
  "programme-individual",
  "programme-aquatic",
  "programme-combat",
  "programme-elite",
  "programme-youth",
  "programme-community",
  "programme-academic",
  "coach",
  "athlete",
  "guardian",
  "session",
  "class",
  "schedule",
  "attendance",
  "venue",
  "report",
  "exam",
  "message",
  "payment",
  "invoice",
  "next",
] as const satisfies readonly PictogramName[];

export type FeaturePictogram = (typeof FEATURE_PICTOGRAMS)[number];

const isFeaturePictogram = (v: unknown): v is FeaturePictogram =>
  (FEATURE_PICTOGRAMS as readonly unknown[]).includes(v);

export function PictogramPicker({
  value,
  onChange,
}: {
  value: string | null | undefined;
  onChange: (next: FeaturePictogram | null) => void;
}) {
  const t = useT();
  return (
    <EntityCombobox
      description={t("console.website.pictogram.help")}
      emptyLabel={t("console.website.pictogram.noMatch")}
      label={t("console.website.pictogram.label")}
      options={FEATURE_PICTOGRAMS.map((id) => ({
        id,
        label: t.dynamic(`console.website.pictogram.name.${id}`, id),
      }))}
      placeholder={t("console.website.pictogram.none")}
      renderStart={(o) =>
        isFeaturePictogram(o.id) ? (
          <Pictogram className="shrink-0 text-accent" name={o.id} size={18} />
        ) : null
      }
      value={isFeaturePictogram(value) ? value : null}
      onChange={(id) => onChange(isFeaturePictogram(id) ? id : null)}
    />
  );
}
