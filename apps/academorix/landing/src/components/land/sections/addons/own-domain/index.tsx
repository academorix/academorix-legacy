/**
 * Your own domain (`/pricing/add-ons/own-domain`; boards LandAddOnOwnDomainP1 / P2 and the phone
 * parts). Its own parts:
 *
 *   DomainHero    paper stage; the address bar is the hero, at display size. elitesports.academorix.com
 *                 is selected (a highlight sweep), deleted, console.elitesports.ae is typed part by
 *                 part (steps), a Checking chip pulses twice, the lock closes with a small bounce
 *                 and turns green, a Verified chip lands. One 6 s timeline, looped while on screen.
 *   DomainThread  night stage, "Three steps, then it checks itself": a sticky 01 / 02 / 03 counter,
 *                 a rail that fills while a pulse travels down it, the records flip from Not found
 *                 yet to Found, Checking resolves to Verified, the four statuses fill, the
 *                 certificate issues itself. Loops while on screen (`LoopStage`, the heading's
 *                 marker sweep stays a one-time reveal).
 *   DomainShows   lime stage, where the address shows: console, family sign-up, an email.
 *
 * The screens answer a press (ui.md "Frames"; `kit/example-picture`): the hero's address field, the
 * address input, the records' Copy buttons, the address bars, the sign-up fields and button and the
 * email's link show the example note; the step's console / website segment switches
 * (`./seg-client`); a record and a console row open their detail. Back as drawn after 20 s
 * untouched; local state only. The check's progress and the certificate have no controls and stay
 * pictures.
 *
 * "What you need", price by plan, questions, related and the closing band are the shared ones
 * (`../shared`). CSS: `src/styles/land/addons-own-domain.css`, every class `.ao-od-`. No ambient loop on
 * this page; the two demos replay on the kit's in-view rule (pause on hover, focus, a hidden tab).
 * Reduced motion, no JavaScript and the first paint show the final frame.
 */
import { Check, CircleCheck, Clock, Copy, Lock, LockOpen } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type {
  AoDomainHeroSection,
  AoDomainShowsSection,
  AoDomainThreadSection,
} from "@/src/constants/marketing/content";

import { Head } from "#components/land/kit/base";
import { ExampleRow } from "#components/land/kit/example-controls";
import { ExamplePicture, PicturePress } from "#components/land/kit/example-picture";
import { LoopStage } from "#components/land/kit/loop-stage";
import type { SectionProps } from "#components/land/sections/types";
import { AoCrest } from "../brand/crest";
import { AddOnHeroShell } from "../shared/hero";
import { DomainSeg } from "./seg-client";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

/** Each part's start (characters before it) and length, for the steps() timings in the CSS. */
function parts(list: string[]) {
  const total = list.join("").length;
  let at = 0;
  return list.map((p) => {
    const v = { "--start": at, "--n": p.length, "--tot": total } as Vars;
    at += p.length;
    return v;
  });
}

export function DomainHero({ section: s, site }: SectionProps<AoDomainHeroSection>) {
  const from = parts(s.from);
  const to = parts(s.to);
  return (
    <AddOnHeroShell className="ao-od-hero" section={s} site={site}>
      <LoopStage className="ao-od-field" dir="ltr" every={9000}>
        <ExamplePicture className="contents" label={s.alt}>
          <span aria-hidden="true" className="ao-od-lock">
            <LockOpen className="ao-od-lo" />
            <Lock className="ao-od-lc" />
          </span>
          <PicturePress className="ao-od-txt ao-od-x" label={s.to.join("")}>
            <span aria-hidden="true" className="ao-od-old">
              {s.from.map((p, i) => (
                <span className="ao-od-part" key={p}>
                  <span className="ao-od-sel" style={from[i]}>
                    {p}
                  </span>
                </span>
              ))}
            </span>
            <span aria-hidden="true" className="ao-od-new">
              {s.to.map((p, i) => (
                <span className="ao-od-part" key={p}>
                  <span className="ao-od-typed" style={to[i]}>
                    {p}
                  </span>
                </span>
              ))}
            </span>
          </PicturePress>
          <span aria-hidden="true" className="ao-od-stat">
            <span className="ao-od-chip ao-od-chk">
              <Clock />
              {s.checking}
            </span>
            <span className="ao-od-chip ao-od-ok ao-od-ver">
              <CircleCheck />
              {s.verified}
            </span>
          </span>
        </ExamplePicture>
      </LoopStage>
      <p className="ao-od-note">{s.note}</p>
    </AddOnHeroShell>
  );
}

/* ─── the thread ────────────────────────────────────────────────────────────────────────── */

export function DomainThread({ section: s }: SectionProps<AoDomainThreadSection>) {
  const id = `${s._key}-h`;
  const last = s.names.length - 1;
  return (
    <section
      aria-labelledby={id}
      className="ao-od-night ld-band dark"
      data-motion="mark"
      id={s.anchor ?? "how"}
    >
      <LoopStage className="ld-wrap ao-od-grid" every={10000}>
        <aside aria-hidden="true" className="ao-od-counter">
          <span className="ao-od-clab">{s.stepWord}</span>
          <span className="ao-od-cnum">
            {s.names.map((n, i) => (
              <b key={n} style={{ "--k": i } as Vars}>
                {String(i + 1).padStart(2, "0")}
              </b>
            ))}
          </span>
          <span className="ao-od-ctot">{s.of}</span>
          <ol className="ao-od-cnames">
            {s.names.map((n, i) => (
              <li key={n} style={{ "--k": i } as Vars}>
                {n}
              </li>
            ))}
          </ol>
        </aside>
        <div className="ao-od-col">
          <Head eyebrow={s.label} id={id} mark={s.titleMark} title={s.title ?? ""} />
          <div className="ao-od-thwrap">
            <span aria-hidden="true" className="ao-od-rail">
              <i className="ao-od-fill" />
              <i className="ao-od-dotbox">
                <i className="ao-od-dot" />
              </i>
            </span>
            <ol className="ao-od-thread">
              {s.steps.map((st, i) => (
                <li className="ao-od-step" key={st.title} style={{ "--k": i } as Vars}>
                  <span aria-hidden="true" className="ao-od-node">
                    <Check />
                  </span>
                  <h3 className="ao-od-sh">{st.title}</h3>
                  <p className="ao-od-sp">{st.text}</p>
                  {i === 0 ? <StepAdd s={s} /> : null}
                  {i === 1 ? <StepRecords s={s} /> : null}
                  {i === last ? <StepCheck s={s} /> : null}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </LoopStage>
    </section>
  );
}

function StepAdd({ s }: { s: AoDomainThreadSection }) {
  const a = s.add;
  return (
    <ExamplePicture className="ao-od-frame ao-od-f1" label={a.alt}>
      <PicturePress className="ao-od-in ao-od-x">
        <span className="ao-od-mono">{a.address}</span>
      </PicturePress>
      <DomainSeg items={[a.console, a.website]} />
      <span className="ld-st ok">
        <CircleCheck aria-hidden="true" />
        {a.added}
      </span>
    </ExamplePicture>
  );
}

function StepRecords({ s }: { s: AoDomainThreadSection }) {
  const r = s.records;
  return (
    <ExamplePicture className="ao-od-frame" label={r.alt}>
      {r.items.map((it, i) => (
        <div className="ao-od-rec" key={it.type} style={{ "--k": i } as Vars}>
          <ExampleRow
            className="ao-od-rt ao-od-x"
            detail={
              <>
                <dl>
                  <dt>{r.nameLabel}</dt>
                  <dd className="ao-od-mono">{it.name}</dd>
                  <dt>{r.valueLabel}</dt>
                  <dd className="ao-od-mono">{it.value}</dd>
                </dl>
                <span className="ld-st ok">
                  <Check aria-hidden="true" />
                  {r.found}
                </span>
              </>
            }
            title={it.type}
          >
            <b className="ao-od-ty">{it.type}</b>
            <span aria-hidden="true" className="ao-od-rs">
              <span className="ld-st warn ao-od-nf">{r.notFound}</span>
              <span className="ld-st ok ao-od-fd">
                <Check />
                {r.found}
              </span>
            </span>
          </ExampleRow>
          <span className="ao-od-kv">
            <i>{r.nameLabel}</i>
            <span className="ao-od-mono">{it.name}</span>
          </span>
          <span className="ao-od-kv">
            <i>{r.valueLabel}</i>
            <span className="ao-od-mono">{it.value}</span>
            <PicturePress className="ao-od-copy ao-od-x" label={`${r.copy} ${it.type}`}>
              <Copy aria-hidden="true" />
              {r.copy}
            </PicturePress>
          </span>
        </div>
      ))}
    </ExamplePicture>
  );
}

function StepCheck({ s }: { s: AoDomainThreadSection }) {
  const c = s.check;
  const k = s.cert;
  return (
    <>
      <div aria-label={c.alt} className="ao-od-frame" role="img">
        <div aria-hidden="true" className="contents">
          <span className="ao-od-chkrow">
            <span className="ao-od-addr ao-od-mono">{c.address}</span>
            <span className="ao-od-state">
              <span className="ld-st warn ao-od-c3">
                <Clock />
                {c.checking}
              </span>
              <span className="ld-st ok ao-od-v3">
                <CircleCheck />
                {c.verified}
              </span>
            </span>
          </span>
          <span className="ao-od-prog">
            {c.stages.map((t, i) => (
              <span className="ao-od-pg" key={t} style={{ "--k": i } as Vars}>
                <i />
                {t}
              </span>
            ))}
          </span>
        </div>
      </div>
      <div aria-label={k.alt} className="ao-od-cert" role="img">
        <div aria-hidden="true" className="contents">
          <span className="ao-od-ct">
            <span className="ao-od-ctw">
              <b>{k.title}</b>
              <span className="ao-od-mono">{k.address}</span>
            </span>
            <span className="ao-od-seal">
              <Check />
            </span>
          </span>
          <span className="ao-od-cl">
            <i style={{ "--w": "92%" } as Vars} />
            <i style={{ "--w": "64%" } as Vars} />
          </span>
          <span className="ao-od-cf">
            <span className="ld-st ok">
              <CircleCheck />
              {k.issued}
            </span>
            <span className="ao-od-cm">{k.renews}</span>
          </span>
        </div>
      </div>
    </>
  );
}

/* ─── where it shows ────────────────────────────────────────────────────────────────────── */

/** The address bar of one frame: lock, the address, Verified; a press shows the example note. */
function Pill({ address, verified }: { address: string; verified: string }) {
  return (
    <PicturePress className="ao-od-pill ao-od-x" label={address}>
      <Lock aria-hidden="true" />
      <span className="ao-od-mono">{address}</span>
      <span className="ld-st ok">
        <Check aria-hidden="true" />
        {verified}
      </span>
    </PicturePress>
  );
}

function Mini({ academy, children }: { academy: string; children: React.ReactNode }) {
  return (
    <span className="ao-od-mini">
      <span className="ao-od-ph">
        <AoCrest size={24} />
        <b>{academy}</b>
      </span>
      {children}
    </span>
  );
}

type ConsoleRow = AoDomainShowsSection["console"]["rows"][number];

function Row({ row: r }: { row: ConsoleRow }) {
  return (
    <>
      <i aria-hidden="true" className={cn("ao-od-stripe", `ao-od-t-${r.tone}`)} />
      <b>{r.time}</b>
      {r.name}
    </>
  );
}

export function DomainShows({ section: s }: SectionProps<AoDomainShowsSection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ao-od-volt" id={s.anchor ?? "shows"}>
      <div className="ld-wrap">
        <Head eyebrow={s.label} id={id} lede={s.lead} mark={s.titleMark} title={s.title ?? ""} />
        <div className="ao-od-sfs">
          <figure className="ao-od-sf">
            <figcaption>
              <b>{s.console.title}</b>
              <span>{s.console.text}</span>
            </figcaption>
            <ExamplePicture className="ao-od-sfr light" label={s.console.alt}>
              <Pill address={s.console.address} verified={s.verified} />
              <Mini academy={s.academy}>
                <b className="ao-od-pt">{s.console.heading}</b>
                {s.console.rows.map((r) => (
                  <ExampleRow
                    className="ao-od-row ao-od-x"
                    detail={
                      <span className="ao-od-row">
                        <Row row={r} />
                      </span>
                    }
                    key={r.time}
                    title={`${r.time} ${r.name}`}
                  >
                    <Row row={r} />
                  </ExampleRow>
                ))}
              </Mini>
            </ExamplePicture>
          </figure>
          <figure className="ao-od-sf">
            <figcaption>
              <b>{s.signup.title}</b>
              <span>{s.signup.text}</span>
            </figcaption>
            <ExamplePicture className="ao-od-sfr light" label={s.signup.alt}>
              <Pill address={s.signup.address} verified={s.verified} />
              <Mini academy={s.academy}>
                <b className="ao-od-pt">{s.signup.heading}</b>
                {s.signup.fields.map((f) => (
                  <PicturePress className="ao-od-fld ao-od-x" key={f}>
                    {f}
                  </PicturePress>
                ))}
                <PicturePress className="ao-od-pbtn ao-od-x">{s.signup.button}</PicturePress>
              </Mini>
            </ExamplePicture>
          </figure>
          <figure className="ao-od-sf">
            <figcaption>
              <b>{s.email.title}</b>
              <span>{s.email.text}</span>
            </figcaption>
            <ExamplePicture className="ao-od-sfr light" label={s.email.alt}>
              <span className="ao-od-mini">
                <span className="ao-od-mh">
                  <span className="ao-od-mc">
                    <b>{s.email.from}</b>
                    <span>{s.email.subject}</span>
                  </span>
                  <span className="ao-od-mt">{s.email.time}</span>
                </span>
                <i aria-hidden="true" className="ao-od-ln" style={{ "--w": "92%" } as Vars} />
                <i aria-hidden="true" className="ao-od-ln" style={{ "--w": "70%" } as Vars} />
                <PicturePress className="ao-od-link ao-od-mono ao-od-x">
                  {s.email.link}
                </PicturePress>
                <i aria-hidden="true" className="ao-od-ln" style={{ "--w": "44%" } as Vars} />
              </span>
              <Pill address={s.email.address} verified={s.verified} />
            </ExamplePicture>
          </figure>
        </div>
        <p className="ao-od-auth">{s.note}</p>
      </div>
    </section>
  );
}
