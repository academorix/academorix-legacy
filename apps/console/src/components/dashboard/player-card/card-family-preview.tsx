import { useT } from "@/components/i18n/i18n";
import type { PlayerCardExtras, SpecialCardView } from "@academorix/api";
import {
  ADULT_AGE,
  cardShareDecision,
  type CardPortrait,
  type PlayerCardView,
} from "@academorix/domain";
import { useState } from "react";

import { FitSegment } from "../layout/fit-segment";
import { dressCard, noPhotoReason } from "./card-dress";
import { PlayerCardPreview } from "./player-card-preview";

/*
 * CardFamily: what the family and the athlete see, drawn on the stage. The family app is on the
 * phone; the console only previews it. It is presentation of the server's answers: the card is
 * dressed by `dressCard` (the server's `numbersHidden`, the consent-checked portrait) and the
 * share line is the domain's own rule (`cardShareDecision`). Nothing is recomputed that the
 * server decides, and while the answer is loading the card is tier only.
 */

type Audience = "coach" | "family" | "athlete";

export function CardFamilyPreview({
  card,
  extras,
  portrait,
  special,
  age,
  seed,
  character,
  embedded = false,
}: {
  /** The card as built from the assessments, before dressing. */
  card: PlayerCardView;
  /** The server's answer; undefined while loading or on error. */
  extras: PlayerCardExtras | undefined;
  portrait: CardPortrait | undefined;
  special: SpecialCardView | null;
  /** The athlete's age from the record. */
  age: number;
  /** The athlete's id: picks their character where no photo may be shown. */
  seed?: string;
  /** The character the athlete built. */
  character?: unknown;
  /** Inside a section that already carries the title (a disclosure): no heading, no frame. */
  embedded?: boolean;
}) {
  const t = useT();
  const [audience, setAudience] = useState<Audience>("family");
  const adult = age >= ADULT_AGE;
  const dressed = dressCard(card, extras, special);
  const firstName = card.athleteName.trim().split(/\s+/)[0] ?? card.athleteName;
  const decision = cardShareDecision({ age, guardianConsent: extras?.photoConsent ?? false });
  const noPhoto = noPhotoReason(portrait);
  const staff = audience === "coach";
  const audienceLabel =
    audience === "coach"
      ? t("console.playerCard.family.coach")
      : audience === "family"
        ? t("console.playerCard.family.family")
        : t("console.playerCard.family.athlete");

  const lines: { id: string; text: string }[] = [
    {
      id: "numbers",
      text: !extras
        ? t("console.playerCard.family.numbersLoading")
        : extras.numbersHidden
          ? extras.hideNumbersUnderAge === null
            ? t("console.playerCard.family.numbersHidden")
            : t("console.playerCard.family.numbersHiddenAge", { age: extras.hideNumbersUnderAge })
          : t("console.playerCard.family.numbersShown"),
    },
    {
      id: "photo",
      text:
        noPhoto === "no_consent"
          ? t("console.playerCard.family.photoNoConsent")
          : noPhoto === "no_photo"
            ? t("console.playerCard.family.photoNone")
            : t("console.playerCard.family.photoShown"),
    },
    {
      id: "share",
      text: !decision.allowed
        ? t("console.playerCard.family.shareBlocked")
        : decision.minor
          ? t("console.playerCard.family.shareMinor", { name: firstName })
          : t("console.playerCard.family.shareAdult"),
    },
    {
      id: "drafts",
      text: staff
        ? t("console.playerCard.family.draftsStaff")
        : t("console.playerCard.family.draftsHidden"),
    },
  ];

  const Frame = embedded ? "div" : "section";
  return (
    <Frame
      aria-label={embedded ? undefined : t("console.playerCard.family.title")}
      className={
        embedded
          ? "flex flex-col gap-4"
          : "flex flex-col gap-4 rounded-surface border border-separator bg-surface p-6"
      }
    >
      <div
        className={
          embedded
            ? "flex flex-wrap items-center gap-3"
            : "flex flex-wrap items-center justify-between gap-3"
        }
      >
        {embedded ? null : <h3 className="type-h3">{t("console.playerCard.family.title")}</h3>}
        <FitSegment
          ariaLabel={t("console.playerCard.family.seeAs")}
          options={[
            { id: "coach", label: t("console.playerCard.family.coach") },
            { id: "family", label: t("console.playerCard.family.family") },
            {
              id: "athlete",
              label: t("console.playerCard.family.athlete"),
              isDisabled: !adult,
            },
          ]}
          value={audience}
          onChange={setAudience}
        />
      </div>
      {!adult ? (
        <p className="type-caption text-muted">{t("console.playerCard.family.athleteUnder")}</p>
      ) : null}
      <div className="mx-auto flex w-full max-w-sm flex-col items-center gap-4">
        <PlayerCardPreview
          card={dressed}
          character={character}
          label={t("console.playerCard.family.figureLabel", {
            audience: audienceLabel,
            summary: dressed.summary,
          })}
          portrait={portrait}
          seed={seed}
        />
        <ul className="m-0 flex w-full list-none flex-col gap-1.5 p-0 type-small">
          {lines.map((l) => (
            <li key={l.id} className="text-muted">
              {l.text}
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  );
}
