/*
 * BasketView (C-shop, MobileFamilyShop frames 6 to 8): the basket. Lines with a picture on a
 * stage, the name, size and child, a stepper for how many and a way to remove; then the totals
 * and the check-out action; the empty basket is its own state.
 *
 * Money: every amount here is what the order quote answered (integer minor units through
 * `formatMoney`), plain text, never animated. The device only knows which items and how many; it
 * never adds a price up. While the quote is loading the totals say so, and check-out stays off
 * until the quote is ready and has no problems. One accent action (check out); the Pay lockup
 * closes the screen once.
 * A tone pool opens it, blocks rise in order. Props only; the route wires the store and the quote.
 */
import type { Money } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import { Button } from "heroui-native";
import { NumberStepper } from "heroui-native-pro";
import { TriangleAlert, Trash2 } from "lucide-react-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { KeyValue, RowDivider } from "@/src/components/commerce/rows";
import { Callout } from "@/src/components/safety/callout";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { MediaStage } from "@/src/components/ui/media-stage";
import { PressableScale, heroPressAnimation } from "@/src/components/ui/press";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import type { Programme } from "@/src/functions/programme.function";

import { MAX_LINE_QUANTITY } from "./basket-store";
import type { ShopPicture } from "./types";

export interface BasketLineView {
  key: string;
  name: string;
  variant: string | null;
  athleteName: string | null;
  quantity: number;
  picture: ShopPicture | null;
  programme?: Programme | undefined;
  /** What the quote answered for one and for the line; null until the quote is ready. */
  unit: Money | null;
  total: Money | null;
}

export interface BasketTotalsView {
  subtotal: Money;
  discount: Money;
  tax: Money;
  total: Money;
}

export type BasketPricing = "ready" | "loading" | "error";

export interface BasketViewProps {
  lines: readonly BasketLineView[];
  totals: BasketTotalsView | null;
  pricing: BasketPricing;
  /** Quote problems that block check-out, in the server's words. */
  problems: readonly string[];
  /** The quote is being refreshed after a change (totals shown are the last ones). */
  refreshing?: boolean;
  /** Check-out has started (the route is moving on): the button is shut so it cannot start twice. */
  checkingOut?: boolean;
  onQuantity: (key: string, quantity: number) => void;
  onRemove: (key: string) => void;
  onRetry: () => void;
  onCheckout: () => void;
  onBrowse: () => void;
  onRefresh?: () => Promise<unknown>;
}

export function BasketView({
  lines,
  totals,
  pricing,
  problems,
  refreshing = false,
  checkingOut = false,
  onQuantity,
  onRemove,
  onRetry,
  onCheckout,
  onBrowse,
  onRefresh,
}: BasketViewProps) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  if (lines.length === 0) return <EmptyBasket onBrowse={onBrowse} />;
  // No total on screen, no check-out: "ready" without totals is not ready.
  const blocked =
    pricing !== "ready" || totals === null || problems.length > 0 || refreshing || checkingOut;
  const reason =
    pricing === "loading" || refreshing || (pricing === "ready" && totals === null)
      ? t("mobile.shop.checkoutWaiting")
      : pricing === "error"
        ? t("mobile.shop.pricingFailed")
        : problems.length > 0
          ? t("mobile.shop.checkoutBlocked")
          : undefined;
  return (
    <Screen testID="shop.basket" {...(onRefresh ? { onRefresh } : {})}>
      <ToneGlow testID="shop.basket.glow" height={260} />
      {problems.length > 0 ? (
        <Rise index={0}>
          <Callout
            tone="warning"
            icon={TriangleAlert}
            title={t("mobile.shop.problemsTitle")}
            testID="shop.basket.problems"
          >
            {problems.join(" ")}
          </Callout>
        </Rise>
      ) : null}
      <Rise index={1}>
        <Section title={t("mobile.shop.yourItems")}>
          <Card className="p-0">
            {lines.map((l, i) => (
              <Fragment key={l.key}>
                {i > 0 ? <RowDivider /> : null}
                <BasketLineRow
                  line={l}
                  onQuantity={(q) => onQuantity(l.key, q)}
                  onRemove={() => onRemove(l.key)}
                />
              </Fragment>
            ))}
          </Card>
        </Section>
      </Rise>
      <Rise index={2}>
        <Card className="gap-2">
          {pricing === "error" ? (
            <View className="gap-2" testID="shop.basket.pricingError">
              <Text className="font-body text-sm text-foreground">
                {t("mobile.shop.pricingFailed")}
              </Text>
              <Button
                testID="shop.basket.retry"
                size="sm"
                variant="secondary"
                accessibilityLabel={t("mobile.shop.retryA11y")}
                onPress={onRetry}
              >
                <Button.Label className="font-body-semibold">{t("mobile.shop.retry")}</Button.Label>
              </Button>
            </View>
          ) : totals ? (
            <>
              <KeyValue label={t("mobile.shop.subtotal")} value={formatMoney(totals.subtotal)} />
              {totals.discount.amountMinor > 0 ? (
                <KeyValue
                  label={t("mobile.shop.discount")}
                  value={`-${formatMoney(totals.discount)}`}
                  tone="success"
                />
              ) : null}
              {totals.tax.amountMinor > 0 ? (
                <KeyValue label={t("mobile.shop.vat")} value={formatMoney(totals.tax)} />
              ) : null}
              <RowDivider />
              <View testID="shop.basket.total">
                <KeyValue label={t("mobile.shop.total")} value={formatMoney(totals.total)} strong />
              </View>
              {refreshing ? (
                <Text className="font-body text-xs text-muted">{t("mobile.shop.updating")}</Text>
              ) : null}
            </>
          ) : (
            <Text testID="shop.basket.pricing" className="font-body text-sm text-muted">
              {t("mobile.shop.pricing")}
            </Text>
          )}
        </Card>
      </Rise>
      <Rise index={3} className="gap-3">
        <Button
          testID="shop.basket.checkout"
          size="md"
          variant="primary"
          animation={heroPressAnimation(reduced)}
          isDisabled={blocked}
          accessibilityLabel={
            totals
              ? t("mobile.shop.checkoutA11y", { total: formatMoney(totals.total) })
              : t("mobile.shop.checkout")
          }
          accessibilityHint={reason}
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onCheckout();
          }}
        >
          <Button.Label className="font-body-semibold">{t("mobile.shop.checkout")}</Button.Label>
        </Button>
        {blocked && reason ? (
          <Text className="px-1 font-body text-xs text-muted">{reason}</Text>
        ) : null}
        <ProductLockup product="pay" testID="shop.basket.lockup" />
      </Rise>
    </Screen>
  );
}

/** One line: picture on a stage, name, size and child, the stepper, the line total, remove. */
function BasketLineRow({
  line,
  onQuantity,
  onRemove,
}: {
  line: BasketLineView;
  onQuantity: (q: number) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const meta = [
    line.variant ? t("mobile.shop.sizeValue", { size: line.variant }) : null,
    line.athleteName,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <View testID={`shop.basket.line.${line.key}`} className="flex-row gap-3 p-4">
      <View className="w-20">
        <MediaStage
          ratio="1:1"
          rounded
          label={line.picture?.label ?? t("mobile.shop.pictureOf", { name: line.name })}
          uri={line.picture?.uri}
          programme={line.programme}
        />
      </View>
      <View className="min-w-0 flex-1 gap-2">
        <View className="flex-row items-start gap-2">
          <View className="min-w-0 flex-1 gap-0.5">
            <Text numberOfLines={2} className="font-body-semibold text-base text-foreground">
              {line.name}
            </Text>
            {meta ? (
              <Text numberOfLines={1} className="font-body text-sm text-muted">
                {meta}
              </Text>
            ) : null}
            {line.unit ? (
              <Text className="font-body text-sm text-muted">{formatMoney(line.unit)}</Text>
            ) : null}
          </View>
          <PressableScale
            testID={`shop.basket.remove.${line.key}`}
            accessibilityRole="button"
            accessibilityLabel={t("mobile.shop.removeA11y", { name: line.name })}
            hitSlop={8}
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onRemove();
            }}
            className="size-11 items-center justify-center"
          >
            <Icon as={Trash2} size={18} color="muted" />
          </PressableScale>
        </View>
        <View className="flex-row items-center justify-between gap-3">
          <NumberStepper
            testID={`shop.basket.quantity.${line.key}`}
            value={line.quantity}
            onValueChange={onQuantity}
            minValue={1}
            maxValue={MAX_LINE_QUANTITY}
          >
            <NumberStepper.DecrementButton
              testID={`shop.basket.less.${line.key}`}
              accessibilityLabel={t("mobile.shop.lessA11y", { name: line.name })}
            />
            <NumberStepper.Value className="font-body-semibold" />
            <NumberStepper.IncrementButton
              testID={`shop.basket.more.${line.key}`}
              accessibilityLabel={t("mobile.shop.moreA11y", { name: line.name })}
            />
          </NumberStepper>
          {line.total ? (
            <Text
              testID={`shop.basket.lineTotal.${line.key}`}
              className="font-heading-semibold text-base text-foreground"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {formatMoney(line.total)}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** The empty basket: the illustration, one sentence and the way back to the shop (the accent). */
export function EmptyBasket({ onBrowse }: { onBrowse: () => void }) {
  const { t } = useI18n();
  return (
    <View testID="shop.basket.empty" className="flex-1 bg-background">
      <ToneGlow testID="shop.basket.glow" height={260} />
      <Empty
        illustration="empty-inbox"
        title={t("mobile.shop.basketEmpty.title")}
        description={t("mobile.shop.basketEmpty.body")}
        actionLabel={t("mobile.shop.basketEmpty.action")}
        actionTestID="shop.basket.browse"
        onAction={onBrowse}
        testID="shop.basket.emptyState"
      />
    </View>
  );
}
