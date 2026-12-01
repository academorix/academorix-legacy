/**
 * "From sign-up to live" (`entTimeline`, LandEnterprise v2 P1 / PhoneP1–P2): one chart in one
 * panel. The phases sit over a coloured strip; the set-up mode phase is tinted down every track;
 * each step has its solid bar (with Academorix, in set-up mode, overlapping) and its dotted line
 * (separate tools, one after another), then the readiness check that opens the academy.
 *
 * Wide screens draw the chart as step · track · what the product does. Phones and tablets draw the
 * same chart on one shared scale, each step a row whose words fold open under it (a native
 * `details`, the first one open). CSS picks the layout, so nothing moves after the first paint.
 * A drawing of product facts, illustrative with no time scale, and labelled so.
 */
import { ChartLine, ChevronDown, CircleCheck } from "@gravity-ui/icons";
import type { CSSProperties } from "react";

import { Icon } from "#components/land/brand/icon";
import { ProviderTile } from "#components/land/kit/provider";
import { PROVIDER_MARKS, type ProviderMark } from "#components/land/kit/provider-marks";
import type { EntTimelineSection, EntTimelineStep } from "@/src/constants/marketing/content";

import type { SectionProps } from "../types";
import { EntLabel, EntSec } from "./parts";

const at = (start: number, width?: number): CSSProperties =>
  ({ "--s": `${start}%`, ...(width === undefined ? {} : { "--w": `${width}%` }) }) as CSSProperties;

/** The bars of one step on its track. */
function Bars({ step }: { step: EntTimelineStep }) {
  return (
    <>
      <i className="a" style={at(step.withStart, step.withWidth)} />
      {step.apartNote ? (
        <span className="t none" style={at(step.apartStart ?? step.withStart + 2)}>
          {step.apartNote}
        </span>
      ) : step.apartStart !== undefined && step.apartWidth !== undefined ? (
        <i className="t" style={at(step.apartStart, step.apartWidth)} />
      ) : null}
    </>
  );
}

function GoLive({ go, phone }: { go: EntTimelineSection["goLive"]; phone?: boolean }) {
  return (
    <>
      <span className="go" style={at(go.checkAt)}>
        <CircleCheck aria-hidden="true" />
        {phone ? (go.checkPhone ?? go.check) : go.check}
      </span>
      <span className="go t2" style={at(go.liveAt)}>
        {go.live}
      </span>
    </>
  );
}

/** A step's words, with the provider's one-colour mark and name where the note says `{provider}`. */
function Note({ step }: { step: EntTimelineStep }) {
  const p = step.provider;
  const i = p ? step.note.indexOf("{provider}") : -1;
  if (!p || i < 0) return step.note;
  const marks = PROVIDER_MARKS as Record<string, ProviderMark | undefined>;
  return (
    <>
      {step.note.slice(0, i)}
      <span className="en-lg">
        <ProviderTile entry={{ name: p.name, mark: marks[p.key] ?? null }} size="xs" />
        {p.name}
      </span>
      {step.note.slice(i + "{provider}".length)}
    </>
  );
}

/** The phases over the track: each name at its place with a line down to the strip. */
function Scale({ phases, className }: { phases: EntTimelineSection["phases"]; className: string }) {
  return (
    <div aria-hidden="true" className={className}>
      {phases.map((p) => (
        <span
          key={p.label}
          className={[p.low ? "lo" : "", p.current ? "on" : ""].join(" ").trim() || undefined}
          style={{ "--x": `${p.at}%` } as CSSProperties}
        >
          {p.label}
        </span>
      ))}
      <span className="en-strip">
        {phases.map((p, i) => {
          const next = phases[i + 1];
          return (
            <i
              key={p.label}
              style={next ? ({ width: `${next.at - p.at}%` } as CSSProperties) : undefined}
            />
          );
        })}
      </span>
    </div>
  );
}

export function EntTimeline({ section }: SectionProps<EntTimelineSection>) {
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  const { goLive: go, phases } = section;
  // The set-up mode phase (the second) is tinted down every track, up to the third.
  const b0 = phases[1]?.at ?? 0;
  const b1 = phases[2]?.at ?? 0;
  const band = {
    "--b0": `${b0}%`,
    "--b1": `${b1}%`,
    "--b0n": b0 / 100,
    "--b1n": b1 / 100,
  } as CSSProperties;
  const legend = (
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
  );
  return (
    <EntSec id={id} labelledBy={headingId}>
      <div className="en-panel" style={band}>
        <div className="en-chart-h">
          <div className="en-head">
            <EntLabel label={section.label} />
            <h2 className="ld-h2" id={headingId}>
              {section.title}
            </h2>
            {section.lede ? <p className="en-lead">{section.lede}</p> : null}
          </div>
          <div className="en-wide-lg">{legend}</div>
        </div>

        <p className="sr-only">{section.chartLabel}</p>

        {/* wide screens: step · track · what the product does */}
        <div className="en-chart">
          <div aria-hidden="true" className="en-ch">
            {section.columns.step}
          </div>
          <Scale className="en-scale" phases={phases} />
          <div aria-hidden="true" className="en-ch">
            {section.columns.does}
          </div>
          {section.steps.map((step, i) => (
            <div key={step.label} className="contents">
              <div className="en-lab">
                <Icon name={step.icon} />
                {step.label}
              </div>
              <div aria-hidden="true" className={i === 0 ? "en-track first" : "en-track"}>
                <Bars step={step} />
              </div>
              <div className="en-note">
                <span>
                  <Note step={step} />
                </span>
              </div>
            </div>
          ))}
          <div className="contents">
            <div className="en-lab">
              <Icon name={go.icon} />
              {go.label}
            </div>
            <div aria-hidden="true" className="en-track">
              <GoLive go={go} />
            </div>
            <div className="en-note">
              <span>{go.note}</span>
            </div>
          </div>
        </div>

        {/* phones and tablets: the same chart on one shared scale, words folded under each step */}
        <div className="en-pchart">
          {legend}
          <Scale className="en-pscale" phases={phases} />
          <ul className="en-prows">
            {section.steps.map((step, i) => (
              <li key={step.label}>
                <details className="en-prow" open={i === 0}>
                  <summary className="en-prow-h">
                    <span className="en-prow-l">
                      <Icon name={step.icon} />
                      <span className="grow">{step.label}</span>
                      <ChevronDown aria-hidden="true" className="en-prow-c" />
                    </span>
                    <span aria-hidden="true" className="en-ptrack">
                      <Bars step={step} />
                    </span>
                  </summary>
                  <p>
                    <Note step={step} />
                  </p>
                </details>
              </li>
            ))}
            <li>
              <details className="en-prow">
                <summary className="en-prow-h">
                  <span className="en-prow-l">
                    <Icon name={go.icon} />
                    <span className="grow">{go.label}</span>
                    <ChevronDown aria-hidden="true" className="en-prow-c" />
                  </span>
                  <span aria-hidden="true" className="en-ptrack go-row">
                    <GoLive go={go} phone />
                  </span>
                </summary>
                <p>{go.note}</p>
              </details>
            </li>
          </ul>
        </div>

        <div className="en-foot">
          <span className="ld-st en-sample">
            <ChartLine aria-hidden="true" />
            {section.sample}
          </span>
          <span className="ld-small text-muted">{section.footnote}</span>
        </div>
      </div>
    </EntSec>
  );
}
