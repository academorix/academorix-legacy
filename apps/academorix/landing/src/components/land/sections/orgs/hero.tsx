/**
 * The Enterprise page's hero (`entHero`, LandEnterprise v2 P1 / PhoneP1): label, the page title with
 * its last words in the mark colour, a sentence, the lime "Talk to us" and a quiet action, and on
 * the right the roll-up (no screens in the hero): the organization card with its two figures and
 * the second currency on its own line, wires down to its three academies side by side (wide) or a
 * tree of academy rows (phones), and a caption. Under it, who the page is for as three cards.
 *
 * The roll-up is a drawing of sample data that answers a press (ui.md "Frames"; `kit/example-picture`,
 * a group named by its `label`): each academy, a card on wide screens and a row of the tree on
 * phones, opens its detail (status, place, athletes, currency and its note) in a drawer over the
 * roll-up; Escape or Close shuts it and the focus goes back to the academy; an open detail closes
 * after 20 s untouched. Local state only. Both layouts are in the markup and CSS picks one (the
 * other is `display: none`, out of the focus order), so nothing moves after the first paint.
 */
import { ArrowRotateRight, CircleCheck, Pencil } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import { Icon } from "#components/land/brand/icon";
import { Actions, Cta } from "#components/land/kit/cta";
import { ExamplePicture, PictureOpen } from "#components/land/kit/example-picture";
import type { EntHeroSection, EntRollAcademy, EntRollup } from "@/src/constants/marketing/content";

import type { SectionProps } from "../types";
import { EntCrest, EntFlag, EntLabel, EntSec } from "./parts";

/** The title with its `mark` words in the mark colour (the board's `em`). */
function HeroTitle({ title, mark }: { title: string; mark?: string }) {
  const i = mark ? title.indexOf(mark) : -1;
  if (!mark || i < 0) return title;
  return (
    <>
      {title.slice(0, i)}
      <span className="text-mark">{mark}</span>
      {title.slice(i + mark.length)}
    </>
  );
}

function AcStatus({ a }: { a: EntRollAcademy }) {
  return a.status === "live" ? (
    <span className="ld-st ok">
      <CircleCheck aria-hidden="true" />
      {a.statusLabel}
    </span>
  ) : (
    <span className="ld-st new">
      <Pencil aria-hidden="true" />
      {a.statusLabel}
    </span>
  );
}

function Cur({ a }: { a: EntRollAcademy }) {
  return <span className={cn("en-cur", a.currency.kind)}>{a.currency.code}</span>;
}

/** An academy's detail, in the roll-up's drawer: its status, place, athletes, money and note. */
function AcDetail({ a, word }: { a: EntRollAcademy; word: string }) {
  return (
    <span className="flex flex-col items-start gap-2.5">
      <AcStatus a={a} />
      <span className="en-ac-m">
        <EntFlag country={a.country} />
        {a.place}
      </span>
      <span className="en-ac-v">
        <b>{a.athletes}</b>
        {word}
      </span>
      <span className="en-ac-c">
        <span className="en-ac-row">
          <Cur a={a} />
          {a.money ? (
            <span className={a.currency.kind === "none" ? "en-ac-q" : "en-num"}>{a.money}</span>
          ) : null}
        </span>
        <small>{a.note}</small>
      </span>
    </span>
  );
}

/** Wide screens: one academy card under the wires; a press opens its detail. */
function AcCard({ a, word }: { a: EntRollAcademy; word: string }) {
  return (
    <PictureOpen
      className={cn("en-ac text-start", a.status === "setup" && "setup")}
      detail={<AcDetail a={a} word={word} />}
      title={a.name}
    >
      <span className="en-ac-top">
        <EntCrest />
        <AcStatus a={a} />
      </span>
      <b className="en-ac-n">{a.name}</b>
      <span className="en-ac-m">
        <EntFlag country={a.country} />
        {a.place}
      </span>
      <span className="en-ac-v">
        <b>{a.athletes}</b>
        {word}
      </span>
      <span className="en-ac-c">
        <span className="en-ac-row">
          <Cur a={a} />
          {a.money ? (
            <span className={a.currency.kind === "none" ? "en-ac-q" : "en-num"}>{a.money}</span>
          ) : null}
        </span>
        <small>{a.note}</small>
      </span>
    </PictureOpen>
  );
}

/** Phones: one academy row on the tree; a press opens its detail. */
function AcRow({ a, word }: { a: EntRollAcademy; word: string }) {
  return (
    <li className="flex min-w-0 flex-col">
      <PictureOpen
        className={cn("en-ac en-tw text-start", a.status === "setup" && "setup")}
        detail={<AcDetail a={a} word={word} />}
        title={a.name}
      >
        <i aria-hidden="true" className="en-tw-v" />
        <i aria-hidden="true" className="en-tw-h" />
        {a.status === "live" ? <i aria-hidden="true" className="en-tw-n" /> : null}
        <span className="en-ac-t">
          <EntCrest size="s" />
          <b className="en-ac-n">{a.name}</b>
          <AcStatus a={a} />
        </span>
        <span className="en-ac-r">
          <span className="en-ac-m">
            <EntFlag country={a.country} />
            {a.place}
          </span>
          <span className="en-ac-v">
            <b>{a.athletes}</b>
            {word}
          </span>
        </span>
        <span className="en-ac-c">
          <Cur a={a} />
          {a.money && a.currency.kind !== "none" ? <span className="en-num">{a.money}</span> : null}
          <small className={a.currency.kind === "none" ? "en-ac-q" : undefined}>
            {a.notePhone ?? a.note}
          </small>
        </span>
      </PictureOpen>
    </li>
  );
}

/**
 * The wires from the organization down to its academies (wide screens): the stem, one branch to
 * each academy's centre (dotted for one still in set-up mode) and a node at each lit corner.
 */
function Wires({ academies }: { academies: EntRollAcademy[] }) {
  const n = academies.length;
  const at = (i: number) => `calc((100% - ${(n - 1) * 18}px) / ${n} * ${i + 0.5} + ${i * 18}px)`;
  return (
    <span aria-hidden="true" className="en-wires">
      <i className="en-w-stem" />
      <i className="en-w-node" style={{ "--x": "50%" } as CSSProperties} />
      {academies.map((a, i) => {
        const x = at(i);
        const dotted = a.status === "setup";
        const left = (i + 0.5) / n < 0.5;
        const centre = Math.abs((i + 0.5) / n - 0.5) < 0.01;
        return (
          <span key={a.name} className={cn("contents", dotted && "en-w-dot")}>
            {centre ? null : (
              <i
                className="en-w-bar"
                style={
                  {
                    "--from": left ? x : "50%",
                    "--to": left ? "50%" : x,
                  } as CSSProperties
                }
              />
            )}
            <i className="en-w-drop" style={{ "--x": x } as CSSProperties} />
            {!dotted && !centre ? (
              <i className="en-w-node" style={{ "--x": x } as CSSProperties} />
            ) : null}
          </span>
        );
      })}
    </span>
  );
}

function Rollup({ r }: { r: EntRollup }) {
  const [f1, f2] = r.group.figures;
  return (
    <ExamplePicture className="en-roll" label={r.label}>
      <div className="en-grp">
        <div className="en-grp-h">
          <EntCrest size="l" />
          <span className="en-grp-name">
            <b>{r.group.name}</b>
            <span className="en-wide">{r.group.meta}</span>
            <span className="en-narrow">{r.group.metaPhone ?? r.group.meta}</span>
          </span>
          <span className="en-asof">
            {/* rtl-physical: a refresh arrow is a rotation, not a direction */}
            <ArrowRotateRight aria-hidden="true" />
            {r.group.asOf}
          </span>
        </div>
        <div className="en-grp-k">
          {[f1, f2].filter(Boolean).map((f) => (
            <span key={f.label} className="en-kv">
              <b>{f.value}</b>
              <span>{f.label}</span>
            </span>
          ))}
        </div>
        <div className="en-grp-f">
          <span className="en-cur own">{r.group.own.currency}</span>
          <span>
            <span className="en-num">{r.group.own.value}</span>{" "}
            <span className="en-wide">{r.group.own.text}</span>
            <span className="en-narrow">{r.group.own.textPhone ?? r.group.own.text}</span>
          </span>
        </div>
      </div>

      {/* wide screens: wires down to the academies side by side */}
      <div className="en-roll-wide">
        <Wires academies={r.academies} />
        <div className="en-acs">
          {r.academies.map((a) => (
            <AcCard key={a.name} a={a} word={r.athletesWord} />
          ))}
        </div>
      </div>

      {/* phones: the academies as a tree */}
      <ul className="en-tree">
        {r.academies.map((a) => (
          <AcRow key={a.name} a={a} word={r.athletesWord} />
        ))}
      </ul>

      <p className="fr-cap en-roll-cap">
        <span className="en-wide">{r.caption}</span>
        <span className="en-narrow">{r.captionPhone ?? r.caption}</span>
      </p>
    </ExamplePicture>
  );
}

export function EntHero({ section }: SectionProps<EntHeroSection>) {
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  const [primary, secondary] = section.ctas;
  return (
    <EntSec className="en-hero" id={id} labelledBy={headingId}>
      <div className="en-hero-g">
        <div className="en-hero-text">
          <EntLabel label={section.label} />
          <h1 className="en-h1" id={headingId}>
            <HeroTitle mark={section.titleMark} title={section.title} />
          </h1>
          <p className="en-lead">{section.body}</p>
          <Actions className="en-hero-actions">
            {primary ? (
              <Cta href={primary.href} size="lg" track="enterprise.hero.talk" variant="primary">
                {primary.label}
              </Cta>
            ) : null}
            {secondary ? (
              <Cta
                href={secondary.href}
                size="lg"
                track="enterprise.hero.security"
                variant="secondary"
              >
                {secondary.label}
              </Cta>
            ) : null}
          </Actions>
        </div>
        <Rollup r={section.rollup} />
      </div>
      <ul aria-label={section.audienceLabel} className="en-auds">
        {section.audience.map((a) => (
          <li key={a.title} className="en-aud en-cardbox">
            <span aria-hidden="true" className="en-aud-i">
              <Icon name={a.icon} />
            </span>
            <b>{a.title}</b>
            <span>{a.text}</span>
          </li>
        ))}
      </ul>
    </EntSec>
  );
}
