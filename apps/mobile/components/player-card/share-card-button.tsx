import { cardShareDecision, shareableCard, type PlayerCardView } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { Button } from "heroui-native";
import { Share } from "lucide-react-native";
import { Share as NativeShare, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";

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
 * Shares text through the native share sheet. Exporting the card as an image needs a view
 * snapshot module (e.g. react-native-view-shot), which isn't in this build — see TASKS.md.
 */
export function ShareCardButton({
  card,
  athlete,
}: {
  card: PlayerCardView;
  athlete: { firstName: string; age: number; photoConsent: boolean };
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

  const onShare = async () => {
    const safe = shareableCard(card, athlete, decision);
    try {
      const res = await NativeShare.share({
        message: shareText(safe),
        title: `${safe.sportName} card`,
      });
      if (res.action === NativeShare.sharedAction)
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => undefined,
        );
    } catch {
      // The sheet was dismissed or unavailable — nothing to recover.
    }
  };

  return (
    <Button
      variant="secondary"
      size="sm"
      onPress={onShare}
      accessibilityLabel={`Share ${decision.minor ? `${athlete.firstName}'s` : "this"} card${decision.minor ? ", first name only" : ""}`}
    >
      <Icon as={Share} size={16} />
      <Button.Label className="font-body-semibold">Share card</Button.Label>
    </Button>
  );
}
