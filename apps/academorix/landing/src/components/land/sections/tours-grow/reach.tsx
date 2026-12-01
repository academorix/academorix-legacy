/**
 * The Marketing hero's reach stage (ACA-2940; boards LandHeroMktADark, LandHeroMktALight and
 * LandHeroMktAPhone: hero A, "One yes, every channel"). One campaign in a composer; lines run from
 * it to the channels it is sent on today (push, email, text, in the app) and to what it brought in
 * (the academy website, the results); beside them the consent record and the unsubscribe every
 * message carries, and the two "no" chips (the people left out, the under-18 rule), whose dashed
 * lines end short of any channel. A channel that is Coming has no tile and no line here: it stays
 * in the hero's Coming row, so nothing on the stage is ever shown sending on it.
 *
 * Motion: on load a lime pulse runs once along each send line, 90 ms apart, and rests near the
 * tile; under reduced motion the pulses sit at rest from the start (`styles/land/tours-grow.css`,
 * "reach stage"). Only `translate` moves. The stage is one picture to a screen reader (its `label`).
 * Words come from the document (`GrowReach`); places from `reach-geometry.ts`. Server component.
 */
import {
  ArrowRight,
  Ban,
  Bell,
  ChartColumn,
  Check,
  CircleMinus,
  Comment,
  Envelope,
  Globe,
  Link,
  PaperPlane,
  Pencil,
  Shield,
  ShieldCheck,
  Smartphone,
  Xmark,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ComponentType, CSSProperties, ReactNode, SVGProps } from "react";

import type {
  GrowReach,
  GrowReachCheckKind,
  GrowReachKind,
} from "@/src/constants/marketing/content";

import {
  REACH_BOXES,
  REACH_LINES,
  REACH_OFF_LINES,
  REACH_ORIGIN,
  REACH_PULSE_STAGGER_MS,
  lineOf,
  type ReachPart,
} from "./reach-geometry";

type Glyph = ComponentType<SVGProps<SVGSVGElement>>;

/** The icon of each channel (the consent record's rows and the tiles' heads). */
const CHANNEL_ICON: Readonly<Record<GrowReachKind, Glyph>> = {
  email: Envelope,
  push: Bell,
  inApp: Smartphone,
  sms: Comment,
};

const CHECK_ICON: Readonly<Record<GrowReachCheckKind, Glyph>> = {
  ok: Check,
  out: CircleMinus,
  guard: ShieldCheck,
};

const vars = (v: Record<string, string | number>) => v as CSSProperties;

/** A part's place on the desktop stage (logical: it mirrors in right to left). */
const at = (part: ReachPart) => {
  const b = REACH_BOXES[part];
  return vars({ "--x": `${b.x}px`, "--y": `${b.y}px`, ...(b.w ? { "--w": `${b.w}px` } : {}) });
};

function Ic({ icon: I, className }: { icon: Glyph; className?: string }) {
  return <I aria-hidden="true" className={cn("tg-rc-ic", className)} />;
}

/** The invented academy's app mark: its shield on Night. */
function AppMark() {
  return (
    <span className="tg-rc-app">
      <Ic icon={Shield} />
    </span>
  );
}

function Card({
  head,
  icon,
  time,
  className,
  style,
  children,
}: {
  head: string;
  icon: Glyph;
  time?: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <div className={cn("tg-rc-card", className)} style={style}>
      <div className="tg-rc-th">
        <Ic icon={icon} />
        <span>{head}</span>
        {time ? <span className="tg-rc-t">{time}</span> : null}
      </div>
      {children}
    </div>
  );
}

function Push({ r, compact, style }: { r: GrowReach; compact?: boolean; style?: CSSProperties }) {
  return (
    <Card head={r.push.label} icon={Bell} style={style} time={r.now}>
      {compact ? null : (
        <div className="tg-rc-lock">
          <span className="tg-rc-clock">{r.push.clock}</span>
          <span className="tg-rc-m">{r.push.date}</span>
        </div>
      )}
      <div className="tg-rc-noti">
        <AppMark />
        <span className="tg-rc-from">{r.academy}</span>
        <span className="tg-rc-b">{r.campaign}</span>
        {compact ? null : <span className="tg-rc-m">{r.push.body}</span>}
      </div>
    </Card>
  );
}

function Email({ r, compact, style }: { r: GrowReach; compact?: boolean; style?: CSSProperties }) {
  const rows = compact ? r.email.rows.slice(0, 1) : r.email.rows;
  return (
    <Card head={r.email.label} icon={Envelope} style={style} time={r.email.folder}>
      {rows.map((m) => (
        <div key={m.subject} className={cn("tg-rc-mail", m.unread && "is-unread")}>
          <span className="tg-rc-mail-from">
            {m.unread ? <i className="tg-rc-dot" /> : null}
            <span className="tg-rc-b">{m.from}</span>
          </span>
          <span className="tg-rc-t">{m.time}</span>
          <span className="tg-rc-m tg-rc-subj">{m.subject}</span>
        </div>
      ))}
    </Card>
  );
}

function Sms({ r, style }: { r: GrowReach; style?: CSSProperties }) {
  return (
    <Card head={r.sms.label} icon={Comment} style={style} time={r.now}>
      <div className="tg-rc-cb">
        <div className="tg-rc-bubble">{r.sms.body}</div>
      </div>
    </Card>
  );
}

function InApp({ r, style }: { r: GrowReach; style?: CSSProperties }) {
  return (
    <Card head={r.inApp.label} icon={Smartphone} style={style} time={r.now}>
      <div className="tg-rc-cb">
        <span className="tg-rc-line">
          <AppMark />
          <span className="tg-rc-b">{r.campaign}</span>
        </span>
        <span className="tg-rc-m">{r.inApp.body}</span>
        <span className="tg-rc-link">
          <Ic icon={Link} />
          {r.inApp.link}
        </span>
      </div>
    </Card>
  );
}

function Consent({ r, style }: { r: GrowReach; style?: CSSProperties }) {
  return (
    <Card head={r.record.label} icon={ShieldCheck} style={style}>
      <div className="tg-rc-cb">
        {r.record.rows.map((row) => (
          <span key={row.kind} className="tg-rc-crow">
            <Ic icon={CHANNEL_ICON[row.kind]} />
            <span>{row.label}</span>
            <b className={row.yes ? "is-yes" : "is-no"}>
              <Ic icon={row.yes ? Check : CircleMinus} />
              {row.value}
            </b>
          </span>
        ))}
        <span className="tg-rc-m">{r.record.note}</span>
      </div>
    </Card>
  );
}

function Unsubscribe({ r, style }: { r: GrowReach; style?: CSSProperties }) {
  return (
    <Card head={r.unsubscribe.label} icon={Ban} style={style}>
      <div className="tg-rc-cb">
        <span className="tg-rc-m is-strong">{r.unsubscribe.body}</span>
        <span className="tg-rc-chip is-ok">
          <Ic icon={Check} />
          {r.unsubscribe.chip}
        </span>
      </div>
    </Card>
  );
}

function Site({ r, style }: { r: GrowReach; style?: CSSProperties }) {
  return (
    <Card head={r.site.label} icon={Globe} style={style}>
      <div className="tg-rc-sitehead">
        <span className="tg-rc-url">
          <Ic icon={Globe} />
          {r.site.host}
        </span>
      </div>
      <div className="tg-rc-banner">
        <AppMark />
        <span className="tg-rc-col">
          <span className="tg-rc-b">{r.campaign}</span>
          <span className="tg-rc-link">
            {r.site.link}
            {/* rtl-mirrored: here, rtl:-scale-x-100 flips the arrow in right to left */}
            <Ic className="rtl:-scale-x-100" icon={ArrowRight} />
          </span>
        </span>
      </div>
    </Card>
  );
}

function Results({ r, style }: { r: GrowReach; style?: CSSProperties }) {
  return (
    <Card className="tg-rc-res" head={r.results.label} icon={ChartColumn} style={style}>
      <div className="tg-rc-cb">
        <div className="tg-rc-resrow">
          <span className="tg-rc-col">
            <span className="tg-rc-num">{r.results.count}</span>
            <span className="tg-rc-m">{r.results.countLabel}</span>
          </span>
          <span className="tg-rc-bars">
            <i className="is-1" />
            <i className="is-2" />
            <i className="is-3" />
            <i className="is-on" />
          </span>
        </div>
        <span className="tg-rc-money">{r.results.amount}</span>
        <span className="tg-rc-m">{r.results.note}</span>
      </div>
    </Card>
  );
}

function Composer({ r, style }: { r: GrowReach; style?: CSSProperties }) {
  return (
    <div className="tg-rc-card is-float tg-rc-comp" style={style}>
      <div className="tg-rc-cb">
        <div className="tg-rc-line">
          <AppMark />
          <span className="tg-rc-m tg-rc-grow">{r.academy}</span>
          <span className="tg-rc-chip">
            <Ic icon={Pencil} />
            {r.draft}
          </span>
        </div>
        <span className="tg-rc-col">
          <span className="tg-rc-title">{r.campaign}</span>
          <span className="tg-rc-m">{r.when}</span>
        </span>
        <div className="tg-rc-said">
          <span className="tg-rc-num">{r.yesCount}</span>
          <span>{r.yesLabel}</span>
        </div>
        <div className="tg-rc-col tg-rc-checks">
          {r.checks.map((c) => (
            <span key={c.text} className={`tg-rc-chk is-${c.kind}`}>
              <Ic icon={CHECK_ICON[c.kind]} />
              <span>{c.text}</span>
            </span>
          ))}
        </div>
        <span className="tg-rc-btn">
          <Ic icon={PaperPlane} />
          {r.approve}
        </span>
      </div>
    </div>
  );
}

function NoChip({
  icon,
  children,
  style,
}: {
  icon: Glyph;
  children: string;
  style?: CSSProperties;
}) {
  return (
    <span className="tg-rc-chip is-out" style={style}>
      <Ic icon={icon} />
      {children}
    </span>
  );
}

/** The send lines and the "no" lines, drawn left to right; the layer mirrors in right to left. */
function Lines() {
  return (
    <div className="tg-rc-lines">
      {REACH_LINES.map((end, i) => {
        const { len, angle } = lineOf(end);
        return (
          <i
            key={end.to}
            className="tg-rc-ln"
            style={vars({
              "--x": `${REACH_ORIGIN.x}px`,
              "--y": `${REACH_ORIGIN.y}px`,
              "--len": `${len}px`,
              "--a": `${angle}deg`,
              "--d": `${i * REACH_PULSE_STAGGER_MS}ms`,
            })}
          >
            <i className="tg-rc-pulse" />
          </i>
        );
      })}
      {REACH_OFF_LINES.map((o) => (
        <i
          key={o.to}
          className="tg-rc-off"
          style={vars({ "--x": `${o.x}px`, "--y": `${o.y}px`, "--len": `${o.len}px` })}
        >
          {o.cross ? <Ic className="tg-rc-x" icon={Xmark} /> : null}
        </i>
      ))}
    </div>
  );
}

/** The desktop stage (1200 px and wider) and the phone composition (narrower), from one document. */
export function ReachStage({ reach: r }: { reach: GrowReach }) {
  return (
    <>
      <div aria-label={r.label} className="tg-rc" role="img">
        <Lines />
        <div aria-hidden="true" className="tg-rc-layer">
          <Push r={r} style={at("push")} />
          <Email r={r} style={at("email")} />
          <Sms r={r} style={at("sms")} />
          <InApp r={r} style={at("inApp")} />
          <Consent r={r} style={at("consent")} />
          <Unsubscribe r={r} style={at("unsubscribe")} />
          <Site r={r} style={at("site")} />
          <Results r={r} style={at("results")} />
          <NoChip icon={CircleMinus} style={at("leftOut")}>
            {r.leftOut}
          </NoChip>
          <NoChip icon={Ban} style={at("child")}>
            {r.child}
          </NoChip>
          <Composer r={r} style={at("composer")} />
        </div>
      </div>
      <div aria-label={r.label} className="tg-rcp" role="img">
        <div aria-hidden="true">
          <Composer r={r} />
          <div className="tg-rcp-trunk">
            <i className="tg-rcp-pulse" />
          </div>
          <div className="tg-rcp-grid">
            <Push compact r={r} />
            <Email compact r={r} />
            <InApp r={r} />
            <Results r={r} />
            <div className="tg-rcp-more">
              <span className="tg-rc-m tg-rcp-lab">{r.more}</span>
              {[
                { icon: Comment, text: r.sms.label },
                { icon: Globe, text: r.site.label },
                { icon: ShieldCheck, text: r.record.label },
                { icon: Ban, text: r.unsubscribe.label },
              ].map((c) => (
                <span key={c.text} className="tg-rc-chip">
                  <Ic icon={c.icon} />
                  {c.text}
                </span>
              ))}
            </div>
          </div>
          <div className="tg-rcp-out">
            <NoChip icon={CircleMinus}>{r.leftOut}</NoChip>
            <NoChip icon={Ban}>{r.child}</NoChip>
          </div>
        </div>
      </div>
    </>
  );
}
