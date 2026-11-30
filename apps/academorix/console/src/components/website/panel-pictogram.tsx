import { SITE_PICTOGRAMS, type SitePictogram } from "@academorix/domain";

import { EntityCombobox } from "@/components/dashboard/pickers";
import { Pictogram } from "@/components/dashboard/pictogram";
import { useT } from "@/components/i18n/i18n";

/*
 * A highlight's pictogram (canvas SiteSectionsText "Features, with pictograms"): one of the
 * brand's own pictograms, drawn on the site beside the highlight's title. Optional; the picker
 * lists the general set (never a sport's own mark, which belongs to the sport registry), each with
 * its picture and name, searchable.
 */

/** The domain's site pictograms without the sports' own marks (those belong to the registry). */
export type FeaturePictogram = Exclude<SitePictogram, `sport-${string}`>;
export const FEATURE_PICTOGRAMS: readonly FeaturePictogram[] = SITE_PICTOGRAMS.filter(
  (p): p is FeaturePictogram => !p.startsWith("sport-"),
);

const isFeaturePictogram = (v: unknown): v is FeaturePictogram =>
  (FEATURE_PICTOGRAMS as readonly unknown[]).includes(v);

export function PictogramPicker({
  value,
  onChange,
  label,
  description,
}: {
  value: string | null | undefined;
  onChange: (next: FeaturePictogram | null) => void;
  /** Another name and help for the field (a partner's mark, not a highlight's). */
  label?: string;
  description?: string;
}) {
  const t = useT();
  return (
    <EntityCombobox
      description={description ?? t("console.website.pictogram.help")}
      emptyLabel={t("console.website.pictogram.noMatch")}
      label={label ?? t("console.website.pictogram.label")}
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
