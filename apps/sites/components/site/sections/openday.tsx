import { openDayPast, type SiteOpenDaySection } from "@academorix/domain";

import { intl } from "@/lib/intl";

import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Btn, Section } from "../kit";
import { blockWords, fill } from "./blocks";

/*
 * Open day banner (canvas SiteEvents, EditorLibrary "Your next open day with one button"): a brand
 * band with the slanted bars, "Open day · Saturday 5 December" as a boxed eyebrow, the academy's
 * heading and line at the start and its buttons at the end (the first light, the second a line).
 * Shown through its day in the academy's time zone and gone the day after.
 */

/** Today in the academy's zone as `YYYY-MM-DD`. */
const dayIn = (now: Date, timeZone: string) => {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
};

export function OpenDaySection({
  s,
  ctx,
  first,
}: {
  s: SiteOpenDaySection;
  ctx: SiteCtx;
  first: boolean;
}) {
  const zone = ctx.live?.timeZone ?? "Asia/Dubai";
  if (!s.date || openDayPast(s.date, dayIn(ctx.now, zone))) return null;
  const w = blockWords(ctx);
  const date = new Intl.DateTimeFormat(intl(ctx.locale), {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${s.date}T12:00:00Z`));
  const H = first ? "h1" : "h2";
  return (
    <Section className="st-tight" ctx={ctx} s={s} tone="brand">
      <div aria-hidden="true" className="st-bars">
        <span />
        <span />
        <span />
      </div>
      <FallbackLine ctx={ctx} s={s} />
      <div className="st-split st-wide">
        <div className="st-stack">
          <span className="st-eyebrow st-boxed">{fill(w.openDayOn, { date })}</span>
          {t(ctx, s.title) ? (
            <H className="st-h2">
              <W ctx={ctx} v={s.title} />
            </H>
          ) : null}
          {t(ctx, s.body) ? (
            <p className="st-lead">
              <W ctx={ctx} v={s.body} />
            </p>
          ) : null}
        </div>
        {s.cta || s.secondary ? (
          <div className="st-actions">
            <Btn ctx={ctx} link={s.cta} look="light" />
            <Btn ctx={ctx} link={s.secondary} look="line" />
          </div>
        ) : null}
      </div>
    </Section>
  );
}
