import type { CardPortrait, PlayerCardView } from "@academorix/domain";
import { View } from "react-native";

import { ProductLockup } from "@/src/components/ui/product-lockup";

import { PlayerCard } from "./player-card";

/**
 * What leaves the phone when a card is shared: the safe card (first name only, no group) with the
 * drawn character only (`sharePortrait`; the caller decides both) over the Showcase lockup. `ShareSheet` snapshots it off-screen. It is static: no
 * sheen, no entrance, nothing that could be caught half way. The lockup draws the Academorix
 * wordmark alone until its artwork is supplied (`ProductLockup`).
 */
export function ShareCardPicture({
  card,
  portrait,
}: {
  card: PlayerCardView;
  portrait?: CardPortrait | undefined;
}) {
  return (
    <View className="gap-1" testID="share.card.picture">
      <PlayerCard card={card} portrait={portrait} still />
      <ProductLockup product="showcase" testID="share.card.lockup" />
    </View>
  );
}
