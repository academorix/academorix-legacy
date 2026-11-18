import { dataRegion, dataRegionName } from "@academorix/domain";
import { AE, BH, SA } from "country-flag-icons/react/3x2";

import { useI18n } from "@/lib/i18n";

/*
 * An academy's home data region (ADR 0046): the country's flag (decorative, from
 * `country-flag-icons`; never an emoji) beside the region's name in the operator's language.
 * An id the registry does not hold is shown as the id itself, so nothing is hidden from ops.
 */
const FLAGS: Record<string, typeof AE> = { AE, BH, SA };

export function DataRegionName({ id }: { id: string }) {
  const { locale } = useI18n();
  const region = dataRegion(id);
  if (!region) return <span dir="ltr">{id}</span>;
  const Art = FLAGS[region.country];
  return (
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
}
