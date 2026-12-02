import type { ChildSummary, HouseholdGuardian } from "@academorix/api";
import { useFamily } from "@academorix/api/react";
import type { Relationship } from "@academorix/domain";
import { router } from "expo-router";
import { Skeleton } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { EnrollmentEntry } from "@/src/components/enrollment/enrollment-entry";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { QueryState } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { Card, Section } from "@/src/components/ui/section";
import { StatTile } from "@/src/components/ui/stat-tile";
import { AvatarGroup, Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { programmeOf } from "@/src/functions/programme.function";

import { FamilyServices } from "./family-services";

const RELATIONSHIP: Record<Relationship, AcademorixMessageKey> = {
  mother: "mobile.labels.relation.mother",
  father: "mobile.labels.relation.father",
  grandparent: "mobile.labels.relation.grandparent",
  guardian: "mobile.labels.relation.guardian",
  other_relative: "mobile.labels.relation.otherRelative",
  carer: "mobile.labels.relation.carer",
  other: "mobile.family.household.relationOther",
};

type FamilyData = NonNullable<ReturnType<typeof useFamily>["data"]>;

/** Opens the add-a-child sheet (the same registration request the Places screen starts). */
const openAddChild = () =>
  router.push({ pathname: "/enrollment/register", params: { add: "child" } });

/** The one sport every child's first team shares: it tones the poster; none when they differ. */
function sharedSport(children: readonly ChildSummary[]): string | undefined {
  const sports = new Set<string>();
  for (const c of children) {
    const first = c.enrollments[0]?.sportKey;
    if (first) sports.add(first);
  }
  return sports.size === 1 ? [...sports][0] : undefined;
}

/**
 * The Family tab's opening (the board's frame 1, 8 and 9): the tone pool behind the top of the
 * body and, once there are children, a poster with the household in the programme's tone, their
 * drawn faces on the end side and the screen's one accent action, "Add a child". With no child the
 * pool stays and the empty state below carries the action. It sits first inside the screen.
 */
export function FamilyLead() {
  const { t } = useI18n();
  const family = useFamily();
  const data = family.data;
  const programme = data ? sharedSport(data.children) : undefined;
  return (
    <>
      <ToneGlow testID="household.glow" programme={programme} height={280} />
      {data && data.children.length > 0 ? (
        <HeroPoster
          testID="household.poster"
          index={0}
          programme={programme}
          eyebrow={t("mobile.family.household.poster.eyebrow", {
            children: data.children.length,
            guardians: data.guardians.length,
          })}
          title={t("mobile.family.household.poster.title")}
          action={{
            label: t("mobile.family.household.addChild"),
            onPress: openAddChild,
            testID: "household.addChild",
          }}
          cutout={
            <AvatarGroup
              size="lg"
              max={3}
              people={data.children.map((c) => ({
                id: c.athlete.id,
                kind: "athlete" as const,
                firstName: c.athlete.firstName,
                lastName: c.athlete.lastName,
                photoUrl: c.athlete.photoUrl,
                seed: c.athlete.id,
                avatar: c.athlete.avatar,
                sportKey: c.enrollments[0]?.sportKey,
              }))}
            />
          }
        />
      ) : null}
    </>
  );
}

/** The family's household: the children on the account, then the guardians linked to them. */
export function Household() {
  const { t } = useI18n();
  const family = useFamily();
  return (
    <QueryState
      query={family}
      title={t("mobile.queryState.title.household")}
      skeleton={<Skeleton className="h-40 w-full rounded-md" />}
    >
      {(data) => <HouseholdBody data={data} />}
    </QueryState>
  );
}

function HouseholdBody({ data }: { data: FamilyData }) {
  const { t } = useI18n();
  const enrollmentOn = useModuleOn("enrollment");
  const children = data.children;
  if (children.length === 0)
    return (
      <Empty
        illustration="empty-week"
        title={t("mobile.family.noChildren.title")}
        description={t("mobile.family.noChildren.description")}
        actionLabel={t("mobile.family.household.addChild")}
        onAction={openAddChild}
        actionTestID="household.addChild"
        testID="household.empty"
      />
    );
  return (
    <View className="gap-6">
      <Rise index={1}>
        <View className="flex-row gap-3">
          <StatTile
            testID="household.stat.children"
            value={children.length}
            count
            eyebrow
            className="min-h-11 gap-1 rounded-lg px-4 py-3"
            valueClassName="text-3xl text-foreground"
            label={t("mobile.family.household.children")}
          />
          <StatTile
            testID="household.stat.guardians"
            value={data.guardians.length}
            count
            eyebrow
            className="min-h-11 gap-1 rounded-lg px-4 py-3"
            valueClassName="text-3xl text-foreground"
            label={t("mobile.family.household.guardians")}
          />
        </View>
      </Rise>
      <Rise index={2}>
        <Section
          title={t("mobile.family.household.children")}
          pictogram="athlete"
          action={t("mobile.family.household.addChild")}
          onAction={openAddChild}
          actionTestID="household.children.add"
        >
          <View className="gap-2">
            {children.map((c) => (
              <ChildRow key={c.athlete.id} child={c} />
            ))}
          </View>
        </Section>
      </Rise>
      <Rise index={3}>
        <Section title={t("mobile.family.household.guardians")} pictogram="guardian">
          <Guardians guardians={data.guardians} single={children.length === 1} />
        </Section>
      </Rise>
      {enrollmentOn ? (
        <Rise index={4}>
          <Section title={t("mobile.family.household.places")}>
            <EnrollmentEntry />
          </Section>
        </Rise>
      ) : null}
      <Rise index={5}>
        <FamilyServices />
      </Rise>
    </View>
  );
}

function ChildRow({ child }: { child: ChildSummary }) {
  const { t } = useI18n();
  const { athlete, age, enrollments } = child;
  const sports = [...new Set(enrollments.map((e) => e.sportKey))];
  const teams = enrollments.map((e) => e.team.name).join(" · ");
  const name = `${athlete.firstName} ${athlete.lastName}`;
  return (
    <StripeRow
      testID={`household.child.${athlete.id}`}
      programme={sports[0] ? programmeOf(sports[0]) : undefined}
      title={name}
      subtitle={`${t("mobile.family.childCard.age", { age })} · ${
        teams || t("mobile.family.childCard.noTeamYet")
      }`}
      accessibilityLabel={t("mobile.family.household.childA11y", { name, age })}
      onPress={() => router.push({ pathname: "/players/[id]", params: { id: athlete.id } })}
      leading={
        <Face
          kind="athlete"
          firstName={athlete.firstName}
          lastName={athlete.lastName}
          photoUrl={athlete.photoUrl}
          seed={athlete.id}
          avatar={athlete.avatar}
          sportKey={sports[0]}
        />
      }
      trailing={<Icon as={ChevronRight} mirror size={18} color="muted" />}
    />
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
        <Empty
          compact
          pictogram="guardian"
          title={t("mobile.empty.guardians")}
          description={t("mobile.family.state.guardiansEmptyBody")}
        />
      </Card>
    );
  return (
    <View className="gap-2">
      {guardians.map((g) => {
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
          <View
            key={g.user.id}
            testID={`household.guardian.${g.user.id}`}
            accessible
            accessibilityLabel={t("mobile.family.household.guardianA11y", {
              name: fullName,
              isYou: g.isYou ? "yes" : "no",
              roles: rolesText,
              primary: primary ? "yes" : "no",
              hasPays: pays.length ? "yes" : "no",
              payees: pays.join(" & "),
            })}
            className="min-h-14 flex-row items-center gap-3 rounded-lg border border-border bg-surface px-4 py-2.5"
          >
            <Face
              kind="guardian"
              firstName={g.user.firstName}
              lastName={g.user.lastName}
              seed={g.user.id}
            />
            <View className="min-w-0 flex-1 gap-0.5">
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
        );
      })}
    </View>
  );
}
