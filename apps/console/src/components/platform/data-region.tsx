import {
  dataRegion,
  dataRegionName,
  dataRegionShortName,
  type DataRegion,
} from "@academorix/domain";
import { Chip } from "@heroui/react";
import { clsx } from "clsx";
import { AE, BH, SA } from "country-flag-icons/react/3x2";

import { useI18n } from "@/lib/i18n";

/*
 * An academy's home data region (ADR 0033), drawn one way everywhere: the country's flag from
 * `country-flag-icons` (docs/standards/ui.md §4: flags from that set, never an emoji) beside the
 * region's name in the reader's language. The flag is decorative; the words always carry the
 * meaning. A region is a property of an academy: it is shown, never switched.
 *
 *   DataRegionFlag   the 3:2 flag alone (aria-hidden), for a row that names the region itself
 *   DataRegionChip   flag + short name ("UAE") in a small chip; its label reads "Data stored in …"
 *   DataRegionLabel  flag + full name, for a settings value or a choice
 */

const FLAGS: Record<string, typeof AE> = { AE, BH, SA };

export function DataRegionFlag({ region, className }: { region: DataRegion; className?: string }) {
  const Art = FLAGS[region.country];
  return (
    <span
      aria-hidden
      className={clsx(
        "relative inline-block h-3 w-[18px] shrink-0 overflow-hidden rounded-[2px] bg-surface-secondary",
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:shadow-[inset_0_0_0_1px_var(--color-separator)]",
        className,
      )}
    >
      {Art ? (
        <Art aria-hidden className="block size-full" preserveAspectRatio="xMidYMid slice" />
      ) : null}
    </span>
  );
}

/** A region chip for a row: nothing for an id the registry does not hold (or none at all). */
export function DataRegionChip({
  id,
  className,
}: {
  id: string | null | undefined;
  className?: string;
}) {
  const { t, locale } = useI18n();
  const region = id ? dataRegion(id) : undefined;
  if (!region) return null;
  return (
    <Chip
      aria-label={t("dataRegion.chipLabel", { region: dataRegionName(region, locale) })}
      className={clsx("shrink-0", className)}
      size="sm"
      variant="soft"
    >
      <DataRegionFlag region={region} />
      <Chip.Label>{dataRegionShortName(region, locale)}</Chip.Label>
    </Chip>
  );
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
