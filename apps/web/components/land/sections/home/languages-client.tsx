"use client";

import { ArrowLeft, ChevronRight } from "@gravity-ui/icons";
import { useState, type CSSProperties } from "react";
import Image from "next/image";

import type { HomeLanguagesSection } from "@/lib/marketing/content";

import { BrowserFrame, PhoneCrop } from "../../kit/frames";
import { WipeBars, motion } from "../../kit/motion";

/** The order of a language's lines (documented on `HomeLanguage`, schema/land/home.ts). */
const L = {
  name: 0,
  crumb: 1,
  page: 2,
  chip: 3,
  to: 4,
  toV: 5,
  nl: 6,
  nT: 7,
  date: 8,
  fee: 9,
  prog: 10,
  progV: 11,
  back: 12,
  send: 13,
  pn: 14,
  label: 15,
  sender: 16,
  body: 17,
  pfee: 18,
} as const;

type Language = HomeLanguagesSection["languages"][number];

/** The three people of the "everyone picks their own" proof: drawn avatars, never photos of a child. */
const PEOPLE = [
  "/brand/avatars/guardian.svg",
  "/brand/avatars/athlete.svg",
  "/brand/avatars/coach.svg",
];

const line = (l: Language, i: number) => l.language[i] ?? "";

/** The console's new-notice screen in one language; the layout follows that language's direction. */
function Console({ l }: { l: Language }) {
  return (
    <div className="h3l-cv" dir={l.dir} lang={l.code}>
      <span className="h3l-row">
        <span className="h3l-crumb">
          <span>{line(l, L.crumb)}</span>
          {/* rtl-mirrored: .h3l-dirx in home.css */}
          <ChevronRight aria-hidden="true" className="h3l-dirx" />
          <b>{line(l, L.page)}</b>
        </span>
        <span className="h3l-st">{line(l, L.chip)}</span>
      </span>
      <span className="h3l-fl">
        <small>{line(l, L.to)}</small>
        <b>{line(l, L.toV)}</b>
      </span>
      <span className="h3l-fl">
        <small>{line(l, L.nl)}</small>
        <b>{line(l, L.nT)}</b>
      </span>
      <span className="h3l-meta">
        <span>{line(l, L.date)}</span>
        <span>{line(l, L.fee)}</span>
      </span>
      <span className="h3l-prog">
        <small>{line(l, L.prog)}</small>
        <span className="h3l-bar">
          <i />
        </span>
        <b>{line(l, L.progV)}</b>
      </span>
      <span className="h3l-act">
        <span className="h3l-back">
          {/* rtl-mirrored: .h3l-dirx in home.css */}
          <ArrowLeft aria-hidden="true" className="h3l-dirx" />
          {line(l, L.back)}
        </span>
        <span className="h3l-send">{line(l, L.send)}</span>
      </span>
    </div>
  );
}

/** The family's phone: the same notice, the same time and amount, in the family's own language. */
function Phone({ l, i }: { l: Language; i: number }) {
  const sentence = `${line(l, L.name)}: ${line(l, L.nT)}. ${line(l, L.body)} ${line(l, L.pfee)}`;
  return (
    <div className="h3l-pw" style={{ "--i": i } as CSSProperties}>
      <div aria-label={sentence} className="h3l-ph" dir={l.dir} lang={l.code} role="img">
        <PhoneCrop show={0.62} theme="light" width={270}>
          <div aria-hidden="true" className="h3l-ps" dir={l.dir} lang={l.code}>
            <span className="h3l-pn">
              {/* rtl-mirrored: .h3l-dirx in home.css */}
              <ArrowLeft aria-hidden="true" className="h3l-dirx" />
              {line(l, L.pn)}
            </span>
            <span className="h3l-note">
              <span className="h3l-nl">
                <i />
                {line(l, L.label)} · {line(l, L.sender)}
              </span>
              <b className="h3l-nt">{line(l, L.nT)}</b>
              <span className="h3l-nb">{line(l, L.body)}</span>
              <span className="h3l-nf">{line(l, L.pfee)}</span>
            </span>
            {/* the next notice in the list, drawn faded (decorative, no words) */}
            <span className="h3l-note2" />
          </div>
        </PhoneCrop>
      </div>
      <span className="h3l-pl" lang={l.code}>
        {line(l, L.name)}
      </span>
    </div>
  );
}

/**
 * The picture, the switch and the four proofs of "One academy, every family's language". The switch
 * is three radios: it changes only the console frame, in place (the layout mirrors with a slide, the
 * date and the money re-set, the arrows turn); the three phones always show their own language. The
 * demos are CSS that plays once when the list comes into view (the kit's motion runtime sets
 * `data-in`); with reduced motion everything shows its settled state.
 */
export function LanguagesDemo({
  languages,
  labels,
  proofs,
  demo,
  locale,
}: {
  languages: HomeLanguagesSection["languages"];
  labels: HomeLanguagesSection["labels"];
  proofs: HomeLanguagesSection["proofs"];
  demo: HomeLanguagesSection["demo"];
  locale: string;
}) {
  const first = languages.find((l) => l.code === locale) ?? languages[0];
  const [code, setCode] = useState(first?.code ?? "en");
  const active = languages.find((l) => l.code === code) ?? first;
  if (!active) return null;
  return (
    <div className="h3l">
      <div className="h3l-pic" {...motion("rise")}>
        <div className="h3l-con" {...motion("wipe")}>
          <div aria-label={labels.console} className="h3l-conf" role="img">
            <BrowserFrame bar="none" theme="light">
              <div key={active.code} className="h3l-slide" data-dir={active.dir}>
                <Console l={active} />
              </div>
            </BrowserFrame>
          </div>
          <WipeBars />
        </div>
        <span aria-hidden="true" className="h3l-flow">
          <i />
          <i />
          <i />
        </span>
        <div aria-label={labels.phones} className="h3l-phones" role="group">
          {languages.map((l, i) => (
            <Phone key={l.code} i={i} l={l} />
          ))}
        </div>
      </div>
      <div aria-label={labels.switch} className="h3l-sw" role="radiogroup">
        {languages.map((l) => (
          <label key={l.code} lang={l.code}>
            <input
              checked={l.code === active.code}
              className="sr-only"
              name="h3l-lang"
              type="radio"
              value={l.code}
              onChange={() => setCode(l.code)}
            />
            <span>{line(l, L.name)}</span>
          </label>
        ))}
      </div>
      <ul aria-label={labels.proofs} className="h3l-proofs" {...motion("rise")}>
        {proofs.map((p, i) => (
          <li key={p.key} className="h3l-pf" style={{ "--i": i } as CSSProperties}>
            <div aria-hidden="true" className={`h3l-pd h3l-d-${p.key}`}>
              {p.key === "mirror" ? (
                <>
                  <span className="h3l-d1a">
                    {/* rtl-physical: proof picture, the h3l-flip animation turns it with the layout */}
                    <ArrowLeft className="size-4" />
                  </span>
                  <span className="h3l-d1b">
                    <i />
                  </span>
                  <b>60%</b>
                </>
              ) : null}
              {p.key === "pick" ? (
                <>
                  {languages.slice(0, 3).map((l, j) => (
                    <span key={l.code} className="h3l-d2p" style={{ "--j": j } as CSSProperties}>
                      <Image
                        alt=""
                        height={28}
                        src={PEOPLE[j] ?? PEOPLE[0] ?? ""}
                        unoptimized
                        width={28}
                      />
                      <i lang={l.code}>{line(l, L.name)}</i>
                    </span>
                  ))}
                </>
              ) : null}
              {p.key === "digits" ? (
                <>
                  <span className="h3l-d3n">
                    <span className="a">{demo.latin}</span>
                    <span className="b">{demo.eastern}</span>
                  </span>
                  <span className="h3l-d3s">
                    <i />
                  </span>
                  <span className="h3l-d3t">
                    <span className="a">{demo.latinNote}</span>
                    <span className="b">{demo.easternNote}</span>
                  </span>
                </>
              ) : null}
              {p.key === "money" ? (
                <>
                  <span className="h3l-d4c">
                    <span className="cc">
                      {demo.currencies.map((c, j) => (
                        <b key={c} style={{ "--c": j } as CSSProperties}>
                          {c}
                        </b>
                      ))}
                    </span>
                    <span className="am" dir="ltr">
                      {demo.amount}
                    </span>
                  </span>
                  <span className="h3l-d4w">
                    <i />
                    {demo.ownWord}
                  </span>
                </>
              ) : null}
            </div>
            <h3 className="ld-h4">{p.title}</h3>
            <p className="ld-small text-muted">{p.body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
