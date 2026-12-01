/**
 * The proofs of the About chapters (ACA-2336): where each seat's answer shows in the product, as a
 * small sample screen on the stage, made from the kit's parts. Every word is content (translated
 * with the page); amounts are integer minor units printed by the landing's one money function; the
 * player card's layout and stat names come from the sport registry. The screen is one picture for
 * assistive technology (`alt`), except the player card, which is the kit's own control. Each plays
 * one small moment once in view (`AboutPlay`, `CardTurn`) and rests on its final state.
 *
 * A screen that draws a control answers a press (ui.md "Frames"; `kit/example-picture`): it is a
 * labelled group, and the pickup notice and the reminder button show the example note. The register,
 * schedule and concern screens draw no control and stay pictures. Local state only.
 *
 * - `pickup`: the family app on a phone, the notification and a one-time code (kit `Otp`);
 * - `register`, `schedule`: a screen of rows with their status chips;
 * - `invoices`: the overdue total, the reminder button and one invoice going Due → Reminded → Paid;
 * - `playerCard`: the kit `PlayerCard`, turned over once;
 * - `concern`: the three steps a concern takes, and the lock line.
 */
import { Lock } from "@gravity-ui/icons";
import type { ReactNode } from "react";

import type { AboutProof } from "@/src/constants/marketing/content";
import { fillNodes } from "@/src/constants/marketing/copy.constant";
import { priceText } from "@/src/constants/marketing/prices/money.constant";

import { Cap } from "#components/land/kit/base";
import { ExamplePicture, PicturePress } from "#components/land/kit/example-picture";
import { PhoneFrame, Stage } from "#components/land/kit/frames";
import { Otp } from "#components/land/kit/otp";
import { PlayerCard, playerCardView } from "#components/land/kit/player-card";
import { AboutChip, AboutRowView } from "./about-parts";
import { AboutPlay } from "./about-play";
import { CardTurn } from "./card-turn";

/**
 * A screen of the product without its device: the bar's words, the title, the rows. One picture
 * (`role="img"`), or with `live` a labelled group whose controls answer a press.
 */
function Screen({
  proof,
  live,
  children,
}: {
  proof: AboutProof;
  live?: boolean;
  children?: ReactNode;
}) {
  const body = (
    <>
      {proof.bar ? (
        <span aria-hidden="true" className="co-ab-screen-bar">
          {proof.bar}
        </span>
      ) : null}
      <div className="co-ab-screen-in">
        {proof.title ? (
          <p className="co-ab-screen-t">
            <b>{proof.title}</b>
            {proof.meta ? <span className="ld-fine">{proof.meta}</span> : null}
          </p>
        ) : null}
        {proof.rows?.length ? (
          <ul className="co-ab-rows">
            {proof.rows.map((r, i) => (
              <AboutRowView key={r.title} index={i} row={r} />
            ))}
          </ul>
        ) : null}
        {children}
      </div>
    </>
  );
  return live ? (
    <ExamplePicture className="co-ab-screen" label={proof.alt}>
      {body}
    </ExamplePicture>
  ) : (
    <div aria-label={proof.alt} className="co-ab-screen" role="img">
      {body}
    </div>
  );
}

function Pickup({ proof }: { proof: AboutProof }) {
  const { notice, code } = proof;
  return (
    <ExamplePicture className="co-ab-phone" label={proof.alt}>
      <PhoneFrame>
        <div className="co-ab-phone-in">
          {notice ? (
            <PicturePress className="co-ab-notice">
              <b>{notice.title}</b>
              <span>{notice.detail}</span>
            </PicturePress>
          ) : null}
          {code ? (
            <div className="co-ab-code">
              <b className="text-sm">{code.title}</b>
              <Otp expires={code.expires} label={code.label} size="sm" value={code.value} />
              <AboutChip status={code.status} />
            </div>
          ) : null}
        </div>
      </PhoneFrame>
    </ExamplePicture>
  );
}

function Invoices({ proof }: { proof: AboutProof }) {
  const m = proof.money;
  const amount = (minor: number) => (m ? priceText(minor, m.currency) : "");
  const states = proof.states ?? [];
  return (
    <Screen live proof={proof}>
      {proof.line && m ? (
        <p className="ld-small">
          {fillNodes(proof.line, {
            amount: (
              <b className="co-ab-money" dir="ltr">
                {amount(m.overdue)}
              </b>
            ),
          })}
        </p>
      ) : null}
      {proof.action ? <PicturePress className="co-ab-btn">{proof.action}</PicturePress> : null}
      {proof.invoice ? (
        <div className="co-ab-inv">
          <span className="min-w-0">
            <b className="co-ab-row-t">{proof.invoice}</b>
            {m ? (
              <span className="co-ab-money co-ab-row-d" dir="ltr">
                {amount(m.item)}
              </span>
            ) : null}
          </span>
          <span className="co-ab-states" style={{ ["--n" as string]: states.length }}>
            {states.map((s, i) => (
              <AboutChip
                key={s.label}
                className={i === states.length - 1 ? "co-ab-state last" : "co-ab-state"}
                status={s}
              />
            ))}
          </span>
        </div>
      ) : null}
    </Screen>
  );
}

function Concern({ proof }: { proof: AboutProof }) {
  return (
    <div aria-label={proof.alt} className="co-ab-flow" role="img">
      <ol className="co-ab-steps">
        {(proof.rows ?? []).map((r, i) => (
          <li key={r.title} className="co-ab-step" style={{ ["--i" as string]: i }}>
            <span aria-hidden="true" className="co-ab-step-n">
              {i + 1}
            </span>
            <span className="min-w-0">
              <b className="co-ab-row-t">{r.title}</b>
              {r.detail ? <span className="co-ab-row-d">{r.detail}</span> : null}
            </span>
          </li>
        ))}
      </ol>
      {proof.note ? (
        <p className="co-ab-lock">
          <Lock aria-hidden="true" />
          {proof.note}
        </p>
      ) : null}
    </div>
  );
}

function ProofBody({ proof }: { proof: AboutProof }) {
  switch (proof.kind) {
    case "pickup":
      return <Pickup proof={proof} />;
    case "invoices":
      return <Invoices proof={proof} />;
    case "concern":
      return <Concern proof={proof} />;
    case "playerCard": {
      if (!proof.card || !proof.cardLabels) return null;
      const view = playerCardView(proof.card, proof.cardLabels);
      return (
        <CardTurn cardKey={view.key}>
          <PlayerCard stage labels={proof.cardLabels} view={view} width={240} />
        </CardTurn>
      );
    }
    default:
      return (
        <Screen proof={proof}>{proof.note ? <p className="ld-fine">{proof.note}</p> : null}</Screen>
      );
  }
}

/** A chapter's proof on its stage, with the caption that says it is a sample. */
export function AboutProofView({ proof }: { proof: AboutProof }) {
  return (
    <figure className="co-ab-proof">
      <Stage className="co-ab-stage">
        <AboutPlay className="co-ab-play">
          <ProofBody proof={proof} />
        </AboutPlay>
      </Stage>
      <Cap>{proof.caption}</Cap>
    </figure>
  );
}
