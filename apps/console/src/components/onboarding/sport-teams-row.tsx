import { Check, ChevronDown } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useId, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";

import { chosenAges } from "./sport-open";

/**
 * One sport of the structure step's team template: a disclosure header (sport, "3 teams · U10 U12
 * U14", all / none) over the age-group chips. A real button toggles the panel; the all / none
 * buttons sit beside it, never inside it.
 */
export function SportTeamsRow({
  name,
  ageGroups,
  chosen,
  suggested,
  open,
  onOpenChange,
  onToggle,
  onSetAll,
  onUseSuggested,
}: {
  name: string;
  ageGroups: readonly string[];
  chosen: readonly string[];
  /** The template's suggested age groups: "Use suggested" ticks exactly these in one click. */
  suggested: readonly string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onToggle: (age: string) => void;
  onSetAll: (all: boolean) => void;
  onUseSuggested: () => void;
}): ReactNode {
  const { t } = useI18n();
  const panel = useId();
  const picked = chosenAges(ageGroups, chosen);
  const ages = chosenAges(ageGroups, suggested).join(" ");
  const usingSuggested =
    picked.length === suggested.length && suggested.every((g) => picked.includes(g));
  return (
    <div className="rounded-lg border border-separator">
      <div className="flex items-center gap-1 p-1.5">
        <button
          aria-controls={panel}
          aria-expanded={open}
          className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-focus"
          type="button"
          onClick={() => onOpenChange(!open)}
        >
          <ChevronDown
            aria-hidden
            className={clsx(
              "size-4 shrink-0 transition-transform",
              open ? "" : "-rotate-90 rtl:rotate-90",
            )}
          />
          <span className="font-semibold">{name}</span>
          <span className="type-small min-w-0 truncate text-muted">
            {picked.length
              ? t("console.onb.structure.sportSummary", {
                  teams: picked.length,
                  ages: picked.join(" "),
                })
              : t("console.onb.structure.sportNone")}
          </span>
        </button>
        <Button
          aria-label={t("console.onb.structure.sportSuggestedLabel", { sport: name, ages })}
          isDisabled={usingSuggested}
          size="sm"
          variant="secondary"
          onPress={onUseSuggested}
        >
          {t("console.onb.structure.sportSuggested", { ages })}
        </Button>
        <Button
          aria-label={t("console.onb.structure.sportAllLabel", { sport: name })}
          isDisabled={picked.length === ageGroups.length}
          size="sm"
          variant="ghost"
          onPress={() => onSetAll(true)}
        >
          {t("console.onb.structure.sportAll")}
        </Button>
        <Button
          aria-label={t("console.onb.structure.sportClearLabel", { sport: name })}
          isDisabled={picked.length === 0}
          size="sm"
          variant="ghost"
          onPress={() => onSetAll(false)}
        >
          {t("console.onb.structure.sportClear")}
        </Button>
      </div>
      {open ? (
        <div
          aria-label={t("console.onb.structure.ageGroups", { sport: name })}
          className="flex flex-wrap gap-2 px-3 pb-3"
          id={panel}
          role="group"
        >
          {ageGroups.map((g) => {
            const on = chosen.includes(g);
            return (
              <button
                key={g}
                aria-pressed={on}
                className={clsx(
                  "inline-flex min-h-8 items-center gap-1 rounded-full border px-3 type-small outline-none focus-visible:ring-2 focus-visible:ring-focus",
                  on
                    ? "border-accent bg-accent-soft font-semibold"
                    : "border-separator text-muted hover:text-foreground",
                )}
                type="button"
                onClick={() => onToggle(g)}
              >
                {on ? <Check aria-hidden className="size-3" /> : null}
                <span dir="ltr">{g}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
