import {
  cardShareDecision,
  publicShareName,
  shareSportName,
  type CardPortrait,
  type Id,
  type PlayerCardView,
  type SportKey,
} from "@academorix/domain";
import { isolate } from "@academorix/i18n";

import { ShareSheet } from "@/src/components/share/share-sheet";
import { useShareLocale } from "@/src/components/share/use-share-sheet";
import { useT } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";
import { shareGate, shortPublicName } from "@/src/functions/share.function";

import { ShareCardPicture } from "./share-card-picture";

/**
 * Share a player card through the one `ShareSheet`. The consent check runs first, from the
 * server's own answer (`consents.photo.granted`) and the athlete's age (`cardShareDecision`):
 * a minor's card needs guardian consent, and a minor can't share their own card publicly — a
 * guardian or staff shares it on their behalf.
 *
 * The picture is the SAFE card — the first name only, no group, under the Showcase lockup —
 * rendered off-screen, never the card on screen, so a surname or group can't leak into the
 * picture. The caption and the public link keep the public name (`publicShareName`: "Omar K."
 * for a minor, as the server's snapshot has it). A card whose numbers the academy hides is
 * shared hidden: the view model has none to leak.
 */
export function ShareCardButton({
  card,
  athlete,
  sportKey,
  portrait,
}: {
  card: PlayerCardView;
  athlete: {
    id: Id<"athlete">;
    firstName: string;
    lastName: string;
    age: number;
    photoConsent: boolean;
  };
  sportKey: SportKey;
  /** The consent-checked portrait (from `playerCardExtras`), drawn into the picture. */
  portrait?: CardPortrait;
}) {
  const t = useT();
  const locale = useShareLocale();
  const { me } = useSignedIn();
  const decision = cardShareDecision({ age: athlete.age, guardianConsent: athlete.photoConsent });
  const self = me.athleteId === athlete.id;
  const gate = shareGate({ decision, viewerIsSubject: self });
  const short = shortPublicName({ minor: decision.minor, viewerIsSubject: self });
  const name = publicShareName(athlete.firstName, athlete.lastName, short);
  // The picture carries the first name only (the link and the caption keep the public name).
  const safe = decision.allowed ? safeCard(card, athlete.firstName) : card;
  const sportName = shareSportName(sportKey, locale);

  return (
    <ShareSheet
      subject={{ kind: "card", athleteId: athlete.id, sportKey }}
      gate={gate}
      label={t("mobile.share.button.card")}
      publicName={name}
      text={t("mobile.share.text.card", { name: isolate(name), sport: sportName })}
      title={t("mobile.share.title.card", { sport: sportName })}
      picture={<ShareCardPicture card={safe} portrait={portrait} />}
    />
  );
}

/** The card as it leaves the app: the public name everywhere it appears, and no group. */
function safeCard<C extends PlayerCardView>(card: C, name: string): C {
  const summary = card.summary.split(card.athleteName).join(name);
  return { ...card, athleteName: name, group: null, summary };
}
