/**
 * Workforce (`/pricing/add-ons/workforce`, was Operations; boards LandAddOnOperationsP1 / P2 and the
 * three phone parts). A Live add-on. Its own parts:
 *
 *   OpsHero  paper stage. The headline (two lines, the second on its own) beside the sentence and the
 *            price capsule, then the week's duty rota on a hatched stage. The signature motion loops
 *            while the hero is on screen (`LoopStage`: pauses on hover, focus, a hidden tab;
 *            restarts on return) and rests on the final board between plays: shift cards snap into their
 *            days column by column (a short drop with a small overshoot, 62 ms apart from 0.4 s), a
 *            counter rolls the shifts placed to 21 in step, then the Friday open shift (Closing
 *            15:00 to 21:00, Al Ain, Free: Omar Haddad) appears in the Open shifts lane, pulses its
 *            warning outline twice and slides up into Omar Haddad's Friday, where his card snaps in;
 *            the open count goes from 1 to 0 and its colour settles. On a phone the rota is one row
 *            a day with compact chips and the same order. Only transform, opacity and
 *            clip-path move.
 *   OpsDesk  the lime stage: tasks (two of six done) and sign-off. Does not move. No inventory here:
 *            stock and equipment are in Inventory, on every plan (owner, 16 Nov, D2).
 *
 * Both are pictures that answer a press (ui.md "Frames", `kit/example-picture`): on the rota a
 * shift or a leave day opens its detail in the board's drawer; on the desk a task's box ticks and
 * unticks (`./desk-client`), a task or a sign-off row opens its detail, and the Sign and Send back
 * buttons show the example note. Local state only, back as drawn after 20 s untouched. The open
 * shift's passing card is motion only (hidden when it settles), so it stays out of reach.
 *
 * Shared parts are in `../shared`. CSS: `src/styles/land/addons-showcase-studio.css`, every class
 * `.ao-ops-`. Start states exist only under `:root[data-motion-ready]` and `:not([data-in])`, so
 * reduced motion, no JavaScript and the first paint show the final board.
 */
import { Check, TriangleExclamation, Xmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties, ReactNode } from "react";

import type { AoOpsDeskSection, AoOpsHeroSection } from "@/src/constants/marketing/content";

import { Head } from "#components/land/kit/base";
import { demoPeople } from "#components/land/kit/demo-people";
import { ExampleRow } from "#components/land/kit/example-controls";
import { ExamplePicture, PicturePress } from "#components/land/kit/example-picture";
import { LandPerson } from "#components/land/kit/land-person";
import { Roll } from "#components/land/kit/motion";
import { LoopStage } from "#components/land/kit/loop-stage";
import type { SectionProps } from "#components/land/sections/types";
import { AddOnHeroShell } from "../shared/hero";
import { TaskBox } from "./desk-client";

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

type Rota = AoOpsHeroSection["rota"];
type Person = Rota["staff"][number];
type Cell = Person["cells"][number];

/** The name of a shift's button and drawer: who and which day. */
function cellTitle(p: Person, day: Rota["days"][number]): string {
  return `${p.name}, ${day.short} ${day.date}`;
}

/** What a shift (or a leave day) opens: the person's role, the shift, its time and place. */
function CellDetail({ r, p, cell }: { r: Rota; p: Person; cell: Cell }) {
  return (
    <>
      <p className="text-muted">{p.role}</p>
      {cell.kind === "shift" ? (
        <>
          <p>
            <b>{cell.title}</b>
          </p>
          <p>{cell.time}</p>
          <p>{cell.place}</p>
        </>
      ) : (
        <p>{r.lane.leaveWord}</p>
      )}
    </>
  );
}

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

export function OpsHero({ section: s, site }: SectionProps<AoOpsHeroSection>) {
  const r = s.rota;
  const at = order(r);
  // A person on the rota is their cast character, never initials; one face per person, numbered.
  const faceOf = demoPeople(
    "workforce",
    r.staff.map((p) => p.name),
  );
  return (
    <AddOnHeroShell className="ao-ops-hero" section={s} site={site}>
      <div className="ao-ops-wrap">
        <ExamplePicture className="rounded-(--radius-lg)" label={s.alt}>
          <LoopStage className="ao-ops-board light" every={6500} scope=".ao-ops-hero">
            <div className="contents">
              {/* the counters roll and swap: their words are in the picture's name */}
              <div aria-hidden="true" className="ao-ops-bh">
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
                      <LandPerson
                        className="ao-ops-av"
                        decorative
                        demoId={faceOf(p.name)}
                        name={p.name}
                      />
                      <span>
                        <b>{p.name}</b>
                        <small>{p.role}</small>
                      </span>
                    </div>
                    {p.cells.map((c, d) => (
                      <div className="ao-ops-c" key={d}>
                        {c.kind === "shift" ? (
                          <ExampleRow
                            className={cn("ao-ops-s", c.filled && "new")}
                            detail={<CellDetail cell={c} p={p} r={r} />}
                            style={{ "--i": at[row]?.[d] ?? 0 } as Vars}
                            title={cellTitle(p, r.days[d]!)}
                          >
                            <b>{c.title}</b>
                            <span>{c.time}</span>
                            <span>{c.place}</span>
                          </ExampleRow>
                        ) : c.kind === "leave" ? (
                          <ExampleRow
                            className="ao-ops-leave"
                            detail={<CellDetail cell={c} p={p} r={r} />}
                            style={{ "--i": at[row]?.[d] ?? 0 } as Vars}
                            title={cellTitle(p, r.days[d]!)}
                          >
                            {r.lane.leaveWord}
                          </ExampleRow>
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
                        <div aria-hidden="true" className="ao-ops-open">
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
              {/* Phones and tablets: one row a day, a line per shift (who, what, when, where), in the same order */}
              <div className="ao-ops-pboard">
                <div aria-hidden="true" className="ao-ops-pbh">
                  <span>
                    <b>{r.title}</b>
                    <br />
                    <span className="s">{r.sub}</span>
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
                              <ExampleRow
                                key={p.name}
                                className="ao-ops-pc lv"
                                detail={<CellDetail cell={c} p={p} r={r} />}
                                style={{ "--i": i } as Vars}
                                title={cellTitle(p, d)}
                              >
                                <LandPerson
                                  className="ao-ops-av"
                                  decorative
                                  demoId={faceOf(p.name)}
                                  name={p.name}
                                />
                                {r.lane.leaveWord}
                              </ExampleRow>
                            );
                          const chip = (
                            <ExampleRow
                              key={p.name}
                              className={cn("ao-ops-pc", c.filled && "new")}
                              detail={<CellDetail cell={c} p={p} r={r} />}
                              style={{ "--i": i } as Vars}
                              title={cellTitle(p, d)}
                            >
                              <LandPerson
                                className="ao-ops-av"
                                decorative
                                demoId={faceOf(p.name)}
                                name={p.name}
                              />
                              <b>{c.title}</b>
                              {c.time}
                              <span className="ao-ops-pp">{c.place}</span>
                            </ExampleRow>
                          );
                          return c.filled ? (
                            <span className="ao-ops-slot" key={p.name}>
                              <span aria-hidden="true" className="ao-ops-pc opn">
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
                {/* who the faces are, and the open-shift lane, as the wide rota shows them */}
                <ul className="ao-ops-pkey">
                  {r.staff.map((p) => (
                    <li key={p.name}>
                      <LandPerson
                        className="ao-ops-av"
                        decorative
                        demoId={faceOf(p.name)}
                        name={p.name}
                      />
                      <b>{p.name}</b>
                      <small>{p.role}</small>
                    </li>
                  ))}
                </ul>
                <p className="ao-ops-plane">
                  <b>{r.lane.title}</b>
                  <span>{r.lane.none}</span>
                </p>
              </div>
            </div>
          </LoopStage>
        </ExamplePicture>
      </div>
    </AddOnHeroShell>
  );
}

/* ─── tasks and sign-off ──────────────────────────────────────────────────────────────── */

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
        <div className="ao-ops-panels no-kit">
          <ExamplePicture className="ao-ops-p tall light" label={s.tasksAlt}>
            <div className="contents">
              <div className="ao-ops-ph">
                <span>
                  <b>{t.title}</b>
                  <span className="s">{t.sub}</span>
                </span>
                <span className="ao-ops-prog">
                  {t.progress}
                  <span aria-hidden="true" className="ao-ops-bar">
                    <i style={{ width: `${t.done}%` }} />
                  </span>
                </span>
              </div>
              <div className="ao-ops-tasks">
                {t.items.map((it) => (
                  <div className="ao-ops-t" key={it.title}>
                    <TaskBox done={Boolean(it.done)} label={it.title} />
                    <ExampleRow
                      className="rounded-(--radius)"
                      detail={
                        <>
                          <p className="text-muted">{it.meta}</p>
                          {it.chip ? (
                            <Tone tone={it.tone ?? "plain"}>{it.chip}</Tone>
                          ) : (
                            <p>{it.time}</p>
                          )}
                        </>
                      }
                      style={{ margin: "-4px -6px", padding: "4px 6px" }}
                      title={it.title}
                    >
                      <b>{it.title}</b>
                      <span className="m">{it.meta}</span>
                    </ExampleRow>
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
          </ExamplePicture>
          <ExamplePicture className="ao-ops-p light" label={s.signoffAlt}>
            <div className="contents">
              <div className="ao-ops-ph">
                <span>
                  <b>{s.signoff.title}</b>
                  <span className="s">{s.signoff.sub}</span>
                </span>
              </div>
              <div className="ao-ops-sign">
                {s.signoff.rows.map((row) => (
                  <div className="ao-ops-sr" key={row.title}>
                    <ExampleRow
                      className="grow rounded-(--radius)"
                      detail={
                        <>
                          <p className="text-muted">{row.meta}</p>
                          {row.chip ? <Tone tone="bad">{row.chip}</Tone> : null}
                        </>
                      }
                      style={{ margin: "-4px -6px", padding: "4px 6px" }}
                      title={row.title}
                    >
                      <b>{row.title}</b>
                      <span className="m">{row.meta}</span>
                    </ExampleRow>
                    {row.actions ? (
                      <>
                        <PicturePress className="ao-ops-fake sec">{row.actions.sign}</PicturePress>
                        <PicturePress className="ao-ops-fake">{row.actions.back}</PicturePress>
                      </>
                    ) : null}
                    {row.chip ? <Tone tone="bad">{row.chip}</Tone> : null}
                  </div>
                ))}
              </div>
            </div>
          </ExamplePicture>
        </div>
      </div>
    </section>
  );
}
