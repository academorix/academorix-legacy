/**
 * Payroll and WPS (`/pricing/add-ons/payroll-wps`): the reference page of the add-on type (boards
 * LandAddOnDetailP1 / P2 and the three phone parts). Its own parts:
 *
 *   PayrollHero    paper stage with the brand tick rows; four payslips fan out of one pile and the
 *                  "WPS file ready" stamp presses in, 14 rolling up. Loops while on screen, resting
 *                  between plays (`LoopStage`; the number rolls once).
 *   PayrollRun     the lime stage, "One pay run, four moves": a pay run card rides a four-station
 *                  track (across on desktop, down on a phone), the track fills, each station turns on
 *                  as the card reaches it, the state chip changes, the audit card appears under
 *                  Exported. Loops while on screen (`LoopStage` on the flow, scoped to the section so
 *                  the audit card plays with it), resting on Paid between plays.
 *   PayrollLedger  the November ledger with masked bank lines and the earlier runs. Does not move.
 *                  A picture that answers a press (ui.md "Frames", `kit/example-picture`): a
 *                  person's name opens their pay line in the picture's drawer, an earlier run opens
 *                  its run; local state only, closed again after 20 s untouched.
 *
 * The shared parts (needs, price by plan, questions, related, the closing band) are in `../shared`.
 * All CSS is `src/styles/land/addons.css`, prefixed `.ao-pw-`; the motion rules there start from
 * `[data-in]` (the kit's runtime sets it once, when the section is in view; `LoopStage` replays the
 * demos while they are on screen, ui.md 5g.11 "In view") and only exist while
 * `html[data-motion-ready]` is set, so reduced motion, no JavaScript and the first paint show the
 * settled end state. Read `../README.md` for the pattern.
 */
import { Check, Lock, ShieldCheck } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type {
  AoPayrollHeroSection,
  AoPayrollLedgerSection,
  AoPayrollRunSection,
} from "@/src/constants/marketing/content";

import { Head, Status } from "#components/land/kit/base";
import { demoPeople } from "#components/land/kit/demo-people";
import { ExampleRow } from "#components/land/kit/example-controls";
import { ExamplePicture } from "#components/land/kit/example-picture";
import { LandPerson } from "#components/land/kit/land-person";
import { LoopStage } from "#components/land/kit/loop-stage";
import { Roll } from "#components/land/kit/motion";
import type { SectionProps } from "#components/land/sections/types";
import { AddOnHeroShell } from "../shared/hero";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/** The fan's angles, front card first (the board's --a values). */
const ANGLES = [-2, 12, 26, 40];

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

export function PayrollHero({ section: s, site }: SectionProps<AoPayrollHeroSection>) {
  const count = s.stamp.people;
  return (
    <AddOnHeroShell bg={<span className="ao-pw-ticks" />} section={s} site={site}>
      <LoopStage aria-label={s.alt} className="ao-pw-fanbox" every={5500} role="img">
        <div aria-hidden="true" className="contents">
          {s.payslips.map((p, i) => (
            <div
              className="ao-pw-slip"
              key={p.name}
              style={
                {
                  "--a": `${ANGLES[i] ?? 0}`,
                  "--i": i,
                  "--back": s.payslips.length - 1 - i,
                  zIndex: 5 - i,
                } as Vars
              }
            >
              <div className="ao-pw-sh">
                <span>
                  <b>{p.name}</b>
                  <small>{p.role}</small>
                </span>
                <span className="ao-pw-net">{p.net}</span>
              </div>
              <div className="ao-pw-sb">
                <span className="ao-pw-per">{p.period}</span>
                {p.lines.map((l) => (
                  <span className={cn("ao-pw-l", l.total && "ao-pw-t")} key={l.label}>
                    <span>{l.label}</span>
                    <span>{l.value}</span>
                  </span>
                ))}
                <span className="ao-pw-bank">
                  <Lock aria-hidden="true" />
                  <span>
                    <b>{p.bank}</b>
                    <small>{p.mol}</small>
                  </span>
                </span>
              </div>
            </div>
          ))}
          <div className="ao-pw-stamp">
            <b>
              <Check aria-hidden="true" />
              {s.stamp.title}
            </b>
            <span>
              <Roll delay={1400} value={String(count)} /> {s.stamp.text}
            </span>
          </div>
        </div>
      </LoopStage>
    </AddOnHeroShell>
  );
}

/* ─── the pay run ───────────────────────────────────────────────────────────────────────── */

/** The run card at one station: its id, state chip, title, people and net, masked bank line. */
function RunFace({
  run,
  state,
  ghost,
}: {
  run: AoPayrollRunSection["run"];
  state: string;
  ghost?: boolean;
}) {
  return (
    <>
      <span className="ao-pw-r1">
        <span className="ao-pw-id">{run.id}</span>
        <span className={cn("ao-pw-chip", ghost && "ao-pw-chip-g")}>{state}</span>
      </span>
      <b className="ao-pw-t1">{run.title}</b>
      <span className="ao-pw-mu">
        {run.people} {run.peopleWord} · {run.net} {run.netWord}
      </span>
      <span className="ao-pw-bk">
        <Lock aria-hidden="true" />
        {run.bankLine}
      </span>
    </>
  );
}

export function PayrollRun({ section: s }: SectionProps<AoPayrollRunSection>) {
  const id = `${s._key}-h`;
  const last = s.moves.length - 1;
  return (
    <section
      aria-labelledby={id}
      className="ao-pw-volt"
      data-ld-stage=""
      data-motion="mark"
      id={s.anchor ?? "how"}
    >
      <div className="ld-wrap">
        <Head eyebrow={s.label} id={id} mark={s.titleMark} title={s.title ?? ""} />
        <LoopStage className="ao-pw-flow" every={7000} scope=".ao-pw-volt">
          <div aria-label={s.alt} className="ao-pw-rail" role="img">
            <div aria-hidden="true" className="contents">
              {/* The run at each station before it gets there: a dashed place for it. */}
              {s.moves.slice(0, last).map((m, i) => (
                <div className="ao-pw-ghost" key={m.step} style={{ "--k": i } as Vars}>
                  <RunFace ghost run={s.run} state={m.step} />
                </div>
              ))}
              <div className="ao-pw-run dark">
                <span className="ao-pw-r1">
                  <span className="ao-pw-id">{s.run.id}</span>
                  <span className="ao-pw-chips">
                    {s.moves.map((m, i) => (
                      <span
                        className={cn("ao-pw-st", i === last && "ao-pw-st-paid")}
                        key={m.step}
                        style={{ "--k": i } as Vars}
                      >
                        {i === last ? <Check aria-hidden="true" /> : null}
                        {m.step}
                      </span>
                    ))}
                  </span>
                </span>
                <b className="ao-pw-t1">{s.run.title}</b>
                <span className="ao-pw-mu">
                  <Roll value={String(s.run.people)} /> {s.run.peopleWord} · {s.run.net}{" "}
                  {s.run.netWord}
                </span>
                <span className="ao-pw-bk">
                  <Lock aria-hidden="true" />
                  {s.run.bankLine}
                </span>
                <span className="ao-pw-mu">{s.run.payslip}</span>
              </div>
              <div className="ao-pw-track">
                <span className="ao-pw-line" />
                <span className="ao-pw-fill" />
                {s.moves.map((m, i) => (
                  <span className="ao-pw-node" key={m.step} style={{ "--k": i } as Vars}>
                    <Check aria-hidden="true" />
                  </span>
                ))}
              </div>
            </div>
          </div>
          <ol className="ao-pw-stations">
            {s.moves.map((m, i) => (
              <li key={m.step} style={{ "--k": i } as Vars}>
                <span className="ao-pw-mv">{m.move}</span>
                <h3>{m.step}</h3>
                <span className="ao-pw-wh">{m.who}</span>
                <p>{m.text}</p>
              </li>
            ))}
          </ol>
        </LoopStage>
        <div aria-label={s.auditAlt} className="ao-pw-audit dark" role="group">
          <span className="ao-pw-au-l">
            <span className="ao-pw-au-hd">
              <b>{s.audit.title}</b>
              <span>{s.audit.meta}</span>
            </span>
            <dl className="ao-pw-au-rs">
              <dt>{s.audit.fileLabel}</dt>
              <dd>{s.audit.file}</dd>
              <dt>{s.audit.reasonLabel}</dt>
              <dd>{s.audit.reason}</dd>
            </dl>
          </span>
          <span className="ao-pw-au-n">
            <ShieldCheck aria-hidden="true" />
            <span>{s.audit.note}</span>
          </span>
        </div>
      </div>
    </section>
  );
}

/* ─── the ledger ────────────────────────────────────────────────────────────────────────── */

export function PayrollLedger({ section: s }: SectionProps<AoPayrollLedgerSection>) {
  const id = `${s._key}-h`;
  const c = s.columns;
  const faceOf = demoPeople(
    "payroll-wps",
    s.rows.map((r) => r.name),
  );
  return (
    <section aria-labelledby={id} className="ld-sec ao-sec ao-pw-sec" id={s.anchor ?? "payslips"}>
      <div className="ld-wrap">
        <div className="ao-pw-lhead">
          <Head eyebrow={s.label} id={id} mark={s.titleMark} title={s.title ?? ""} />
          <div>
            <p className="ld-lead text-muted">{s.body}</p>
            <ul className="ld-checks">
              {s.checks.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        </div>
        <ExamplePicture className="rounded-(--radius-lg)" label={s.alt}>
          <div className="ao-pw-ledger">
            <table>
              <caption className="sr-only">{s.alt}</caption>
              <thead>
                <tr>
                  <th scope="col">{c.person}</th>
                  <th className="r c-base" scope="col">
                    {c.base}
                  </th>
                  <th className="r c-sess" scope="col">
                    {c.session}
                  </th>
                  <th className="r c-ded" scope="col">
                    {c.deductions}
                  </th>
                  <th className="r" scope="col">
                    {c.net}
                  </th>
                  <th className="c-bank" scope="col">
                    {c.bank}
                  </th>
                </tr>
              </thead>
              <tbody>
                {s.rows.map((r) => (
                  <tr key={r.name}>
                    <th scope="row">
                      <ExampleRow
                        className="who rounded-(--radius)"
                        detail={
                          <>
                            <p className="text-muted">{r.role}</p>
                            <dl>
                              <dt>{c.base}</dt>
                              <dd>{r.base}</dd>
                              <dt>{c.session}</dt>
                              <dd>
                                {r.session}
                                {r.sessionNote ? <small>{r.sessionNote}</small> : null}
                              </dd>
                              <dt>{c.deductions}</dt>
                              <dd>{r.deductions}</dd>
                              <dt>{c.net}</dt>
                              <dd>
                                <b>{r.net}</b>
                              </dd>
                              <dt>{c.bank}</dt>
                              <dd>
                                <span className="font-mono">{r.bank}</span>
                                <small className="block text-muted">{r.mol}</small>
                              </dd>
                            </dl>
                          </>
                        }
                        style={{ margin: "-6px -8px", padding: "6px 8px" }}
                        title={r.name}
                      >
                        <LandPerson
                          className="ao-pw-av"
                          decorative
                          demoId={faceOf(r.name)}
                          name={r.name}
                        />
                        <span>
                          <b>{r.name}</b>
                          <small>{r.role}</small>
                        </span>
                      </ExampleRow>
                    </th>
                    <td className="r c-base">{r.base}</td>
                    <td className="r c-sess">
                      {r.session}
                      {r.sessionNote ? <small>{r.sessionNote}</small> : null}
                    </td>
                    <td className="r c-ded">{r.deductions}</td>
                    <td className="r">
                      <b>{r.net}</b>
                    </td>
                    <td className="c-bank">
                      <span className="mono">{r.bank}</span>
                      <small>{r.mol}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">
                    {s.total.label}
                    <small>{s.total.note}</small>
                  </th>
                  <td className="c-base" />
                  <td className="c-sess" />
                  <td className="r c-ded">{s.total.deductions}</td>
                  <td className="r">{s.total.net}</td>
                  <td className="c-bank">
                    <small>{s.total.gross}</small>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <ul className="ao-pw-runs">
            {s.runs.map((r) => (
              <li key={r.id}>
                <ExampleRow
                  className="flex flex-col gap-1 rounded-[inherit]"
                  detail={
                    <>
                      <Status kind="ok">{r.paid}</Status>
                      <dl>
                        <dt>{c.net}</dt>
                        <dd>
                          <b>{r.net}</b>
                        </dd>
                      </dl>
                      <p>{r.period}</p>
                      <p className="font-mono">{r.file}</p>
                    </>
                  }
                  style={{ margin: "-14px -18px", padding: "14px 18px" }}
                  title={r.id}
                >
                  <span className="a">
                    <span className="id">{r.id}</span>
                    <Status kind="ok">{r.paid}</Status>
                  </span>
                  <span className="n">{r.net}</span>
                  <small>{r.period}</small>
                  <small>{r.file}</small>
                </ExampleRow>
              </li>
            ))}
          </ul>
        </ExamplePicture>
      </div>
    </section>
  );
}
