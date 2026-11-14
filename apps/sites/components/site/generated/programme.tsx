import type { PublicProgrammesSection } from "@academorix/domain";

import { generatedKey, hasGeneratedSource } from "@/lib/generated-pages";
import { coursesLd, daysLine, timeText, tx, weekdayName } from "@/lib/v2-view";

import { t } from "../ctx";
import { Ic } from "../icons";
import { Availability, Btn } from "../kit";
import { Crumbs, feeText, LivePage, liveMetadata, resolveLive } from "../live/generated";
import { weekStartOf, words } from "../live/links";
import { weekOrder } from "../live/model";
import { agesOf } from "../live/programme-card";
import type { GeneratedPage } from "./types";

/*
 * The generated programme page (decision G): `/programmes/<key>` for each group of a published
 * programmes section. The quick answer first (the academy's line, ages, weekly times, the fee when
 * the academy shows fees, the availability word), the section's register link while the group
 * has places, then the weekly times day by day. A key the live data does not hold is a 404.
 * JSON-LD (a Course) only when the group has a name and the academy's line.
 */
export const programmePage: GeneratedPage = {
  kind: "programme",
  matches: (path, doc) =>
    generatedKey(path, "programme") !== null && hasGeneratedSource(doc, "programme"),
  needsLive: true,
  render: (input) => {
    const hit = resolveLive(input, "programme");
    if (!hit) return null;
    const it = hit.item;
    const section = hit.section as PublicProgrammesSection;
    return (
      <LivePage
        hit={hit}
        input={input}
        kind="programme"
        ld={(ctx, org) =>
          coursesLd([{ name: t(ctx, it.label), description: t(ctx, it.description) }], org)
        }
      >
        {(ctx) => {
          const w = words(ctx);
          const label = t(ctx, it.label);
          const about = t(ctx, it.description);
          const ages = agesOf(ctx, it);
          const days = daysLine(it.slots ?? [], ctx.locale);
          const fee = feeText(ctx, it.fee ?? null);
          const full = it.availability === "full";
          const slots = weekOrder(weekStartOf(ctx.doc)).flatMap((d) =>
            (it.slots ?? [])
              .filter((x) => x.weekday === d)
              .sort((a, b) => a.start.localeCompare(b.start)),
          );
          return (
            <>
              <section aria-labelledby="page-h" className="st-sec st-tight st-sec-alt">
                <div className="st-wrap">
                  <div className="st-stack st-lgen">
                    <Crumbs ctx={ctx} hit={hit} />
                    {ages ? <span className="st-eyebrow">{ages}</span> : null}
                    <h1 className="st-h1" id="page-h">
                      {label}
                    </h1>
                    <div className="st-answer">
                      {about ? <p>{about}</p> : null}
                      <dl>
                        {ages ? (
                          <div>
                            <dt>{w.ages}</dt>
                            <dd>{ages}</dd>
                          </div>
                        ) : null}
                        {days ? (
                          <div>
                            <dt>{w.times}</dt>
                            <dd>{days}</dd>
                          </div>
                        ) : null}
                        <div>
                          <dt>{w.fee}</dt>
                          <dd>{fee ?? w.askFees}</dd>
                        </div>
                        {it.availability ? (
                          <div>
                            <dt>{w.places}</dt>
                            <dd>
                              <Availability ctx={ctx} value={it.availability} />
                            </dd>
                          </div>
                        ) : null}
                      </dl>
                    </div>
                    {section.register && !full ? (
                      <div className="st-actions">
                        <Btn ctx={ctx} link={section.register} />
                      </div>
                    ) : null}
                  </div>
                </div>
              </section>
              {slots.length ? (
                <section aria-labelledby="times-h" className="st-sec st-tight">
                  <div className="st-wrap">
                    <div className="st-sec-h">
                      <h2 className="st-h2" id="times-h">
                        {ctx.v2.scheduleCaption}
                      </h2>
                    </div>
                    <ul className="st-facts st-ltimes">
                      {slots.map((x) => (
                        <li key={`${x.weekday}-${x.start}`}>
                          <Ic name="clock" />
                          <span>
                            <b>{weekdayName(x.weekday, ctx.locale, "long")}</b>{" "}
                            <span className="st-tnum">
                              {timeText(x.start, ctx.locale)}–{timeText(x.end, ctx.locale)}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </section>
              ) : null}
            </>
          );
        }}
      </LivePage>
    );
  },
  metadata: (input) => {
    const hit = resolveLive(input, "programme");
    if (!hit) return null;
    return liveMetadata(
      input,
      hit,
      "programme",
      tx(hit.item.description, input.locale, input.fallback),
    );
  },
};
