"use client";

/**
 * The Coach demo of the Academorix AI sidekick section (ACA-2386; the prototype's "coach" view).
 * A coach's console for today (three sessions and the U12 plan) with the sidekick beside it. The
 * coach asks for a brief for U12 at 17:00; the sidekick reads the roster, attendance, who can play
 * and this week's focus (the U12 session lights up), answers, then shows the attendance sparkline,
 * who can play (injured players carry the word "Injured", never a reason: "Reasons stay with
 * medical staff") and a suggested drill. A "Needs your yes" card adds the drill to the plan mock
 * only when the coach presses Add.
 *
 * Motion (ui.md 5g.11, ACA-2385): the shell decides `playing` from the one in-view rule. The script
 * (`script-coach.ts`, pure) moves one frame at a time through one timer made inside an effect keyed
 * on `playing` and the frame; held, it keeps its frame. Entrances are CSS (transform and opacity,
 * motion tokens). Reduced motion (and the server render) shows the finished answer; the question
 * chip and the approval still work. No AI is called: it is scripted. Fake data only
 * (`fixtures-coach.ts`).
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { AiMark } from "@/src/components/land/brand/ai-mark";
import { Icon } from "@/src/components/land/brand/icon";
import { Wordmark } from "@/src/components/land/brand/wordmark";
import { LandPerson } from "@/src/components/land/kit/land-person";
import { intlTag, isLocale, type Locale } from "@/src/functions/i18n/locale.function";
import {
  aiSidekickCoach,
  type AiSidekickCoachCopy,
} from "@/src/constants/marketing/content/ai-sidekick-coach.constant";
import { aiSidekickCoachAr } from "@/src/constants/marketing/content/ar/ai-sidekick-coach.constant";
import { siteTerminology } from "@/src/functions/marketing/sport-terms.function";

import {
  ATTENDANCE_WEEKS,
  BRIEF_SESSION,
  COACH_ACADEMY,
  COACH_BRANCH,
  COACH_PLAN,
  COACH_SESSIONS,
  COACH_SPORT,
  COACH_SQUADS,
  COACH_TODAY,
  DRILL_MINUTES,
  NOT_CLEARED,
  PLAN_LENGTH_MIN,
  type SessionStatus,
} from "./fixtures-coach";
import { coachTimeline } from "./script-coach";
import type { DemoProps } from "./types";

/* ------------------------------------------------------------------ words and numbers */

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);

/** Numbers in the page's language with Latin digits (`intlTag`, ui.md "Type"). */
function numbers(locale: Locale) {
  const tag = intlTag(locale);
  const whole = new Intl.NumberFormat(tag, { maximumFractionDigits: 0 });
  const pct = new Intl.NumberFormat(tag, { style: "percent", maximumFractionDigits: 0 });
  const parts = new Intl.DateTimeFormat(tag, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return {
    whole: (n: number) => whole.format(n),
    pct: (n: number) => pct.format(n / 100),
    /** "Wed 25 Nov" / "الأربعاء 25 نوفمبر": weekday, day, month in every language. */
    day: (ms: number) => {
      const p = Object.fromEntries(parts.formatToParts(ms).map((x) => [x.type, x.value]));
      return `${p.weekday ?? ""} ${p.day ?? ""} ${p.month ?? ""}`.trim();
    },
  };
}

/** The sparkline's points in a 132 × 36 box (oldest week on the left in every language). */
const SPARK = { w: 132, h: 36, lo: 72, hi: 92 } as const;
const SPARK_POINTS = ATTENDANCE_WEEKS.map((v, i) => {
  const x = (i * (SPARK.w - 8)) / (ATTENDANCE_WEEKS.length - 1) + 4;
  const y = SPARK.h - 4 - ((v - SPARK.lo) / (SPARK.hi - SPARK.lo)) * (SPARK.h - 8);
  return [Number(x.toFixed(1)), Number(y.toFixed(1))] as const;
});

const PILL: Record<SessionStatus, string> = { done: "is-ok", next: "is-amber", later: "is-plain" };

/** Rows that stagger in each result block: the attendance block (6), the drill (1). */
const BLOCK_ROWS = [6, 1] as const;
const STEP_KEYS = ["roster", "attendance", "fitness", "focus"] as const;

/** State that starts again with each run of the script. */
function useRunState<T>(run: string, initial: T): [T, (value: T) => void] {
  const [s, setS] = useState({ run, value: initial });
  const value = s.run === run ? s.value : initial;
  const set = useCallback((v: T) => setS({ run, value: v }), [run]);
  return [value, set];
}

/* The console follows the page's theme (next-themes puts `.dark` on <html>), so it stands out from
   the inverse band around it, as in the prototype; the server draws it light. */
function subscribeTone(onChange: () => void) {
  const mo = new MutationObserver(onChange);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => mo.disconnect();
}
const pageIsDark = () => document.documentElement.classList.contains("dark");
const serverTone = () => false;

/* ------------------------------------------------------------------ icons */

const CHECK = (
  <svg aria-hidden="true" viewBox="0 0 12 12">
    <path
      d="M2.5 6.2l2.2 2.2 4.8-4.8"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.8"
    />
  </svg>
);

function DrillPicture({ label }: { label: string }) {
  return (
    <svg aria-label={label} className="aisc-drill-pic" role="img" viewBox="0 0 64 44">
      <rect className="aisc-dr-f" height="42" rx="4" width="62" x="1" y="1" />
      <rect className="aisc-dr-b" height="28" rx="1" width="40" x="12" y="8" />
      {[
        [20, 15],
        [22, 29],
        [36, 21],
        [44, 31],
      ].map(([cx, cy]) => (
        <circle className="aisc-dr-a" cx={cx} cy={cy} key={`a${cx}`} r="2.6" />
      ))}
      {[
        [27, 20],
        [31, 30],
        [42, 13],
        [46, 22],
      ].map(([cx, cy]) => (
        <circle className="aisc-dr-v" cx={cx} cy={cy} key={`v${cx}`} r="2.6" />
      ))}
      <circle className="aisc-dr-n" cx="7" cy="22" r="2.6" />
      <circle className="aisc-dr-n" cx="57" cy="22" r="2.6" />
    </svg>
  );
}

/* ------------------------------------------------------------------ the demo */

export function CoachDemo({
  playing,
  reduced,
  round,
  skip,
  locale,
  onDone,
  markChange,
}: DemoProps) {
  const rtl = locale === "ar";
  const copy: AiSidekickCoachCopy = rtl ? aiSidekickCoachAr : aiSidekickCoach;
  const loc: Locale = isLocale(locale) ? locale : "en";
  const n = useMemo(() => numbers(loc), [loc]);
  const terms = useMemo(() => siteTerminology(COACH_SPORT, loc), [loc]);
  const darkPage = useSyncExternalStore(subscribeTone, pageIsDark, serverTone);

  const squad = useCallback(
    (age: number) => fill(copy.console.squad, { age: n.whole(age) }),
    [copy.console.squad, n],
  );
  const venue = useCallback((v: number) => `${terms.venue} ${n.whole(v)}`, [terms.venue, n]);

  const first = ATTENDANCE_WEEKS[0];
  const last = ATTENDANCE_WEEKS[ATTENDANCE_WEEKS.length - 1];
  const values = useMemo(
    () => ({
      squad: squad(BRIEF_SESSION.age),
      time: BRIEF_SESSION.time,
      venue: venue(BRIEF_SESSION.venue),
      count: n.whole(BRIEF_SESSION.athletes),
      weeks: n.whole(ATTENDANCE_WEEKS.length),
      from: n.pct(first),
      to: n.pct(last),
      points: n.whole(last - first),
      injured: n.whole(NOT_CLEARED.length),
      cleared: n.whole(BRIEF_SESSION.athletes - NOT_CLEARED.length),
      drill: copy.drill.name,
    }),
    [squad, venue, n, first, last, copy.drill.name],
  );

  const question = fill(copy.panel.chip, values);
  const answer = fill(copy.say, values);
  const questionChars = useMemo(() => Array.from(question), [question]);
  const answerWords = useMemo(() => answer.split(" "), [answer]);
  const timeline = useMemo(
    () => coachTimeline(questionChars.length, STEP_KEYS.length, answerWords.length, BLOCK_ROWS),
    [questionChars.length, answerWords.length],
  );
  const end = timeline.frames.length;

  /* The run: the shell's round, plus a restart from the question chip. A chip pressed while the
     demo is held (or still) answers at once; while it plays, the script runs again. */
  const [restart, setRestart] = useState({ n: 0, round: -1, instant: false });
  const ownRestart = restart.round === round;
  const run = `${round}.${ownRestart ? restart.n : 0}`;
  const [pos, setPos] = useRunState(run, ownRestart && restart.instant ? end : 0);
  const finished = reduced || skip || pos >= end;
  const frame = timeline.frames[finished ? end - 1 : pos]!;

  useEffect(() => {
    if (!playing || finished) return;
    const t = window.setTimeout(() => {
      if (pos === 0) markChange?.();
      setPos(pos + 1);
    }, timeline.holds[pos]);
    return () => window.clearTimeout(t);
  }, [playing, finished, pos, timeline, setPos, markChange]);

  const doneRound = useRef<number | null>(null);
  useEffect(() => {
    if (reduced || !finished || doneRound.current === round) return;
    doneRound.current = round;
    onDone();
  }, [reduced, finished, round, onDone]);

  const ask = () =>
    setRestart({ n: (ownRestart ? restart.n : 0) + 1, round, instant: !playing || reduced });

  /* The approval: what the coach chose, and the toast after Add. */
  const [decision, setDecision] = useRunState<"yes" | "no" | null>(run, null);
  const [toast, setToast] = useRunState(run, false);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(false), 2600);
    return () => window.clearTimeout(t);
  }, [toast, setToast]);

  const cardRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const decide = (d: "yes" | "no") => {
    const hadFocus = !!cardRef.current?.contains(document.activeElement);
    setDecision(d);
    if (d === "yes") setToast(true);
    if (hadFocus) requestAnimationFrame(() => doneRef.current?.focus({ preventScroll: true }));
  };
  const added = decision === "yes";

  /* The conversation follows its newest line. */
  const logRef = useRef<HTMLDivElement>(null);
  const shown = `${run}.${finished ? end : pos}.${decision ?? ""}`;
  const lastShown = useRef("");
  useEffect(() => {
    const log = logRef.current;
    if (!log || lastShown.current === shown) return;
    lastShown.current = shown;
    log.scrollTop = log.scrollHeight;
  }, [shown]);

  const thinking = frame.thinking && !finished;
  const streaming = frame.streaming && !finished;
  const lastPoint = SPARK_POINTS[SPARK_POINTS.length - 1]!;

  return (
    <div
      aria-label={copy.frameLabel}
      className={darkPage ? "aisc dark" : "aisc light"}
      data-held={playing ? undefined : ""}
      data-settled={reduced ? "" : undefined}
      dir={rtl ? "rtl" : "ltr"}
      lang={rtl ? "ar" : "en"}
      role="group"
    >
      <div className="aisc-top">
        {/* words-ok: the brand name, never translated */}
        <Wordmark className="aisc-logo" locale={loc} title="Academorix" />
        <span aria-hidden="true" className="aisc-sep" />
        <span className="aisc-academy">{COACH_ACADEMY[rtl ? "ar" : "en"]}</span>
        <span className="aisc-scope">
          {fill(copy.console.scope, { branch: COACH_BRANCH[rtl ? "ar" : "en"] })}
        </span>
        <span aria-hidden="true" className="aisc-search">
          <span>{copy.console.search}</span>
          <span className="aisc-mono" dir="ltr">
            ⌘K
          </span>
        </span>
        {/* The signed-in coach: their cast character, never initials (CTO, 27 Nov). */}
        <LandPerson className="aisc-av" demoId="ai-sidekick-coach" name={copy.console.signedIn} />
      </div>

      <div className="aisc-body">
        <nav aria-label={copy.console.navLabel} className="aisc-nav">
          {(
            [
              ["today", "home"],
              ["squads", "shield"],
              ["sessions", "calendar"],
              ["players", "persons"],
              ["messages", "comments"],
            ] as const
          ).map(([key, icon]) => (
            <span
              aria-current={key === "today" ? "page" : undefined}
              className={key === "today" ? "aisc-nav-i is-on" : "aisc-nav-i"}
              key={key}
            >
              <Icon className="aisc-nav-ico" name={icon} />
              {copy.console.nav[key]}
            </span>
          ))}
        </nav>

        <div className="aisc-main">
          <div className="aisc-h">
            <p className="aisc-h3">{copy.console.title}</p>
            <span>
              {fill(copy.console.meta, {
                date: n.day(COACH_TODAY),
                count: n.whole(COACH_SESSIONS.length),
              })}
            </span>
          </div>
          <ul className="aisc-sess-list">
            {COACH_SESSIONS.map((s) => (
              <li
                className="aisc-sess"
                data-hit={s.id === BRIEF_SESSION.id && frame.lit ? "" : undefined}
                key={s.id}
              >
                <span className="aisc-mono aisc-sess-t">{s.time}</span>
                <div className="aisc-sess-n">
                  <b>
                    {fill(copy.console.sessionName, {
                      squad: squad(s.age),
                      focus: fill(copy.console.focus[s.focus], { event: terms.event }),
                    })}
                  </b>
                  <small>
                    {fill(copy.console.sessionMeta, {
                      venue: venue(s.venue),
                      count: n.whole(s.athletes),
                    })}
                  </small>
                </div>
                <span className={`aisc-pill ${PILL[s.status]}`}>
                  {copy.console.status[s.status]}
                </span>
              </li>
            ))}
          </ul>
          <div className="aisc-plan">
            <div className="aisc-h">
              <p className="aisc-h4">
                {fill(copy.console.planTitle, { squad: values.squad, time: values.time })}
              </p>
              <span>{fill(copy.console.planLength, { count: n.whole(PLAN_LENGTH_MIN) })}</span>
            </div>
            <ol className="aisc-plan-list">
              {COACH_PLAN.map((item) =>
                item.key === "slot" ? (
                  <li className="aisc-slot" data-added={added ? "" : undefined} key="slot">
                    <span className="aisc-mono aisc-plan-m">
                      {added ? fill(copy.console.minutes, { count: n.whole(DRILL_MINUTES) }) : "+"}
                    </span>
                    <span>{added ? copy.drill.name : copy.console.addDrill}</span>
                  </li>
                ) : (
                  <li key={item.key}>
                    <span className="aisc-mono aisc-plan-m">
                      {fill(copy.console.minutes, { count: n.whole(item.minutes) })}
                    </span>
                    <span>{copy.console.planItems[item.key]}</span>
                  </li>
                ),
              )}
            </ol>
          </div>
        </div>

        <aside aria-label={copy.panel.label} className="aisc-sk">
          <div className="aisc-sk-head">
            <span aria-hidden="true" className="aisc-sk-mark">
              <AiMark className="size-4" working={thinking} />
            </span>
            <div className="aisc-sk-ti">
              <b>{copy.panel.name}</b>
              <span>
                {fill(copy.panel.sub, {
                  squads: COACH_SQUADS.map(squad).join(copy.panel.listJoin),
                })}
              </span>
            </div>
          </div>

          <div aria-label={copy.panel.logLabel} className="aisc-log" ref={logRef} tabIndex={0}>
            <p className="aisc-greet">{copy.panel.greet}</p>
            {frame.asked ? <div className="aisc-user aisc-arr">{question}</div> : null}
            {frame.steps > 0 ? (
              <div aria-label={copy.panel.stepsLabel} className="aisc-steps aisc-arr" role="list">
                {STEP_KEYS.slice(0, frame.steps).map((key, i) => {
                  const st = copy.steps[key];
                  const done = i < frame.ticked;
                  return (
                    <div
                      className="aisc-step aisc-arr"
                      data-done={done ? "" : undefined}
                      key={key}
                      role="listitem"
                    >
                      <span aria-hidden="true" className="aisc-st-ico">
                        {done ? (
                          <span className="aisc-tick">{CHECK}</span>
                        ) : (
                          <span className="aisc-spin" />
                        )}
                      </span>
                      <span className="aisc-st-t">
                        {fill(st.t, values)}
                        {done ? "" : "…"}
                      </span>
                      <span className="aisc-st-r aisc-mono">
                        {done
                          ? fill(st.r, key === "fitness" ? { count: values.injured } : values)
                          : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : null}
            {frame.words > 0 ? (
              <p className="aisc-say aisc-arr" data-streaming={streaming ? "" : undefined}>
                {finished ? answer : answerWords.slice(0, frame.words).join(" ")}
              </p>
            ) : null}

            {frame.blocks > 0 ? (
              <div className="aisc-blk aisc-arr">
                <div className="aisc-blk-h">
                  <span>{fill(copy.attendance.title, values)}</span>
                  <span className="aisc-mono">{values.squad}</span>
                </div>
                <div className="aisc-att aisc-stg" style={{ "--i": 0 } as React.CSSProperties}>
                  <div
                    aria-label={fill(copy.attendance.chartLabel, values)}
                    className="aisc-spark"
                    dir="ltr"
                    role="img"
                  >
                    <svg
                      aria-hidden="true"
                      height={SPARK.h}
                      viewBox={`0 0 ${SPARK.w} ${SPARK.h}`}
                      width={SPARK.w}
                    >
                      <polyline
                        fill="none"
                        points={SPARK_POINTS.map((p) => p.join(",")).join(" ")}
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                      />
                      <circle
                        className="aisc-spark-dot"
                        cx={lastPoint[0]}
                        cy={lastPoint[1]}
                        r="3.4"
                        stroke="currentColor"
                        strokeWidth="1.5"
                      />
                    </svg>
                    <span aria-hidden="true" className="aisc-spark-cover" />
                  </div>
                  <div className="aisc-att-n">
                    <b className="aisc-mono">{values.to}</b>
                    <small>{fill(copy.attendance.delta, values)}</small>
                  </div>
                </div>
                <div
                  className="aisc-blk-h is-sub aisc-stg"
                  style={{ "--i": 1 } as React.CSSProperties}
                >
                  <span>{copy.attendance.whoCanPlay}</span>
                  <span className="aisc-mono">
                    {fill(copy.attendance.athletes, { count: values.count })}
                  </span>
                </div>
                <ul className="aisc-who">
                  {NOT_CLEARED.map((p, i) => (
                    <li
                      className="aisc-li aisc-stg"
                      key={p.en}
                      style={{ "--i": i + 2 } as React.CSSProperties}
                    >
                      <span>{p[rtl ? "ar" : "en"]}</span>
                      <span className="aisc-pill is-late">{copy.attendance.injured}</span>
                    </li>
                  ))}
                  <li
                    className="aisc-li aisc-stg"
                    style={{ "--i": NOT_CLEARED.length + 2 } as React.CSSProperties}
                  >
                    <span>{fill(copy.attendance.others, { count: values.cleared })}</span>
                    <span className="aisc-pill is-ok">{copy.attendance.cleared}</span>
                  </li>
                </ul>
                <p
                  className="aisc-blk-note aisc-stg"
                  style={{ "--i": NOT_CLEARED.length + 3 } as React.CSSProperties}
                >
                  {copy.attendance.medicalNote}
                </p>
              </div>
            ) : null}

            {frame.blocks > 1 ? (
              <div className="aisc-blk aisc-drill aisc-arr">
                <DrillPicture label={copy.drill.pictureLabel} />
                <div className="aisc-drill-t">
                  <small>{copy.drill.kicker}</small>
                  <b>{copy.drill.name}</b>
                  <span className="aisc-mono">
                    {fill(copy.drill.meta, { count: n.whole(DRILL_MINUTES) })}
                  </span>
                </div>
              </div>
            ) : null}

            {frame.action ? (
              <div
                aria-label={copy.action.title}
                className="aisc-act aisc-arr"
                data-decided={decision ?? undefined}
                ref={cardRef}
                role="group"
              >
                <div className="aisc-act-h">
                  <span aria-hidden="true" className="aisc-sk-mark is-xs">
                    <AiMark className="size-3" />
                  </span>
                  <span className="aisc-yes-chip">{copy.action.needsYes}</span>
                </div>
                <div className="aisc-act-t">{copy.action.title}</div>
                <div className="aisc-act-m">
                  {fill(copy.action.meta, {
                    drill: copy.drill.name,
                    count: n.whole(DRILL_MINUTES),
                  })}
                </div>
                {decision ? (
                  <div className="aisc-act-done" ref={doneRef} tabIndex={-1}>
                    {added ? <span className="aisc-tick is-s">{CHECK}</span> : null}
                    <span>
                      {added
                        ? fill(copy.action.done, { squad: values.squad, time: values.time })
                        : copy.action.dismissed}
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="aisc-act-b">
                      <button
                        className="aisc-btn is-primary ld-press"
                        type="button"
                        onClick={() => decide("yes")}
                      >
                        {copy.action.add}
                      </button>
                      <button
                        className="aisc-btn is-ghost ld-press"
                        type="button"
                        onClick={() => decide("no")}
                      >
                        {copy.action.notNow}
                      </button>
                    </div>
                    <p className="aisc-act-f">{copy.action.foot}</p>
                  </>
                )}
              </div>
            ) : null}
          </div>

          <div className="aisc-sk-foot">
            <div aria-label={copy.panel.chipsLabel} className="aisc-chips" role="group">
              <button
                aria-pressed={frame.asked || frame.typed > 0}
                className="aisc-chip ld-press"
                type="button"
                onClick={ask}
              >
                {question}
              </button>
            </div>
            <div
              aria-hidden="true"
              className="aisc-composer"
              data-sent={frame.composer === "sent" ? "" : undefined}
              data-typing={frame.typed > 0 ? "" : undefined}
            >
              {frame.typed > 0 ? (
                <span className="aisc-cmp-text">
                  {questionChars.slice(0, frame.typed).join("")}
                </span>
              ) : (
                <span className="aisc-cmp-ph">{copy.panel.placeholder}</span>
              )}
              <span className="aisc-cmp-send">
                <svg
                  fill="none"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="1.8"
                  viewBox="0 0 14 14"
                >
                  <path d="M7 11.5V2.5M3 6.5l4-4 4 4" />
                </svg>
              </span>
            </div>
          </div>
        </aside>
      </div>

      <div className="aisc-toast-slot" role="status">
        {toast ? (
          <span className="aisc-toast">
            <span aria-hidden="true" className="aisc-toast-i">
              {CHECK}
            </span>
            {fill(copy.action.toast, { squad: values.squad })}
          </span>
        ) : null}
      </div>
    </div>
  );
}
