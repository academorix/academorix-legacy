/**
 * Developer API (`/pricing/add-ons/developer-api`, boards LandAddOnDeveloperApiP1 / P2 and the
 * three phone parts). Its own parts:
 *
 *   DevApiHero      a Night stage; an editor and a terminal taller than the hero, overlapping the
 *                   next section. One sequence, once: the request types itself line by line, Send
 *                   presses (ink flash, never lime), the answer streams in with personal values
 *                   masked and "88 ms" rolling, then a signed webhook pulse travels the wire to the
 *                   box "Your system", which answers "200 in 140 ms". One slow loop: a ring around
 *                   the live dot (only while the window is the one in view).
 *   DevApiKeys      paper: the key list and what a key can call.
 *   DevApiWebhooks  paper: a delivery rail, eight attempts per event.
 *   DevApiRequests  a Night stage: the request log, the masked answer, the meter.
 *
 * The pictures answer a press (ui.md "Frames"; `kit/example-picture`, each a labelled group, local
 * state only, back as drawn after 20 s untouched): in the hero window the tab, the path and Send show
 * the example note; in the keys pane a key opens its detail, every permission segment switches (a
 * radio group named by its area) and Create and Copy show the note; in the calls pane every endpoint
 * opens its detail and the scopes switch; on the webhooks rail an event opens its detail and Replay
 * shows the note; in the request log a request opens its detail. The masked answer and the meter have
 * no control and stay pictures.
 *
 * Shared parts (needs, price by plan, questions, related, closing band) are in `../shared`. CSS:
 * `src/styles/land/addons-developer-tools.css`, every class `.ao-dx-`; motion starts from `[data-in]` of
 * the hero (set once by the kit's runtime) and exists only under `:root[data-motion-ready]`, so
 * reduced motion, no JavaScript and the first paint show the settled end state.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type {
  AoDevApiHeroSection,
  AoDevApiKeysSection,
  AoDevApiRequestsSection,
  AoDevApiWebhooksSection,
} from "@/src/constants/marketing/content";

import { Head } from "#components/land/kit/base";
import { ExampleChoice, ExampleRow } from "#components/land/kit/example-controls";
import { ExamplePicture, PicturePress } from "#components/land/kit/example-picture";
import { LiveMoment, Roll } from "#components/land/kit/motion";
import type { SectionProps } from "#components/land/sections/types";
import { AddOnHeroShell } from "../shared/hero";
import { ToneChip } from "../tone";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/** The points under a head: a round tick and one sentence each. */
function Points({ items, label }: { items: string[]; label?: string }) {
  return (
    <ul aria-label={label} className="ao-dx-pts">
      {items.map((t) => (
        <li className="ao-dx-pt" key={t}>
          <span aria-hidden="true" className="ao-dx-tk">
            <Check />
          </span>
          {t}
        </li>
      ))}
    </ul>
  );
}

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

export function DevApiHero({ section: s, site }: SectionProps<AoDevApiHeroSection>) {
  const w = s.window;
  return (
    <AddOnHeroShell
      bg={<span className="ao-dx-glow" />}
      className="ao-dx-hero ao-night dark"
      section={s}
      site={site}
    >
      <div className="ld-wrap ao-dx-stage">
        <LiveMoment className="ao-dx-win" duration={4000}>
          <ExamplePicture className="contents" label={s.alt}>
            <div className="contents" dir="ltr">
              <div className="ao-dx-bar">
                <PicturePress className="ao-dx-tab">{w.tab}</PicturePress>
                <PicturePress className="ao-dx-path ao-dx-xs">{w.path}</PicturePress>
                <PicturePress className="ao-dx-send">{w.send}</PicturePress>
              </div>
              <div className="ao-dx-code">
                {w.request.map((r, i) => {
                  const lead = r.verb ?? r.key ?? "";
                  return (
                    <div className={cn("ao-dx-l", i === 2 && "ao-dx-xs")} key={r.text}>
                      <i aria-hidden="true" className="ao-dx-n">
                        {i + 1}
                      </i>
                      <span
                        className="ao-dx-ty"
                        style={{ "--n": lead.length + 1 + r.text.length, "--t": i } as Vars}
                      >
                        <span className={r.verb ? "ao-dx-m" : "ao-dx-s"}>{lead}</span> {r.text}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="ao-dx-term">
                <div className="ao-dx-th">
                  <span>{w.responseLabel}</span>
                  <span className="ao-dx-stat">
                    <ToneChip tone="ok">{w.status}</ToneChip>
                    <span className="ao-dx-ms">
                      <Roll delay={2700} value={String(w.ms)} /> {w.msUnit}
                    </span>
                  </span>
                </div>
                {w.body.map((line, i) => (
                  <div
                    className={cn("ao-dx-l ao-dx-r", i === 3 && "ao-dx-xs")}
                    key={line}
                    style={{ "--i": i } as Vars}
                  >
                    <i aria-hidden="true" className="ao-dx-n">
                      {i + 1}
                    </i>
                    <span className="ao-dx-pre">{line}</span>
                  </div>
                ))}
                <div className="ao-dx-l ao-dx-r" style={{ "--i": w.body.length - 1 } as Vars}>
                  <i aria-hidden="true" className="ao-dx-n" />
                  <span className="ao-dx-ci">{w.never}</span>
                </div>
              </div>
              <div className="ao-dx-hook">
                <div className="ao-dx-hh">
                  <span>{w.hookLabel}</span>
                  <b>{w.event}</b>
                </div>
                <div className="ao-dx-lane">
                  <span className="ao-dx-from">
                    {w.from}
                    <small>{w.fromNote}</small>
                  </span>
                  <span aria-hidden="true" className="ao-dx-wire">
                    <i className="ao-dx-lit" />
                    <b className="ao-dx-pulse" />
                  </span>
                  <span className="ao-dx-sys">
                    <span className="ao-dx-sys-n">{w.system}</span>
                    <small>{w.host}</small>
                    <span className="ao-dx-sys-r">
                      <Check aria-hidden="true" />
                      {w.answer}
                    </span>
                  </span>
                </div>
                <div className="ao-dx-evl">
                  {w.log.map((l, i) => (
                    <div className={i === 0 ? "ao-dx-xs2" : undefined} key={l.event}>
                      <span className="t">{l.time}</span>
                      <span className="e">{l.event}</span>
                      <span className="r">{l.result}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </ExamplePicture>
        </LiveMoment>
      </div>
    </AddOnHeroShell>
  );
}

/* ─── keys ──────────────────────────────────────────────────────────────────────────────── */

/** A permission level of an area: a segment that switches (a radio group named by the area). */
function Seg({ levels, on, label }: { levels: string[]; on: number; label: string }) {
  return (
    <ExampleChoice
      className="ao-dx-seg"
      first={levels[on] ?? levels[0]}
      label={label}
      options={levels.map((l) => ({ id: l, content: l }))}
    />
  );
}

export function DevApiKeys({ section: s }: SectionProps<AoDevApiKeysSection>) {
  const id = `${s._key}-h`;
  const k = s.keys;
  const c = s.calls;
  return (
    <section aria-labelledby={id} className="ld-sec ao-sec ao-dx-keys" id={s.anchor ?? "keys"}>
      <div className="ld-wrap">
        <div className="ao-dx-ktop">
          <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
          <Points items={s.points} />
        </div>
        <div className="ao-dx-cons">
          <ExamplePicture className="ao-dx-pane" label={s.alt}>
            <div className="ao-dx-ph">
              <b>{k.title}</b>
              <PicturePress className="ao-dx-btn">{k.create}</PicturePress>
            </div>
            {k.items.map((it, i) => {
              const state = <ToneChip tone={it.state.tone}>{it.state.text}</ToneChip>;
              return (
                <ExampleRow
                  className={cn("ao-dx-krow", it.selected && "sel", i === 2 && "ao-dx-xs")}
                  detail={
                    <span className="flex flex-col items-start gap-2">
                      <span className="font-mono break-all">{it.value}</span>
                      {state}
                      <span className="text-muted">{it.access}</span>
                      <span className="text-muted">{it.lastUsed}</span>
                    </span>
                  }
                  key={it.name}
                  title={it.name}
                >
                  <span className="top">
                    <b>{it.name}</b>
                    {state}
                  </span>
                  <span className="v">{it.value}</span>
                  <span className="meta">
                    <span>{it.access}</span>
                    <span>{it.lastUsed}</span>
                  </span>
                </ExampleRow>
              );
            })}
            <div className="ao-dx-made">
              <span className="ao-dx-ph">
                <b>{k.made.title}</b>
                <span className="sm">{k.made.name}</span>
              </span>
              <span className="v">
                <span>{k.made.value}</span>
                <PicturePress className="ao-dx-btn">{k.made.copy}</PicturePress>
              </span>
              <span className="ao-dx-acc">
                <span aria-hidden="true">{k.made.area}</span>
                <Seg label={k.made.area} levels={s.levels} on={1} />
              </span>
              <small>{k.made.note}</small>
            </div>
          </ExamplePicture>
          <ExamplePicture className="ao-dx-pane" label={s.callsAlt}>
            <div className="ao-dx-ph">
              <b>{c.title}</b>
              <span className="ao-dx-chip">{c.chip}</span>
            </div>
            <div className="ao-dx-erl">
              <div aria-hidden="true" className="ao-dx-erh">
                <span>{c.columns.method}</span>
                <span>{c.columns.endpoint}</span>
                <span>{c.columns.needs}</span>
                <span className="r">{c.columns.key}</span>
              </div>
              {c.rows.map((r, i) => {
                const key = (
                  <ToneChip mark={r.key.tone === "none" ? "minus" : undefined} tone={r.key.tone}>
                    {r.key.text}
                  </ToneChip>
                );
                return (
                  <ExampleRow
                    className={cn("ao-dx-er", i === 3 && "ao-dx-xs")}
                    detail={
                      <dl>
                        <dt>{c.columns.method}</dt>
                        <dd className="font-mono">{r.method}</dd>
                        <dt>{c.columns.endpoint}</dt>
                        <dd className="font-mono break-all">{r.path}</dd>
                        <dt>{c.columns.needs}</dt>
                        <dd>{r.needs}</dd>
                        <dt>{c.columns.key}</dt>
                        <dd>{key}</dd>
                      </dl>
                    }
                    key={`${r.method}${r.path}`}
                    title={`${r.method} ${r.path}`}
                  >
                    <span className={cn("ao-dx-meth", r.write && "w")}>{r.method}</span>
                    <span className="ao-dx-path2">{r.path.replaceAll("/", "/\u200b")}</span>
                    <span className="ao-dx-need">{r.needs}</span>
                    <span className="st-c">{key}</span>
                  </ExampleRow>
                );
              })}
            </div>
            <div className="ao-dx-scopes">
              <b>{c.setTitle}</b>
              {c.scopes.map((sc) => (
                <span className="ao-dx-acc" key={sc.area}>
                  <span aria-hidden="true">{sc.area}</span>
                  <Seg label={sc.area} levels={s.levels} on={sc.level} />
                </span>
              ))}
            </div>
            <p className="ao-dx-notice">{c.notice}</p>
          </ExamplePicture>
        </div>
      </div>
    </section>
  );
}

/* ─── webhooks ──────────────────────────────────────────────────────────────────────────── */

export function DevApiWebhooks({ section: s }: SectionProps<AoDevApiWebhooksSection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ld-sec ao-sec ao-dx-wsec" id={s.anchor ?? "webhooks"}>
      <div className="ld-wrap">
        <div className="ao-dx-whead">
          <Head eyebrow={s.label} id={id} mark={s.titleMark} title={s.title ?? ""} />
          <p className="ld-lead text-muted">{s.body}</p>
        </div>
        <ExamplePicture className="ao-dx-rail" label={s.alt}>
          <div aria-hidden="true" className="ao-dx-rhead">
            <span>{s.columns.event}</span>
            <span>{s.columns.attempts}</span>
            <span>{s.columns.state}</span>
          </div>
          {s.rows.map((r) => {
            const state = <ToneChip tone={r.state.tone}>{r.state.text}</ToneChip>;
            const track = (
              <span aria-hidden="true" className="ao-dx-track">
                {r.attempts.map((a, i) => (
                  <i className={a === "none" ? undefined : a} key={i} />
                ))}
              </span>
            );
            return (
              <div className="ao-dx-rr" key={r.event}>
                {/* the event opens its detail: what it carried, its attempts and its state */}
                <ExampleRow
                  className="ao-dx-ev"
                  detail={
                    <span className="flex flex-col items-start gap-2.5">
                      <span className="text-muted">{r.meta}</span>
                      {track}
                      {state}
                    </span>
                  }
                  title={r.event}
                >
                  <b>{r.event}</b>
                  <small>{r.meta}</small>
                </ExampleRow>
                {track}
                <span className="ao-dx-ract">
                  {state}
                  {r.replay ? <PicturePress className="ao-dx-btn">{r.replay}</PicturePress> : null}
                </span>
              </div>
            );
          })}
        </ExamplePicture>
        <ul className="ao-dx-stats">
          {s.stats.map((t) => (
            <li className="ao-dx-stat3" key={t.big}>
              <b>{t.big}</b>
              <span>{t.text}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ─── requests ──────────────────────────────────────────────────────────────────────────── */

export function DevApiRequests({ section: s }: SectionProps<AoDevApiRequestsSection>) {
  const id = `${s._key}-h`;
  const l = s.log;
  const m = s.meter;
  return (
    <section aria-labelledby={id} className="ld-sec ao-sec ao-dx-req" id={s.anchor ?? "requests"}>
      <div className="ld-wrap ao-dx-rgrid">
        <div className="ao-dx-rcol">
          <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
          <Points items={s.points} />
        </div>
        <div className="ao-dx-rcol">
          <ExamplePicture className="ao-dx-log" label={s.logAlt}>
            <div className="ao-dx-ph">
              <b>{l.title}</b>
              <span className="sm">{l.count}</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th scope="col">{l.columns.time}</th>
                  <th scope="col">{l.columns.request}</th>
                  <th scope="col">{l.columns.answer}</th>
                  <th className="r" scope="col">
                    {l.columns.took}
                  </th>
                </tr>
              </thead>
              <tbody>
                {l.rows.map((r) => {
                  const answer = <ToneChip tone={r.answer.tone}>{r.answer.text}</ToneChip>;
                  return (
                    <tr key={r.time}>
                      <td className="num">{r.time}</td>
                      <td>
                        {/* the request opens its detail: when, the key, the answer, how long */}
                        <ExampleRow
                          className="ao-dx-rqb"
                          detail={
                            <>
                              <span className="font-mono break-all">{r.request}</span>
                              <span className="text-muted">{r.key}</span>
                              <dl>
                                <dt>{l.columns.time}</dt>
                                <dd className="tabular-nums">{r.time}</dd>
                                <dt>{l.columns.answer}</dt>
                                <dd>{answer}</dd>
                                <dt>{l.columns.took}</dt>
                                <dd className="tabular-nums">{r.took}</dd>
                              </dl>
                            </>
                          }
                          title={r.request}
                        >
                          <span className="rq">{r.request}</span>
                          <small>{r.key}</small>
                        </ExampleRow>
                      </td>
                      <td>{answer}</td>
                      <td className="r num">{r.took}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ExamplePicture>
          <div className="ao-dx-two">
            <div aria-label={s.answerAlt} className="ao-dx-codeb" role="img">
              <div aria-hidden="true" className="contents">
                <span className="k">{s.answer.title}</span>
                {s.answer.lines.map((t) => (
                  <span key={t}>{t}</span>
                ))}
                <span className="m">{s.answer.note}</span>
              </div>
            </div>
            <div aria-label={s.meterAlt} className="ao-dx-meter" role="img">
              <div aria-hidden="true" className="contents">
                <span className="mu">{m.title}</span>
                <b className="big">{m.big}</b>
                <span className="mu">{m.text}</span>
                <span className="ao-dx-bar2">
                  <i style={{ inlineSize: `${m.percent}%` }} />
                  <s style={{ insetInlineStart: "80%" }} />
                  <s style={{ insetInlineStart: "calc(100% - 2px)" }} />
                </span>
                <span className="ao-dx-ticks">
                  <span style={{ insetInlineStart: "80%" }}>{m.marks[0]}</span>
                  <span className="e" style={{ insetInlineStart: "100%" }}>
                    {m.marks[1]}
                  </span>
                </span>
                <span className="mu">{m.note}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
