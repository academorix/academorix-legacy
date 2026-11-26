/**
 * Own email sender (`/pricing/add-ons/email-sender`; boards LandAddOnEmailSenderP1 / P2 and the
 * phone parts). Its own parts:
 *
 *   EmailHero   paper stage; "Seen in the inbox": a wide inbox, the headline on a plate that cuts
 *               into its top corner, the price capsule floating over its foot. The top email's
 *               sender flips (rotateX) from "Elite Sports Academy via Academorix" to the academy's
 *               own name with a verified tick and its own address, then the row lifts. One slow
 *               loop: a soft ring on the tick, paused off screen. Loops while on screen (`LoopStage`).
 *   EmailProof  lime stage, "Open any email. See the proof.": one tall email opens to its header
 *               details; SPF, DKIM and the return path light up one by one. Loops while on screen.
 *   EmailSafe   "A test first, and a safe fallback": the test card and the fallback card.
 *
 * "What you need", price by plan, questions, related and the closing band are the shared ones.
 * CSS: `styles/land/addons-email-sender.css`, every class `.ao-em-`. Live add-on (day one): its action is
 * the shell's "Book a demo".
 */
import { Check, Magnifier } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type {
  AoEmailHeroSection,
  AoEmailProofSection,
  AoEmailSafeSection,
} from "@/lib/marketing/content";

import { Head } from "../../../kit/base";
import { LoopStage } from "../../../kit/loop-stage";
import type { SectionProps } from "../../types";
import { AoCrest } from "../brand/crest";
import { AddOnHeroShell } from "../shared/hero";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

export function EmailHero({ section: s, site }: SectionProps<AoEmailHeroSection>) {
  const i = s.inbox;
  const t = i.top;
  return (
    <AddOnHeroShell className="ao-em-hero" section={s} site={site}>
      <LoopStage aria-label={s.alt} className="ao-em-win" every={6000} role="img">
        <div aria-hidden="true" className="contents">
          <div className="ao-em-bar">
            <span className="ao-em-search">
              <Magnifier />
              {i.search}
            </span>
            <span className="ld-st">{i.planned}</span>
          </div>
          <div className="ao-em-side">
            {i.folders.map((f) => (
              <span className={f.on ? "on" : undefined} key={f.name}>
                {f.name}
                {f.count ? <span className="n">{f.count}</span> : null}
              </span>
            ))}
          </div>
          <div className="ao-em-list" data-motion="live" style={{ "--live-dur": "4800ms" } as Vars}>
            <div className="ao-em-row ao-em-top">
              <span className="ao-em-dsc">
                <AoCrest size={26} />
              </span>
              <span className="ao-em-flip">
                <span className="ao-em-fa">
                  <b>{t.via}</b>
                  <small>{t.viaAddress}</small>
                </span>
                <span className="ao-em-fb">
                  <b>
                    {t.name}
                    <span className="ao-em-tick">
                      <Check />
                    </span>
                  </b>
                  <small>{t.address}</small>
                </span>
              </span>
              <span className="ao-em-what">
                <b>{t.subject}</b> · {t.preview}
              </span>
              <span className="ao-em-tm">{t.time}</span>
            </div>
            {i.rows.map((r) => (
              <div className="ao-em-row ao-em-read" key={r.who}>
                <span className="ao-em-dsc">{r.initials}</span>
                <span className="ao-em-who">
                  <b>{r.who}</b>
                </span>
                <span className="ao-em-what">
                  <b>{r.subject}</b> · {r.preview}
                </span>
                <span className="ao-em-tm">{r.time}</span>
              </div>
            ))}
          </div>
        </div>
      </LoopStage>
    </AddOnHeroShell>
  );
}

/* ─── the proof ─────────────────────────────────────────────────────────────────────────── */

const TONE = { warn: "ao-em-dw", ok: "ao-em-dok", bad: "ao-em-db" } as const;

export function EmailProof({ section: s }: SectionProps<AoEmailProofSection>) {
  const id = `${s._key}-h`;
  const m = s.mail;
  return (
    <section
      aria-labelledby={id}
      className="ao-em-volt"
      data-ld-stage=""
      data-motion="mark"
      id={s.anchor ?? "how"}
    >
      <div className="ld-wrap ao-em-sig">
        <div className="ao-em-sigcopy">
          <Head eyebrow={s.label} id={id} lede={s.lead} mark={s.titleMark} title={s.title ?? ""} />
          <ol className="ao-em-recs">
            {s.records.map((r, k) => (
              <li className="ao-em-rec" key={r.name}>
                <span aria-hidden="true" className="ao-em-n">
                  {k + 1}
                </span>
                <b>{r.name}</b>
                <span className="d">{r.text}</span>
              </li>
            ))}
          </ol>
          <p className="ao-em-sigfine">{s.fine}</p>
        </div>
        <LoopStage aria-label={m.alt} as="figure" className="ao-em-mail" every={6500} role="img">
          <div aria-hidden="true" className="contents">
            <div className="ao-em-mhead">
              <b>{m.subject}</b>
              <span className="ld-st">{m.planned}</span>
            </div>
            <div className="ao-em-mfrom">
              <span className="ao-em-dsc">
                <AoCrest size={26} />
              </span>
              <span className="ao-em-mc">
                <b>
                  {m.name}
                  <span className="ao-em-tick">
                    <Check />
                  </span>
                </b>
                <span className="sub">{m.to}</span>
              </span>
              <span className="tm">{m.time}</span>
            </div>
            <div className="ao-em-det">
              <div className="ao-em-detin">
                {m.rows.map((r, k) => {
                  const rec = r.chip ? m.rows.filter((x, j) => j <= k && x.chip).length : 0;
                  return (
                    <div
                      className={cn("ao-em-dr", r.chip && "lit")}
                      key={r.label}
                      style={{ "--r": rec } as Vars}
                    >
                      <span>{r.label}</span>
                      <span className="v">{r.value}</span>
                      {r.chip ? (
                        <span className="ao-em-chip">
                          <Check />
                          {r.chip}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="ao-em-brand">
              <div className="ao-em-bh">
                <AoCrest size={22} />
                <b>{m.brand}</b>
                <i />
              </div>
              <div className="ao-em-bb">
                <b>{m.heading}</b>
                <p>{m.text}</p>
                <div className="ao-em-tt">
                  {m.groups.map((g) => (
                    <span key={g.name}>
                      <i className={TONE[g.tone]} />
                      {g.name}
                      <small>{g.when}</small>
                    </span>
                  ))}
                </div>
                <span className="ao-em-btn">{m.button}</span>
              </div>
            </div>
            <div className="ao-em-mfoot">{m.sent}</div>
          </div>
        </LoopStage>
      </div>
    </section>
  );
}

/* ─── a safe start ──────────────────────────────────────────────────────────────────────── */

export function EmailSafe({ section: s }: SectionProps<AoEmailSafeSection>) {
  const id = `${s._key}-h`;
  const t = s.test;
  const f = s.fallback;
  return (
    <section aria-labelledby={id} className="ld-sec ao-sec ao-em-safe" id={s.anchor ?? "safe"}>
      <div className="ld-wrap ao-em-safegrid">
        <Head eyebrow={s.label} id={id} lede={s.lead} mark={s.titleMark} title={s.title ?? ""} />
        <div className="ao-em-safecards">
          <div className="ao-em-sc">
            <span className="ld-st">{t.chip}</span>
            <h3>{t.title}</h3>
            <p>{t.text}</p>
            <div aria-label={t.alt} className="ao-em-mini" role="img">
              <div aria-hidden="true" className="contents">
                <span className="ao-em-field">
                  <span>{t.toLabel}</span>
                  <span className="ao-em-input">{t.to}</span>
                </span>
                <span className="ao-em-send">{t.button}</span>
              </div>
            </div>
          </div>
          <div className="ao-em-sc">
            <span className="ld-st bad">{f.chip}</span>
            <h3>{f.title}</h3>
            <p>{f.text}</p>
            <div aria-label={f.alt} className="ao-em-from" role="img">
              <div aria-hidden="true" className="contents">
                <span className="ao-em-disc" />
                <span className="ao-em-fc">
                  <b>{f.name}</b>
                  <span>{f.address}</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
