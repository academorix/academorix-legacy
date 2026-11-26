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
 * The shared parts (needs, price by plan, questions, related, the closing band) are in `../shared`.
 * CSS: `styles/land/addons-sms-sender.css`, prefixed `.ao-sms-`; every start state sits under
 * `:root[data-motion-ready]` and `:not([data-in])`, the plain CSS is the settled end state.
 */
import { Check, Comment } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type { AoSmsHeroSection, AoSmsRequestSection } from "@/lib/marketing/content";

import { Chip, Head } from "../../../kit/base";
import { LoopStage } from "../../../kit/loop-stage";
import type { SectionProps } from "../../types";
import { AddOnHeroShell } from "../shared/hero";
import { AoMarked } from "../shared/marked";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/** "A name, not a number" -> "A name," and "not a number" (the headline is split around the phone). */
function splitTitle(title: string): [string, string] | null {
  const m = /^(.*?[,،])\s+(.+)$/u.exec(title);
  return m ? [m[1]!, m[2]!] : null;
}

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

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
      <LoopStage aria-label={s.alt} className="ao-sms-phone" every={6500} role="img">
        <div aria-hidden="true" className="ao-sms-screen">
          <span className="ao-sms-bars">
            <i />
            <i />
            <i />
          </span>
          <span className="ao-sms-island" />
          <div className="ao-sms-clock">
            <b>{s.clock.time}</b>
            <span>{s.clock.date}</span>
          </div>
          <div className="ao-sms-stack">
            {s.notices.map((n, i) => (
              <div className="ao-sms-n" key={n.number} style={{ "--i": i } as Vars}>
                <div className="ao-sms-nh">
                  <span className="ao-sms-nic">
                    <Comment />
                  </span>
                  <span className="ao-sms-flip">
                    <span className="ao-sms-fa">{n.number}</span>
                    <span className="ao-sms-fb">{n.sender}</span>
                  </span>
                  <span className="ao-sms-nt">{n.when}</span>
                </div>
                <p className="ao-sms-nb">{n.text}</p>
              </div>
            ))}
          </div>
        </div>
      </LoopStage>
    </AddOnHeroShell>
  );
}

/* ─── ask for the name, the providers, the request track ────────────────────────────────── */

function Dot({ state }: { state: "done" | "now" | "todo" }) {
  return (
    <span className={cn("ao-sms-dot", state)}>
      {state === "done" ? <Check aria-hidden="true" /> : null}
    </span>
  );
}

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

        <LoopStage
          aria-label={t.alt}
          className="ao-sms-track"
          data-motion="live"
          every={6000}
          role="img"
        >
          <div aria-hidden="true" className="contents">
            <div className="ao-sms-th">
              <span>
                <b>{t.title}</b>
                <small>{t.meta}</small>
              </span>
              <Chip>{t.status}</Chip>
            </div>
            <div className="ao-sms-phases">
              {t.phases.map((p, i) => (
                <span className={cn(i === 0 && "on")} key={p}>
                  {p}
                </span>
              ))}
            </div>
            <div className="ao-sms-rail">
              <span className="ao-sms-fill" />
              <div className="ao-sms-nodes">
                {t.steps.map((st, i) => (
                  <span className="ao-sms-node" key={st.title} style={{ "--i": i } as Vars}>
                    <Dot state={st.state} />
                  </span>
                ))}
              </div>
            </div>
            <div className="ao-sms-steps">
              {t.steps.map((st) => (
                <div className={cn("ao-sms-step", st.state)} key={st.title}>
                  <b>{st.title}</b>
                  <span className="d">{st.text}</span>
                </div>
              ))}
            </div>
            <ul className="ao-sms-steplist">
              {t.steps.map((st) => (
                <li className={st.state} key={st.title}>
                  <Dot state={st.state} />
                  <span>
                    <b>{st.title}</b>
                    <span className="d">{st.text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </LoopStage>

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
