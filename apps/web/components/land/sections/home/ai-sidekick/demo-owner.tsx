"use client";

/**
 * The Owner demo of the Academorix AI sidekick section (ACA-2386; the prototype's "owner" view). A
 * mock of the console's Money page beside the owner's sidekick. Two suggested questions: "Who hasn't
 * paid this month?" (the default) and "Which branch is under-booked?". Each is typed into the
 * composer, the sidekick works through three steps (the overdue rows light up in the console as the
 * last one lands), streams its answer, shows a result block, then a "Needs your yes" card with
 * Approve, Edit and Not now; approving shows a toast. Pills and rows carry words, never colour only.
 *
 * The three KPI figures over the table count up once on arrival through the kit's `CountUp` (whole
 * minor units through `formatPrice`; the value at once under reduced motion; ui.md 5g.11 "Entrances
 * and scroll-linked moves", owner round 2).
 *
 * Motion (ui.md 5g.11, ACA-2385): the shell decides `playing` from the one in-view rule. The script
 * advances through one timer made inside an effect keyed on `playing` and the script position, so a
 * pause holds the frame. Reduced motion (and the server render) shows the finished answer; the chips,
 * Edit and the approval still work. A chip pressed while the demo is held answers at once.
 * Fake data only (`./fixtures-owner.ts`); money in integer minor units through `formatPrice`. No AI
 * is called: it is scripted. Its words come in the page's language (`copy.owner`, `copy.words`,
 * read on the server by `./copy.ts`) and it takes the page's direction (`LOCALE_META`), so it
 * mirrors in ar, fa and ur.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { AiMark } from "@/components/land/brand/ai-mark";
import { CountUp } from "@/components/land/kit/count-up";
import { LOCALE_META, type Locale } from "@/lib/i18n/locale";
import type { OwnerActionCopy, OwnerCopy } from "@/lib/marketing/content/ai-sidekick-owner";
import { formatAmount, formatPrice } from "@/lib/marketing/prices/money";

import {
  OWNER_ACADEMY,
  OWNER_BRANCHES,
  OWNER_CURRENCY,
  OWNER_INITIALS,
  OWNER_INVOICE_COUNTS,
  OWNER_INVOICES,
  OWNER_KPIS,
  OWNER_LATE_AFTER_DAYS,
  OWNER_OVERDUE,
  OWNER_UNDER_BOOKED,
  OWNER_WEEK,
  overdueTotalMinor,
} from "./fixtures-owner";
import type { DemoProps } from "./types";
import { counting, fill, wordIn } from "./words";

/* ------------------------------------------------------------------ words and numbers */

type Chip = "unpaid" | "branch";
const CHIPS: readonly Chip[] = ["unpaid", "branch"];

/**
 * Numbers with Latin digits and the plural form of a counted phrase in the page's language, and a
 * fixture's name in it (`words`, read on the server).
 */
function wording(locale: Locale, words: Readonly<Record<string, string>>) {
  return { ...counting(locale), name: wordIn(words) };
}

const money = (amountMinor: number) => formatPrice({ amountMinor, currency: OWNER_CURRENCY });
const amount = (amountMinor: number) => formatAmount({ amountMinor, currency: OWNER_CURRENCY });

interface Answer {
  question: string;
  steps: { doing: string; found: string }[];
  say: string;
  /** Staggered rows in the result block (its rest is longer with more rows). */
  blockRows: number;
  action: OwnerActionCopy;
  title: string;
  meta: string;
  done: string;
  toast: string;
}

function answers(copy: OwnerCopy, w: ReturnType<typeof wording>): Record<Chip, Answer> {
  const total = money(overdueTotalMinor());
  const overdueFamilies = w.count(copy.unpaid.block.families, OWNER_OVERDUE.length);
  const under = OWNER_BRANCHES.find((b) => b.note === "under") ?? OWNER_BRANCHES[0]!;
  const waiting = OWNER_BRANCHES.find((b) => b.note === "waiting") ?? OWNER_BRANCHES[0]!;
  const waitCount = waiting.waiting ?? 0;
  const waitFamilies = w.count(copy.branch.families, waitCount);
  const u = copy.unpaid;
  const b = copy.branch;
  return {
    unpaid: {
      question: u.chip,
      steps: [
        {
          doing: u.steps[0].doing,
          found: fill(u.steps[0].found, {
            invoices: w.count(u.invoices, OWNER_INVOICE_COUNTS.read),
          }),
        },
        {
          doing: u.steps[1].doing,
          found: fill(u.steps[1].found, { paid: w.count(u.paid, OWNER_INVOICE_COUNTS.paid) }),
        },
        {
          doing: u.steps[2].doing,
          found: fill(u.steps[2].found, {
            overdue: w.count(u.overdue, OWNER_OVERDUE.length),
            amount: total,
          }),
        },
      ],
      say: fill(u.say, { families: overdueFamilies, total }),
      blockRows: OWNER_OVERDUE.length + 1,
      action: u.action,
      title: fill(u.action.title, { reminders: w.count(u.reminders, OWNER_OVERDUE.length) }),
      meta: u.action.meta,
      done: fill(u.action.done, { families: overdueFamilies }),
      toast: fill(u.action.toast, { families: overdueFamilies }),
    },
    branch: {
      question: b.chip,
      steps: [
        {
          doing: b.steps[0].doing,
          found: fill(b.steps[0].found, {
            branches: w.count(b.branches, OWNER_BRANCHES.length),
            sessions: w.count(b.sessions, OWNER_WEEK.sessions),
          }),
        },
        {
          doing: b.steps[1].doing,
          found: fill(b.steps[1].found, { name: w.name(under.name), p: w.num(under.booked) }),
        },
        {
          doing: b.steps[2].doing,
          found: fill(b.steps[2].found, { n: w.num(waitCount), wait: w.name(waiting.name) }),
        },
      ],
      say: fill(b.say, {
        name: w.name(under.name),
        p: w.num(under.booked),
        avg: w.num(OWNER_WEEK.academyBooked),
        wait: w.name(waiting.name),
        families: waitFamilies,
      }),
      blockRows: OWNER_BRANCHES.length,
      action: b.action,
      title: fill(b.action.title, {
        places: w.count(b.places, waitCount),
        name: w.name(under.name),
      }),
      meta: fill(b.action.meta, { wait: w.name(waiting.name) }),
      done: fill(b.action.done, { families: waitFamilies }),
      toast: fill(b.action.toast, { families: waitFamilies }),
    },
  };
}

/* ------------------------------------------------------------------ the script */

interface Frame {
  /** Characters of the question typed into the composer. */
  typed: number;
  sent: boolean;
  /** The question has landed in the conversation. */
  asked: boolean;
  stepsShown: number;
  stepsDone: number;
  /** Words of the answer shown. */
  words: number;
  block: boolean;
  action: boolean;
}

const STEP_COUNT = 3;

/**
 * The prototype's timing: a 380 ms lead, the question at 30 ms a character, a 220 ms rest and the
 * send (140 ms), 280 ms to the first step, each step 640 ms working and 150 ms rest, the answer at
 * 44 ms a word, the block (its rows staggered 45 ms), then the card. `delays[k]` is the wait before
 * frame k; the last entry is the rest before the script reports done.
 */
function buildScript(chars: number, words: number, blockRows: number) {
  let f: Frame = {
    typed: 0,
    sent: false,
    asked: false,
    stepsShown: 0,
    stepsDone: 0,
    words: 0,
    block: false,
    action: false,
  };
  const frames: Frame[] = [f];
  const delays: number[] = [0];
  const push = (ms: number, patch: Partial<Frame>) => {
    f = { ...f, ...patch };
    frames.push(f);
    delays.push(ms);
  };
  for (let c = 1; c <= chars; c++) push(c === 1 ? 380 : 30, { typed: c });
  push(220, { sent: true });
  push(140, { typed: 0, sent: false, asked: true });
  push(280, { stepsShown: 1 });
  for (let s = 1; s <= STEP_COUNT; s++) {
    push(640, { stepsDone: s });
    if (s < STEP_COUNT) push(150, { stepsShown: s + 1 });
  }
  for (let i = 1; i <= words; i++) push(i === 1 ? 150 : 44, { words: i });
  push(220, { block: true });
  push(Math.max(260, blockRows * 45 + 220), { action: true });
  delays.push(300);
  return { frames, delays, end: frames.length };
}

/** State that starts again with each run of the script. */
function useRunState<T>(run: string, initial: T): [T, (value: T) => void] {
  const [s, setS] = useState({ run, value: initial });
  const value = s.run === run ? s.value : initial;
  const set = useCallback((v: T) => setS({ run, value: v }), [run]);
  return [value, set];
}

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

const NAV_ICONS = [
  <path d="M2.5 7.5L8 3l5.5 4.5V13h-11z" key="home" strokeLinejoin="round" />,
  <g key="people">
    <circle cx="6" cy="5.5" r="2.2" />
    <path d="M2 13c0-2.3 1.8-3.8 4-3.8s4 1.5 4 3.8" />
    <circle cx="11.5" cy="6.5" r="1.7" />
  </g>,
  <g key="schedule">
    <rect height="10" rx="1.5" width="11" x="2.5" y="3.5" />
    <path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" />
  </g>,
  <g key="money">
    <rect height="8.5" rx="1.5" width="12" x="2" y="4" />
    <circle cx="8" cy="8.2" r="1.8" />
  </g>,
  <path d="M3 13V9M6.5 13V5M10 13V7.5M13.5 13V3.5" key="reports" strokeLinecap="round" />,
  <g key="settings">
    <circle cx="8" cy="8" r="2.2" />
    <path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M3.6 12.4L5 11M11 5l1.4-1.4" />
  </g>,
];
/** The Money page is the one shown. */
const NAV_ON = 3;

/** A draft with its merge fields (`{guardian}`) shown as tokens, never filled. */
function draftParts(draft: string) {
  return draft.split(/(\{\w+\})/g).map((part, i) =>
    /^\{\w+\}$/.test(part) ? (
      <bdi className="aiso-tok" dir="ltr" key={i}>
        {part}
      </bdi>
    ) : (
      part
    ),
  );
}

/* ------------------------------------------------------------------ the demo */

export function OwnerDemo({
  playing,
  reduced,
  round,
  skip,
  locale,
  copy: words,
  onDone,
  markChange,
}: DemoProps) {
  const copy = words.owner;
  const meta = LOCALE_META[locale];
  const w = useMemo(() => wording(locale, words.words), [locale, words.words]);
  const all = useMemo(() => answers(copy, w), [copy, w]);

  const [chip, setChip] = useState<Chip>("unpaid");
  const a = all[chip];
  const questionChars = useMemo(() => Array.from(a.question), [a.question]);
  const sayWords = useMemo(() => a.say.split(" "), [a.say]);
  const script = useMemo(
    () => buildScript(questionChars.length, sayWords.length, a.blockRows),
    [questionChars.length, sayWords.length, a.blockRows],
  );

  /* The run: the shell's round, plus a restart from a chip. */
  const [restarts, setRestarts] = useState(0);
  const run = `${round}.${restarts}`;
  const [pos, setPos] = useRunState(run, 0);
  /** A chip pressed while held answers at once: the run it started is shown finished. */
  const [jumped, setJumped] = useState<string | null>(null);
  const finished = reduced || skip || jumped === run || pos >= script.end;
  const frame = finished ? script.frames[script.end - 1]! : script.frames[pos]!;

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

  const ask = (next: Chip) => {
    const nextRun = `${round}.${restarts + 1}`;
    setChip(next);
    setRestarts(restarts + 1);
    // held (hover, focus) or after the answer: the answer is there at once
    if (!playing) setJumped(nextRun);
  };

  /* Things the person does, which a new run clears. */
  const [decision, setDecision] = useRunState<"yes" | "no" | null>(run, null);
  const [editing, setEditing] = useRunState(run, false);

  const thinking = frame.asked && frame.stepsDone < STEP_COUNT && !finished;
  const streaming = frame.words > 0 && frame.words < sayWords.length;
  const lit = chip === "unpaid" && frame.stepsDone >= STEP_COUNT;

  /* The log follows the newest line (what is shown: the frame, the chip and the decision). */
  const logRef = useRef<HTMLDivElement>(null);
  const shown = `${chip}.${finished ? "end" : pos}.${decision ?? ""}`;
  useEffect(() => {
    const log = logRef.current;
    if (log && shown) log.scrollTop = log.scrollHeight;
  }, [shown]);

  const cardRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<HTMLDivElement>(null);
  const decide = (d: "yes" | "no") => {
    const hadFocus = !!cardRef.current?.contains(document.activeElement);
    setEditing(false);
    setDecision(d);
    if (hadFocus) requestAnimationFrame(() => doneRef.current?.focus({ preventScroll: true }));
  };
  const toggleEdit = () => {
    const on = !editing;
    setEditing(on);
    if (on) requestAnimationFrame(() => draftRef.current?.focus());
  };

  const overdueNote = w.count(copy.frame.overdueNote, OWNER_OVERDUE.length);
  const academy = w.name(OWNER_ACADEMY);

  return (
    <div
      className="aiso"
      data-held={playing || reduced ? undefined : ""}
      data-settled={reduced ? "" : undefined}
      dir={meta.dir}
      lang={meta.htmlLang}
    >
      <div aria-label={copy.frame.label} className="aiso-console" role="group">
        <div className="aiso-top">
          <span className="aiso-logo" dir="ltr">
            <span aria-hidden="true" className="aiso-bars">
              <i />
              <i />
              <i />
            </span>
            {/* words-ok: the brand name in the console mock, never translated */}
            ACADEMORIX
          </span>
          <span aria-hidden="true" className="aiso-sep" />
          <span className="aiso-academy">{academy}</span>
          <span className="aiso-scope">{copy.frame.scope}</span>
          <span aria-hidden="true" className="aiso-search">
            <span>{copy.frame.search}</span>
            <span className="aiso-mono" dir="ltr">
              {copy.frame.searchKey}
            </span>
          </span>
          <span aria-label={copy.frame.signedIn} className="aiso-av" role="img">
            {OWNER_INITIALS}
          </span>
        </div>

        <div className="aiso-body">
          <nav aria-hidden="true" className="aiso-nav">
            {copy.frame.nav.map((label, i) => (
              <span data-on={i === NAV_ON ? "" : undefined} key={label}>
                <svg fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 16 16">
                  {NAV_ICONS[i]}
                </svg>
                {label}
              </span>
            ))}
          </nav>

          <div className="aiso-main">
            <div className="aiso-h">
              <h3>{copy.frame.page}</h3>
              <span>{copy.frame.period}</span>
            </div>
            <div className="aiso-kpis">
              <div className="aiso-kpi">
                <small>{copy.frame.collected}</small>
                <CountUp
                  as="b"
                  className="aiso-mono"
                  format={money}
                  value={OWNER_KPIS.collectedMinor}
                />
              </div>
              <div className="aiso-kpi">
                <small>
                  {copy.frame.overdue} <em>· {overdueNote}</em>
                </small>
                <CountUp as="b" className="aiso-mono" format={money} value={overdueTotalMinor()} />
              </div>
              <div className="aiso-kpi">
                <small>{copy.frame.due}</small>
                <CountUp
                  as="b"
                  className="aiso-mono"
                  format={money}
                  value={OWNER_KPIS.dueThisWeekMinor}
                />
              </div>
            </div>
            <div aria-label={copy.frame.table.label} className="aiso-tbl" role="table">
              <div className="aiso-tr is-head" role="row">
                <span role="columnheader">{copy.frame.table.family}</span>
                <span role="columnheader">{copy.frame.table.athlete}</span>
                <span role="columnheader">{copy.frame.table.amount}</span>
                <span role="columnheader">{copy.frame.table.status}</span>
              </div>
              {OWNER_INVOICES.map((inv) => {
                const late = inv.status === "overdue";
                return (
                  <div
                    className="aiso-tr"
                    data-hit={late && lit ? "" : undefined}
                    key={inv.family}
                    role="row"
                  >
                    <span role="cell">{w.name(inv.family)}</span>
                    <span role="cell">
                      {fill(copy.frame.athleteLine, {
                        name: w.name(inv.athlete),
                        age: fill(copy.frame.age, { n: w.num(inv.age) }),
                      })}
                    </span>
                    <span className="aiso-mono" role="cell">
                      {amount(inv.amountMinor)}
                    </span>
                    <span role="cell">
                      <span className={late ? "aiso-pill is-late" : "aiso-pill is-ok"}>
                        {late ? copy.frame.table.overdue : copy.frame.table.paid}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <aside aria-label={copy.panel.label} className="aiso-sk">
            <div className="aiso-sk-head">
              <span className="aiso-mark">
                <AiMark className="size-4" working={thinking} />
              </span>
              <div className="aiso-sk-ti">
                <b>{copy.panel.name}</b>
                <span>
                  {fill(copy.panel.sub, {
                    branches: w.count(copy.branch.branches, OWNER_BRANCHES.length),
                  })}
                </span>
              </div>
            </div>

            <div aria-label={copy.panel.log} className="aiso-log" ref={logRef} tabIndex={0}>
              <p className="aiso-greet">
                {fill(copy.panel.greet, {
                  branches: w.count(copy.branch.branches, OWNER_BRANCHES.length),
                })}
              </p>
              {frame.asked ? <div className="aiso-user aiso-arr">{a.question}</div> : null}
              {frame.stepsShown > 0 ? (
                <div aria-label={copy.panel.steps} className="aiso-steps aiso-arr" role="list">
                  {a.steps.slice(0, frame.stepsShown).map((st, i) => {
                    const done = i < frame.stepsDone;
                    return (
                      <div
                        className="aiso-step aiso-arr"
                        data-done={done ? "" : undefined}
                        key={st.doing}
                        role="listitem"
                      >
                        <span aria-hidden="true" className="aiso-st-ico">
                          {done ? (
                            <span className="aiso-tick">{CHECK}</span>
                          ) : (
                            <span className="aiso-spin" />
                          )}
                        </span>
                        <span className="aiso-st-t">
                          {st.doing}
                          {done ? "" : copy.running}
                        </span>
                        <span className="aiso-st-r aiso-mono">{done ? st.found : ""}</span>
                      </div>
                    );
                  })}
                </div>
              ) : null}
              {frame.words > 0 ? (
                <p className="aiso-say aiso-arr" data-streaming={streaming ? "" : undefined}>
                  {sayWords.slice(0, frame.words).join(" ")}
                </p>
              ) : null}
              {frame.block ? (
                chip === "unpaid" ? (
                  <OverdueBlock copy={copy} w={w} />
                ) : (
                  <BranchBlock copy={copy} w={w} />
                )
              ) : null}
              {frame.action ? (
                <div
                  aria-label={a.title}
                  className="aiso-act aiso-arr"
                  data-decided={decision ?? undefined}
                  ref={cardRef}
                  role="group"
                >
                  <div className="aiso-act-h">
                    <span aria-hidden="true" className="aiso-mark is-xs">
                      <AiMark className="size-3" />
                    </span>
                    <span className="aiso-yes-chip">{copy.card.needsYes}</span>
                  </div>
                  <div className="aiso-act-t">{a.title}</div>
                  <div className="aiso-act-m">{a.meta}</div>
                  <div
                    aria-label={copy.card.draftLabel}
                    className="aiso-act-p"
                    contentEditable={editing && !decision ? true : undefined}
                    data-editing={editing && !decision ? "" : undefined}
                    key={`${run}.${chip}`}
                    ref={draftRef}
                    role={editing && !decision ? "textbox" : undefined}
                    aria-multiline={editing && !decision ? true : undefined}
                    suppressContentEditableWarning
                  >
                    {draftParts(a.action.draft)}
                  </div>
                  {decision ? (
                    <div className="aiso-act-done" ref={doneRef} tabIndex={-1}>
                      {decision === "yes" ? <span className="aiso-tick is-s">{CHECK}</span> : null}
                      <span>{decision === "yes" ? a.done : copy.card.kept}</span>
                    </div>
                  ) : (
                    <>
                      <div className="aiso-act-b">
                        <button
                          className="aiso-btn is-primary ld-press"
                          type="button"
                          onClick={() => decide("yes")}
                        >
                          {a.action.yes}
                        </button>
                        <button
                          aria-pressed={editing}
                          className="aiso-btn is-secondary ld-press"
                          type="button"
                          onClick={toggleEdit}
                        >
                          {editing ? copy.card.doneEditing : copy.card.edit}
                        </button>
                        <button
                          className="aiso-btn is-ghost ld-press"
                          type="button"
                          onClick={() => decide("no")}
                        >
                          {copy.card.notNow}
                        </button>
                      </div>
                      <p className="aiso-act-f">{copy.card.foot}</p>
                    </>
                  )}
                </div>
              ) : null}
            </div>

            <div className="aiso-sk-foot">
              <div aria-label={copy.panel.chips} className="aiso-chips" role="group">
                {CHIPS.map((c) => (
                  <button
                    aria-pressed={chip === c}
                    className="aiso-chip ld-press"
                    key={c}
                    type="button"
                    onClick={() => ask(c)}
                  >
                    {all[c].question}
                  </button>
                ))}
              </div>
              <div
                aria-hidden="true"
                className="aiso-composer"
                data-sent={frame.sent ? "" : undefined}
                data-typing={frame.typed > 0 ? "" : undefined}
              >
                {frame.typed > 0 ? (
                  <span className="aiso-cmp-text">
                    {questionChars.slice(0, frame.typed).join("")}
                  </span>
                ) : (
                  <span className="aiso-cmp-ph">{copy.panel.placeholder}</span>
                )}
                <span className="aiso-cmp-send">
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
      </div>

      <div aria-live="polite" className="aiso-toast-slot" role="status">
        {decision === "yes" ? (
          <div className="aiso-toast" key={run}>
            <span aria-hidden="true" className="aiso-toast-i">
              {CHECK}
            </span>
            {a.toast}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ result blocks */

function OverdueBlock({ copy, w }: { copy: OwnerCopy; w: ReturnType<typeof wording> }) {
  const b = copy.unpaid.block;
  return (
    <div aria-label={b.label} className="aiso-blk aiso-arr" role="table">
      <div className="aiso-blk-h" role="row">
        <span role="columnheader">{b.title}</span>
        <span className="aiso-mono" role="columnheader">
          {w.count(b.families, OWNER_OVERDUE.length)}
        </span>
      </div>
      {OWNER_OVERDUE.map((row, i) => (
        <div
          className="aiso-li aiso-stg"
          key={row.family}
          role="row"
          style={{ "--i": i } as CSSProperties}
        >
          <span role="cell">{w.name(row.family)}</span>
          <span
            className="aiso-dd"
            data-late={row.daysLate > OWNER_LATE_AFTER_DAYS ? "" : undefined}
            role="cell"
          >
            {w.count(b.daysLate, row.daysLate)}
          </span>
          <span className="aiso-aa" role="cell">
            {money(row.amountMinor)}
          </span>
        </div>
      ))}
      <div
        className="aiso-li is-total aiso-stg"
        role="row"
        style={{ "--i": OWNER_OVERDUE.length } as CSSProperties}
      >
        <span role="cell">{b.total}</span>
        <span role="cell" />
        <span className="aiso-aa" role="cell">
          {money(overdueTotalMinor())}
        </span>
      </div>
    </div>
  );
}

function BranchBlock({ copy, w }: { copy: OwnerCopy; w: ReturnType<typeof wording> }) {
  const b = copy.branch.block;
  return (
    <div aria-label={b.label} className="aiso-blk aiso-arr" role="group">
      <div className="aiso-blk-h">
        <span>{b.title}</span>
        <span className="aiso-mono">{b.unit}</span>
      </div>
      {OWNER_BRANCHES.map((br, i) => {
        const low = br.booked < OWNER_UNDER_BOOKED;
        const note =
          br.note === "waiting"
            ? fill(b.waiting, { n: w.num(br.waiting ?? 0) })
            : br.note === "under"
              ? b.under
              : b.healthy;
        return (
          <div
            className="aiso-br aiso-stg"
            data-low={low ? "" : undefined}
            key={br.name}
            style={{ "--i": i, "--p": br.booked / 100 } as CSSProperties}
          >
            <span className="aiso-br-n">
              {w.name(br.name)}
              <small>{note}</small>
            </span>
            <span aria-hidden="true" className="aiso-br-t">
              <span className="aiso-br-f" />
            </span>
            <span className="aiso-br-v">{`${w.num(br.booked)}%`}</span>
          </div>
        );
      })}
    </div>
  );
}
