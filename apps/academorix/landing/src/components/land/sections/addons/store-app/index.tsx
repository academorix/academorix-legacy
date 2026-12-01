/**
 * Branded store app (`/pricing/add-ons/store-app`), boards LandAddOnStoreAppP1 / P2 and the
 * three phone parts. Its own parts:
 *
 *   StoreHero      the lime stage (no slanted panel in a hero, PAGE-TYPES 11): the headline runs across
 *                  the whole stage, a phone home screen stands in the middle and bleeds off the bottom,
 *                  a store page preview on the right.
 *                  The academy's icon drops into the empty slot, bounces, a ring flashes once and its
 *                  name types under it. Loops while on screen (`LoopStage`: pauses on hover,
 *                  focus, a hidden tab; restarts on return), resting on the named icon between plays.
 *   StoreStands    Paper: "Where it stands", five steps with no dates as a stepped track that rises
 *                  one step after another. One slow pulse on the step being built.
 *   StoreListing   a Night stage: the store texts in English and Arabic side by side.
 *
 * The hero's two pictures answer a press (ui.md "Frames"; `kit/example-picture`, each a labelled
 * group, local state only): on the home screen every app and the academy's own icon show the example
 * note (the dock stays drawn); on the store page the Get button and the screenshots show it. The
 * stepped track has no control and stays a picture.
 *
 * Shared parts (needs, price by plan, questions, related, the closing band): `../shared`.
 * CSS: `src/styles/land/addons-sms-sender.css`, prefixed `.ao-sa-`.
 */
import {
  Book,
  Calendar,
  Camera,
  Check,
  Clock,
  Cloud,
  Comment,
  Compass,
  Envelope,
  FileText,
  Folder,
  Gear,
  ListCheck,
  MapPin,
  MusicNote,
  Person,
  Picture,
  Wallet,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ComponentType, CSSProperties, SVGProps } from "react";

import type {
  AoStoreHeroSection,
  AoStoreListingSection,
  AoStoreStandsSection,
} from "@/src/constants/marketing/content";

import { Chip, Eyebrow, Head, Title } from "#components/land/kit/base";
import { ExamplePicture, PicturePress } from "#components/land/kit/example-picture";
import { LoopStage } from "#components/land/kit/loop-stage";
import type { SectionProps } from "#components/land/sections/types";
import { AddOnHeroShell } from "../shared/hero";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;
type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** The system apps of the drawn home screen (decorative; their names are the document's words). */
const APP_ICON: Record<string, Icon> = {
  calendar: Calendar,
  mail: Envelope,
  image: Picture,
  pin: MapPin,
  note: FileText,
  clock: Clock,
  cloud: Cloud,
  camera: Camera,
  folder: Folder,
  music: MusicNote,
  book: Book,
  wallet: Wallet,
  list: ListCheck,
  gear: Gear,
  person: Person,
  compass: Compass,
  comment: Comment,
};

function Tile({ icon }: { icon: string }) {
  const I = APP_ICON[icon] ?? Gear;
  return (
    <span aria-hidden="true" className="ao-sa-t">
      <I />
    </span>
  );
}

/* ─── hero ──────────────────────────────────────────────────────────────────────────────── */

export function StoreHero({ section: s, site }: SectionProps<AoStoreHeroSection>) {
  const h = s.home;
  const l = s.listing;
  const before = h.apps.slice(0, 5);
  const after = h.apps.slice(5);
  return (
    <AddOnHeroShell className="ao-sa-hero ao-panel" section={s} site={site}>
      <LoopStage className="ao-sa-stage" every={5500}>
        <div className="ao-sa-pwrap">
          <ExamplePicture noteTop className="ao-sa-phone" label={s.alt}>
            <div className="ao-sa-scr">
              <div aria-hidden="true" className="ao-sa-st">
                <span>{h.time}</span>
                <span className="ao-sa-sig">
                  <i style={{ blockSize: 6 }} />
                  <i style={{ blockSize: 9 }} />
                  <i style={{ blockSize: 12 }} />
                  <i style={{ blockSize: 15 }} />
                </span>
              </div>
              <div className="ao-sa-grid">
                {before.map((a) => (
                  <PicturePress className="ao-sa-app rounded-[14px]" key={a.label}>
                    <Tile icon={a.icon} />
                    <span className="ao-sa-al">{a.label}</span>
                  </PicturePress>
                ))}
                <PicturePress className="ao-sa-app rounded-[14px]" label={h.own}>
                  <span aria-hidden="true" className="ao-sa-gh" />
                  <span aria-hidden="true" className="ao-sa-own">
                    <span className="ao-crest" />
                  </span>
                  <span aria-hidden="true" className="ao-sa-al n">
                    {h.own}
                  </span>
                </PicturePress>
                {after.map((a) => (
                  <PicturePress className="ao-sa-app rounded-[14px]" key={a.label}>
                    <Tile icon={a.icon} />
                    <span className="ao-sa-al">{a.label}</span>
                  </PicturePress>
                ))}
              </div>
              <div aria-hidden="true" className="ao-sa-dock">
                {h.dock.map((d) => (
                  <Tile icon={d} key={d} />
                ))}
              </div>
            </div>
          </ExamplePicture>
        </div>
        <ExamplePicture className="ao-sa-store light" label={s.listingAlt}>
          <Chip className="ao-sa-pv">{l.preview}</Chip>
          <div className="ao-sa-sh">
            <span aria-hidden="true" className="ao-sa-ic72">
              <span className="ao-crest" />
            </span>
            <span>
              <b>{l.name}</b>
              <small>{l.by}</small>
              <small>{l.line}</small>
            </span>
            <PicturePress className="ao-sa-get" label={`${l.get}: ${l.name}`}>
              {l.get}
            </PicturePress>
          </div>
          <div className="ao-sa-facts">
            {l.facts.map((f) => (
              <span key={f.label}>
                {f.label}
                <b>{f.value}</b>
              </span>
            ))}
          </div>
          <div className="ao-sa-shots">
            {l.shots.map((sh) => (
              <PicturePress className="ao-sa-shot text-start" key={sh.title}>
                <b>{sh.title}</b>
                {sh.kind === "today" ? (
                  <>
                    <span className="row2">
                      <span className="dot" />
                      <i style={{ flex: 1 }} />
                    </span>
                    <span className="row2">
                      <span className="dot" />
                      <i style={{ flex: 1 }} />
                    </span>
                    <i style={{ inlineSize: "60%" }} />
                  </>
                ) : sh.kind === "fees" ? (
                  <>
                    <span className="amt">{sh.amount}</span>
                    <i style={{ inlineSize: "70%" }} />
                    <span className="bar" style={{ marginBlockStart: "auto" }} />
                  </>
                ) : (
                  <>
                    <i style={{ inlineSize: "100%" }} />
                    <i style={{ inlineSize: "84%" }} />
                    <i style={{ inlineSize: "92%" }} />
                    <i style={{ inlineSize: "48%" }} />
                  </>
                )}
              </PicturePress>
            ))}
          </div>
          <p className="ao-sa-desc">{l.text}</p>
        </ExamplePicture>
      </LoopStage>
    </AddOnHeroShell>
  );
}

/* ─── where it stands ───────────────────────────────────────────────────────────────────── */

export function StoreStands({ section: s }: SectionProps<AoStoreStandsSection>) {
  const id = `${s._key}-h`;
  return (
    <section
      aria-labelledby={id}
      className="ld-sec ao-sa-stands"
      data-motion="mark"
      id={s.anchor ?? "how"}
    >
      <div className="ld-wrap">
        <div aria-label={s.alt} className="ao-sa-track" role="img">
          <div aria-hidden="true" className="contents">
            <div className="ao-sa-head ld-head">
              <div className="ao-sa-eyebrow">
                <Eyebrow>{s.label}</Eyebrow>
                <Chip>{s.example}</Chip>
              </div>
              <Title mark={s.titleMark}>{s.title ?? ""}</Title>
            </div>
            {s.steps.map((st, i) => (
              <div
                className={cn("ao-sa-step", `s${i + 1}`, st.state)}
                key={st.title}
                style={{ "--i": i } as Vars}
              >
                <b className="n">{i + 1}</b>
                <h3>{st.title}</h3>
                <p>{st.text}</p>
                <span className="ao-sa-chip">
                  {st.state === "done" ? <Check /> : null}
                  {st.chip}
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="ao-sa-stnote">
          {s.notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ─── the store texts, two languages ────────────────────────────────────────────────────── */

export function StoreListing({ section: s }: SectionProps<AoStoreListingSection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ao-sa-listing" id={s.anchor ?? "listing"}>
      <div className="ld-wrap">
        <div className="ao-sa-lh">
          <Head eyebrow={s.label} id={id} mark={s.titleMark} title={s.title ?? ""} />
          <p className="ld-lead text-muted">{s.body}</p>
        </div>
        <div className="ao-sa-two">
          {s.texts.map((t) => (
            <article className="ao-sa-tx" dir={t.dir} key={t.lang} lang={t.lang}>
              <Chip className="lang">{t.chip}</Chip>
              <div className="top">
                <span className="ao-sa-ic72">
                  <span className="ao-crest" />
                </span>
                <span>
                  <h3>{t.name}</h3>
                  <div className="sub">{t.sub}</div>
                </span>
              </div>
              {t.fields.map((f) => (
                <div className="f" key={f.label}>
                  <span className="k">{f.label}</span>
                  <span className="v">{f.value}</span>
                </div>
              ))}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
