import type { GuardianView } from "@academorix/api";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { Mail, Phone } from "lucide-react-native";
import { Fragment } from "react";
import { Linking, Pressable, Text, View } from "react-native";

import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";

import { channelLabel, RELATIONSHIP } from "./labels";

/**
 * Guardians in contact order (primary first) with relationship, payer, pick-up permission and
 * custody note. The signed-in guardian sees their own contact preferences with an Edit link
 * (when the server allows it); others get call / email buttons.
 */
export function GuardiansSection({
  athleteId,
  guardians,
  meId,
  canEditPreferences,
}: {
  athleteId: Id<"athlete">;
  guardians: readonly GuardianView[];
  meId: string;
  canEditPreferences: boolean;
}) {
  if (guardians.length === 0) return null;
  return (
    <Section title="Guardians" pictogram="guardian">
      <Card className="p-0">
        {guardians.map((g, i) => (
          <Fragment key={g.userId}>
            {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
            <GuardianRow
              athleteId={athleteId}
              g={g}
              isMe={g.userId === meId}
              canEditPreferences={canEditPreferences && g.userId === meId}
            />
          </Fragment>
        ))}
      </Card>
    </Section>
  );
}

function GuardianRow({
  athleteId,
  g,
  isMe,
  canEditPreferences,
}: {
  athleteId: Id<"athlete">;
  g: GuardianView;
  isMe: boolean;
  canEditPreferences: boolean;
}) {
  const name = `${g.user.firstName} ${g.user.lastName}`;
  const role = [
    RELATIONSHIP[g.relationship],
    g.isPrimary ? "Primary contact" : `Contact ${g.order}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const prefs = `${g.communication.channels.map(channelLabel).join(", ")} · ${g.communication.language === "ar" ? "Arabic" : "English"}`;
  return (
    <View className="gap-2 px-4 py-3">
      <View className="flex-row items-center gap-3">
        <Avatar firstName={g.user.firstName} lastName={g.user.lastName} seed={g.userId} />
        <View className="flex-1">
          <Text className="font-body-semibold text-base text-foreground">
            {name}
            {isMe ? " (you)" : ""}
          </Text>
          <Text className="font-body text-xs text-muted">{role}</Text>
        </View>
        {!isMe && g.user.phone ? (
          <ContactButton
            icon={Phone}
            label={`Call ${name}`}
            onPress={() => void Linking.openURL(`tel:${g.user.phone!.replace(/\s+/g, "")}`)}
          />
        ) : null}
        {!isMe ? (
          <ContactButton
            icon={Mail}
            label={`Email ${name}`}
            onPress={() => void Linking.openURL(`mailto:${g.user.email}`)}
          />
        ) : null}
      </View>
      <View className="flex-row flex-wrap gap-1.5 pl-[52px]">
        {g.isPayer ? <Pill label="Pays membership" tone="accent" /> : null}
        {g.canPickUp ? (
          <Pill label="Can collect" tone="success" />
        ) : (
          <Pill label="Not for pick-up" tone="warning" />
        )}
      </View>
      {g.custodyNote ? (
        <Text className="pl-[52px] font-body text-sm text-foreground">{g.custodyNote}</Text>
      ) : null}
      {isMe ? (
        <View className="flex-row items-center justify-between gap-3 pl-[52px]">
          <Text className="flex-1 font-body text-xs text-muted">Reach me by: {prefs}</Text>
          {canEditPreferences ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Edit how the academy contacts you"
              hitSlop={8}
              onPress={() =>
                router.push({ pathname: "/contact-preferences/[athleteId]", params: { athleteId } })
              }
            >
              <Text className="font-body-semibold text-sm text-link">Edit</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function ContactButton({
  icon,
  label,
  onPress,
}: {
  icon: typeof Phone;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      className="size-10 items-center justify-center rounded-full border border-border bg-surface-secondary"
    >
      <Icon as={icon} size={18} color="foreground" />
    </Pressable>
  );
}
