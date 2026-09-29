import {
  cardShareDecision,
  shareableCard,
  type CardPortrait,
  type PlayerCardView,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { Button } from "heroui-native";
import { Share } from "lucide-react-native";
import { useRef, useState } from "react";
import { Platform, Share as NativeShare, Text, View } from "react-native";
import { captureRef } from "react-native-view-shot";

import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";

import { PlayerCard } from "./player-card";

/** One line describing the shareable card (first name only for minors — see `shareableCard`). */
function shareText(card: PlayerCardView): string {
  const headline =
    card.layout === "rating" || card.layout === "ladder" || card.layout === "statLine"
      ? card.overall !== null
        ? ` — overall ${card.overall}`
        : ""
      : card.layout === "lane"
        ? card.headline
          ? ` — ${card.headline.label} ${card.headline.display}`
          : ""
        : card.layout === "belt"
          ? card.progress.belt
            ? ` — ${card.progress.belt} belt`
            : ""
          : card.layout === "level"
            ? card.level !== null
              ? ` — level ${card.level}`
              : ""
            : card.best
              ? ` — ${card.best.label} ${card.best.display}`
              : "";
  const tier = card.tierLabel ? ` (${card.tierLabel})` : "";
  return `${card.athleteName}'s ${card.sportName} card${tier}${headline}. Made with Academorix.`;
}

/**
 * Share a player card. The consent check runs first, from the server's own answer
 * (`consents.photo.granted`) and the athlete's age: a minor's card needs guardian consent and
 * leaves the app with the first name only and no group, school or location.
 *
 * The image is a snapshot (react-native-view-shot) of the SAFE card — `shareableCard`'s output
 * rendered off-screen — never of the card on screen, so a minor's surname or group can't leak
 * into the picture. iOS shares the PNG with the caption; Android's RN share sheet takes text
 * only, so it shares the caption (the image needs `expo-sharing` — follow-up).
 *
 * The picture is taken only with photo consent (`decision.image`) — for adults too, since it
 * can carry the athlete's photo. Without it an adult shares the caption only. A card whose
 * numbers the academy hides is shared hidden: the view model has none to leak.
 */
export function ShareCardButton({
  card,
  athlete,
  portrait,
}: {
  card: PlayerCardView;
  athlete: { firstName: string; age: number; photoConsent: boolean };
  /** The consent-checked portrait (from `playerCardExtras`), drawn into the picture. */
  portrait?: CardPortrait;
}) {
  const decision = cardShareDecision({ age: athlete.age, guardianConsent: athlete.photoConsent });

  if (!decision.allowed)
    return (
      <View
        accessible
        accessibilityLabel={decision.reason}
        className="rounded-md bg-surface-secondary px-3 py-2"
      >
        <Text className="font-body text-sm text-muted">{decision.reason}</Text>
      </View>
    );

  return <ShareAllowed card={card} athlete={athlete} decision={decision} portrait={portrait} />;
}

function ShareAllowed({
  card,
  athlete,
  decision,
  portrait,
}: {
  card: PlayerCardView;
  athlete: { firstName: string; age: number; photoConsent: boolean };
  decision: Extract<ReturnType<typeof cardShareDecision>, { allowed: true }>;
  portrait?: CardPortrait;
}) {
  const snapshot = useRef<View>(null);
  const [busy, setBusy] = useState(false);
  const safe = shareableCard(card, athlete, decision);

  const onShare = async () => {
    setBusy(true);
    try {
      const message = shareText(safe);
      let url: string | undefined;
      if (Platform.OS === "ios" && decision.image) {
        url = await captureRef(snapshot, { format: "png", quality: 1, result: "tmpfile" }).catch(
          () => undefined,
        );
      }
      const res = await NativeShare.share(
        url ? { url, message } : { message, title: `${safe.sportName} card` },
      );
      if (res.action === NativeShare.sharedAction)
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => undefined,
        );
    } catch {
      // The sheet was dismissed or unavailable — nothing to recover.
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {/* Off-screen, hidden from assistive tech: the exact picture that leaves the phone. */}
      {decision.image ? (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: "absolute", left: -10_000, top: 0, width: 360 }}
        >
          <View ref={snapshot} collapsable={false} className="bg-background p-3">
            <PlayerCard card={safe} portrait={portrait} />
          </View>
        </View>
      ) : null}
      <Button
        variant="secondary"
        size="sm"
        isDisabled={busy}
        onPress={() => void onShare()}
        accessibilityLabel={`Share ${decision.minor ? `${athlete.firstName}'s` : "this"} card${decision.image ? " as an image" : " as text (no photo consent for a picture)"}${decision.minor ? ", first name only" : ""}`}
      >
        {busy ? <ButtonSpinner /> : <Icon as={Share} size={16} />}
        <Button.Label className="font-body-semibold">Share card</Button.Label>
      </Button>
    </>
  );
}
