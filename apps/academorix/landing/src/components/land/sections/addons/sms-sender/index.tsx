/**
 * SMS sender name (`/pricing/add-ons/sms-sender`), boards LandAddOnSmsSenderP1 / P2 and the three
 * phone parts. Its own parts:
 *
 *   SmsHero     a Night stage; the headline is split left and right of a phone lock screen
 *               ("A name," / "not a number") and four texts change their sender from a long number
 *               to the academy's name, newest first, 450 ms apart. One slow breathing glow while it
 *               is the live moment. Loops while on screen (`LoopStage`), resting on the names.
 *   SmsRequest  Paper: the name drawn as letter cells, the two providers as plain tiles, then the
 *               request as a five-step track. The fill grows to "Provider review", the two done
 *               steps pop in, the one in review pops in and rings slowly. Loops while on screen
 *               (`LoopStage`: pauses on hover, focus, a hidden tab; restarts on return).
 *
 * Both pictures answer a press (ui.md "Frames"; `kit/example-picture`): a text on the lock screen
 * opens its detail (the sender, when, the text) in a drawer over the phone; on the track the phase
 * words are a segment (the steps outside the chosen phase fade) and every step opens its detail
 * (`./track-client`). Back as drawn after 20 s untouched; local state only.
 *
 * The shared parts (needs, price by plan, questions, related, the closing band) are in `../shared`.
 * CSS: `src/styles/land/addons-sms-sender.css`, prefixed `.ao-sms-`; every start state sits under
 * `:root[data-motion-ready]` and `:not([data-in])`, the plain CSS is the settled end state.
 */
import { Comment } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type { AoSmsHeroSection, AoSmsRequestSection } from "@/src/constants/marketing/content";

import { Chip, Head } from "#components/land/kit/base";
import { ExampleRow } from "#components/land/kit/example-controls";
import { ExamplePicture } from "#components/land/kit/example-picture";
import { LoopStage } from "#components/land/kit/loop-stage";
import type { SectionProps } from "#components/land/sections/types";
import { AddOnHeroShell } from "../shared/hero";
import { AoMarked } from "../shared/marked";
import { Dot, SmsTrackParts } from "./track-client";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/** "A name, not a number" -> "A name," and "not a number" (the headline is split around the phone). */
function splitTitle(title: string): [string, string] | null {
  const m = /^(.*?[,،])\s+(.+)$/u.exec(title);
  return m ? [m[1]!, m[2]!] : null;
}

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

/** What a text's drawer shows: the sender as it now reads, when, and the text in full. */
function NoticeDetail({ notice: n }: { notice: AoSmsHeroSection["notices"][number] }) {
  return (
    <>
      <span className="ao-sms-drow">
        <span aria-hidden="true" className="ao-sms-nic">
          <Comment />
        </span>
        <b>{n.sender}</b>
        <span className="ao-sms-nt">{n.when}</span>
      </span>
      <p className="ao-sms-dtx">{n.text}</p>
    </>
  );
}

export function SmsHero({ section: s, site }: SectionProps<AoSmsHeroSection>) {
  const parts = splitTitle(s.title);
  const heading = parts ? (
    <>
      <span className="ao-sms-l">
        <AoMarked mark={s.titleMark} title={parts[0]} />
      </span>
      <span className="ao-sms-r">{parts[1]}</span>
    </>
  ) : undefined;
  return (
    <AddOnHeroShell
      bg={<span className="ao-sms-glow" data-motion="live" />}
      className="ao-sms-hero ao-night dark"
      heading={heading}
      section={s}
      site={site}
    >
      <ExamplePicture className="ao-sms-phone" label={s.alt}>
        <LoopStage className="ao-sms-screen" every={6500}>
          <span aria-hidden="true" className="ao-sms-bars">
            <i />
            <i />
            <i />
          </span>
          <span aria-hidden="true" className="ao-sms-island" />
          <div aria-hidden="true" className="ao-sms-clock">
            <b>{s.clock.time}</b>
            <span>{s.clock.date}</span>
          </div>
          <div className="ao-sms-stack">
            {s.notices.map((n, i) => (
              <ExampleRow
                className="ao-sms-n"
                detail={<NoticeDetail notice={n} />}
                key={n.number}
                style={{ "--i": i } as Vars}
                title={`${n.sender}, ${n.when}`}
              >
                <span className="ao-sms-nh">
                  <span className="ao-sms-nic">
                    <Comment aria-hidden="true" />
                  </span>
                  <span className="ao-sms-flip">
                    <span className="ao-sms-fa">{n.number}</span>
                    <span className="ao-sms-fb">{n.sender}</span>
                  </span>
                  <span className="ao-sms-nt">{n.when}</span>
                </span>
                <span className="ao-sms-nb">{n.text}</span>
              </ExampleRow>
            ))}
          </div>
        </LoopStage>
      </ExamplePicture>
    </AddOnHeroShell>
  );
}

/* ─── ask for the name, the providers, the request track ────────────────────────────────── */

export function SmsRequest({ section: s }: SectionProps<AoSmsRequestSection>) {
  const id = `${s._key}-h`;
  const t = s.track;
  const letters = [...s.name.letters];
  return (
    <section
      aria-labelledby={id}
      className="ld-sec ao-sec ao-sms-sec"
      data-motion="mark"
      id={s.anchor ?? "how"}
    >
      <div className="ld-wrap">
        <div className="ao-sms-sig">
          <div className="ao-sms-copy">
            <Head
              eyebrow={s.label}
              id={id}
              lede={s.body}
              mark={s.titleMark}
              title={s.title ?? ""}
            />
            <div aria-label={s.name.alt} className="ao-sms-cells" role="img">
              <span aria-hidden="true" className="contents">
                {letters.map((c, i) => (
                  <i key={i}>{c}</i>
                ))}
                {Array.from({ length: Math.max(0, s.name.total - letters.length) }, (_, i) => (
                  <i className="e" key={`e${i}`} />
                ))}
              </span>
            </div>
            <p className="ao-sms-cellcap">{s.name.caption}</p>
          </div>
          <div className="ao-sms-prov">
            <span className="ao-sms-provh">{s.providers.label}</span>
            <ul className="ao-sms-tiles">
              {s.providers.items.map((p) => (
                <li className={cn("ao-sms-tile", p.on && "on")} key={p.name}>
                  <b>{p.name}</b>
                  <span className="d">{p.note}</span>
                  {p.tag ? <Chip>{p.tag}</Chip> : null}
                </li>
              ))}
            </ul>
            <p className="ao-sms-provnote">{s.providers.note}</p>
          </div>
        </div>

        <ExamplePicture className="ao-sms-trackbox" label={t.alt}>
          <LoopStage className="ao-sms-track" data-motion="live" every={6000}>
            <div className="ao-sms-th">
              <span>
                <b>{t.title}</b>
                <small>{t.meta}</small>
              </span>
              <Chip>{t.status}</Chip>
            </div>
            <SmsTrackParts
              phases={t.phases}
              rail={
                <div aria-hidden="true" className="ao-sms-rail">
                  <span className="ao-sms-fill" />
                  <div className="ao-sms-nodes">
                    {t.steps.map((st, i) => (
                      <span className="ao-sms-node" key={st.title} style={{ "--i": i } as Vars}>
                        <Dot state={st.state} />
                      </span>
                    ))}
                  </div>
                </div>
              }
              steps={t.steps}
            />
          </LoopStage>
        </ExamplePicture>

        <div className="ao-sms-facts">
          {s.facts.map((f) => (
            <p key={f.title}>
              <b>{f.title}</b>
              {f.text}
            </p>
          ))}
        </div>
      </div>
    </section>
  );
}
