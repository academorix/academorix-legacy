"use client";

/**
 * A playbook's interactive guide (board LandPlaybook): the actions (continue where you stopped,
 * print), "Your progress" with the steps on a line, then the rail (ring, steps, print) beside the
 * steps with their ticks. Ticks are saved in this browser only (`localStorage`, one key per
 * playbook); nothing is sent anywhere, and Reset clears them. The page renders with nothing ticked
 * and the saved ticks arrive after; every box keeps its size, so nothing moves.
 */
import { ArrowRight, Check, CircleCheck, Clock, Printer, ArrowRotateLeft } from "@gravity-ui/icons";
import { buttonVariants, cn } from "@heroui/styles";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

export interface PlaybookStepView {
  id: string;
  kicker: string;
  title: string;
  /** The step's own words (server-rendered). */
  body: ReactNode;
  tasks: { key: string; node: ReactNode; label: string }[];
  /** The template or Help Centre card at the foot of the step (server-rendered). */
  offer: ReactNode;
  /** "Do this in Academorix": the screen (server-rendered); none for a step without one. */
  side: ReactNode;
  tall?: boolean;
}

export interface PlaybookWords {
  progress: string;
  stepsDone: string;
  tasksDone: string;
  saved: string;
  reset: string;
  start: string;
  continue: string;
  print: string;
  printPlaybook: string;
  done: string;
  inProgress: string;
  todo: string;
  ticksNote: string;
  stepTasks: string;
  stepsLabel: string;
}

const f = (t: string, v: Record<string, string | number>) =>
  t.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m));

const btnCls = (variant: "secondary" | "ghost" | "outline") =>
  cn(
    String(buttonVariants({ variant, size: "lg" })),
    "h-12 gap-2 rounded-(--radius) px-5 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
  );

function read(key: string): Record<string, true> {
  try {
    const v = JSON.parse(window.localStorage.getItem(key) ?? "{}") as unknown;
    return v && typeof v === "object" ? (v as Record<string, true>) : {};
  } catch {
    return {};
  }
}

export function Playbook({
  slug,
  steps,
  words,
  head,
  facts,
}: {
  slug: string;
  steps: PlaybookStepView[];
  words: PlaybookWords;
  /** Breadcrumb, kind, title and lede (server-rendered). */
  head: ReactNode;
  /** The facts table beside the title (server-rendered). */
  facts: ReactNode;
}) {
  const key = `academorix.playbook.${slug}`;
  const [ticks, setTicks] = useState<Record<string, true>>({});

  useEffect(() => {
    setTicks(read(key));
  }, [key]);

  const save = useCallback(
    (next: Record<string, true>) => {
      setTicks(next);
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // storage blocked: the ticks live until the page closes
      }
    },
    [key],
  );

  const toggle = (task: string, on: boolean) => {
    const next = { ...ticks };
    if (on) next[task] = true;
    else delete next[task];
    save(next);
  };

  const view = useMemo(() => {
    let firstOpen = -1;
    const per = steps.map((s, i) => {
      const done = s.tasks.filter((t) => ticks[t.key]).length;
      const complete = s.tasks.length > 0 && done === s.tasks.length;
      if (!complete && firstOpen < 0) firstOpen = i;
      return { done, total: s.tasks.length, complete };
    });
    return { per, firstOpen };
  }, [steps, ticks]);

  const totalTasks = steps.reduce((n, s) => n + s.tasks.length, 0);
  const doneTasks = view.per.reduce((n, p) => n + p.done, 0);
  const doneSteps = view.per.filter((p) => p.complete).length;
  const share = totalTasks ? doneTasks / totalTasks : 0;
  const next = steps[view.firstOpen >= 0 ? view.firstOpen : 0];
  const state = (i: number) =>
    view.per[i]!.complete ? "done" : i === view.firstOpen && view.per[i]!.done > 0 ? "now" : "todo";
  const chip = (i: number) => {
    const p = view.per[i]!;
    const s = state(i);
    if (s === "done")
      return (
        <span className="ld-st ok">
          <CircleCheck aria-hidden="true" />
          {words.done}
        </span>
      );
    if (s === "now")
      return (
        <span className="ld-st new">
          <Clock aria-hidden="true" />
          {f(words.inProgress, { done: p.done, total: p.total })}
        </span>
      );
    return <span className="ld-st">{words.todo}</span>;
  };
  const print = () => window.print();
  const style = {
    ["--rs-done" as string]: share,
    ["--n" as string]: steps.length,
  } as CSSProperties;

  return (
    <div style={style}>
      <header className="rs-phead">
        <div className="ld-wrap">
          <div className="rs-phead-g">
            <div className="flex flex-col items-start gap-5">
              {head}
              <div className="rs-pacts flex flex-wrap gap-2.5">
                {next ? (
                  <a className={btnCls("secondary")} href={`#${next.id}`}>
                    {f(doneTasks ? words.continue : words.start, { step: next.kicker })}
                    <ArrowRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                  </a>
                ) : null}
                <button className={btnCls("outline")} type="button" onClick={print}>
                  <Printer aria-hidden="true" className="size-4" />
                  {words.print}
                </button>
              </div>
            </div>
            {facts}
          </div>
          <section aria-label={words.progress} className="rs-tl rs-print-hide">
            <div className="rs-tl-top">
              <b>{words.progress}</b>
              <span className="rs-meta">
                <b className="text-foreground">
                  {f(words.stepsDone, { done: doneSteps, total: steps.length })}
                </b>
                <i aria-hidden="true" className="rs-dot" />
                {f(words.tasksDone, { done: doneTasks, total: totalTasks })}
              </span>
              <span aria-hidden="true" className="rs-pbarw">
                <i />
              </span>
              <span className="rs-meta">{words.saved}</span>
              <button
                className="inline-flex min-h-9 items-center gap-1.5 rounded-(--radius) px-2 text-sm font-medium text-muted transition-colors hover:bg-surface-secondary hover:text-foreground active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                type="button"
                onClick={() => save({})}
              >
                {/* rtl-physical: a reset arrow is a rotation, not a direction */}
                <ArrowRotateLeft aria-hidden="true" className="size-4" />
                {words.reset}
              </button>
            </div>
            <ol className="rs-tl-row">
              {steps.map((s, i) => (
                <li key={s.id}>
                  <a className="rs-node" data-state={state(i)} href={`#${s.id}`}>
                    <i aria-hidden="true">{state(i) === "done" ? <Check /> : i + 1}</i>
                    <small>{s.kicker}</small>
                    <b>{s.title}</b>
                    {chip(i)}
                  </a>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </header>

      <div className="rs-pbody">
        <div className="ld-wrap rs-pgrid">
          <aside aria-label={words.stepsLabel} className="rs-prail">
            <div className="rs-ring">
              <i aria-hidden="true" />
              <span className="flex flex-col gap-0.5">
                <b>{f(words.tasksDone, { done: doneTasks, total: totalTasks })}</b>
                <span className="ld-small text-muted">
                  {f(words.stepsDone, { done: doneSteps, total: steps.length })}
                </span>
              </span>
            </div>
            <nav aria-label={words.stepsLabel} className="rs-plist">
              {steps.map((s, i) => (
                // states: .rs-plist a, library.css
                <a
                  key={s.id}
                  aria-current={i === view.firstOpen ? "step" : undefined}
                  data-on={view.per[i]!.complete ? "" : undefined}
                  href={`#${s.id}`}
                >
                  <span aria-hidden="true" className="rs-tick">
                    <Check />
                  </span>
                  {s.kicker} · {s.title}
                  <small>
                    {view.per[i]!.done}/{view.per[i]!.total}
                  </small>
                </a>
              ))}
            </nav>
            <button className={btnCls("ghost")} type="button" onClick={print}>
              <Printer aria-hidden="true" className="size-4" />
              {words.printPlaybook}
            </button>
            <p className="rs-saved">
              <Clock aria-hidden="true" />
              {words.ticksNote}
            </p>
          </aside>

          <div className="rs-steps">
            {steps.map((s, i) => (
              <article
                key={s.id}
                aria-labelledby={`${s.id}-h`}
                className={cn("rs-step", !s.side && "solo")}
                id={s.id}
              >
                <div className="rs-step-l">
                  <div className="rs-step-h">
                    <span className="flex flex-wrap items-center gap-2.5">
                      <span className="rs-wk">{s.kicker}</span>
                      {chip(i)}
                    </span>
                    <h3 id={`${s.id}-h`}>{s.title}</h3>
                    {s.body}
                  </div>
                  {s.tasks.length ? (
                    <ul aria-label={f(words.stepTasks, { step: s.kicker })} className="rs-chk">
                      {s.tasks.map((t) => (
                        <li key={t.key}>
                          <label>
                            <input
                              checked={Boolean(ticks[t.key])}
                              type="checkbox"
                              onChange={(e) => toggle(t.key, e.target.checked)}
                            />
                            <span aria-hidden="true" className="rs-tick">
                              <Check />
                            </span>
                            <span>{t.node}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {s.offer}
                </div>
                {s.side ? <div className={cn("rs-step-r", s.tall && "tall")}>{s.side}</div> : null}
              </article>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
