import { useSignupDataRegions } from "@academorix/api/react";
import {
  dataRegionHosting,
  dataRegionName,
  hostedDataRegion,
  type DataRegion,
} from "@academorix/domain";
import { MapPin } from "@gravity-ui/icons";
import { clsx } from "clsx";
import { AE, BH, QA, SA } from "country-flag-icons/react/3x2";

import { useI18n } from "@/components/i18n/i18n";

/*
 * An academy's home data region (ADR 0046), drawn one way everywhere: the country's flag from
 * `country-flag-icons` (apps/academorix/docs/src/internal/standards/ui.md §4: flags from that set, never an emoji) beside the
 * region's name in the reader's language. The flag is decorative; the words always carry the
 * meaning. A region is a property of an academy: it is shown, never switched.
 *
 *   DataRegionFlag   the 3:2 flag alone (aria-hidden), for a row that names the region itself
 *   DataRegionLabel  flag + full name: the "Academy region" fact, for a settings value, a table
 *                    cell, a switcher row or a choice
 *   DataRegionHostingLabel  where personal data is hosted: the map pin + the place in words
 *                    ("Helsinki, Finland"), never a flag, a provider or a cloud region code (ui.md
 *                    "Flags", CTO 29 and 30 Nov 2026, ACA-2872 r2 and r4)
 *
 * The two facts are always shown apart, each with its own visible words (ACA-2872 r3 and r4): the
 * combined region chip ("UAE", "Academy region: … · data stored in Finland, for now") is gone from the console.
 */

const FLAGS: Record<string, typeof AE> = { AE, BH, QA, SA };

export function DataRegionFlag({ region, className }: { region: DataRegion; className?: string }) {
  // The region's own country only: where data is hosted is never a flag (ui.md "Flags").
  const Art = FLAGS[region.country];
  return (
    <span
      aria-hidden
      className={clsx(
        "relative inline-block h-3 w-[18px] shrink-0 overflow-hidden rounded-control bg-surface-secondary",
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-control after:shadow-[inset_0_0_0_1px_var(--color-separator)]",
        className,
      )}
    >
      {Art ? (
        <Art aria-hidden className="block size-full" preserveAspectRatio="xMidYMid slice" />
      ) : null}
    </span>
  );
}

/**
 * Where the region's personal data is hosted today (ACA-2125): the map pin, then the place alone
 * ("Helsinki, Finland", the registry's member words: never the provider or a region code, ACA-2872 r4);
 * the region's name for a region with no hosting text. A line that says where data is hosted is a
 * location line (ui.md "Flags", ACA-2872 r2): the pin from the platform set, decorative (the words
 * carry the place), never a flag or the globe, and not mirrored in RTL (it points down, not along
 * the line).
 */
export function DataRegionHostingLabel({ region }: { region: DataRegion }) {
  const { locale } = useI18n();
  const hosting = dataRegionHosting(useHostedRegion(region), locale);
  return (
    <span className="inline-flex items-start gap-2">
      <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
      <span>{hosting ? hosting.name : dataRegionName(region, locale)}</span>
    </span>
  );
}

/**
 * `region` as the cell holding it reports where its data is hosted (ACA-3137): on interim EU hosting
 * the server names the running entry (`GET /signup/data-regions` `cellInterim`) and the cell's own
 * region reads Milan or Paris (`hostedDataRegion`), never Doha; `region` itself everywhere else, and
 * for every region the cell does not serve. The region's own name and flag never change.
 */
export function useHostedRegion(region: DataRegion): DataRegion;
export function useHostedRegion(region: DataRegion | undefined): DataRegion | undefined;
export function useHostedRegion(region: DataRegion | undefined): DataRegion | undefined {
  const cell = useSignupDataRegions().data;
  if (!region || !cell?.cellInterim || cell.cellRegion !== region.id) return region;
  return hostedDataRegion(region.id, cell.cellInterim) ?? region;
}

/** Flag + full name, in the reader's language. */
export function DataRegionLabel({ region }: { region: DataRegion }) {
  const { locale } = useI18n();
  return (
    <span className="inline-flex items-center gap-2">
      <DataRegionFlag region={region} />
      <span>{dataRegionName(region, locale)}</span>
    </span>
  );
}
