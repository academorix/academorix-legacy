import type { SiteNumbersSection } from "@academorix/domain";

import { SECTIONS } from "@/lib/strings/sections";

import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Section } from "../kit";

/*
 * Numbers (canvas SiteSectionsText "Numbers", SiteHome and SiteAbout): up to four of the academy's
 * own statements in a row ("1:10 Coach to athletes") on a strip of their own surface, on the
 * page's planned ground. Never a live count. The band has no heading of its own, so it carries an
 * accessible name. Tight unless the academy chose roomy spacing.
 */
export function NumbersSection({
  s,
  ctx,
}: {
  s: SiteNumbersSection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const items = s.items.filter((i) => t(ctx, i.value) || t(ctx, i.label));
  if (items.length === 0) return null;
  const n = Math.min(items.length, 4);
  return (
    <Section
      className={s.spacing === "roomy" || s.spacing === "compact" ? undefined : "st-tight"}
      ctx={ctx}
      label={SECTIONS[ctx.locale].numbers}
      s={s}
    >
      <FallbackLine ctx={ctx} s={s} />
      <ul className={`st-nums st-n${n}`}>
        {items.map((it, i) => (
          <li className="st-num" key={i}>
            <span className="st-num-v">
              <W ctx={ctx} v={it.value} />
            </span>
            <span className="st-num-l">
              <W ctx={ctx} v={it.label} />
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
