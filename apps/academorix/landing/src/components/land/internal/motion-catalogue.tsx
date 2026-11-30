"use client";

/**
 * The motion catalogue (ACA-2385 part B, ui.md 5g.11 "Catalogue"): every motion pattern of the
 * landing, live, on the one kit (`../kit/motion-kit`) and the one token source. An internal page
 * (`app/[locale]/internal/motion`): noindex, in no sitemap or menu.
 *
 * Nothing here makes its own timer or observer: the loop, the typewriter and the count-up run on the
 * in-view rule (useDemoInView), the reveals on the page's one runtime, and the rest are CSS
 * transitions on the tokens (src/styles/land/motion.css, section 10). Under reduced motion every token
 * is 0 (sprint and sweep 120 ms), so each pattern shows its settled frame.
 */
import { Button } from "@heroui/react";
import { formatMoney } from "@academorix/domain";
import { useId, useRef, useState, type CSSProperties, type ReactNode } from "react";

import {
  ALIAS,
  CountUp,
  DURATION,
  DURATION_REDUCED,
  EASE,
  EXIT_RATIO,
  LoopDemo,
  PRESS,
  PRESS_SCALE,
  Presence,
  Reveal,
  Stagger,
  Typewriter,
  easeCss,
  type DurationName,
  type EaseName,
} from "../kit/motion-kit";
import type { Locale } from "@/src/functions/i18n/locale.function";
import type { MotionCatalogueCopy } from "@/src/constants/marketing/content/motion-catalogue.constant";

/* The token tables' rows: code names and values (not words), from the JS mirror of the one source. */
const DURATION_ROWS = (Object.keys(DURATION) as DurationName[]).map((d) => ({
  d,
  name: `--motion-${d}`,
  value: `${DURATION[d]} ms`,
  reduced: `${DURATION_REDUCED[d]} ms`,
}));
const EASE_ROWS = (Object.keys(EASE) as EaseName[]).map((e) => ({
  e,
  name: `--ease-${e}`,
  value: easeCss(e),
}));
const PRESS_CODE = `--press-scale: ${PRESS_SCALE}`;
const EXIT_CODE = `--exit-ratio: ${EXIT_RATIO}`;
const ALIAS_ROWS = Object.entries(ALIAS).map(([alias, token]) => ({ alias, to: `var(${token})` }));

function Pattern({
  id,
  title,
  body,
  tokens,
  children,
}: {
  id: string;
  title: string;
  body: string;
  /** The tokens it runs on, as code. */
  tokens: string;
  children: ReactNode;
}) {
  return (
    <article aria-labelledby={`${id}-t`} className="mk-cat-card">
      <h2 className="ld-h4" id={`${id}-t`}>
        {title}
      </h2>
      <p className="ld-small text-muted">{body}</p>
      <p className="mk-cat-tokens" dir="ltr">
        <code>{tokens}</code>
      </p>
      <div className="mk-cat-stage">{children}</div>
    </article>
  );
}

export function MotionCatalogue({ copy, locale }: { copy: MotionCatalogueCopy; locale: Locale }) {
  // Latin digits in every language (ui.md "Type"), the language's own grouping
  const nf = `${locale}-u-nu-latn`;
  const uid = useId();
  const [note, setNote] = useState(false);
  const [faq, setFaq] = useState(false);
  const [pressed, setPressed] = useState(0);
  const [overlay, setOverlay] = useState(false);
  const [drawers, setDrawers] = useState(0);
  const opener = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  const t = copy.tokens;

  return (
    <div className="mk-cat">
      <section aria-labelledby={`${uid}-h`} className="ld-sec tight">
        <div className="ld-wrap">
          <header className="mk-cat-head">
            <h1 className="ld-h1" id={`${uid}-h`}>
              {copy.title}
            </h1>
            <p className="ld-lead text-muted">{copy.lede}</p>
            <p className="ld-fine text-muted">{copy.rulesNote}</p>
          </header>

          {/* the tokens, from the JS mirror of the one source */}
          <section aria-labelledby={`${uid}-tok`} className="mk-cat-card mk-cat-wide">
            <h2 className="ld-h4" id={`${uid}-tok`}>
              {t.title}
            </h2>
            <p className="ld-small text-muted">{t.body}</p>
            <div className="mk-cat-tables">
              <div aria-label={t.durations} className="mk-cat-scroll" role="region" tabIndex={0}>
                <table className="mk-cat-table">
                  <caption>{t.durations}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t.name}</th>
                      <th scope="col">{t.value}</th>
                      <th scope="col">{t.reduced}</th>
                      <th scope="col">{t.use}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {DURATION_ROWS.map((r) => (
                      <tr key={r.d}>
                        <th dir="ltr" scope="row">
                          <code>{r.name}</code>
                        </th>
                        <td dir="ltr">{r.value}</td>
                        <td dir="ltr">{r.reduced}</td>
                        <td>{t.uses[r.d]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div aria-label={t.easings} className="mk-cat-scroll" role="region" tabIndex={0}>
                <table className="mk-cat-table">
                  <caption>{t.easings}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t.name}</th>
                      <th scope="col">{t.value}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {EASE_ROWS.map((r) => (
                      <tr key={r.e}>
                        <th dir="ltr" scope="row">
                          <code>{r.name}</code>
                        </th>
                        <td dir="ltr">
                          <code>{r.value}</code>
                        </td>
                      </tr>
                    ))}
                    <tr>
                      <th scope="row">{t.press}</th>
                      <td dir="ltr">
                        <code>{PRESS_CODE}</code>
                      </td>
                    </tr>
                    <tr>
                      <th scope="row">{t.exitRatio}</th>
                      <td dir="ltr">
                        <code>{EXIT_CODE}</code>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div aria-label={t.aliases} className="mk-cat-scroll" role="region" tabIndex={0}>
                <table className="mk-cat-table">
                  <caption>{t.aliases}</caption>
                  <tbody>
                    {ALIAS_ROWS.map((r) => (
                      <tr key={r.alias}>
                        <th dir="ltr" scope="row">
                          <code>{r.alias}</code>
                        </th>
                        <td dir="ltr">
                          <code>{r.to}</code>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <div className="mk-cat-grid">
            <Pattern
              body={copy.enter.body}
              id={`${uid}-enter`}
              title={copy.enter.title}
              tokens="Reveal · Stagger · --motion-sprint --ease-burst"
            >
              <div className="mk-cat-row">
                {copy.enter.cards.map((c, i) => (
                  <Reveal className="mk-cat-tile" index={i} key={c}>
                    {c}
                  </Reveal>
                ))}
              </div>
              <Stagger className="mk-cat-row">
                {copy.enter.cards.map((c) => (
                  <div className="mk-cat-tile" key={c}>
                    {c}
                  </div>
                ))}
              </Stagger>
            </Pattern>

            <Pattern
              body={copy.exit.body}
              id={`${uid}-exit`}
              title={copy.exit.title}
              tokens="in --motion-snap --ease-burst · out --motion-quick --ease-drive"
            >
              <Button
                aria-controls={`${uid}-note`}
                aria-expanded={note}
                variant="secondary"
                onPress={() => setNote((v) => !v)}
              >
                {note ? copy.exit.hide : copy.exit.show}
              </Button>
              <div
                aria-hidden={note ? undefined : true}
                className="mk-cat-note"
                data-shown={note ? "" : undefined}
                id={`${uid}-note`}
                inert={note ? undefined : true}
              >
                {copy.exit.panel}
              </div>
            </Pattern>

            <Pattern
              body={copy.hover.body}
              id={`${uid}-hover`}
              title={copy.hover.title}
              tokens="--motion-quick --ease-press"
            >
              <div className="mk-cat-hover">
                <strong>{copy.hover.card}</strong>
                <span className="ld-small text-muted">{copy.hover.cardBody}</span>
              </div>
            </Pattern>

            <Pattern
              body={copy.press.body}
              id={`${uid}-press`}
              title={copy.press.title}
              tokens="--press-scale · down --motion-quick --ease-press · back --motion-snap --ease-burst"
            >
              <div className="mk-cat-row">
                <Button
                  className={PRESS}
                  variant="secondary"
                  onPress={() => setPressed((n) => n + 1)}
                >
                  {copy.press.button}
                </Button>
                <span aria-live="polite" className="ld-small text-muted" dir="auto">
                  {pressed ? `${copy.press.pressed} · ${pressed.toLocaleString(nf)}` : ""}
                </span>
              </div>
            </Pattern>

            <Pattern
              body={copy.loop.body}
              id={`${uid}-loop`}
              title={copy.loop.title}
              tokens="LoopDemo · useDemoInView · useLoop · --motion-sprint --ease-burst"
            >
              <LoopDemo aria-label={copy.loop.label} as="figure" every={2000} frames={3}>
                {(frame, demo) => (
                  <div className="mk-cat-loop" style={{ "--f": frame } as CSSProperties}>
                    <span className="ld-small">{copy.loop.session}</span>
                    <ol className="mk-cat-steps">
                      {copy.loop.frames.map((f, i) => (
                        <li aria-current={i === frame ? "step" : undefined} key={f}>
                          {f}
                        </li>
                      ))}
                      <i aria-hidden="true" className="mk-cat-marker" />
                    </ol>
                    <span className="ld-fine text-muted">
                      {`${copy.loop.stateLabel}: ${
                        demo.running
                          ? copy.loop.state.run
                          : demo.inView
                            ? copy.loop.state.pause
                            : copy.loop.state.idle
                      }`}
                    </span>
                  </div>
                )}
              </LoopDemo>
            </Pattern>

            <Pattern
              body={copy.typewriter.body}
              id={`${uid}-type`}
              title={copy.typewriter.title}
              tokens="Typewriter · --motion-quick ÷ 4 a character"
            >
              <p className="mk-cat-prompt">
                <Typewriter lang={locale} replay text={copy.typewriter.line} />
              </p>
            </Pattern>

            <Pattern
              body={copy.countUp.body}
              id={`${uid}-count`}
              title={copy.countUp.title}
              tokens="CountUp · 2 × --motion-sweep --ease-burst"
            >
              <dl className="mk-cat-stats">
                <div>
                  <dt className="ld-fine text-muted">{copy.countUp.athletes}</dt>
                  <dd>
                    <CountUp format={(n) => n.toLocaleString(nf)} value={248} />
                  </dd>
                </div>
                <div>
                  <dt className="ld-fine text-muted">{copy.countUp.collected}</dt>
                  <dd>
                    <CountUp
                      format={(n) => formatMoney({ amountMinor: n, currency: "AED" }, nf)}
                      value={1845000}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="ld-fine text-muted">{copy.countUp.rate}</dt>
                  <dd>
                    <CountUp
                      format={(n) =>
                        new Intl.NumberFormat(nf, { style: "percent" }).format(n / 100)
                      }
                      value={92}
                    />
                  </dd>
                </div>
              </dl>
            </Pattern>

            <Pattern
              body={copy.presence.body}
              id={`${uid}-presence`}
              title={copy.presence.title}
              tokens="Presence · in --motion-snap --ease-burst · out --motion-quick --ease-drive"
            >
              <div className="mk-cat-faq">
                <Button
                  aria-controls={`${uid}-faq`}
                  aria-expanded={faq}
                  className="mk-cat-faq-q"
                  variant="ghost"
                  onPress={() => setFaq((v) => !v)}
                >
                  <span>{copy.presence.question}</span>
                  <span aria-hidden="true" className="mk-cat-chev" data-open={faq ? "" : undefined}>
                    +
                  </span>
                </Button>
                <Presence id={`${uid}-faq`} show={faq}>
                  <p className="ld-small text-muted mk-cat-faq-a">{copy.presence.answer}</p>
                </Presence>
              </div>
            </Pattern>

            <Pattern
              body={copy.overlay.body}
              id={`${uid}-overlay`}
              title={copy.overlay.title}
              tokens="--duration-overlay-in → --motion-snap · --duration-overlay-out → --motion-quick"
            >
              <div className="mk-cat-box">
                <Button
                  aria-controls={`${uid}-ov`}
                  aria-expanded={overlay}
                  ref={opener}
                  variant="secondary"
                  onPress={() => {
                    setOverlay(true);
                    // focus moves into the panel once it is drawn (the next frame)
                    requestAnimationFrame(() => closer.current?.focus());
                  }}
                >
                  {copy.overlay.open}
                </Button>
                <div
                  aria-hidden="true"
                  className="mk-cat-scrim"
                  data-open={overlay ? "" : undefined}
                />
                <div
                  aria-hidden={overlay ? undefined : true}
                  aria-labelledby={`${uid}-ov-t`}
                  className="mk-cat-overlay"
                  data-open={overlay ? "" : undefined}
                  id={`${uid}-ov`}
                  inert={overlay ? undefined : true}
                  role="group"
                  onKeyDown={(e) => {
                    if (e.key !== "Escape") return;
                    setOverlay(false);
                    opener.current?.focus();
                  }}
                >
                  <strong id={`${uid}-ov-t`}>{copy.overlay.heading}</strong>
                  <span className="ld-small text-muted">{copy.overlay.text}</span>
                  <Button
                    ref={closer}
                    size="sm"
                    variant="ghost"
                    onPress={() => {
                      setOverlay(false);
                      opener.current?.focus();
                    }}
                  >
                    {copy.overlay.close}
                  </Button>
                </div>
              </div>
            </Pattern>

            <Pattern
              body={copy.drawers.body}
              id={`${uid}-drawers`}
              title={copy.drawers.title}
              tokens="--motion-sprint --ease-drive · out × --exit-ratio"
            >
              <div className="mk-cat-row">
                <Button
                  isDisabled={drawers !== 0}
                  size="sm"
                  variant="secondary"
                  onPress={() => setDrawers(1)}
                >
                  {copy.drawers.openFirst}
                </Button>
                <Button
                  isDisabled={drawers !== 1}
                  size="sm"
                  variant="secondary"
                  onPress={() => setDrawers(2)}
                >
                  {copy.drawers.openSecond}
                </Button>
                <Button
                  isDisabled={drawers === 0}
                  size="sm"
                  variant="ghost"
                  onPress={() => setDrawers((n) => Math.max(0, n - 1))}
                >
                  {copy.drawers.closeTop}
                </Button>
              </div>
              <div className="mk-cat-box mk-cat-drawers">
                {[
                  [copy.drawers.first, copy.drawers.firstText],
                  [copy.drawers.second, copy.drawers.secondText],
                ].map(([title, text], i) => {
                  const open = drawers > i;
                  return (
                    <div
                      aria-hidden={open ? undefined : true}
                      className="mk-cat-drawer"
                      data-back={drawers > i + 1 ? "" : undefined}
                      data-open={open ? "" : undefined}
                      inert={open && drawers === i + 1 ? undefined : true}
                      key={title}
                    >
                      <strong>{title}</strong>
                      <span className="ld-small text-muted">{text}</span>
                    </div>
                  );
                })}
              </div>
            </Pattern>
          </div>

          <p className="ld-small text-muted mk-cat-foot">{copy.reducedNote}</p>
        </div>
      </section>
    </div>
  );
}
