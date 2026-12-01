/*
 * LoyaltyPanel: the shop loyalty card screen body, every state as props (MobileWalletTickets 10 to
 * 13: stamps, points, reward ready, nothing earned yet, not available). No hooks, no data: loyalty
 * has no server contract, so no screen has anything to pass in yet and none mounts it.
 *
 * Opens with a tone pool and the Shop lockup; the blocks arrive in order. The one accent action is
 * "Use reward", drawn only when the server says a reward is ready (`facts.rewardReady`) AND the
 * caller gives `onUseReward` (no redeem exists, so no button is drawn today). The card shows no
 * child, and says the academy sets how stamps and points are earned.
 */
import { Button } from "heroui-native";
import { Gift } from "lucide-react-native";
import { Text } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { Card, Section } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";

import { LoyaltyCardFace, LoyaltyPoints } from "./loyalty-card";
import { loyaltyIsEmpty, type LoyaltyFacts } from "./loyalty-model";

export type LoyaltyPanelState =
  | { kind: "ready"; facts: LoyaltyFacts }
  /** The academy runs no loyalty card, or the server has none to give. */
  | { kind: "unavailable" };

export function LoyaltyPanel({
  state,
  busy = false,
  onUseReward,
}: {
  state: LoyaltyPanelState;
  /** A redeem is running. */
  busy?: boolean;
  /** Uses the ready reward. Leave out where redeeming is not built: no button is drawn. */
  onUseReward?: () => void;
}) {
  const { t } = useI18n();
  if (state.kind === "unavailable")
    return (
      <Empty
        testID="loyalty.unavailable"
        illustration="team-pennant"
        title={t("mobile.loyalty.unavailable.title")}
        description={t("mobile.loyalty.unavailable.body")}
      />
    );
  const { facts } = state;
  const empty = loyaltyIsEmpty(facts);
  return (
    <>
      <ToneGlow height={240} testID="loyalty.glow" />
      <Rise index={0}>
        <ProductLockup product="shop" align="start" testID="loyalty.lockup" />
      </Rise>
      <Rise index={1}>
        <LoyaltyCardFace testID="loyalty.card" facts={facts} />
      </Rise>
      {facts.points ? (
        <Rise index={2}>
          <LoyaltyPoints
            testID="loyalty.points"
            points={facts.points}
            rewardReady={facts.rewardReady}
          />
        </Rise>
      ) : null}
      {facts.rewardReady && onUseReward ? (
        <Rise index={3}>
          <Button
            testID="loyalty.useReward"
            isDisabled={busy}
            onPress={onUseReward}
            accessibilityLabel={t("mobile.loyalty.useReward.a11y")}
            className="min-h-11"
          >
            {busy ? <ButtonSpinner /> : <Icon as={Gift} size={18} color="accent-foreground" />}
            <Button.Label className="font-body-semibold">
              {t("mobile.loyalty.useReward.label")}
            </Button.Label>
          </Button>
        </Rise>
      ) : null}
      {empty ? (
        <Rise index={3}>
          <Card className="p-0">
            <Empty
              compact
              pictogram="payment"
              testID="loyalty.empty"
              title={t("mobile.loyalty.empty.title")}
              description={t("mobile.loyalty.empty.body")}
            />
          </Card>
        </Rise>
      ) : null}
      <Rise index={4}>
        <Section title={t("mobile.loyalty.how.title")} pictogram="guardian">
          <Card className="gap-2">
            <Text className="font-body text-sm text-foreground">
              {t("mobile.loyalty.how.body")}
            </Text>
            <Text className="font-body text-sm text-muted">{t("mobile.loyalty.how.never")}</Text>
          </Card>
        </Section>
      </Rise>
    </>
  );
}
