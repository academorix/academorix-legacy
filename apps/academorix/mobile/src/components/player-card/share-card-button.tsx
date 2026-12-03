import type { ShareSubject } from "@academorix/api";
import { BottomSheetScrollView } from "@gorhom/bottom-sheet";
import {
  cardShareDecision,
  cardShareName,
  sharePortrait,
  shareSportName,
  type CardPortrait,
  type Id,
  type PlayerCardView,
  type SportKey,
} from "@academorix/domain";
import { isolate } from "@academorix/i18n";
import { BottomSheet, Button } from "heroui-native";
import { Check, ImageOff, Link2, Share } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";

import { ShareNote } from "@/src/components/share/share-sheet";
import { useShareLocale, useShareSheet } from "@/src/components/share/use-share-sheet";
import { BusyButton } from "@/src/components/ui/busy-button";
import { FallbackText } from "@/src/components/ui/fallback-text";
import { Icon } from "@/src/components/ui/icon";
import { useT } from "@/src/components/i18n/i18n";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useSignedIn } from "@/src/components/session/session";
import {
  cardShareChecks,
  shareGate,
  sharePictureCard,
  shortPublicName,
  type CardShareCheck,
  type ShareGate,
} from "@/src/functions/share.function";

import { ShareCardPicture } from "./share-card-picture";

/**
 * Share a player card (ACA-3607, board MobileFamilyPlayerCard frame 9). The consent check runs
 * first, from the server's own answer (`consents.photo.granted`) and the athlete's age
 * (`cardShareDecision`): a minor's card needs guardian consent, and a minor can't share their own
 * card publicly (a guardian or staff shares it on their behalf).
 *
 * "Share card" opens a sheet that shows exactly what leaves the phone before anything does: the
 * SAFE card (the first name alone, no group, under the Showcase lockup) with the DRAWN character
 * only (`sharePortrait`: the stylised avatar or the drawn silhouette, never a photo or a cut-out of
 * one), and the privacy checks that hold for this share ("First name only. No team or academy
 * name.", "A drawn character, not a photo."). "Share image" sends that picture, the caption and the
 * public link. The caption and the link name the child by the first name alone too
 * (`cardShareName`, the rule the server's snapshot uses); an adult's own card may carry the full
 * name. A card whose numbers the academy hides is shared hidden: the view model has none to leak.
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
  /** The consent-checked portrait (from `playerCardExtras`); the share draws its drawn form only. */
  portrait?: CardPortrait;
}) {
  const t = useT();
  const locale = useShareLocale();
  const { me } = useSignedIn();
  const decision = cardShareDecision({ age: athlete.age, guardianConsent: athlete.photoConsent });
  const self = me.athleteId === athlete.id;
  const gate = shareGate({ decision, viewerIsSubject: self });
  if (gate.kind === "minorSelf") return <ShareNote text={t("mobile.share.minorSelf")} />;
  if (gate.kind === "needsConsent") return <ShareNote text={t("mobile.share.needsConsent")} />;

  const short = shortPublicName({ minor: decision.minor, viewerIsSubject: self });
  // The caption and the link: the first name alone unless an adult shares their own card.
  const name = cardShareName(athlete.firstName, athlete.lastName, short);
  // The picture always carries the first given name alone and no group.
  const firstName = cardShareName(athlete.firstName, athlete.lastName, true);
  const sportName = shareSportName(sportKey, locale);

  return (
    <CardShareSheet
      athleteId={athlete.id}
      subject={{ kind: "card", athleteId: athlete.id, sportKey }}
      gate={gate}
      checks={cardShareChecks({ gate, short })}
      firstName={firstName}
      text={t("mobile.share.text.card", { name: isolate(name), sport: sportName })}
      title={t("mobile.share.title.card", { sport: sportName })}
      picture={
        <ShareCardPicture
          card={sharePictureCard(card, firstName, decision)}
          portrait={portrait ? sharePortrait(portrait) : undefined}
        />
      }
    />
  );
}

const CHECK_ICON = { firstName: Check, drawn: Check, noPicture: ImageOff, link: Link2 } as const;

/** The button and the sheet: the picture that leaves the phone, the privacy checks, "Share image". */
function CardShareSheet({
  athleteId,
  subject,
  gate,
  checks,
  firstName,
  text,
  title,
  picture,
}: {
  athleteId: Id<"athlete">;
  subject: ShareSubject;
  gate: Extract<ShareGate, { kind: "allowed" }>;
  checks: CardShareCheck[];
  firstName: string;
  text: string;
  title: string;
  picture: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { snapshot, share, busy } = useShareSheet();
  // Board frame 16: offline, sharing waits (the link needs the server).
  const online = useIsOnline();
  const label = t("mobile.share.button.card");
  const shareLabel = gate.image
    ? t("mobile.cardShare.sheet.shareImage")
    : t("mobile.cardShare.sheet.shareMessage");
  const checksText = checks.map((c) => t(`mobile.cardShare.checks.${c}`));

  const onShare = async () => {
    await share({ subject, gate, text, title });
    setOpen(false);
  };

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        className="min-h-11"
        testID={`playerCard.share.${athleteId}`}
        isDisabled={!online}
        onPress={() => setOpen(true)}
        accessibilityLabel={label}
        accessibilityHint={online ? checksText.join(" ") : t("mobile.offline.needsConnection")}
      >
        <Icon as={Share} size={16} />
        <Button.Label className="font-body-semibold">{label}</Button.Label>
      </Button>
      <BottomSheet isOpen={open} onOpenChange={(next: boolean) => setOpen(next)}>
        <BottomSheet.Portal>
          <BottomSheet.Overlay />
          <BottomSheet.Content snapPoints={["90%"]} enableDynamicSizing={false}>
            {/* The gorhom scroll view is not a React Native core view, so Uniwind does not read a
                `contentContainerClassName` on it: the gap and padding sit on one inner View. */}
            <BottomSheetScrollView showsVerticalScrollIndicator={false}>
              <View className="gap-4 pb-8">
                <View className="flex-row items-start justify-between gap-3">
                  <View className="flex-1 gap-1">
                    <BottomSheet.Title className="font-heading-semibold text-xl">
                      {t("mobile.cardShare.sheet.title", { name: isolate(firstName) })}
                    </BottomSheet.Title>
                    <Text className="font-body text-sm text-muted">
                      {gate.image
                        ? t("mobile.cardShare.sheet.body")
                        : t("mobile.cardShare.sheet.bodyText")}
                    </Text>
                  </View>
                  <BottomSheet.Close />
                </View>

                {gate.image ? (
                  // Exactly what leaves the phone: this view is the one the share snapshots.
                  <View
                    accessible
                    accessibilityRole="image"
                    accessibilityLabel={t("mobile.cardShare.sheet.previewA11y", {
                      name: isolate(firstName),
                    })}
                    testID="cardShare.preview"
                    className="items-center"
                  >
                    <View
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                      style={{ width: "100%", maxWidth: 360 }}
                    >
                      <View ref={snapshot} collapsable={false} className="bg-background p-3">
                        {picture}
                      </View>
                    </View>
                  </View>
                ) : null}

                <View
                  accessible
                  accessibilityLabel={`${t("mobile.cardShare.checks.label")}: ${checksText.join(" ")}`}
                  testID="cardShare.checks"
                  className="gap-2"
                >
                  {checks.map((c, i) => (
                    <View
                      key={c}
                      testID={`cardShare.check.${c}`}
                      className="flex-row items-start gap-2"
                    >
                      <Icon
                        as={CHECK_ICON[c]}
                        size={16}
                        color={c === "noPicture" ? "muted" : "success"}
                      />
                      <Text className="flex-1 font-body text-sm text-foreground">
                        {/* A consent line a catalogue leaves out shows the approved English, marked. */}
                        <FallbackText
                          k={`mobile.cardShare.checks.${c}`}
                          text={checksText[i] ?? ""}
                        />
                      </Text>
                    </View>
                  ))}
                </View>

                <BusyButton
                  busy={busy}
                  size="lg"
                  variant="primary"
                  isDisabled={busy || !online}
                  testID="cardShare.share"
                  onPress={() => void onShare()}
                  accessibilityLabel={shareLabel}
                >
                  <Icon as={Share} size={16} color="accent-foreground" />
                  <Button.Label className="font-body-semibold">{shareLabel}</Button.Label>
                </BusyButton>
              </View>
            </BottomSheetScrollView>
          </BottomSheet.Content>
        </BottomSheet.Portal>
      </BottomSheet>
    </>
  );
}
