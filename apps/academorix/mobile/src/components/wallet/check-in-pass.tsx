/*
 * The Wallet pass rows on the family's wallet and the safety hub (MobileMoneyMethods frame 4;
 * MobileSafetyPickup frame 9): one quiet row per child saying whether a Wallet pass has been issued,
 * with the child's drawn
 * character on the programme stripe, opening the Wallet pass sheet. Props-driven rows
 * (`CheckInPassRows`) under a thin reader (`CheckInPassEntry`) that reads the family overview and
 * the caller's passes. Renders nothing for a caller with no children.
 *
 * Calm: no poster, no motion, no counts. The `gate` variant sits on the safety hub (titled
 * "Membership pass"); the `checkin` variant sits with the family's wallet (titled "Wallet pass").
 * The pass is a membership card in the phone's Wallet: nothing here, in the app or on the pass,
 * says a scanner or a gate reads it (none is built). This screen never shows a pass code (the code
 * is issued once, on the sheet).
 */
import { useFamily, useWalletPasses } from "@academorix/api/react";
import { router } from "expo-router";
import { Skeleton } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf, type Programme } from "@/src/functions/programme.function";

import { latestPassFor, passStateOf, type PassState } from "./pass-model";

/** A row's state: the pass list's answer, or `loading` / `unknown` while it has none (never "no pass"). */
export type CheckInRowState = PassState | "loading" | "unknown";

export interface CheckInPassChild {
  id: string;
  firstName: string;
  avatar?: unknown;
  sportKey: string | null;
}

export type CheckInPassVariant = "checkin" | "gate";

export function CheckInPassRows({
  people,
  states,
  variant,
  onOpen,
}: {
  people: readonly CheckInPassChild[];
  states: Readonly<Record<string, CheckInRowState>>;
  variant: CheckInPassVariant;
  onOpen: (athleteId: string) => void;
}) {
  const { t } = useI18n();
  if (people.length === 0) return null;
  return (
    <Section
      title={
        variant === "gate"
          ? t("mobile.walletPass.checkin.gateTitle")
          : t("mobile.walletPass.checkin.title")
      }
      pictogram="guardian"
    >
      <View className="gap-2">
        {people.map((c) => {
          const state = states[c.id] ?? "none";
          const stateLabel =
            state === "active"
              ? t("mobile.walletPass.entry.issued")
              : state === "revoked"
                ? t("mobile.walletPass.entry.revoked")
                : state === "loading"
                  ? t("mobile.walletPass.checkin.loading")
                  : state === "unknown"
                    ? t("mobile.walletPass.checkin.unknown")
                    : t("mobile.walletPass.checkin.none");
          const programme: Programme | undefined = c.sportKey ? programmeOf(c.sportKey) : undefined;
          return (
            <StripeRow
              key={c.id}
              testID={`${variant === "gate" ? "safety.gate" : "wallet.checkin"}.${c.id}`}
              programme={programme}
              title={c.firstName}
              subtitle={state === "loading" ? undefined : stateLabel}
              accessibilityLabel={t("mobile.walletPass.checkin.row", {
                name: c.firstName,
                state: stateLabel,
              })}
              accessibilityHint={t("mobile.walletPass.checkin.rowHint")}
              onPress={() => onOpen(c.id)}
              leading={
                <Face
                  kind="athlete"
                  size="sm"
                  firstName={c.firstName}
                  lastName=""
                  seed={c.id}
                  avatar={c.avatar}
                  sportKey={c.sportKey}
                />
              }
              trailing={
                <View className="flex-row items-center gap-2">
                  {state === "loading" ? (
                    // The answer is not in yet: a skeleton, never a word that could be read as "no pass".
                    <Skeleton
                      testID={`${variant === "gate" ? "safety.gate" : "wallet.checkin"}.${c.id}.loading`}
                      className="h-6 w-16 rounded-full"
                    />
                  ) : (
                    <Pill
                      rowHeight
                      label={stateLabel}
                      tone={
                        state === "active" ? "success" : state === "revoked" ? "warning" : "neutral"
                      }
                    />
                  )}
                  <Icon as={ChevronRight} mirror size={16} color="muted" />
                </View>
              }
            />
          );
        })}
        <Text className="px-1 font-body text-xs text-muted">
          {t("mobile.walletPass.checkin.hint")}
        </Text>
      </View>
    </Section>
  );
}

/** Reads the family overview and the caller's passes; opens the Wallet pass sheet for a child. */
export function CheckInPassEntry({ variant = "checkin" }: { variant?: CheckInPassVariant }) {
  const family = useFamily();
  const passes = useWalletPasses();
  const children = family.data?.children ?? [];
  const items = passes.data?.items ?? [];
  const states: Record<string, CheckInRowState> = {};
  for (const c of children)
    states[c.athlete.id] = passes.isSuccess
      ? passStateOf(latestPassFor(items, c.athlete.id))
      : passes.isError
        ? "unknown"
        : "loading";
  return (
    <CheckInPassRows
      variant={variant}
      states={states}
      people={children.map((c) => ({
        id: c.athlete.id,
        firstName: c.athlete.firstName,
        avatar: c.athlete.avatar,
        sportKey: c.enrollments[0]?.sportKey ?? null,
      }))}
      onOpen={(athleteId) => {
        void Haptics.selectionAsync().catch(() => undefined);
        router.push({ pathname: "/wallet-pass/[athleteId]", params: { athleteId } });
      }}
    />
  );
}
