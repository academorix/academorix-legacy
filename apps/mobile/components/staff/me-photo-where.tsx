import { Switch } from "heroui-native";
import { BadgeCheck, Globe, MailX, Users, Waypoints, type LucideIcon } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Rise } from "@/components/ui/rise";
import { Section } from "@/components/ui/section";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

/** The member's own yes for the academy's public website (a switch they hold, never the academy's). */
export interface MeWebsiteConsent {
  /** The saved choice, as the server holds it. */
  shown: boolean;
  /** A save is in flight: the switch waits. */
  pending?: boolean;
  /** The caller saves the new choice; this only reports what the member chose. */
  onChange: (next: boolean) => void;
}

/** The places an approved official photo shows, as the standard lists them (docs/standards/ui.md "Staff official photos"). */
const PLACES: readonly {
  id: string;
  icon: LucideIcon;
  title: AcademorixMessageKey;
  detail: AcademorixMessageKey;
}[] = [
  {
    id: "lists",
    icon: Users,
    title: "mobile.staff.me.where.lists.title",
    detail: "mobile.staff.me.where.lists.detail",
  },
  {
    id: "sessions",
    icon: Waypoints,
    title: "mobile.staff.me.where.sessions.title",
    detail: "mobile.staff.me.where.sessions.detail",
  },
  {
    id: "never",
    icon: MailX,
    title: "mobile.staff.me.where.never.title",
    detail: "mobile.staff.me.where.never.detail",
  },
];

/**
 * "Where your photo shows" (board MobileStaffMe frame 6): the places the approved official photo
 * appears, one row each, and the public website as a switch the member holds. The list of places
 * is fixed product behaviour; the website row is props-driven and left out when `website` is not
 * given, because the server has no staff website consent yet (see the item's serverGaps). Without
 * an approved photo the section says nothing shows yet. Nothing here fetches or stores a picture.
 */
export function MePhotoWhere({
  hasApproved,
  website,
  index = 0,
}: {
  /** The server's answer: an approved photo exists. */
  hasApproved: boolean;
  website?: MeWebsiteConsent;
  /** Position in the screen's arrival order. */
  index?: number;
}) {
  const { t } = useI18n();
  return (
    <Rise index={index}>
      <Section title={t("mobile.staff.me.where.title")}>
        <View
          testID="staffMe.where"
          className="overflow-hidden rounded-lg border border-border bg-surface"
        >
          {!hasApproved ? (
            <View className="flex-row items-center gap-3 border-b border-border px-4 py-3">
              <Icon as={BadgeCheck} size={20} color="muted" />
              <Text className="min-w-0 flex-1 font-body text-sm text-muted">
                {t("mobile.staff.me.where.notYet")}
              </Text>
            </View>
          ) : null}
          {PLACES.map((p, i) => (
            <View
              key={p.id}
              testID={`staffMe.where.${p.id}`}
              accessible
              accessibilityLabel={`${t(p.title)}. ${t(p.detail)}`}
              className={`min-h-14 flex-row items-center gap-3 px-4 py-3 ${
                i > 0 || website ? "border-t border-border" : ""
              }`}
            >
              <View className="size-9 items-center justify-center rounded-full bg-surface-secondary">
                <Icon as={p.icon} size={18} color="muted" />
              </View>
              <View className="min-w-0 flex-1 gap-0.5">
                <Text
                  maxFontSizeMultiplier={1.4}
                  className="font-body-semibold text-base text-foreground"
                >
                  {t(p.title)}
                </Text>
                <Text maxFontSizeMultiplier={1.4} className="font-body text-sm text-muted">
                  {t(p.detail)}
                </Text>
              </View>
            </View>
          ))}
          {website ? (
            <View className="gap-2 px-4 py-3" testID="staffMe.where.website">
              <View className="min-h-11 flex-row items-center gap-3">
                <View className="size-9 items-center justify-center rounded-full bg-surface-secondary">
                  <Icon as={Globe} size={18} color="muted" />
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text
                    maxFontSizeMultiplier={1.4}
                    className="font-body-semibold text-base text-foreground"
                  >
                    {t("mobile.staff.me.where.website.title")}
                  </Text>
                  <Text maxFontSizeMultiplier={1.4} className="font-body text-sm text-muted">
                    {t("mobile.staff.me.where.website.detail")}
                  </Text>
                </View>
                <Switch
                  testID="staffMe.where.website.switch"
                  accessibilityLabel={t("mobile.staff.me.where.website.switch")}
                  isSelected={website.shown}
                  isDisabled={website.pending}
                  onSelectedChange={website.onChange}
                />
              </View>
              <View className="flex-row ps-12">
                <Pill
                  label={t(
                    website.shown
                      ? "mobile.staff.me.where.website.on"
                      : "mobile.staff.me.where.website.off",
                  )}
                  tone={website.shown ? "success" : "neutral"}
                />
              </View>
            </View>
          ) : null}
        </View>
      </Section>
    </Rise>
  );
}
