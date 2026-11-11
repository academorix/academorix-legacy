import type { ChildSummary, HouseholdGuardian } from "@academorix/api";
import { useFamily } from "@academorix/api/react";
import type { Relationship } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback, Skeleton } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { ProgrammeTag } from "@/components/brand/programme-tag";
import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";

import { FamilyServices } from "./family-services";
import { Empty } from "@/components/ui/empty";
import { QueryState } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

const RELATIONSHIP: Record<Relationship, AcademorixMessageKey> = {
  mother: "mobile.labels.relation.mother",
  father: "mobile.labels.relation.father",
  grandparent: "mobile.labels.relation.grandparent",
  guardian: "mobile.labels.relation.guardian",
  other_relative: "mobile.labels.relation.otherRelative",
  carer: "mobile.labels.relation.carer",
  other: "mobile.family.household.relationOther",
};

/** The family's household: the children on the account, then the guardians linked to them. */
export function Household() {
  const { t } = useI18n();
  const family = useFamily();
  return (
    <QueryState query={family} skeleton={<Skeleton className="h-40 w-full rounded-md" />}>
      {(data) => <HouseholdBody data={data} />}
    </QueryState>
  );
}

function HouseholdBody({ data }: { data: NonNullable<ReturnType<typeof useFamily>["data"]> }) {
  const { t } = useI18n();
  const children = data.children;
  if (children.length === 0) return null;
  return (
    <View className="gap-6">
      <Section title={t("mobile.family.household.children")} pictogram="athlete">
        <Card className="p-0">
          {children.map((c, i) => (
            <Fragment key={c.athlete.id}>
              {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
              <ChildRow child={c} />
            </Fragment>
          ))}
        </Card>
      </Section>
      <Section title={t("mobile.family.household.guardians")} pictogram="guardian">
        <Guardians guardians={data.guardians} single={children.length === 1} />
      </Section>
      <FamilyServices />
    </View>
  );
}

function ChildRow({ child }: { child: ChildSummary }) {
  const { t } = useI18n();
  const { athlete, age, enrollments } = child;
  const sports = [...new Set(enrollments.map((e) => e.sportKey))];
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={t("mobile.family.household.childA11y", {
        name: `${athlete.firstName} ${athlete.lastName}`,
        age,
      })}
      onPress={() => router.push({ pathname: "/players/[id]", params: { id: athlete.id } })}
      className="flex-row items-center gap-3 px-4 py-3"
    >
      <Avatar
        role="athlete"
        firstName={athlete.firstName}
        lastName={athlete.lastName}
        photoUrl={athlete.photoUrl}
        seed={athlete.id}
        avatar={athlete.avatar}
        sportKey={sports[0]}
      />
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground">
          {athlete.firstName} {athlete.lastName}
        </Text>
        <Text className="font-body text-sm text-muted">
          {t("mobile.family.childCard.age", { age })}
          {enrollments.length ? ` · ${enrollments.map((e) => e.team.name).join(" · ")}` : ""}
        </Text>
        {sports.length ? (
          <View className="flex-row flex-wrap gap-1.5">
            {sports.map((s) => (
              <ProgrammeTag key={s} sportKey={s} />
            ))}
          </View>
        ) : null}
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}

/**
 * Everyone linked to any of the family's children, one row per person — from the overview's
 * household list, so a guardian linked only to a second child is included.
 */
function Guardians({
  guardians,
  single,
}: {
  guardians: readonly HouseholdGuardian[];
  single: boolean;
}) {
  const { t } = useI18n();
  if (guardians.length === 0)
    return (
      <Card>
        <Empty compact pictogram="guardian" title={t("mobile.empty.guardians")} />
      </Card>
    );
  return (
    <Card className="p-0">
      {guardians.map((g, i) => {
        const rolesList = [...new Set(g.children.map((c) => t(RELATIONSHIP[c.relationship])))].join(
          " · ",
        );
        const rolesText = single
          ? rolesList
          : t("mobile.family.household.rolesOf", {
              roles: rolesList,
              names: g.children.map((c) => c.firstName).join(" & "),
            });
        const fullName = `${g.user.firstName} ${g.user.lastName}`;
        const primary = g.children.some((c) => c.isPrimary);
        const pays = g.children.filter((c) => c.isPayer).map((c) => c.firstName);
        return (
          <Fragment key={g.user.id}>
            {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
            <View
              accessible
              accessibilityLabel={t("mobile.family.household.guardianA11y", {
                name: fullName,
                isYou: g.isYou ? "yes" : "no",
                roles: rolesText,
                primary: primary ? "yes" : "no",
                hasPays: pays.length ? "yes" : "no",
                payees: pays.join(" & "),
              })}
              className="flex-row items-center gap-3 px-4 py-3"
            >
              <Avatar
                role="guardian"
                firstName={g.user.firstName}
                lastName={g.user.lastName}
                seed={g.user.id}
              />
              <View className="flex-1">
                <Text className="font-body-semibold text-base text-foreground">
                  {t("mobile.family.household.guardianName", {
                    name: fullName,
                    isYou: g.isYou ? "yes" : "no",
                  })}
                </Text>
                <Text className="font-body text-sm text-muted">{rolesText}</Text>
                {pays.length ? (
                  <Text className="font-body text-xs text-muted">
                    {single
                      ? t("mobile.family.household.paysMembership")
                      : t("mobile.family.household.paysFor", { names: pays.join(" & ") })}
                  </Text>
                ) : null}
              </View>
              {primary ? (
                <Pill label={t("mobile.family.household.primaryContact")} tone="accent" />
              ) : null}
            </View>
          </Fragment>
        );
      })}
    </Card>
  );
}
