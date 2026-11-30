import { X } from "lucide-react-native";
import { View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { GlassTag } from "@/src/components/ui/media-stage";
import { PhotoCard } from "@/src/components/ui/photo-card";
import { PressableScale } from "@/src/components/ui/press";
import { useT } from "@/src/components/i18n/i18n";
import type { Programme } from "@/src/functions/programme.function";

/**
 * An in-app offer from the academy (the board's offer frame): a photo card with an "Offer" tag on
 * its picture, the offer's title and one line under it, and a close control that sits outside the
 * card's own target so the two never compete. Presentational only: the words and the picture's
 * signed URL arrive as props from whatever hook the server gives the family for offers. No hook
 * returns an in-app offer today, so no screen mounts this yet (see the item's server gaps).
 */
export function OfferCard({
  title,
  line,
  pictureUri,
  programme,
  onOpen,
  onDismiss,
  testID = "offer",
}: {
  title: string;
  line?: string;
  /** The offer's picture as the server returned it (signed URL); absent = the programme tone ground. */
  pictureUri?: string | null;
  programme?: Programme;
  onOpen: () => void;
  /** Absent = the offer cannot be closed (no close control). */
  onDismiss?: () => void;
  testID?: string;
}) {
  const t = useT();
  return (
    <View>
      <PhotoCard
        testID={testID}
        title={title}
        {...(line !== undefined ? { subtitle: line } : {})}
        pictureLabel={t("mobile.marketing.offer.picture", { title })}
        uri={pictureUri}
        programme={programme}
        scrim
        topStart={<GlassTag label={t("mobile.marketing.offer.tag")} />}
        onPress={onOpen}
      />
      {onDismiss ? (
        <PressableScale
          testID={`${testID}.dismiss`}
          accessibilityRole="button"
          accessibilityLabel={t("mobile.marketing.offer.dismiss")}
          hitSlop={8}
          onPress={onDismiss}
          className="absolute end-2 top-2 size-11 items-center justify-center rounded-full bg-ink/80"
        >
          <Icon as={X} size={18} rawColor="white" />
        </PressableScale>
      ) : null}
    </View>
  );
}
