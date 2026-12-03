import { useOperatorFlags } from "@academorix/api/react";
import { dataRegionHosting, dataRegionName, hostedDataRegion } from "@academorix/domain";
import { Tooltip } from "@heroui/react";
import { AE, BH, SA } from "country-flag-icons/react/3x2";

import { useI18n } from "@/components/i18n/i18n";

/*
 * An academy's home data region (ADR 0046): the country's flag (decorative, from
 * `country-flag-icons`; never an emoji) beside the region's name in the operator's language.
 * An id the registry does not hold is shown as the id itself, so nothing is hidden from ops.
 * Its label and tooltip say where the academy operates and where its data is stored, as the
 * console's region chip does ("Academy region: United Arab Emirates · data stored in Qatar",
 * ACA-2543 r4). On interim EU hosting (ACA-3137) "stored" follows the region the backend runs in
 * (the server's `interimRegion`, `hostedDataRegion`): "data stored in Italy", never Qatar.
 */
const FLAGS: Record<string, typeof AE> = { AE, BH, SA };

export function DataRegionName({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const region = hostedDataRegion(id, useOperatorFlags().data?.interimRegion);
  if (!region) return <span dir="ltr">{id}</span>;
  const Art = FLAGS[region.country];
  const hosting = dataRegionHosting(region, locale);
  const name = (
    <span className="inline-flex items-center gap-2">
      {Art ? (
        <span
          aria-hidden
          className="inline-block h-3 w-[18px] shrink-0 overflow-hidden rounded-control ring-1 ring-separator"
        >
          <Art aria-hidden className="block size-full" preserveAspectRatio="xMidYMid slice" />
        </span>
      ) : null}
      <span>{dataRegionName(region, locale)}</span>
    </span>
  );
  if (!hosting) return name;
  const label = t("dataRegion.chipLabel", {
    region: dataRegionName(region, locale),
    stored: hosting.storedIn,
  });
  return (
    <Tooltip delay={200}>
      <Tooltip.Trigger
        aria-label={label}
        className="inline-flex rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        {name}
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">{label}</Tooltip.Content>
    </Tooltip>
  );
}
