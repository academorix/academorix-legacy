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
 * The pictures answer a press (ui.md "Frames"; `kit/example-picture`, each a labelled group, local
 * state only, back as drawn after 20 s untouched): in the hero inbox the folders are a choice (a
 * radio group; the chosen folder keeps its tint and weight) and every email opens its detail in a
 * drawer over the inbox, and the search shows the example note; in the proof mail every header row
 * opens its detail and the email's button shows the note; in the test card the To field and Send show
 * the note. The fallback's From card has no control and stays a picture.
 *
 * "What you need", price by plan, questions, related and the closing band are the shared ones.
 * CSS: `src/styles/land/addons-email-sender.css`, every class `.ao-em-`. Live add-on (day one): its action is
 * the shell's "Book a demo".
 */
import { initialsOf } from "@academorix/ui/names";
import { Check, Magnifier } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties, ReactNode } from "react";

import type {
  AoEmailHeroSection,
  AoEmailProofSection,
  AoEmailSafeSection,
} from "@/src/constants/marketing/content";

import { Head } from "#components/land/kit/base";
import { demoPeople } from "#components/land/kit/demo-people";
import { ExampleRow } from "#components/land/kit/example-controls";
import { ExamplePicture, PicturePress } from "#components/land/kit/example-picture";
import { LandPerson } from "#components/land/kit/land-person";
import { LoopStage } from "#components/land/kit/loop-stage";
import type { SectionProps } from "#components/land/sections/types";
import { AoCrest } from "../brand/crest";
import { AddOnHeroShell } from "../shared/hero";
import { FolderChoice } from "./inbox-client";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

/** What an email's drawer shows: who sent it (and from which address), when, the subject and its start. */
function MailDetail({
  from,
  address,
  subject,
  preview,
  time,
}: {
  from: ReactNode;
  address?: string;
  subject: string;
  preview: string;
  time: string;
}) {
  return (
    <>
      <span className="flex flex-col gap-0.5">
        <b className="inline-flex items-center gap-1.5 font-semibold">{from}</b>
        {address ? <small className="text-muted">{address}</small> : null}
        <small className="text-muted tabular-nums">{time}</small>
      </span>
      <b className="font-semibold">{subject}</b>
      <p className="m-0 text-muted">{preview}</p>
    </>
  );
}

export function EmailHero({ section: s, site }: SectionProps<AoEmailHeroSection>) {
  const i = s.inbox;
  const t = i.top;
  const faceOf = demoPeople(
    "email-sender",
    i.rows.filter((r) => !r.org).map((r) => r.who),
  );
  return (
    <AddOnHeroShell className="ao-em-hero" section={s} site={site}>
      <LoopStage className="ao-em-win" every={6000}>
        <ExamplePicture className="contents" label={s.alt}>
          <div className="ao-em-bar">
            <PicturePress className="ao-em-search">
              <Magnifier aria-hidden="true" />
              {i.search}
            </PicturePress>
            <span className="ld-st">{i.planned}</span>
          </div>
          <FolderChoice
            first={(i.folders.find((f) => f.on) ?? i.folders[0])?.name}
            options={i.folders.map((f) => ({
              id: f.name,
              label: f.count ? `${f.name}, ${f.count}` : f.name,
              content: (
                <>
                  {f.name}
                  {f.count ? (
                    <span aria-hidden="true" className="n">
                      {f.count}
                    </span>
                  ) : null}
                </>
              ),
            }))}
          />
          <div className="ao-em-list" data-motion="live" style={{ "--live-dur": "4800ms" } as Vars}>
            <ExampleRow
              className="ao-em-row ao-em-top"
              detail={
                <MailDetail
                  from={
                    <>
                      {t.name}
                      <span className="ao-em-tick">
                        <Check aria-hidden="true" />
                      </span>
                    </>
                  }
                  address={t.address}
                  preview={t.preview}
                  subject={t.subject}
                  time={t.time}
                />
              }
              title={`${t.name}: ${t.subject}`}
            >
              <span className="ao-em-dsc">
                <AoCrest size={26} />
              </span>
              <span className="ao-em-flip">
                <span aria-hidden="true" className="ao-em-fa">
                  <b>{t.via}</b>
                  <small>{t.viaAddress}</small>
                </span>
                <span className="ao-em-fb">
                  <b>
                    {t.name}
                    <span className="ao-em-tick">
                      <Check aria-hidden="true" />
                    </span>
                  </b>
                  <small>{t.address}</small>
                </span>
              </span>
              <span className="ao-em-what">
                <b>{t.subject}</b> · {t.preview}
              </span>
              <span className="ao-em-tm">{t.time}</span>
            </ExampleRow>
            {i.rows.map((r) => (
              <ExampleRow
                className="ao-em-row ao-em-read"
                detail={
                  <MailDetail from={r.who} preview={r.preview} subject={r.subject} time={r.time} />
                }
                key={r.who}
                title={`${r.who}: ${r.subject}`}
              >
                {/* A person is their cast character, never initials; an office or a business
                    (`org`) keeps letters, from the one rule (initialsOf). */}
                {r.org ? (
                  <span aria-hidden="true" className="ao-em-dsc">
                    {initialsOf(r.who)}
                  </span>
                ) : (
                  <LandPerson
                    className="ao-em-dsc"
                    decorative
                    demoId={faceOf(r.who)}
                    name={r.who}
                  />
                )}
                <span className="ao-em-who">
                  <b>{r.who}</b>
                </span>
                <span className="ao-em-what">
                  <b>{r.subject}</b> · {r.preview}
                </span>
                <span className="ao-em-tm">{r.time}</span>
              </ExampleRow>
            ))}
          </div>
        </ExamplePicture>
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
        <LoopStage as="figure" className="ao-em-mail" every={6500}>
          <ExamplePicture className="contents" label={m.alt}>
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
                    <Check aria-hidden="true" />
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
                  const chip = r.chip ? (
                    <span className="ao-em-chip">
                      <Check aria-hidden="true" />
                      {r.chip}
                    </span>
                  ) : null;
                  return (
                    <ExampleRow
                      className={cn("ao-em-dr", r.chip && "lit")}
                      detail={
                        <span className="flex flex-col items-start gap-2">
                          <span className="break-all">{r.value}</span>
                          {chip}
                        </span>
                      }
                      key={r.label}
                      style={{ "--r": rec } as Vars}
                      title={r.label}
                    >
                      <span>{r.label}</span>
                      <span className="v">{r.value}</span>
                      {chip}
                    </ExampleRow>
                  );
                })}
              </div>
            </div>
            <div className="ao-em-brand">
              <div className="ao-em-bh">
                <AoCrest size={22} />
                <b>{m.brand}</b>
                <i aria-hidden="true" />
              </div>
              <div className="ao-em-bb">
                <b>{m.heading}</b>
                <p>{m.text}</p>
                <div className="ao-em-tt">
                  {m.groups.map((g) => (
                    <span key={g.name}>
                      <i aria-hidden="true" className={TONE[g.tone]} />
                      {g.name}
                      <small>{g.when}</small>
                    </span>
                  ))}
                </div>
                <PicturePress className="ao-em-btn">{m.button}</PicturePress>
              </div>
            </div>
            <div className="ao-em-mfoot">{m.sent}</div>
          </ExamplePicture>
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
          <ExamplePicture className="ao-em-sc" label={t.alt}>
            <span className="ld-st">{t.chip}</span>
            <h3>{t.title}</h3>
            <p>{t.text}</p>
            <div className="ao-em-mini">
              <span className="ao-em-field">
                <span aria-hidden="true">{t.toLabel}</span>
                <PicturePress className="ao-em-input" label={`${t.toLabel}: ${t.to}`}>
                  {t.to}
                </PicturePress>
              </span>
              <PicturePress className="ao-em-send">{t.button}</PicturePress>
            </div>
          </ExamplePicture>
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
