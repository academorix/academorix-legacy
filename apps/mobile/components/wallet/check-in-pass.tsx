/*
 * The check-in pass and the gate pass (MobileMoneyMethods frame 4; MobileSafetyPickup frame 9): one
 * quiet row per child saying whether a Wallet pass has been issued, with the child's drawn
 * character on the programme stripe, opening the Wallet pass sheet. Props-driven rows
 * (`CheckInPassRows`) under a thin reader (`CheckInPassEntry`) that reads the family overview and
 * the caller's passes. Renders nothing for a caller with no children.
 *
 * Calm: no poster, no motion, no counts. The gate variant sits on the safety hub; the check-in
 * variant sits with the family's wallet. The reader at the gate scans the pass the OS shows; this
 * screen never shows a pass code (the code is issued once, on the sheet).
 */
import { useFamily, useWalletPasses } from "@academorix/api/react";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Section } from "@/components/ui/section";
import { Face } from "@/components/ui/staff-avatar";
import { StripeRow } from "@/components/ui/stripe-row";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { programmeOf, type Programme } from "@/lib/programme";

import { latestPassFor, passStateOf, type PassState } from "./pass-model";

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
  states: Readonly<Record<string, PassState>>;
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
                : t("mobile.walletPass.checkin.none");
          const programme: Programme | undefined = c.sportKey ? programmeOf(c.sportKey) : undefined;
          return (
            <StripeRow
              key={c.id}
              testID={`${variant === "gate" ? "safety.gate" : "wallet.checkin"}.${c.id}`}
              programme={programme}
              title={c.firstName}
              subtitle={stateLabel}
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
                  <Pill
                    rowHeight
                    label={stateLabel}
                    tone={
                      state === "active" ? "success" : state === "revoked" ? "warning" : "neutral"
                    }
                  />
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
  const states: Record<string, PassState> = {};
  for (const c of children) states[c.athlete.id] = passStateOf(latestPassFor(items, c.athlete.id));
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
