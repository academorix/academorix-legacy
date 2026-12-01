/**
 * `statusBoard` — the system status page (boards LandStatus, LandStatusIncident, canvas v43): the
 * overall banner, what is happening now, each service's last 90 days as bars, and the past
 * incidents by day, in a 960 px column. The live page runs on the status host (Better Stack,
 * `STATUS_URL`); this draws the same design from the document's report, and its `sample` line
 * says so while the report is sample data.
 *
 * A state is always an icon and a word (the chip), never the colour alone; each bar row is one
 * image with its own description. Server component; every word is content.
 */
import { CircleCheck, CircleExclamation, TriangleExclamation } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ComponentType, SVGProps } from "react";

import type {
  StatusBoardSection,
  StatusIncident,
  StatusState,
} from "@/src/constants/marketing/content";

import { More } from "#components/land/kit/base";
import { Flag } from "../company/parts";
import type { SectionProps } from "../types";

const ICON: Record<StatusState, ComponentType<SVGProps<SVGSVGElement>>> = {
  ok: CircleCheck,
  warn: TriangleExclamation,
  down: CircleExclamation,
};

/** The state chip: an icon and a word on its tone. */
function StateChip({ state, children }: { state: StatusState; children: string }) {
  const I = ICON[state];
  return (
    <span className={cn("sx-chip", `sx-${state}`)}>
      <I aria-hidden="true" />
      {children}
    </span>
  );
}

function Incident({ incident, open }: { incident: StatusIncident; open?: boolean }) {
  return (
    <article className={cn("sx-card sx-inc", open && `sx-edge-${incident.state}`)}>
      <span className="flex items-start gap-3">
        <b className="min-w-0 flex-1 text-[15px] font-semibold">{incident.title}</b>
        <StateChip state={incident.state}>{incident.chip}</StateChip>
      </span>
      <dl className="sx-upd">
        {incident.updates.map((u) => (
          <div key={u.time + u.word} className="contents">
            <dt>
              <time>{u.time}</time>
            </dt>
            <dd>
              <b>{u.word}</b> {u.text}
            </dd>
          </div>
        ))}
      </dl>
      <span className="text-xs text-muted">{incident.affected}</span>
    </article>
  );
}

/** The 90 days of one service: one cell per day, a slowdown or an outage in its own tone. */
function Bars({
  slow = [],
  down = [],
  label,
}: {
  slow?: number[];
  down?: number[];
  label: string;
}) {
  const s = new Set(slow);
  const d = new Set(down);
  return (
    <div aria-label={label} className="sx-bars" role="img">
      {Array.from({ length: 90 }, (_, i) => (
        <i key={i} className={d.has(i) ? "d" : s.has(i) ? "w" : undefined} />
      ))}
    </div>
  );
}

export function StatusBoard({ section }: SectionProps<StatusBoardSection>) {
  const id = section.anchor ?? section._key;
  const { overall, current, history, past, footer } = section;
  const OverallIcon = ICON[overall.state];
  return (
    <section aria-labelledby={`${id}-heading`} className="sx" id={id}>
      <div className="sx-wrap">
        {section.sample ? (
          <p className="sx-sample">
            <span>{section.sample.text}</span>
            {section.sample.link ? (
              <More href={section.sample.link.href}>{section.sample.link.label}</More>
            ) : null}
          </p>
        ) : null}

        <div className={cn("sx-card sx-banner", `sx-edge-${overall.state}`)} role="status">
          <span aria-hidden="true" className={cn("sx-banner-ic", `sx-${overall.state}`)}>
            <OverallIcon />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <h1 className="sx-h" id={`${id}-heading`}>
              {overall.title}
            </h1>
            <span className="ld-small text-muted">{overall.detail}</span>
          </span>
          <StateChip state={overall.state}>{overall.chip}</StateChip>
        </div>

        {current?.incidents.length ? (
          <section aria-labelledby={`${id}-now`} className="flex flex-col gap-4">
            <h2 className="sx-h" id={`${id}-now`}>
              {current.heading}
            </h2>
            {current.incidents.map((inc) => (
              <Incident key={inc.title} open incident={inc} />
            ))}
          </section>
        ) : null}

        <section aria-labelledby={`${id}-days`} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <h2 className="sx-h" id={`${id}-days`}>
              {history.heading}
            </h2>
            <span className="flex flex-wrap gap-4 text-xs text-muted">
              {(["ok", "warn", "down"] as const).map((k) => (
                <span key={k} className="inline-flex items-center gap-1.5">
                  <i aria-hidden="true" className={cn("sx-key", `sx-key-${k}`)} />
                  {history.legend[k]}
                </span>
              ))}
            </span>
          </div>
          <ul className="sx-card sx-list">
            {history.services.map((c) => (
              <li key={c.name} className="sx-comp">
                <span className="flex items-start gap-3">
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <b className="text-[15px] font-semibold">{c.name}</b>
                    <span className="ld-small text-muted">{c.detail}</span>
                  </span>
                  <StateChip state={c.state}>{c.chip}</StateChip>
                </span>
                <Bars down={c.down} label={c.label} slow={c.slow} />
                <span className="flex items-center justify-between gap-3 text-xs text-muted">
                  <span>{history.from}</span>
                  <span className="tabular-nums">{c.uptime}</span>
                  <span>{history.to}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="ld-small text-muted">{history.note}</p>
        </section>

        <section aria-labelledby={`${id}-past`} className="flex flex-col gap-4">
          <h2 className="sx-h" id={`${id}-past`}>
            {past.heading}
          </h2>
          {past.days.map((day) => (
            <div key={day.label} className="flex flex-col gap-2">
              <h3 className="ld-label text-muted">{day.label}</h3>
              {day.incidents.map((inc) => (
                <Incident key={inc.title} incident={inc} />
              ))}
            </div>
          ))}
          {past.earlier ? (
            <div className="flex flex-col gap-2">
              <h3 className="ld-label text-muted">{past.earlier.label}</h3>
              <p className="ld-small flex flex-wrap items-center gap-x-2 text-muted">
                <span>{past.earlier.text}</span>
                {past.earlier.link ? (
                  <More href={past.earlier.link.href}>{past.earlier.link.label}</More>
                ) : null}
              </p>
            </div>
          ) : null}
        </section>

        <footer className="sx-foot">
          <span className="inline-flex items-center gap-2">
            <Flag code="AE" />
            {footer.residency}
          </span>
          <span>{footer.times}</span>
        </footer>
      </div>
    </section>
  );
}
