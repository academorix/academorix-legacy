import type { ChildSummary, HouseholdGuardian } from "@academorix/api";
import { useFamily } from "@academorix/api/react";
import type { Relationship } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback, Skeleton } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { Pictogram } from "@/components/brand/pictogram";
import { ProgrammeTag } from "@/components/brand/programme-tag";
import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";

import { FamilyServices } from "./family-services";

const RELATIONSHIP: Record<Relationship, string> = {
  mother: "Mother",
  father: "Father",
  grandparent: "Grandparent",
  guardian: "Legal guardian",
  other_relative: "Other relative",
  carer: "Carer",
  other: "Guardian",
};

/** The family's household: the children on the account, then the guardians linked to them. */
export function Household() {
  const family = useFamily();
  const children = family.data?.children ?? [];
  if (family.isLoading) return <Skeleton className="h-40 w-full rounded-md" />;
  if (children.length === 0) return null;
  return (
    <View className="gap-6">
      <Section title="Children" pictogram="athlete">
        <Card className="p-0">
          {children.map((c, i) => (
            <Fragment key={c.athlete.id}>
              {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
              <ChildRow child={c} />
            </Fragment>
          ))}
        </Card>
      </Section>
      <Section title="Guardians" pictogram="guardian">
        <Guardians guardians={family.data?.guardians ?? []} single={children.length === 1} />
      </Section>
      <FamilyServices />
    </View>
  );
}

function ChildRow({ child }: { child: ChildSummary }) {
  const { athlete, age, enrollments } = child;
  const sports = [...new Set(enrollments.map((e) => e.sportKey))];
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${athlete.firstName} ${athlete.lastName}, age ${age}. Opens profile`}
      onPress={() => router.push({ pathname: "/players/[id]", params: { id: athlete.id } })}
      className="flex-row items-center gap-3 px-4 py-3"
    >
      <Avatar
        firstName={athlete.firstName}
        lastName={athlete.lastName}
        photoUrl={athlete.photoUrl}
        seed={athlete.id}
      />
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground">
          {athlete.firstName} {athlete.lastName}
        </Text>
        <Text className="font-body text-sm text-muted">
          Age {age}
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
  if (guardians.length === 0)
    return (
      <Card className="flex-row items-center gap-3">
        <Pictogram name="guardian" size={24} color="muted" />
        <Text className="flex-1 font-body text-sm text-muted">No guardians on record yet.</Text>
      </Card>
    );
  return (
    <Card className="p-0">
      {guardians.map((g, i) => {
        const roles = [...new Set(g.children.map((c) => RELATIONSHIP[c.relationship]))].join(" · ");
        const of = single ? "" : ` of ${g.children.map((c) => c.firstName).join(" & ")}`;
        const primary = g.children.some((c) => c.isPrimary);
        const pays = g.children.filter((c) => c.isPayer).map((c) => c.firstName);
        return (
          <Fragment key={g.user.id}>
            {i > 0 ? <View className="mx-4 h-px bg-border" /> : null}
            <View
              accessible
              accessibilityLabel={`${g.user.firstName} ${g.user.lastName}${g.isYou ? ", you" : ""}, ${roles}${of}${primary ? ", primary contact" : ""}${pays.length ? `, pays for ${pays.join(" and ")}` : ""}`}
              className="flex-row items-center gap-3 px-4 py-3"
            >
              <Avatar firstName={g.user.firstName} lastName={g.user.lastName} seed={g.user.id} />
              <View className="flex-1">
                <Text className="font-body-semibold text-base text-foreground">
                  {g.user.firstName} {g.user.lastName}
                  {g.isYou ? " (you)" : ""}
                </Text>
                <Text className="font-body text-sm text-muted">
                  {roles}
                  {of}
                </Text>
                {pays.length ? (
                  <Text className="font-body text-xs text-muted">
                    Pays {single ? "the membership" : `for ${pays.join(" & ")}`}
                  </Text>
                ) : null}
              </View>
              {primary ? <Pill label="Primary contact" tone="accent" /> : null}
            </View>
          </Fragment>
        );
      })}
    </Card>
  );
}
