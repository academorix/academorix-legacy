/**
 * Live streaming (`/pricing/add-ons/live-streaming`, boards LandAddOnLiveStreamingP1 / P2 and the
 * three phone parts). Live on day one; every picture is still a drawing. Its own parts:
 *
 *   LiveHero     a Night stage, centred: a framed player (a pitch drawn in CSS: a preview of the
 *                planned view) beside the families-only rail, the price capsule as a wide bar under
 *                them. One entrance, once: the player and the rail wipe in, the example family
 *                count rolls to 42, the replay scrubber fills to 27:30 with its time rolling in
 *                step, the four rail messages arrive one after another (the last is held for a
 *                moderator). One slow loop: the Preview dot pulses, only while the stage is in view.
 *   LiveWatch    paper: who can watch (three rows through a gate) and four rules.
 *   LiveReplays  a Night stage: a shelf of replay cards (the kit's Rail), each with the day it is
 *                deleted.
 *
 * The pictures answer a press (ui.md "Frames"; `kit/example-picture`): in the hero the play button
 * toggles (`./play-client`), the scrubber, Go live, the reactions and the message field show the
 * example note and a rail message opens its detail; in "who can watch" a row opens its detail; a
 * replay's thumbnail opens the replay's detail in its card. Back as drawn after 20 s untouched;
 * local state only.
 *
 * Shared parts are in `../shared`. CSS: `src/styles/land/addons-developer-tools.css`, every class
 * `.ao-ls-`; the entrance starts from the hero's `[data-in]` and only exists under
 * `:root[data-motion-ready]` (reduced motion shows the settled end state).
 */
import {
  Comments,
  Eye,
  Heart,
  Lock,
  Pause,
  Person,
  Play,
  ShieldCheck,
  Star,
  ThumbsUp,
  Video,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ComponentType, CSSProperties, SVGProps } from "react";

import type {
  AoLiveHeroSection,
  AoLiveReplaysSection,
  AoLiveWatchSection,
} from "@/src/constants/marketing/content";

import { Head } from "#components/land/kit/base";
import { demoPeople } from "#components/land/kit/demo-people";
import { ExampleRow } from "#components/land/kit/example-controls";
import { ExamplePicture, PicturePress } from "#components/land/kit/example-picture";
import { LandPerson } from "#components/land/kit/land-person";
import { LiveMoment, Roll } from "#components/land/kit/motion";
import { Rail } from "#components/land/kit/rail";
import type { SectionProps } from "#components/land/sections/types";
import { AddOnHeroShell } from "../shared/hero";
import { ToneChip } from "../tone";
import { LivePlay } from "./play-client";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;
type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** "27:30" and "38:12" to a whole number of percent for the scrubber. */
function percentOf(time: string, total: string): number {
  const sec = (t: string) => t.split(":").reduce((a, p) => a * 60 + Number(p), 0);
  const t = sec(time);
  const all = sec(total);
  return all > 0 ? Math.round((t / all) * 100) : 0;
}

/** A pitch, drawn with borders and gradients (no picture, no svg): the planned view's scene. */
function Pitch({ children }: { children?: React.ReactNode }) {
  return (
    <span aria-hidden="true" className="ao-ls-pitch">
      <span className="ao-ls-half" />
      <span className="ao-ls-circle" />
      <span className="ao-ls-box a" />
      <span className="ao-ls-box b" />
      {children}
    </span>
  );
}

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

const DOTS = [
  { x: 33, y: 52, a: 1 },
  { x: 47, y: 38, a: 1 },
  { x: 56, y: 56, a: 1 },
  { x: 44, y: 70, a: 1 },
  { x: 66, y: 40, a: 1 },
  { x: 22, y: 66, a: 1 },
  { x: 41, y: 55, a: 0 },
  { x: 62, y: 28, a: 0 },
  { x: 72, y: 74, a: 0 },
];

type RailMessage = AoLiveHeroSection["rail"]["messages"][number];

/** A rail message as it reads, in the message's row and in its drawer; the writer is their face. */
function MessageBody({ m, face }: { m: RailMessage; face: string }) {
  return (
    <>
      <LandPerson className="ao-ls-av" decorative demoId={face} name={m.name} />
      <span>
        <span className="who">
          <b>{m.name}</b>
          {m.role ? <small>{m.role}</small> : null}
          {m.held ? <ToneChip tone="warn">{m.held}</ToneChip> : null}
        </span>
        <span className="tx">{m.text}</span>
      </span>
    </>
  );
}

export function LiveHero({ section: s, site }: SectionProps<AoLiveHeroSection>) {
  const p = s.player;
  const r = s.rail;
  const pct = percentOf(p.time, p.total);
  const reactions: Icon[] = [Heart, ThumbsUp, Star];
  const faceOf = demoPeople(
    "live-streaming",
    r.messages.map((m) => m.name),
  );
  return (
    <AddOnHeroShell
      bg={<span className="ao-ls-halo" />}
      className="ao-ls-hero ao-night dark"
      section={s}
      site={site}
    >
      <ExamplePicture className="ao-ls-stage">
        <LiveMoment className="ao-ls-live" duration={4800}>
          <div className="ao-ls-player" style={{ "--p": pct } as Vars}>
            <span aria-label={s.alt} className="ao-ls-scene" role="img">
              <Pitch>
                {DOTS.map((d) => (
                  <i
                    className={cn("ao-ls-dot", !d.a && "q")}
                    key={`${d.x}${d.y}`}
                    style={{ insetInlineStart: `${d.x}%`, insetBlockStart: `${d.y}%` }}
                  />
                ))}
              </Pitch>
            </span>
            <div aria-hidden="true" className="ao-ls-pt">
              <span className="ao-ls-pre">
                <i className="ao-ls-pdot" />
                {p.status}
              </span>
              <span className="ao-ls-title">{p.title}</span>
              <span className="ao-ls-views">
                <Person />
                <b>
                  <Roll delay={500} value={String(p.views.count)} />
                </b>
                {p.views.label}
              </span>
            </div>
            <div className="ao-ls-ctl">
              <LivePlay className="ao-ls-pb ao-ls-x" />
              <span aria-hidden="true" className="ao-ls-time">
                <b>
                  <Roll delay={700} value={p.time} />
                </b>
                <span>&nbsp;/&nbsp;{p.total}</span>
              </span>
              <PicturePress className="ao-ls-scrub ao-ls-x" label={`${p.time} / ${p.total}`}>
                <i className="ao-ls-fill" />
                <i className="ao-ls-thumb" />
              </PicturePress>
              <PicturePress className="ao-ls-golive ao-ls-x">{p.chip}</PicturePress>
            </div>
          </div>
        </LiveMoment>
        <div aria-label={s.railAlt} className="ao-ls-rail" role="group">
          <div className="ao-ls-rh">
            <span aria-hidden="true" className="ao-ls-lk">
              <Lock />
            </span>
            <span>
              <b>{r.title}</b>
              <small>{r.sub}</small>
            </span>
          </div>
          <div className="ao-ls-msgs">
            {r.messages.map((m, i) => (
              <ExampleRow
                className={cn("ao-ls-msg ao-ls-x", m.held && "held")}
                detail={
                  <span className="ao-ls-msg ao-ls-dmsg">
                    <MessageBody face={faceOf(m.name)} m={m} />
                  </span>
                }
                key={m.text}
                style={{ "--i": i } as Vars}
                title={m.name}
              >
                <MessageBody face={faceOf(m.name)} m={m} />
              </ExampleRow>
            ))}
          </div>
          <div className="ao-ls-react">
            {reactions.map((I, i) => (
              <PicturePress
                className="ao-ls-rb ao-ls-x"
                key={r.reactions[i] ?? i}
                label={r.reactions[i]}
              >
                <I aria-hidden="true" />
              </PicturePress>
            ))}
            <PicturePress className="ao-ls-say ao-ls-x">{r.placeholder}</PicturePress>
          </div>
        </div>
        <p className="ao-ls-cap">{s.caption}</p>
      </ExamplePicture>
    </AddOnHeroShell>
  );
}

/* ─── who can watch ─────────────────────────────────────────────────────────────────────── */

const FACT_ICON: Record<AoLiveWatchSection["facts"][number]["icon"], Icon> = {
  streams: Eye,
  replays: Video,
  comments: Comments,
  report: ShieldCheck,
};

type GateRow = AoLiveWatchSection["gate"]["rows"][number];

/** Who a row is: their avatars (or anyone), the title and the line under it. */
function Who({ r }: { r: GateRow }) {
  return (
    <span className="ao-ls-who">
      <span aria-hidden="true" className="ao-ls-avs">
        {r.people.length ? (
          r.people.map((a) => <i key={a}>{a}</i>)
        ) : (
          <i className="ao-ls-any">
            <Person />
          </i>
        )}
      </span>
      <b>{r.title}</b>
      <small>{r.sub}</small>
    </span>
  );
}

function State({ r }: { r: GateRow }) {
  return (
    <span className="ao-ls-out">
      <span aria-hidden="true" className="ao-ls-tile">
        {r.allowed ? <Play /> : <Pause />}
      </span>
      <ToneChip tone={r.allowed ? "ok" : "none"} mark={r.allowed ? undefined : "none"}>
        {r.state}
      </ToneChip>
    </span>
  );
}

export function LiveWatch({ section: s }: SectionProps<AoLiveWatchSection>) {
  const id = `${s._key}-h`;
  const g = s.gate;
  return (
    <section aria-labelledby={id} className="ld-sec ao-sec ao-ls-watch" id={s.anchor ?? "watch"}>
      <div className="ld-wrap ao-ls-wgrid">
        <div className="ao-ls-wcopy">
          <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
          <ul className="ao-ls-facts">
            {s.facts.map((f) => {
              const I = FACT_ICON[f.icon];
              return (
                <li key={f.title}>
                  <b>
                    <I aria-hidden="true" />
                    {f.title}
                  </b>
                  <span>{f.text}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <ExamplePicture className="ao-ls-gcard" label={s.alt}>
          <div className="ao-ls-gh">
            <b>{g.title}</b>
            <span>{g.caption}</span>
          </div>
          {g.rows.map((r) => (
            <ExampleRow
              className={cn("ao-ls-grow ao-ls-x", !r.allowed && "no")}
              detail={
                <span className="ao-ls-dgate">
                  <Who r={r} />
                  <State r={r} />
                </span>
              }
              key={r.who}
              title={r.title}
            >
              <Who r={r} />
              <span aria-hidden="true" className="ao-ls-gate">
                <i className="ao-ls-post" />
                <i className="ao-ls-arm">{r.allowed ? null : <Lock />}</i>
                <i className="ao-ls-post b" />
              </span>
              <State r={r} />
            </ExampleRow>
          ))}
        </ExamplePicture>
      </div>
    </section>
  );
}

/* ─── replays ───────────────────────────────────────────────────────────────────────────── */

export function LiveReplays({ section: s }: SectionProps<AoLiveReplaysSection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ld-sec ao-ls-replays" id={s.anchor ?? "replays"}>
      <div className="ld-wrap">
        <Rail
          autoplay={false}
          gap={16}
          head={
            <Head
              eyebrow={s.label}
              id={id}
              lede={s.body}
              mark={s.titleMark}
              title={s.title ?? ""}
            />
          }
          itemClassName="ao-ls-rc"
          kind="text"
          labels={s.shelf}
        >
          {s.cards.map((c) => (
            <ExamplePicture className="ao-ls-card" key={c.title} label={c.title}>
              <ExampleRow
                className="ao-ls-thb"
                detail={
                  <span className="ao-ls-dcard">
                    <span className="ao-ls-ct">
                      <ToneChip tone={c.review ? "warn" : "ok"}>{c.badge}</ToneChip>
                      <span className="ao-ls-dlen">{c.length}</span>
                    </span>
                    <span className="ao-ls-when">{c.when}</span>
                    <span className="ao-ls-del">{c.note}</span>
                  </span>
                }
                title={c.title}
              >
                <span aria-label={c.alt} className="ao-ls-th" data-thumb={c.thumb} role="img">
                  <span aria-hidden="true" className="contents">
                    <Pitch>
                      <i
                        className="ao-ls-dot"
                        style={{ insetInlineStart: "34%", insetBlockStart: "40%" }}
                      />
                      <i
                        className="ao-ls-dot"
                        style={{ insetInlineStart: "52%", insetBlockStart: "62%" }}
                      />
                      <i
                        className="ao-ls-dot q"
                        style={{ insetInlineStart: "62%", insetBlockStart: "34%" }}
                      />
                    </Pitch>
                    <span className="ao-ls-len">{c.length}</span>
                  </span>
                </span>
              </ExampleRow>
              <div className="ao-ls-cb">
                <span className="ao-ls-ct">
                  <b>{c.title}</b>
                  <ToneChip tone={c.review ? "warn" : "ok"}>{c.badge}</ToneChip>
                </span>
                <span className="ao-ls-when">{c.when}</span>
                <span className="ao-ls-del">{c.note}</span>
                <span aria-hidden="true" className="ao-ls-life">
                  <i style={{ inlineSize: `${c.progress}%` }} />
                </span>
              </div>
            </ExamplePicture>
          ))}
        </Rail>
        <p className="ao-ls-note">
          <Video aria-hidden="true" />
          {s.note}
        </p>
      </div>
    </section>
  );
}
