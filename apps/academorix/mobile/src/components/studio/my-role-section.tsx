import { useMyRoles } from "@academorix/api/react";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { useT } from "@/src/components/i18n/i18n";
import { useRouteOn } from "@/src/functions/modules.function";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";

/** Coach Studio: not offered (nor fetched) where its module is off in this environment. */
export function MyRoleSection() {
  return useRouteOn("/my-role") ? <MyRoleSectionBody /> : null;
}

/**
 * Home-screen teaser for "My role": the latest shared boards / lineups the athlete is in, as stripe
 * rows in the board's programme (role pill and chevron on the end side).
 */
function MyRoleSectionBody() {
  const t = useT();
  const roles = useMyRoles();
  const list = roles.data ?? [];
  if (!list.length) return null;
  return (
    <Section
      title={t("mobile.header.myRole")}
      pictogram="coach"
      action={t("mobile.studio.myRole.seeAll")}
      onAction={() => router.push("/my-role")}
      actionTestID="athlete.home.role.all"
    >
      {list.slice(0, 2).map((r) => (
        <StripeRow
          key={`${r.kind}:${r.id}:${r.athleteId}`}
          testID={`athlete.home.role.${r.id}`}
          programme={programmeOf(r.sportKey)}
          title={memberText(r.title)}
          {...(r.note ? { subtitle: memberText(r.note), subtitleLines: 2 } : {})}
          accessibilityLabel={
            r.role
              ? t("mobile.studio.myRole.rowA11yRole", { title: r.title, role: r.role })
              : r.title
          }
          onPress={() =>
            router.push({ pathname: "/my-role/[id]", params: { id: r.id, athleteId: r.athleteId } })
          }
          trailing={
            <View className="flex-row items-center gap-2">
              {r.role ? <Pill label={r.role} tone="accent" /> : null}
              <Icon as={ChevronRight} mirror size={16} color="muted" />
            </View>
          }
        />
      ))}
    </Section>
  );
}
