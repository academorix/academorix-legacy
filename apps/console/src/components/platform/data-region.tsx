import {
  dataRegion,
  dataRegionHosting,
  dataRegionName,
  dataRegionShortName,
  type DataRegion,
} from "@academorix/domain";
import { MapPin } from "@gravity-ui/icons";
import { Chip, Tooltip } from "@heroui/react";
import { clsx } from "clsx";
import { AE, BH, QA, SA } from "country-flag-icons/react/3x2";

import { useI18n } from "@/lib/i18n";

/*
 * An academy's home data region (ADR 0046), drawn one way everywhere: the country's flag from
 * `country-flag-icons` (docs/standards/ui.md §4: flags from that set, never an emoji) beside the
 * region's name in the reader's language. The flag is decorative; the words always carry the
 * meaning. A region is a property of an academy: it is shown, never switched.
 *
 *   DataRegionFlag   the 3:2 flag alone (aria-hidden), for a row that names the region itself
 *   DataRegionChip   flag + short name ("UAE") in a small chip; its label and tooltip read
 *                    "Academy region: United Arab Emirates · data stored in Qatar" (ACA-2543 r4:
 *                    the UAE is where the academy operates, the hosting text where data is stored)
 *   DataRegionLabel  flag + full name, for a settings value or a choice
 *   DataRegionHostingLabel  where the data is hosted: the map pin + the place in words, never a
 *                    flag (ui.md "Flags": a hosting or processing location line, CTO 29 and 30 Nov
 *                    2026, ACA-2872 r2)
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
 * The region chip's words: the region the academy operates in, then where its data is stored (the
 * registry's hosting text). A region with no hosting text (none is live) reads its name alone.
 */
export function useDataRegionChipLabel(region: DataRegion): string {
  const { t, locale } = useI18n();
  const hosting = dataRegionHosting(region, locale);
  const name = dataRegionName(region, locale);
  return hosting ? t("dataRegion.chipLabel", { region: name, stored: hosting.storedIn }) : name;
}

/**
 * A region chip for a row: nothing for an id the registry does not hold (or none at all). Its
 * tooltip repeats the label; `tooltip={false}` inside another control (a button), where a second
 * focus stop would nest one interactive element in another.
 */
export function DataRegionChip({
  id,
  className,
  tooltip = true,
}: {
  id: string | null | undefined;
  className?: string;
  tooltip?: boolean;
}) {
  const region = id ? dataRegion(id) : undefined;
  if (!region) return null;
  return <RegionChip className={className} region={region} tooltip={tooltip} />;
}

function RegionChip({
  region,
  className,
  tooltip,
}: {
  region: DataRegion;
  className?: string;
  tooltip: boolean;
}) {
  const { locale } = useI18n();
  const label = useDataRegionChipLabel(region);
  const chip = (
    <Chip
      aria-label={tooltip ? undefined : label}
      className={clsx("shrink-0", className)}
      size="sm"
      variant="soft"
    >
      <DataRegionFlag region={region} />
      <Chip.Label>{dataRegionShortName(region, locale)}</Chip.Label>
    </Chip>
  );
  if (!tooltip) return chip;
  return (
    <Tooltip delay={200}>
      <Tooltip.Trigger
        aria-label={label}
        className="inline-flex shrink-0 rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        {chip}
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">{label}</Tooltip.Content>
    </Tooltip>
  );
}

/**
 * Where the region's data is hosted today (ACA-2125): the map pin, then the DPA's words ("Google
 * Cloud in Doha, Qatar (me-central1)"); the region's name for a region with no hosting text. A
 * line that says where data is hosted is a location line (ui.md "Flags", ACA-2872 r2): the pin from
 * the platform set, decorative (the words carry the place), never a flag or the globe, and not
 * mirrored in RTL (it points down, not along the line).
 */
export function DataRegionHostingLabel({ region }: { region: DataRegion }) {
  const { locale } = useI18n();
  const hosting = dataRegionHosting(region, locale);
  return (
    <span className="inline-flex items-start gap-2">
      <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
      <span>{hosting ? hosting.name : dataRegionName(region, locale)}</span>
    </span>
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
