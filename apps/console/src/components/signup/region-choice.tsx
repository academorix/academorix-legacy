import { dataRegionName, shownDataRegions, type DataRegionId } from "@academorix/domain";
import { Check } from "@gravity-ui/icons";
import { useId } from "react";

import { DataRegionFlag } from "@/components/platform/data-region";
import { useI18n } from "@/lib/i18n";

/*
 * Sign-up: "Where should your academy's data be stored?" (ADR 0046 Phase 0, flag
 * `tenancy.signup.regionPicker`). The regions any UI may show (`shownDataRegions`: live and
 * coming soon; planned ones never appear), as native radios drawn as chips like the language
 * choice beside it. Only `cellRegion` — the live region this server holds — can be picked; a
 * coming-soon region is disabled, marked "Coming soon" in words, with a note to tell the
 * Academorix contact. Nothing is captured for it: the note is text, not a form.
 */

export function RegionChoice({
  cellRegion,
  value,
  onChange,
}: {
  cellRegion: DataRegionId;
  value: DataRegionId;
  onChange: (v: DataRegionId) => void;
}) {
  const { t, locale } = useI18n();
  const labelId = useId();
  const hintId = useId();
  const name = useId();
  const regions = shownDataRegions();
  const soon = regions.filter((r) => r.status === "coming_soon");
  return (
    <div className="space-y-2" data-testid="signup-region">
      <p className="type-small font-medium" id={labelId}>
        {t("console.signup.academy.region")}
      </p>
      <div
        aria-describedby={hintId}
        aria-labelledby={labelId}
        className="flex flex-wrap gap-2"
        role="radiogroup"
      >
        {regions.map((r) => {
          const selectable = r.status === "live" && r.id === cellRegion;
          const checked = value === r.id;
          return (
            <label key={r.id} className="relative">
              <input
                checked={checked}
                className="peer sr-only"
                disabled={!selectable}
                name={name}
                type="radio"
                value={r.id}
                onChange={() => selectable && onChange(r.id)}
              />
              <span className="inline-flex min-h-9 items-center gap-2 rounded-full border border-separator px-3.5 type-small text-muted transition-colors peer-checked:border-accent peer-checked:bg-accent-soft peer-checked:font-semibold peer-checked:text-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-focus peer-disabled:cursor-not-allowed peer-disabled:opacity-70 hover:text-foreground">
                {checked ? <Check aria-hidden className="size-3.5" /> : null}
                <DataRegionFlag region={r} />
                {dataRegionName(r, locale)}
                {r.status === "coming_soon" ? (
                  <span className="rounded-full bg-surface-secondary px-2 py-0.5 type-caption">
                    {t("dataRegion.comingSoon")}
                  </span>
                ) : null}
              </span>
            </label>
          );
        })}
      </div>
      <p className="type-caption text-muted" id={hintId}>
        {t("console.signup.academy.regionHint")}
      </p>
      {soon.map((r) => (
        <p key={r.id} className="type-caption text-muted">
          {t("console.signup.academy.regionSoonNote", { region: dataRegionName(r, locale) })}
        </p>
      ))}
    </div>
  );
}
