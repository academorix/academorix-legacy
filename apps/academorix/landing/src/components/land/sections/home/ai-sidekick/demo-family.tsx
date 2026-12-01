"use client";

/**
 * The Family demo of the Academorix AI sidekick section (ACA-2386; the prototype's "family" view). A
 * guardian's phone: the sidekick is asked what her child is doing this week, reads his schedule, his
 * goals and the invoices, answers, shows the week and asks for a yes before it adds the sessions to
 * her calendar. An EN / العربية switch inside the phone (independent of the page's language) asks
 * again in the other language: the whole answer re-types right to left (`dir="rtl"` on the screen),
 * with the same Latin digits and money through `formatMoney` (ui.md 5g.9).
 *
 * The shell's own round plays the answer in English, holds it, then re-types it in Arabic (the
 * prototype's auto play), unless the person picked a language: then each round plays that one.
 *
 * Motion (ui.md 5g.11, ACA-2385): the shell decides `playing` from the one in-view rule. The script
 * is a list of frames; it advances through ONE timer made inside an effect keyed on `playing` and the
 * frame, so nothing runs while it is held. Entrances are CSS (`--motion-sprint`, `--ease-burst`,
 * transform and opacity only), the toast leaves by its own CSS animation (no timer). Reduced motion
 * (and the server render) shows the finished answer; the switch, the chip and the yes still work. A
 * press while held answers at once. No AI is called: it is scripted.
 */
import { formatMoney } from "@academorix/domain";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";

import { AiMark } from "@/src/components/land/brand/ai-mark";
import { PhoneFrame } from "@/src/components/land/kit/frames";
import { intlTag } from "@/src/functions/i18n/locale.function";
import {
  AI_SIDEKICK_FAMILY,
  type AiSidekickFamilyCopy,
  type FamilyWeekVars,
} from "@/src/constants/marketing/content/ai-sidekick-family.constant";
import { AI_SIDEKICK_FAMILY_AR } from "@/src/constants/marketing/content/ar/ai-sidekick-family.constant";

import {
  FAMILY_FIXTURE,
  FAMILY_LANGS,
  type FamilyFixture,
  type FamilyLang,
  type FamilySessionStatus,
} from "./fixtures-family";
import type { DemoProps } from "./types";

const COPY: Record<FamilyLang, AiSidekickFamilyCopy> = {
  en: AI_SIDEKICK_FAMILY,
  ar: AI_SIDEKICK_FAMILY_AR,
};

/** The switch's own words: each language names itself. */
const LANG_NAME: Record<FamilyLang, { short: string; label: string }> = {
  en: { short: "EN", label: "English" },
  ar: { short: "العربية", label: "العربية" },
};

/* ------------------------------------------------------------------ words and numbers */

/**
 * Dates read "Mon 23 Nov" in English (day before month, ui.md 5g.9) and "الاثنين 23 نوفمبر" in Arabic,
 * with Latin digits. They are spelled from fixed names, not `Intl.DateTimeFormat`: the server's and
 * the browser's engines punctuate the same date differently ("Mon, 23 Nov" against "Mon 23 Nov"),
 * which broke hydration; this gives one text everywhere. Arabic has one width for both.
 */
const AR_DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"] as const;
const AR_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
] as const;
const DAY_NAMES: Record<FamilyLang, { short: readonly string[]; long: readonly string[] }> = {
  en: {
    short: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    long: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  },
  ar: { short: AR_DAYS, long: AR_DAYS },
};
const MONTH_NAMES: Record<FamilyLang, { short: readonly string[]; long: readonly string[] }> = {
  en: {
    short: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    long: [
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
      "September",
      "October",
      "November",
      "December",
    ],
  },
  ar: { short: AR_MONTHS, long: AR_MONTHS },
};

type DateParts = { weekday: "short" | "long"; day?: true; month?: "short" | "long" };

/** An ISO date ("2026-11-23") as its weekday, then the day and month when asked for. */
function dateText(iso: string, lang: FamilyLang, parts: DateParts): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  const words = [DAY_NAMES[lang][parts.weekday][date.getUTCDay()]];
  if (parts.day) words.push(String(date.getUTCDate()));
  if (parts.month) words.push(MONTH_NAMES[lang][parts.month][date.getUTCMonth()]);
  return words.join(" ");
}

/** "A and B" / "A وB", spelled the same way on the server and in the browser. */
function listText(items: readonly string[], lang: FamilyLang): string {
  if (items.length < 2) return items.join("");
  const head = items.slice(0, -1).join(lang === "ar" ? "، " : ", ");
  const last = items[items.length - 1];
  return lang === "ar" ? `${head} و${last}` : `${head} and ${last}`;
}

/** Everything the answer says about the week, formatted for the answer's language. */
function weekVars(f: FamilyFixture, lang: FamilyLang): FamilyWeekVars {
  const ahead = f.sessions.filter((s) => s.status !== "attended");
  const slot = (s: (typeof ahead)[number]) =>
    `${dateText(s.date, lang, { weekday: lang === "ar" ? "long" : "short" })} ${s.time}`;
  return {
    child: f.child[lang],
    guardian: f.guardian[lang],
    sessions: f.sessions.length,
    goals: f.goalsReached,
    goalDay: dateText(f.goal.reachedOn, lang, { weekday: "long" }),
    goal: f.goal.title[lang],
    fees: f.invoice.label[lang],
    amount: formatMoney(
      { amountMinor: f.invoice.amountMinor, currency: f.invoice.currency },
      intlTag(lang),
    ),
    dueLong: dateText(f.invoice.due, lang, {
      weekday: "long",
      day: true,
      month: lang === "ar" ? "long" : "short",
    }),
    dueShort: dateText(f.invoice.due, lang, {
      weekday: lang === "ar" ? "long" : "short",
      day: true,
      month: lang === "ar" ? "long" : "short",
    }),
    slots: listText(ahead.map(slot), lang),
  };
}

/** The pill's tone for each session status (the pill always carries its word too). */
const STATUS_TONE: Record<FamilySessionStatus, "ok" | "amber" | "plain"> = {
  attended: "ok",
  today: "amber",
  booked: "plain",
};

/* ------------------------------------------------------------------ the script */

const STEP_COUNT = 3;

interface Frame {
  /** The phone's language: its head, greeting, chip and composer. */
  lang: FamilyLang;
  /** The language of the conversation on screen (it differs while the old one fades). */
  talk: FamilyLang;
  typed: number;
  sent: boolean;
  asked: boolean;
  stepsShown: number;
  stepsDone: number;
  words: number;
  block: boolean;
  action: boolean;
  /** The conversation fades before the other language re-types it. */
  leaving: boolean;
}

interface Script {
  frames: Frame[];
  /** Wait before each frame (ms); `delays[0]` is unused. */
  delays: number[];
  /** The index of each language's finished answer, in play order. */
  ends: number[];
}

interface Sizes {
  chars: Record<FamilyLang, number>;
  words: Record<FamilyLang, number>;
}

/** A blank conversation in `lang`. */
const blank = (lang: FamilyLang): Frame => ({
  lang,
  talk: lang,
  typed: 0,
  sent: false,
  asked: false,
  stepsShown: 0,
  stepsDone: 0,
  words: 0,
  block: false,
  action: false,
  leaving: false,
});

/** The hold on the English answer before the Arabic re-types it (the prototype's 2.6 s). */
const HOLD_MS = 2600;

/**
 * The frames of a run, with the prototype's timing: the question types (30 ms a character), is sent,
 * three steps run (640 ms each), the answer streams (44 ms a word), the week and then the card
 * arrive. `langs` is the play order: one language, or English then Arabic.
 */
function buildScript(langs: readonly FamilyLang[], sizes: Sizes): Script {
  let f: Frame = blank(langs[0]!);
  const frames: Frame[] = [f];
  const delays: number[] = [0];
  const ends: number[] = [];
  const push = (ms: number, patch: Partial<Frame>) => {
    f = { ...f, ...patch };
    frames.push(f);
    delays.push(ms);
  };
  langs.forEach((lang, li) => {
    if (li > 0) {
      // hold the answer, switch the phone, fade the old conversation, then start again
      push(HOLD_MS, { lang, leaving: true });
      push(200, blank(lang));
    }
    const chars = sizes.chars[lang];
    for (let c = 1; c <= chars; c++) push(c === 1 ? (li === 0 ? 380 : 30) : 30, { typed: c });
    push(220, { sent: true });
    push(140, { typed: 0, sent: false, asked: true });
    push(280, { stepsShown: 1 });
    for (let s = 1; s <= STEP_COUNT; s++) {
      push(640, { stepsDone: s });
      if (s < STEP_COUNT) push(150, { stepsShown: s + 1 });
    }
    const words = sizes.words[lang];
    for (let w = 1; w <= words; w++) push(w === 1 ? 150 : 44, { words: w });
    push(264, { block: true });
    push(445, { action: true });
    ends.push(frames.length - 1);
  });
  return { frames, delays, ends };
}

/** State that starts again with each run of the script. */
function useRunState<T>(run: string, initial: T): [T, (value: T) => void] {
  const [s, setS] = useState({ run, value: initial });
  const value = s.run === run ? s.value : initial;
  const set = useCallback((v: T) => setS({ run, value: v }), [run]);
  return [value, set];
}

/* The phone follows the page's theme (the band around it stays a dark stage). */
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

const FLAG = (
  <svg
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="1.6"
    viewBox="0 0 12 12"
  >
    <path d="M3 10.5V1.5h6l-1.5 2.2L9 6H3" />
  </svg>
);

const SEND = (
  <svg
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="1.8"
    viewBox="0 0 14 14"
  >
    <path d="M7 11.5V2.5M3 6.5l4-4 4 4" />
  </svg>
);

/* ------------------------------------------------------------------ the demo */

export function FamilyDemo({
  playing,
  reduced,
  round,
  skip,
  locale,
  onDone,
  markChange,
}: DemoProps) {
  const page = locale === "ar" ? COPY.ar.page : COPY.en.page;
  const pageLang: FamilyLang = locale === "ar" ? "ar" : "en";
  const vars = useMemo(
    () => ({ en: weekVars(FAMILY_FIXTURE, "en"), ar: weekVars(FAMILY_FIXTURE, "ar") }),
    [],
  );
  const questions = useMemo(
    () => ({
      en: Array.from(COPY.en.phone.chip(vars.en)),
      ar: Array.from(COPY.ar.phone.chip(vars.ar)),
    }),
    [vars],
  );
  const answers = useMemo(
    () => ({
      en: COPY.en.phone.say(vars.en).split(" "),
      ar: COPY.ar.phone.say(vars.ar).split(" "),
    }),
    [vars],
  );

  /* The language the person picked (none: English, then Arabic), and restarts from the phone. */
  const [picked, setPicked] = useState<FamilyLang | null>(null);
  const [restarts, setRestarts] = useState(0);
  const run = `${round}.${restarts}`;
  const order = picked ?? (reduced ? "en" : "both");
  const script = useMemo(
    () =>
      buildScript(order === "both" ? FAMILY_LANGS : [order], {
        chars: { en: questions.en.length, ar: questions.ar.length },
        words: { en: answers.en.length, ar: answers.ar.length },
      }),
    [order, questions, answers],
  );
  const last = script.frames.length - 1;

  const [pos, setPos] = useRunState(run, 0);
  /* A press while held (or under reduced motion) answers at once. */
  const [instantRun, setInstantRun] = useState<string | null>(null);
  /* Skip finishes the answer on screen (the language showing now), and ends the round. */
  const skipTo = script.ends.find((e) => e >= pos) ?? last;
  const end = skip ? skipTo : last;
  const finished = reduced || instantRun === run || pos >= end;
  const frame = script.frames[finished ? end : pos]!;

  useEffect(() => {
    if (!playing || finished) return;
    const t = window.setTimeout(
      () => {
        if (pos === 0) markChange?.();
        setPos(pos + 1);
      },
      script.delays[pos + 1],
    );
    return () => window.clearTimeout(t);
  }, [playing, finished, pos, script, setPos, markChange]);

  const doneRun = useRef<string | null>(null);
  useEffect(() => {
    if (reduced || !finished || doneRun.current === run) return;
    doneRun.current = run;
    onDone();
  }, [reduced, finished, run, onDone]);

  const lang = frame.lang;
  const talk = frame.talk;
  const phone = COPY[lang].phone;
  const said = COPY[talk].phone;
  const v = vars[lang];
  const tv = vars[talk];
  const thinking = frame.asked && frame.stepsDone < STEP_COUNT && !finished;
  const streaming = frame.words > 0 && frame.words < answers[talk].length && !finished;

  /* Asking again, from the chip (in the language showing) or the switch: playing, the script runs
   * from the top in that language; held, the answer is there at once. */
  const restart = (next: FamilyLang) => {
    setPicked(next);
    const n = restarts + 1;
    setRestarts(n);
    setInstantRun(playing ? null : `${round}.${n}`);
  };

  /* The yes, per run and language; the toast plays its own CSS exit. */
  const [decision, setDecision] = useRunState<"yes" | "no" | null>(`${run}.${talk}`, null);
  const [toast, setToast] = useRunState(run, 0);
  const cardRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const decide = (d: "yes" | "no") => {
    const hadFocus = !!cardRef.current?.contains(document.activeElement);
    setDecision(d);
    if (d === "yes") setToast(toast + 1);
    if (hadFocus) requestAnimationFrame(() => doneRef.current?.focus({ preventScroll: true }));
  };

  /* Keep the newest line in view inside the phone (its own scroll box, never the page). */
  const logRef = useRef<HTMLDivElement>(null);
  const tail = `${run}.${finished ? end : pos}.${decision ?? ""}`;
  const lastTail = useRef("");
  useEffect(() => {
    const log = logRef.current;
    if (!log || lastTail.current === tail) return;
    lastTail.current = tail;
    log.scrollTop = log.scrollHeight;
  }, [tail]);

  const darkPage = useSyncExternalStore(subscribeTone, pageIsDark, serverTone);
  const steps = said.steps(tv);
  const sessions = FAMILY_FIXTURE.sessions;

  return (
    <div
      className="aisf"
      data-held={playing ? undefined : ""}
      data-settled={reduced ? "" : undefined}
    >
      <div className="aisf-note is-start">
        <span aria-hidden="true" className="aisf-bars">
          <i />
          <i />
          <i />
        </span>
        <b>{page.notes.only.title}</b>
        {page.notes.only.body({ child: vars[pageLang].child, guardian: vars[pageLang].guardian })}
      </div>

      <div aria-label={page.phoneLabel} className="aisf-phone" role="group">
        <PhoneFrame theme={darkPage ? "dark" : "light"}>
          <div className="aisf-screen" dir={lang === "ar" ? "rtl" : "ltr"} lang={lang}>
            <aside aria-label={phone.panelLabel} className="aisf-sk">
              <div className="aisf-head">
                <span className="aisf-mark">
                  <AiMark className="size-4" working={thinking} />
                </span>
                <div className="aisf-ti">
                  <b>{phone.name}</b>
                  <span>{phone.sub(v)}</span>
                </div>
                <div aria-label={phone.answerLanguage} className="aisf-lang" role="group">
                  {FAMILY_LANGS.map((l) => (
                    <button
                      aria-label={LANG_NAME[l].label}
                      aria-pressed={lang === l}
                      className="aisf-lang-b ld-press"
                      dir={l === "ar" ? "rtl" : "ltr"}
                      key={l}
                      lang={l}
                      type="button"
                      onClick={() => restart(l)}
                    >
                      {LANG_NAME[l].short}
                    </button>
                  ))}
                </div>
              </div>

              <div aria-label={phone.conversation} className="aisf-log" ref={logRef} tabIndex={0}>
                <p className="aisf-greet">{phone.greet(v)}</p>
                <div
                  className="aisf-convo"
                  data-leaving={frame.leaving ? "" : undefined}
                  dir={talk === "ar" ? "rtl" : "ltr"}
                  key={`${run}.${talk}`}
                  lang={talk}
                >
                  {frame.asked ? <div className="aisf-user aisf-arr">{said.chip(tv)}</div> : null}
                  {frame.stepsShown > 0 ? (
                    <div aria-label={said.stepsLabel} className="aisf-steps aisf-arr" role="list">
                      {steps.slice(0, frame.stepsShown).map((st, i) => {
                        const done = i < frame.stepsDone;
                        return (
                          <div
                            className="aisf-step aisf-arr"
                            data-done={done ? "" : undefined}
                            key={st.t}
                            role="listitem"
                          >
                            <span aria-hidden="true" className="aisf-st-ico">
                              {done ? (
                                <span className="aisf-tick">{CHECK}</span>
                              ) : (
                                <span className="aisf-spin" />
                              )}
                            </span>
                            <span className="aisf-st-t">
                              {st.t}
                              {done ? "" : "…"}
                            </span>
                            <span className="aisf-st-r">{done ? st.r : ""}</span>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                  {frame.words > 0 ? (
                    <p className="aisf-say aisf-arr" data-streaming={streaming ? "" : undefined}>
                      {answers[talk].slice(0, frame.words).join(" ")}
                    </p>
                  ) : null}
                  {frame.block ? (
                    <div className="aisf-blk aisf-arr">
                      <div className="aisf-blk-h">
                        <span>{said.weekTitle(tv)}</span>
                        <span className="aisf-mono">{said.sessionCount(tv.sessions)}</span>
                      </div>
                      <ul className="aisf-week">
                        {sessions.map((s, i) => (
                          <li
                            className="aisf-wk aisf-stg"
                            key={s.id}
                            style={{ "--i": i } as CSSProperties}
                          >
                            <div>
                              <small>
                                {dateText(s.date, talk, {
                                  weekday: talk === "ar" ? "long" : "short",
                                  day: true,
                                  month: talk === "ar" ? "long" : "short",
                                })}
                              </small>
                              <span>
                                {s.title[talk]} · <bdi className="aisf-mono">{s.time}</bdi>
                              </span>
                            </div>
                            <span className={`aisf-pill is-${STATUS_TONE[s.status]}`}>
                              {said.status[s.status]}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <div className="aisf-goal aisf-stg" style={{ "--i": 3 } as CSSProperties}>
                        <span className="aisf-goal-i">{FLAG}</span>
                        <span>{said.goalReached(tv)}</span>
                      </div>
                      <div className="aisf-inv aisf-stg" style={{ "--i": 4 } as CSSProperties}>
                        <div>
                          <b>{tv.fees}</b>
                          <bdi className="aisf-mono">{tv.amount}</bdi>
                        </div>
                        <span className="aisf-pill is-amber">{said.due(tv)}</span>
                      </div>
                    </div>
                  ) : null}
                  {frame.action ? (
                    <div
                      aria-label={said.action.title}
                      className="aisf-act aisf-arr"
                      data-decided={decision ?? undefined}
                      ref={cardRef}
                      role="group"
                    >
                      <div className="aisf-act-h">
                        <span aria-hidden="true" className="aisf-mark is-xs">
                          <AiMark className="size-3" />
                        </span>
                        <span className="aisf-yes-chip">{said.action.badge}</span>
                      </div>
                      <div className="aisf-act-t">{said.action.title}</div>
                      <div className="aisf-act-m">{said.action.meta(tv)}</div>
                      {decision ? (
                        <div className="aisf-act-done" ref={doneRef} role="status" tabIndex={-1}>
                          {decision === "yes" ? (
                            <span className="aisf-tick is-s">{CHECK}</span>
                          ) : null}
                          <span>
                            {decision === "yes" ? said.action.done : said.action.dismissed}
                          </span>
                        </div>
                      ) : (
                        <>
                          <div className="aisf-act-b">
                            <button
                              className="aisf-btn is-primary ld-press"
                              type="button"
                              onClick={() => decide("yes")}
                            >
                              {said.action.yes}
                            </button>
                            <button
                              className="aisf-btn is-ghost ld-press"
                              type="button"
                              onClick={() => decide("no")}
                            >
                              {said.action.notNow}
                            </button>
                          </div>
                          <p className="aisf-act-f">{said.action.foot}</p>
                        </>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="aisf-foot">
                <div aria-label={phone.suggested} className="aisf-chips" role="group">
                  <button
                    aria-pressed={frame.asked || frame.typed > 0}
                    className="aisf-chip ld-press"
                    type="button"
                    onClick={() => restart(lang)}
                  >
                    {phone.chip(v)}
                  </button>
                </div>
                <div
                  aria-hidden="true"
                  className="aisf-composer"
                  data-sent={frame.sent ? "" : undefined}
                  data-typing={frame.typed > 0 ? "" : undefined}
                >
                  {frame.typed > 0 ? (
                    <span className="aisf-cmp-text">
                      {questions[lang].slice(0, frame.typed).join("")}
                    </span>
                  ) : (
                    <span className="aisf-cmp-ph">{phone.placeholder(v)}</span>
                  )}
                  <span className="aisf-cmp-send">{SEND}</span>
                </div>
              </div>
            </aside>
            {toast > 0 ? (
              <div
                aria-hidden="true"
                className="aisf-toast"
                dir={talk === "ar" ? "rtl" : "ltr"}
                key={toast}
                lang={talk}
              >
                <span className="aisf-tick is-s">{CHECK}</span>
                {said.action.toast}
              </div>
            ) : null}
          </div>
        </PhoneFrame>
      </div>

      <div className="aisf-note is-end">
        <span aria-hidden="true" className="aisf-bars">
          <i />
          <i />
          <i />
        </span>
        <b>{page.notes.language.title}</b>
        {page.notes.language.body}
      </div>
    </div>
  );
}
