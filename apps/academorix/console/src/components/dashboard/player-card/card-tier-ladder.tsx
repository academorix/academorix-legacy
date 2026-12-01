import { useT } from "@/components/i18n/i18n";
import { tierFrame } from "@academorix/brand/card-frames";
import { tierHasSheen, TIERS } from "@academorix/domain";
import { useId } from "react";

import { Notches } from "./card-bodies";
import { tierName, tierRanges } from "./card-words";

/*
 * CardSystem: the four tiers side by side on the stage (apps/academorix/help/src/internal/standards/ui.md, "Frames": a
 * component sits on a surface panel, never in a fake screen). Each mini frame is the brand's own
 * tier frame (edge width, notch count, ground), so it follows light and dark; the tier is also
 * said in words and as a range, never by colour alone. The thresholds come from the domain's
 * `RATING_TIER_BANDS`, the one place every surface reads them.
 */

export function CardTierLadder({ className }: { className?: string }) {
  const t = useT();
  const range = tierRanges();
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className={`flex flex-col gap-4 rounded-surface border border-separator bg-surface p-6 ${className ?? ""}`}
    >
      <div>
        <h3 className="type-h3" id={titleId}>
          {t("console.playerCard.tiers.title")}
        </h3>
        <p className="type-small text-muted">{t("console.playerCard.tiers.help")}</p>
      </div>
      <ol className="m-0 grid list-none grid-cols-2 gap-4 p-0 sm:grid-cols-4">
        {TIERS.map((tier) => {
          const frame = tierFrame(tier);
          const r = range[tier];
          return (
            <li key={tier} className="flex min-w-0 flex-col items-center gap-2 text-center">
              <div
                aria-hidden
                className="flex h-28 w-20 flex-col items-center justify-start rounded-surface p-2"
                style={{
                  background: frame.gradient,
                  color: frame.token.ink,
                  outline: `${frame.edgeWidth}px solid ${frame.token.edge}`,
                  outlineOffset: -frame.edgeWidth,
                }}
              >
                <Notches color={frame.token.edge} count={frame.notches} />
              </div>
              <div className="type-small font-semibold">{tierName(t, tier)}</div>
              <div className="type-caption tabular-nums text-muted">
                {r.max === null
                  ? t("console.playerCard.tiers.rangeFrom", { min: r.min })
                  : t("console.playerCard.tiers.range", { min: r.min, max: r.max })}
              </div>
              <div className="type-caption text-muted">
                {t("console.playerCard.tiers.notches", { count: frame.notches })}
                {tierHasSheen(tier) ? ` · ${t("console.playerCard.tiers.sheen")}` : ""}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="type-caption text-muted">{t("console.playerCard.tiers.relative")}</p>
    </section>
  );
}
