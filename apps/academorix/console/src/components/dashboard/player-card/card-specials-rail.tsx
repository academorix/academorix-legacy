import { useT } from "@/components/i18n/i18n";
import type { SpecialCardView } from "@academorix/api";
import { CircleCheck } from "@gravity-ui/icons";
import { ToggleButton } from "@heroui/react";
import { useId } from "react";

import { formatDate } from "../format";
import { Pictogram } from "../pictogram";
import { SPECIAL_PICTOGRAM, specialLine } from "./card-words";

/*
 * CardVariants: the athlete's special cards, newest first, and which one dresses the card face.
 * Pressing "Show on the card" dresses the front with that card's badge (`withSpecial`); pressing
 * it again takes it off. A special card marks a moment, so it never changes the tier.
 */

export function CardSpecialsRail({
  specials,
  selectedId,
  onSelect,
}: {
  specials: readonly SpecialCardView[];
  /** The special on the card face; null = none. */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const t = useT();
  const base = useId();
  if (specials.length === 0) return null;
  return (
    <section
      aria-label={t("mobile.playerCard.enrollment.specialCards")}
      className="flex flex-col gap-2"
    >
      <div>
        <h3 className="type-small font-semibold">
          {t("mobile.playerCard.enrollment.specialCards")}
        </h3>
        <p className="type-caption text-muted">{t("console.playerCard.special.railHelp")}</p>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {specials.map((s) => {
          const selected = s.id === selectedId;
          // The button is named by its own words first, then the award it belongs to, so two awards
          // of one kind stay apart and the visible text is inside the name (WCAG 2.5.3).
          const buttonId = `${base}-${s.id}-button`;
          const lineId = `${base}-${s.id}-line`;
          const byId = `${base}-${s.id}-by`;
          return (
            <li
              key={s.id}
              className="flex flex-wrap items-center gap-3 rounded-surface border border-separator p-3"
            >
              <Pictogram name={SPECIAL_PICTOGRAM[s.kind] ?? "schedule"} size={24} />
              <div className="min-w-0 flex-1">
                <div className="type-small font-semibold" id={lineId}>
                  <bdi dir="auto">{specialLine(t, s)}</bdi>
                </div>
                <div className="type-caption text-muted" id={byId}>
                  {t("console.playerCard.special.awardedBy", {
                    name: s.awardedByName,
                    date: formatDate(s.awardedOn),
                  })}
                </div>
              </div>
              <ToggleButton
                aria-labelledby={`${buttonId} ${lineId} ${byId}`}
                className="min-h-11 gap-1.5 sm:min-h-8"
                id={buttonId}
                isSelected={selected}
                size="sm"
                variant="ghost"
                onChange={(on) => onSelect(on ? s.id : null)}
              >
                {selected ? <CircleCheck aria-hidden className="size-4" /> : null}
                {selected
                  ? t("console.playerCard.special.showing")
                  : t("console.playerCard.special.show")}
              </ToggleButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
