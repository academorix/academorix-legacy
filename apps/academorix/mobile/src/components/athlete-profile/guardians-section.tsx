import type { GuardianView } from "@academorix/api";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { Button, LinkButton } from "heroui-native";
import { Mail, Phone } from "lucide-react-native";
import { Fragment } from "react";
import { Linking, Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Card, Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";

import { channelLabel, RELATIONSHIP_KEY } from "./labels";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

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
  const { t } = useI18n();
  if (guardians.length === 0) return null;
  return (
    <Section title={t("mobile.athleteProfile.guardians.title")} pictogram="guardian">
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
  const { t } = useI18n();
  const name = `${g.user.firstName} ${g.user.lastName}`;
  const role = [
    t(RELATIONSHIP_KEY[g.relationship]),
    g.isPrimary
      ? t("mobile.athleteProfile.guardians.primary")
      : t("mobile.athleteProfile.guardians.contactN", { n: g.order }),
  ]
    .filter(Boolean)
    .join(" · ");
  const prefs = `${g.communication.channels.map((c) => channelLabel(t, c)).join(", ")} · ${t(
    g.communication.language === "ar"
      ? "console.signup.language.ar"
      : g.communication.language === "ru"
        ? "console.signup.language.ru"
        : "console.signup.language.en",
  )}`;
  return (
    <View className="gap-2 px-4 py-3">
      <View className="flex-row items-center gap-3">
        <Face
          kind="guardian"
          size="base"
          firstName={g.user.firstName}
          lastName={g.user.lastName}
          seed={g.userId}
        />
        <View className="flex-1">
          <Text className="font-body-semibold text-base text-foreground">
            {name}
            {isMe ? ` ${t("mobile.athleteProfile.guardians.you")}` : ""}
          </Text>
          <Text className="font-body text-xs text-muted">{role}</Text>
        </View>
        {!isMe && g.user.phone ? (
          <ContactButton
            testID={`player.guardian.${g.userId}.call`}
            icon={Phone}
            label={t("mobile.athleteProfile.guardians.call", { name })}
            onPress={() => void Linking.openURL(`tel:${g.user.phone!.replace(/\s+/g, "")}`)}
          />
        ) : null}
        {!isMe ? (
          <ContactButton
            testID={`player.guardian.${g.userId}.email`}
            icon={Mail}
            label={t("mobile.athleteProfile.guardians.email", { name })}
            onPress={() => void Linking.openURL(`mailto:${g.user.email}`)}
          />
        ) : null}
      </View>
      <View className="flex-row flex-wrap gap-1.5 ps-[52px]">
        {g.isPayer ? (
          <Pill label={t("mobile.athleteProfile.guardians.payer")} tone="accent" />
        ) : null}
        {g.canPickUp ? (
          <Pill label={t("mobile.athleteProfile.guardians.canCollect")} tone="success" />
        ) : (
          <Pill label={t("mobile.athleteProfile.guardians.noPickup")} tone="warning" />
        )}
      </View>
      {g.custodyNote ? (
        <Text className="ps-[52px] font-body text-sm text-foreground">
          {memberText(g.custodyNote)}
        </Text>
      ) : null}
      {isMe ? (
        <View className="flex-row items-center justify-between gap-3 ps-[52px]">
          <Text className="flex-1 font-body text-xs text-muted">
            {t("mobile.athleteProfile.guardians.reachMe", { prefs })}
          </Text>
          {canEditPreferences ? (
            <LinkButton
              size="sm"
              testID={`player.guardian.${athleteId}.editPrefs`}
              accessibilityLabel={t("mobile.athleteProfile.guardians.editPrefs")}
              hitSlop={8}
              className="h-auto min-h-11 px-0"
              onPress={() =>
                router.push({ pathname: "/contact-preferences/[athleteId]", params: { athleteId } })
              }
            >
              <LinkButton.Label className="font-body-semibold text-sm text-link">
                {t("mobile.athleteProfile.guardians.edit")}
              </LinkButton.Label>
            </LinkButton>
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
  testID,
}: {
  icon: typeof Phone;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Button
      isIconOnly
      size="sm"
      variant="secondary"
      testID={testID}
      accessibilityLabel={label}
      onPress={onPress}
      className="size-11"
    >
      <Icon as={icon} size={18} color="foreground" />
    </Button>
  );
}
