/**
 * Operations (`/pricing/add-ons/operations`, boards LandAddOnOperationsP1 / P2 and the three phone
 * parts). A Coming add-on. Its own parts:
 *
 *   OpsHero  paper stage. The headline (two lines, the second on its own) beside the sentence and the
 *            price capsule, then the week's duty rota on a hatched stage. The signature motion plays
 *            once when the hero is in view and rests on the final board: shift cards snap into their
 *            days column by column (a short drop with a small overshoot, 62 ms apart from 0.4 s), a
 *            counter rolls the shifts placed to 21 in step, then the Friday open shift (Closing
 *            15:00 to 21:00, Al Ain, Free: Omar Haddad) appears in the Open shifts lane, pulses its
 *            warning outline twice and slides up into Omar Haddad's Friday, where his card snaps in;
 *            the open count goes from 1 to 0 and its colour settles. On a phone the rota is one row
 *            a day with compact chips and the same order. No loop. Only transform, opacity and
 *            clip-path move.
 *   OpsDesk  the lime stage: tasks (two of six done), the kit room count and sign-off. Does not move.
 *
 * Shared parts are in `../shared`. CSS: `styles/land/addons-showcase-studio.css`, every class
 * `.ao-ops-`. Start states exist only under `:root[data-motion-ready]` and `:not([data-in])`, so
 * reduced motion, no JavaScript and the first paint show the final board.
 */
import { Check, TriangleExclamation, Xmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties, ReactNode } from "react";

import type { AoOpsDeskSection, AoOpsHeroSection } from "@/lib/marketing/content";

import { Head } from "../../../kit/base";
import { MotionRuntime, Roll } from "../../../kit/motion";
import type { SectionProps } from "../../types";
import { AddOnHeroShell } from "../shared/hero";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/** A state word with its mark, so colour is never the only signal. */
function Tone({ tone, children }: { tone: "ok" | "warn" | "bad" | "plain"; children: ReactNode }) {
  return (
    <span className={cn("ld-st", tone !== "plain" && tone)}>
      {tone === "ok" ? <Check aria-hidden="true" /> : null}
      {tone === "warn" ? <TriangleExclamation aria-hidden="true" /> : null}
      {tone === "bad" ? <Xmark aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

/** The shift cards in the order they snap in: column by column, then row; a day off is skipped. */
function order(rota: AoOpsHeroSection["rota"]): number[][] {
  const out: number[][] = rota.staff.map(() => []);
  let i = 0;
  for (let d = 0; d < rota.days.length; d++) {
    rota.staff.forEach((p, r) => {
      const c = p.cells[d];
      out[r]![d] = c && c.kind !== "off" ? i++ : -1;
    });
  }
  return out;
}

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

export function OpsHero({ section: s, site }: SectionProps<AoOpsHeroSection>) {
  const r = s.rota;
  const at = order(r);
  return (
    <AddOnHeroShell className="ao-ops-hero" section={s} site={site}>
      <MotionRuntime />
      <div className="ao-ops-wrap">
        <div aria-label={s.alt} className="ao-ops-board light" role="img">
          <div aria-hidden="true" className="contents">
            <div className="ao-ops-bh">
              <span className="t">
                <b>{r.title}</b>
                <span>{r.sub}</span>
              </span>
              <span className="grow" />
              <span className="ao-ops-cnt">
                <span className="ao-ops-n">
                  <Roll delay={400} value={r.placed.value} />
                </span>
                {r.placed.label}
              </span>
              <span className="ao-ops-cnt">
                <span className="ao-ops-n ao-ops-n2">
                  <b className="to">{r.open.to}</b>
                  <b className="from">{r.open.from}</b>
                </span>
                {r.open.label}
              </span>
            </div>
            <div className="ao-ops-grid">
              <div className="ao-ops-gh">{r.staffLabel}</div>
              {r.days.map((d) => (
                <div className="ao-ops-gh" key={d.date}>
                  {d.short} {d.date}
                </div>
              ))}
              {r.staff.map((p, row) => (
                <div className="contents" key={p.name}>
                  <div className="ao-ops-who">
                    <span className="ao-ops-av">{p.initials}</span>
                    <span>
                      <b>{p.name}</b>
                      <small>{p.role}</small>
                    </span>
                  </div>
                  {p.cells.map((c, d) => (
                    <div className="ao-ops-c" key={d}>
                      {c.kind === "shift" ? (
                        <div
                          className={cn("ao-ops-s", c.filled && "new")}
                          style={{ "--i": at[row]?.[d] ?? 0 } as Vars}
                        >
                          <b>{c.title}</b>
                          <span>{c.time}</span>
                          <span>{c.place}</span>
                        </div>
                      ) : c.kind === "leave" ? (
                        <div className="ao-ops-leave" style={{ "--i": at[row]?.[d] ?? 0 } as Vars}>
                          {r.lane.leaveWord}
                        </div>
                      ) : (
                        <div className="ao-ops-off">{r.lane.offWord}</div>
                      )}
                    </div>
                  ))}
                </div>
              ))}
              <div className="ao-ops-lane">
                <div className="ao-ops-who">
                  <span>
                    <b>{r.lane.title}</b>
                    <small>{r.lane.none}</small>
                  </span>
                </div>
                {r.days.map((d, k) => (
                  <div className="ao-ops-c" key={d.date}>
                    {k === r.openShift.day ? (
                      <div className="ao-ops-open">
                        <b>{r.openShift.title}</b>
                        <span>
                          {r.openShift.time} · {r.openShift.place}
                        </span>
                        <span>{r.openShift.free}</span>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
            <ul className="ao-ops-legend">
              <li>
                <i />
                {r.legend.shift}
              </li>
              <li>
                <i className="o" />
                {r.legend.open}
              </li>
              <li>
                <i className="l" />
                {r.legend.leave}
              </li>
            </ul>
            {/* A phone: one row a day, compact chips, in the same order */}
            <div className="ao-ops-pboard">
              <div className="ao-ops-pbh">
                <span>
                  <b>{r.title}</b>
                  <br />
                  <span className="s">{r.sub.split(" · ")[0]}</span>
                </span>
                <span className="ao-ops-pcnts">
                  <span className="ao-ops-cnt">
                    <span className="ao-ops-n">{r.placed.value}</span>
                    {r.placed.label}
                  </span>
                  <span className="ao-ops-cnt">
                    <span className="ao-ops-n ao-ops-n2">
                      <b className="to">{r.open.to}</b>
                      <b className="from">{r.open.from}</b>
                    </span>
                    {r.open.label}
                  </span>
                </span>
              </div>
              <div className="ao-ops-days">
                {r.days.map((d, k) => (
                  <div className="ao-ops-d" key={d.date}>
                    <span className="ao-ops-dl">
                      <small>{d.short}</small>
                      <b>{d.date}</b>
                    </span>
                    <span className="ao-ops-chips">
                      {r.staff.map((p, row) => {
                        const c = p.cells[k];
                        if (!c || c.kind === "off") return null;
                        const i = at[row]?.[k] ?? 0;
                        if (c.kind === "leave")
                          return (
                            <span
                              className="ao-ops-pc lv"
                              key={p.name}
                              style={{ "--i": i } as Vars}
                            >
                              <span className="ao-ops-av">{p.initials}</span>
                              {r.lane.leaveWord}
                            </span>
                          );
                        const chip = (
                          <span
                            className={cn("ao-ops-pc", c.filled && "new")}
                            key={p.name}
                            style={{ "--i": i } as Vars}
                          >
                            <span className="ao-ops-av">{p.initials}</span>
                            {c.time}
                          </span>
                        );
                        return c.filled ? (
                          <span className="ao-ops-slot" key={p.name}>
                            <span className="ao-ops-pc opn">
                              {r.lane.openWord} {c.time}
                            </span>
                            {chip}
                          </span>
                        ) : (
                          chip
                        );
                      })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </AddOnHeroShell>
  );
}

/* ─── tasks, kit, sign-off ──────────────────────────────────────────────────────────────── */

export function OpsDesk({ section: s }: SectionProps<AoOpsDeskSection>) {
  const id = `${s._key}-h`;
  const t = s.tasks;
  return (
    <section aria-labelledby={id} className="ao-ops-volt" data-ld-stage="" id={s.anchor ?? "how"}>
      <div className="ld-wrap">
        <div className="ao-ops-vhead">
          <Head eyebrow={s.label} id={id} mark={s.titleMark} title={s.title ?? ""} />
          <p>{s.body}</p>
        </div>
        <div className="ao-ops-panels">
          <div aria-label={s.tasksAlt} className="ao-ops-p tall light" role="img">
            <div aria-hidden="true" className="contents">
              <div className="ao-ops-ph">
                <span>
                  <b>{t.title}</b>
                  <span className="s">{t.sub}</span>
                </span>
                <span className="ao-ops-prog">
                  {t.progress}
                  <span className="ao-ops-bar">
                    <i style={{ width: `${t.done}%` }} />
                  </span>
                </span>
              </div>
              <div className="ao-ops-tasks">
                {t.items.map((it) => (
                  <div className="ao-ops-t" key={it.title}>
                    <span className={cn("ao-ops-box", it.done && "on")}>
                      {it.done ? <Check /> : null}
                    </span>
                    <span>
                      <b>{it.title}</b>
                      <span className="m">{it.meta}</span>
                    </span>
                    {it.chip ? (
                      <Tone tone={it.tone ?? "plain"}>{it.chip}</Tone>
                    ) : (
                      <span className="tm">{it.time}</span>
                    )}
                  </div>
                ))}
              </div>
              <div className="ao-ops-foot">
                <Check aria-hidden="true" />
                <span>{t.foot}</span>
              </div>
            </div>
          </div>
          <div aria-label={s.kitAlt} className="ao-ops-p light" role="img">
            <div aria-hidden="true" className="contents">
              <div className="ao-ops-ph">
                <span>
                  <b>{s.kit.title}</b>
                  <span className="s">{s.kit.sub}</span>
                </span>
              </div>
              <div className="ao-ops-kit">
                {s.kit.items.map((k) => (
                  <div className={cn("ao-ops-k", k.low && "low")} key={k.label}>
                    <span className="l">{k.label}</span>
                    <span className="n">{k.count}</span>
                    <span className="mt">
                      <i style={{ width: `${k.fill}%` }} />
                    </span>
                    <span className="mn">{k.min}</span>
                    <Tone tone={k.low ? "warn" : "ok"}>{k.word}</Tone>
                    {k.reorder ? <span className="rp">{k.reorder}</span> : null}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div aria-label={s.signoffAlt} className="ao-ops-p light" role="img">
            <div aria-hidden="true" className="contents">
              <div className="ao-ops-ph">
                <span>
                  <b>{s.signoff.title}</b>
                  <span className="s">{s.signoff.sub}</span>
                </span>
              </div>
              <div className="ao-ops-sign">
                {s.signoff.rows.map((row) => (
                  <div className="ao-ops-sr" key={row.title}>
                    <span className="grow">
                      <b>{row.title}</b>
                      <span className="m">{row.meta}</span>
                    </span>
                    {row.actions ? (
                      <>
                        <span className="ao-ops-fake sec">{row.actions.sign}</span>
                        <span className="ao-ops-fake">{row.actions.back}</span>
                      </>
                    ) : null}
                    {row.chip ? <Tone tone="bad">{row.chip}</Tone> : null}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
