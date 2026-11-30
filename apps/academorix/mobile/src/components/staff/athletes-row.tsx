import type { AdminAthleteRow } from "@academorix/api";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { Face } from "@/src/components/ui/staff-avatar";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

/**
 * One athlete in the staff lookup: the programme stripe of their first team, their drawn
 * character on the kit tile (photo only as the server returns it), name, age and teams. A
 * document that is expired or expiring says so in a word and an icon (never colour alone); the
 * rest of the document list stays behind the athlete's own screen. The whole row is the one
 * target and opens the athlete sheet.
 */
export function AthleteRow({ row }: { row: AdminAthleteRow }) {
  const { t } = useI18n();
  const { athlete } = row;
  const name = `${athlete.firstName} ${athlete.lastName}`;
  const firstSport = row.teams[0]?.sportKey ?? row.sports[0];
  const { expired, expiring } = row.documentAlerts;
  return (
    <StripeRow
      testID={`staffAthletes.row.${athlete.id}`}
      programme={firstSport ? programmeOf(firstSport) : undefined}
      title={name}
      subtitle={[
        t("mobile.staff.athletes.age", { age: row.age }),
        ...row.teams.map((team) => team.name),
      ].join(" · ")}
      subtitleLines={2}
      leading={
        <Face
          kind="athlete"
          size="base"
          firstName={athlete.firstName}
          lastName={athlete.lastName}
          seed={athlete.id}
          avatar={athlete.avatar}
          sportKey={firstSport}
          photoUrl={athlete.photoUrl}
        />
      }
      trailing={
        expired > 0 ? (
          <Pill tone="danger" label={t("mobile.labels.state.expired")} />
        ) : expiring > 0 ? (
          <Pill tone="warning" label={t("mobile.labels.document.expiring")} />
        ) : (
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        )
      }
      accessibilityLabel={name}
      onPress={() => router.push({ pathname: "/staff/athlete/[id]", params: { id: athlete.id } })}
    />
  );
}
