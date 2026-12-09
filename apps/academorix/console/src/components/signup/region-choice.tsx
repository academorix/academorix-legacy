import {
  dataRegionHosting,
  dataRegionName,
  hostedDataRegion,
  shownDataRegions,
  type DataRegionId,
  type InterimRegionKey,
} from "@academorix/domain";
import { Clock } from "@gravity-ui/icons";

import { ChoiceCards, type ChoiceCardOption } from "@/components/platform/choice-cards";
import { DataRegionFlag } from "@/components/platform/data-region";
import { StatusChip } from "@/components/platform/status";
import { useI18n, useTn } from "@/components/i18n/i18n";

/*
 * Sign-up: "Where should your academy's data be stored?" (ADR 0046 Phase 0, flag
 * `tenancy.signup.regionPicker`; board AuthRegion). The regions any UI may show (`shownDataRegions`:
 * live and coming soon; planned ones never appear) as `ChoiceCards`, the same choice component the
 * rest of the console uses. Only `cellRegion` — the live region this server holds — can be picked;
 * a coming-soon region is disabled, carries a "Coming soon" pill and says so in words (its card
 * description), with a note to tell the Academorix contact. Nothing is captured for it: the note is
 * text, not a form. The card names where the academy operates (the UAE); its subline says where the
 * data is stored, from the registry's hosting text ("Data stored in Helsinki, Finland, for now": the place only,
 * never the provider, ACA-2872 r4; English in the twelve newer languages, as every hosting text,
 * ACA-2125). On interim EU hosting (ACA-3137) the cell's region says where the running cell stores it
 * (`cellInterim`, `hostedDataRegion`: "Data stored in Helsinki, Finland"), never Doha.
 */

export function RegionChoice({
  cellRegion,
  cellInterim,
  value,
  onChange,
}: {
  cellRegion: DataRegionId;
  /** The interim EU entry the cell runs in (`GET /signup/data-regions` `cellInterim`), if any. */
  cellInterim?: InterimRegionKey | null;
  value: DataRegionId;
  onChange: (v: DataRegionId) => void;
}) {
  const { t, locale } = useI18n();
  const tn = useTn();
  const regions = shownDataRegions();
  const soon = regions.filter((r) => r.status === "coming_soon");
  const options: ChoiceCardOption<DataRegionId>[] = regions.map((r) => {
    const comingSoon = r.status === "coming_soon";
    return {
      id: r.id,
      label: dataRegionName(r, locale),
      description: comingSoon
        ? t("dataRegion.comingSoon")
        : dataRegionHosting(
            r.id === cellRegion ? (hostedDataRegion(r.id, cellInterim) ?? r) : r,
            locale,
          )?.stored,
      isDisabled: !(r.status === "live" && r.id === cellRegion),
      preview: (
        <span className="relative grid h-16 w-full place-items-center bg-surface-secondary">
          <DataRegionFlag className="h-8 w-12" region={r} />
          {comingSoon ? (
            <span className="absolute end-1.5 top-1.5">
              <StatusChip
                dimension="attention"
                icon={Clock}
                label={t("dataRegion.comingSoon")}
                tone="default"
              />
            </span>
          ) : null}
        </span>
      ),
    };
  });
  return (
    <div className="space-y-2" data-testid="signup-region">
      <p className="type-small font-medium">{t("console.signup.academy.region")}</p>
      <ChoiceCards<DataRegionId>
        ariaLabel={t("console.signup.academy.region")}
        options={options}
        value={value}
        onChange={onChange}
      />
      <p className="type-caption text-muted">{tn("console.signup.academy.regionHint")}</p>
      {soon.map((r) => (
        <p key={r.id} className="type-caption text-muted">
          {t("console.signup.academy.regionSoonNote", { region: dataRegionName(r, locale) })}
        </p>
      ))}
    </div>
  );
}
