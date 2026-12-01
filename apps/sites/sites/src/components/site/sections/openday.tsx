import { openDayState, type PublicOpenDaySection } from "@academorix/domain";

import { siteDate } from "@/src/functions/intl.function";
import { spellsOut } from "@/src/functions/locales.function";
import { fill } from "@/src/functions/words.function";

import { FallbackLine, W } from "../authored/words";
import { t, type SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { Btn, Section } from "../kit";
import { blockWords, BlocksSheet } from "./blocks";
import { OpenDayEnhance } from "./openday-enhance";
import { SiteButton } from "../site-button";

/*
 * Open day banner (board EditorSectionOpenDay, "On the site"): a slim strip on the raised surface,
 * wherever the academy put it, with the day as a date block, the "Open day" eyebrow, the academy's
 * title, one line of the day, the hours (Dubai time) and the place, and the main button at the end
 * (under the text on a phone). The academy's second button, when it wrote one, follows as a line
 * button. It shows from `showFrom` and until `showUntil` or the end of its day, in Dubai time; the
 * server leaves it out of the data outside that window and this re-checks against the request time
 * (the editor's preview shows it whatever its dates say). The visitor can close it (a 44 px button,
 * kept for the visit in sessionStorage by `OpenDayEnhance`; without script it just stays), and it never
 * grows past a small strip: the section's height is capped and scrolls inside itself (81-blocks.css).
 */

const DAY_ZONE = { timeZone: "UTC" } as const;

/** The parts of the date block: weekday and month short (Arabic in full, as the board writes it). */
function dateBlock(date: string, locale: SiteCtx["locale"]) {
  const d = new Date(`${date}T12:00:00Z`);
  const style = spellsOut(locale) ? "long" : "short";
  const part = (o: Intl.DateTimeFormatOptions) => siteDate(locale, d, { ...o, ...DAY_ZONE });
  return {
    weekday: part({ weekday: style }),
    day: part({ day: "numeric" }),
    month: part({ month: style }),
    long: part({ weekday: "long", day: "numeric", month: "long" }),
  };
}

export function OpenDaySection({
  s,
  ctx,
}: {
  s: PublicOpenDaySection;
  ctx: SiteCtx;
  first: boolean;
}) {
  if (!s.date) return null;
  if (!ctx.preview && openDayState(s, ctx.now) !== "live") return null;
  const w = blockWords(ctx);
  const d = dateBlock(s.date, ctx.locale);
  const hours =
    s.startTime && s.endTime
      ? fill(w.openDayHours, { start: s.startTime, end: s.endTime }, ctx.locale)
      : s.startTime
        ? fill(w.openDayFrom, { start: s.startTime }, ctx.locale)
        : s.endTime
          ? fill(w.openDayUntil, { end: s.endTime }, ctx.locale)
          : "";
  const place = t(ctx, s.place?.label);
  const meta = [d.long, hours, place].filter(Boolean).join(" · ");
  const body = t(ctx, s.body);
  return (
    <Section className="st-tight sx-odsec" ctx={ctx} label={w.openDay} s={s} tone="alt">
      <BlocksSheet />
      <FallbackLine ctx={ctx} s={s} />
      <div className="sx-od">
        <span aria-hidden="true" className="st-date">
          <small>{d.weekday}</small>
          <b>{d.day}</b>
          <small>{d.month}</small>
        </span>
        <div className="sx-odb">
          <span className="st-eyebrow">{w.openDay}</span>
          <b className="st-h3">
            <W ctx={ctx} v={s.title} />
          </b>
          <span className="st-meta">{meta}</span>
          {body ? (
            <span className="st-small st-muted">
              <W ctx={ctx} v={s.body} />
            </span>
          ) : null}
        </div>
        {s.cta || s.secondary ? (
          <div className="sx-oda" data-st-primary="">
            <Btn ctx={ctx} link={s.cta} />
            <Btn ctx={ctx} link={s.secondary} look="ghost" />
          </div>
        ) : null}
        <SiteButton aria-label={ctx.frame.close} className="sx-odx" data-st-od-x="" type="button">
          <Ic name="close" size={16} />
        </SiteButton>
        <OpenDayEnhance id={s.id} />
      </div>
    </Section>
  );
}
