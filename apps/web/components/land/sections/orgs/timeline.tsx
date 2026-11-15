/**
 * "From sign-up to live" (`entTimeline`, LandEnterpriseP1 / PhoneP1–P2): the set-up steps as the
 * product runs them in set-up mode (solid lime bars that overlap) beside the same steps with
 * separate tools (dotted lines, one after another), then the readiness check that opens the academy.
 * A drawing of product facts, illustrative with no time scale, and labelled so. Wide screens draw
 * one chart (step · track · what the product does); narrower ones a list of steps, each with its
 * own small track. Both are decided by CSS, so nothing moves after the first paint.
 */
import { ChartLine, CircleCheck } from "@gravity-ui/icons";
import type { CSSProperties } from "react";

import { Icon } from "../../brand/icon";
import type { EntTimelineSection, EntTimelineStep } from "@/lib/marketing/content";

import type { SectionProps } from "../types";
import { EntLabel, EntSec } from "./parts";

const at = (start: number, width?: number): CSSProperties =>
  ({ "--s": `${start}%`, ...(width === undefined ? {} : { "--w": `${width}%` }) }) as CSSProperties;

/** The bars of one step on its track. */
function Bars({ step }: { step: EntTimelineStep }) {
  return (
    <>
      <i className="en-bar-a" style={at(step.withStart, step.withWidth)} />
      {step.apartNote ? (
        <span className="en-bar-none" style={at(step.apartStart ?? step.withStart + 2)}>
          {step.apartNote}
        </span>
      ) : step.apartStart !== undefined && step.apartWidth !== undefined ? (
        <i className="en-bar-t" style={at(step.apartStart, step.apartWidth)} />
      ) : null}
    </>
  );
}

function GoLive({ go }: { go: EntTimelineSection["goLive"] }) {
  return (
    <>
      <span className="en-go" style={at(go.checkAt)}>
        <CircleCheck aria-hidden="true" />
        {go.check}
      </span>
      <span className="en-go en-go-live" style={at(go.liveAt)}>
        {go.live}
      </span>
    </>
  );
}

/** The thin lines where each phase starts, behind the bars. */
function Ticks({ phases }: { phases: EntTimelineSection["phases"] }) {
  return (
    <>
      {phases
        .filter((p) => p.at > 0)
        .map((p) => (
          <i key={p.label} className="en-tick" style={at(p.at)} />
        ))}
    </>
  );
}

export function EntTimeline({ section }: SectionProps<EntTimelineSection>) {
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  const { goLive: go } = section;
  return (
    <EntSec id={id} labelledBy={headingId}>
      <div className="en-chart-h">
        <div className="en-head">
          <EntLabel label={section.label} />
          <h2 className="ld-h2" id={headingId}>
            {section.title}
          </h2>
          {section.lede ? <p className="ld-lead en-lead">{section.lede}</p> : null}
        </div>
        <ul aria-label={section.legend.label} className="en-legend">
          <li>
            <i aria-hidden="true" className="en-key-a" />
            {section.legend.with}
          </li>
          <li>
            <i aria-hidden="true" className="en-key-t" />
            {section.legend.apart}
          </li>
        </ul>
      </div>

      <p className="sr-only">{section.chartLabel}</p>

      {/* wide screens: the chart (the tracks are drawings; the sentence above says them) */}
      <div className="en-chart">
        <div aria-hidden="true" className="en-ch">
          {section.columns.step}
        </div>
        <div aria-hidden="true" className="en-phases">
          {section.phases.map((p) => (
            <span key={p.label} style={{ "--x": `${p.at}%` } as CSSProperties}>
              {p.label}
            </span>
          ))}
        </div>
        <div aria-hidden="true" className="en-ch">
          {section.columns.does}
        </div>
        {section.steps.map((step) => (
          <div key={step.label} className="contents">
            <div className="en-lab">
              <Icon name={step.icon} />
              {step.label}
            </div>
            <div aria-hidden="true" className="en-track">
              <Ticks phases={section.phases} />
              <Bars step={step} />
            </div>
            <div className="en-note">{step.note}</div>
          </div>
        ))}
        <div className="contents">
          <div className="en-lab">
            <Icon name={go.icon} />
            {go.label}
          </div>
          <div aria-hidden="true" className="en-track">
            <Ticks phases={section.phases} />
            <GoLive go={go} />
          </div>
          <div className="en-note">{go.note}</div>
        </div>
      </div>

      {/* phones and tablets: one step after another */}
      <div className="en-steps-wrap">
        <ol className="en-steps">
          {section.steps.map((step) => (
            <li key={step.label} className="en-step">
              <span className="en-lab">
                <Icon name={step.icon} />
                {step.label}
              </span>
              <span aria-hidden="true" className="en-track">
                <Bars step={step} />
              </span>
              <p>{step.note}</p>
            </li>
          ))}
          <li className="en-step">
            <span className="en-lab">
              <Icon name={go.icon} />
              {go.label}
            </span>
            <span aria-hidden="true" className="en-track en-track-go">
              <GoLive go={go} />
            </span>
            <p>{go.note}</p>
          </li>
        </ol>
      </div>

      <div className="en-foot">
        <span className="ld-st en-sample">
          <ChartLine aria-hidden="true" />
          {section.sample}
        </span>
        <span className="ld-small text-muted">{section.footnote}</span>
      </div>
    </EntSec>
  );
}
