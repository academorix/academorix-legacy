/**
 * E-signatures (`/pricing/add-ons/e-signatures`), boards LandAddOnESignaturesP1 / P2 and the three
 * phone parts. Its own parts:
 *
 *   SignHero    a centred warm-paper stage: one participation waiver. It rises, the signature draws
 *               itself along the line, a round seal ("Signed 14 Nov, 16:32. Locked.") presses in, the
 *               padlock closes on the edge and the edge turns to a solid keyline. Loops while on screen
 *               (`LoopStage`: pauses on hover, focus, a hidden tab; restarts on return), resting
 *               on the locked waiver between plays.
 *   SignRecord  a Night stage: the audit trail as a thread (sent, signed, fingerprint, device,
 *               locked) beside the consent form as the guardian sees it in the family app. Static.
 *
 * Both documents answer a press (ui.md "Frames"; `kit/example-picture`): the hero's locked waiver is a
 * labelled group whose agree line shows the example note (a signed document cannot change); in the
 * form the agree box ticks and unticks (`./sign-client`, back after 20 s untouched) and the name, the
 * signature box, Sign and Decline show the example note. Local state only.
 *
 * Shared parts (needs, price by plan, questions, related, the closing band): `../shared`.
 * CSS: `src/styles/land/addons-sms-sender.css`, prefixed `.ao-es-`.
 */
import { Check, File, Lock, LockOpen } from "@gravity-ui/icons";

import type { AoSignHeroSection, AoSignRecordSection } from "@/src/constants/marketing/content";
import { legalLangAttrs } from "@/src/constants/marketing/content/legal-text.constant";

import { Chip, Head } from "../../../kit/base";
import { ExamplePicture, PicturePress } from "../../../kit/example-picture";
import { LoopStage } from "../../../kit/loop-stage";
import type { SectionProps } from "../../types";
import { AddOnHeroShell } from "../shared/hero";
import { SignAgree } from "./sign-client";
import { SignMark } from "./sign-mark";

export function SignHero({ section: s, site }: SectionProps<AoSignHeroSection>) {
  const d = s.doc;
  return (
    <AddOnHeroShell className="ao-es-hero ao-panel" section={s} site={site}>
      <ExamplePicture className="ao-es-doc" label={s.alt}>
        <LoopStage every={6500}>
          <div className="ao-es-sheet">
            <div className="ao-es-dh">
              <span aria-hidden="true" className="ao-es-tile">
                <span className="ao-crest" />
              </span>
              <span className="t">
                <b>{d.academy}</b>
                <small>{d.kind}</small>
              </span>
            </div>
            <p className="ao-es-ttl">{d.title}</p>
            <p className="ao-es-p" {...legalLangAttrs(site.locale)}>
              {d.body}
            </p>
            <PicturePress className="ao-es-ck">
              <span aria-hidden="true" className="ao-es-box on">
                <Check />
              </span>
              <span {...legalLangAttrs(site.locale)}>{d.agree}</span>
            </PicturePress>
            <div className="ao-es-sg">
              <small>{d.signedBy}</small>
              <SignMark draw start />
              <span className="ao-es-line" />
            </div>
            <div className="ao-es-fp">
              <span>{d.fingerprintLabel}</span>
              <span className="ao-es-mono">{d.fingerprint}</span>
            </div>
          </div>
          <div className="ao-es-seal">
            <b>{d.seal.title}</b>
            <span>{d.seal.when}</span>
            <i>{d.seal.locked}</i>
          </div>
          <div aria-hidden="true" className="ao-es-lock">
            <LockOpen className="open" />
            <Lock className="shut" />
          </div>
        </LoopStage>
      </ExamplePicture>
    </AddOnHeroShell>
  );
}

export function SignRecord({ section: s, site }: SectionProps<AoSignRecordSection>) {
  const id = `${s._key}-h`;
  const f = s.form;
  return (
    <section aria-labelledby={id} className="ld-sec ao-es-night" id={s.anchor ?? "record"}>
      <div className="ld-wrap ao-es-split">
        <div>
          <Head eyebrow={s.label} id={id} lede={s.body} mark={s.titleMark} title={s.title ?? ""} />
          <ol aria-label={s.threadAlt} className="ao-es-thread">
            {s.thread.map((t) => (
              <li key={t.step}>
                <span aria-hidden="true" className="dot" />
                <span>
                  <span className="hd">
                    <b>{t.step}</b>
                    <span>{t.when}</span>
                  </span>
                  <p>{t.text}</p>
                  {t.value ? <span className="ao-es-mono">{t.value}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <p className="ao-es-form-cap">
            <File aria-hidden="true" />
            {f.caption}
          </p>
          <ExamplePicture className="ao-es-form light" label={f.alt}>
            <div className="tp">
              <span aria-hidden="true" className="ao-es-tile">
                <span className="ao-crest" />
              </span>
              <span className="t">
                <b>{f.academy}</b>
                <small>{f.deadline}</small>
              </span>
              <Chip>{f.status}</Chip>
            </div>
            <p className="ttl">{f.title}</p>
            <span className="ao-es-p" {...legalLangAttrs(site.locale)}>
              {f.body}
            </span>
            <SignAgree>
              <span {...legalLangAttrs(site.locale)}>{f.agree}</span>
            </SignAgree>
            <span className="fl">
              <small aria-hidden="true">{f.nameLabel}</small>
              <PicturePress className="ao-es-fld" label={`${f.nameLabel}: ${f.name}`}>
                {f.name}
              </PicturePress>
            </span>
            <span className="fl">
              <small aria-hidden="true">{f.drawLabel}</small>
              <PicturePress className="ao-es-sigbox" label={f.drawLabel}>
                <SignMark />
              </PicturePress>
            </span>
            <span className="btns">
              <PicturePress className="ao-es-btn">{f.sign}</PicturePress>
              <PicturePress className="ao-es-btn q">{f.decline}</PicturePress>
            </span>
            <span className="nt">
              <Lock aria-hidden="true" />
              <span>{f.note}</span>
            </span>
          </ExamplePicture>
        </div>
      </div>
    </section>
  );
}
