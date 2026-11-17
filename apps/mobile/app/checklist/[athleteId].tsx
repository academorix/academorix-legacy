import {
  useConsentCenter,
  useFamilySafety,
  useMedicalCard,
  useMyDocuments,
  usePickupOverview,
} from "@academorix/api/react";
import {
  familyChecklist,
  type ChecklistWhen,
  type FamilyChecklistItemId,
  type Id,
} from "@academorix/domain";
import type { Href } from "expo-router";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { ListGroup } from "heroui-native";
import { Check, Circle } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { QueryPending, QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Face } from "@/components/ui/staff-avatar";
import { SuccessTick } from "@/components/ui/success-tick";
import { useI18n } from "@/lib/i18n";
import { useModuleOn } from "@/lib/modules";
import type { AcademorixMessageKey } from "@/lib/message";

const WHEN: readonly ChecklistWhen[] = ["before_first_session", "within_14_days", "optional"];

/** Where each row sends the family: every row is a real screen that finishes the item. */
const hrefFor = (id: FamilyChecklistItemId, athleteId: string): Href => {
  switch (id) {
    case "medicalCard":
      return { pathname: "/safety/medical-edit", params: { athleteId } };
    case "pickupPerson":
      return { pathname: "/safety/pickup/[athleteId]", params: { athleteId } };
    case "signForms":
    case "idDocument":
      return "/documents";
    default:
      return { pathname: "/safety/consents/[athleteId]", params: { athleteId } };
  }
};

/**
 * The family checklist for one child (TASKLIST 4.4) or, for an adult athlete on their own login,
 * their own (4.5, `athlete_self`). Ticked from the server's answers, so it never goes stale.
 * A calm screen (map: MobileFamilyChild 3): no poster, no count-up, no arrival motion; the one
 * moving piece is the success tick when everything is done. Where the child has no character
 * from the checklist's data, their initials stand in.
 */
export default function FamilyChecklistScreen() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const family = useFamilySafety();
  // A child in the caller's family means a guardian; otherwise it is the adult athlete's own list.
  const guardian = family.data?.children.some((c) => c.athleteId === athleteId) ?? false;
  const consents = useConsentCenter(athleteId);
  const medical = useMedicalCard(athleteId);
  const pickup = usePickupOverview(guardian ? athleteId : null);
  const docs = useMyDocuments();
  // U6: an academy that does not collect identity documents never asks an adult athlete for one.
  const identityOn = useModuleOn("identityDocuments");

  const ready =
    family.isSuccess && medical.isSuccess && docs.isSuccess && (!guardian || pickup.isSuccess);

  return (
    <>
      <Stack.Screen options={{ title: t("mobile.family.checklist.title") }} />
      <QueryState query={consents}>
        {(c) => {
          if (!ready || !medical.data || !docs.data)
            return (
              <QueryPending
                query={guardian ? [family, medical, docs, pickup] : [family, medical, docs]}
              />
            );
          const first = c.athleteName.split(" ")[0] ?? c.athleteName;
          const items = familyChecklist({
            audience: guardian ? "guardian" : "athlete_self",
            hasEmergencyContact: (medical.data.card?.emergencyContacts.length ?? 0) > 0,
            pickupPeople: pickup.data?.people.length ?? 0,
            pendingSignatures: docs.data.signatures.filter(
              (s) => s.athleteId === athleteId && s.effectiveStatus === "pending",
            ).length,
            documents: docs.data.children.find((d) => d.athleteId === athleteId)?.documents ?? [],
            consents: c.current,
            identityDocuments: identityOn,
          });
          const done = items.filter((i) => i.done).length;
          return (
            <Screen
              onRefresh={() =>
                Promise.all([
                  consents.refetch(),
                  medical.refetch(),
                  docs.refetch(),
                  pickup.refetch(),
                ])
              }
            >
              <Card className="gap-3">
                <View className="flex-row items-center gap-3">
                  {guardian ? (
                    <Face
                      kind="athlete"
                      size="lg"
                      face="initials"
                      firstName={first}
                      lastName={c.athleteName.slice(first.length).trim()}
                      seed={athleteId}
                    />
                  ) : null}
                  <View className="flex-1 gap-0.5">
                    <Text className="font-heading-semibold text-lg text-foreground">
                      {c.athleteName}
                    </Text>
                    <Text
                      testID="checklist.progress"
                      className="font-body-semibold text-sm text-muted"
                    >
                      {t("mobile.family.checklist.progress", { done, total: items.length })}
                    </Text>
                  </View>
                  {done === items.length ? (
                    <SuccessTick size={48} label={t("mobile.family.checklist.allDone")} />
                  ) : null}
                </View>
                <Text className="font-body text-sm text-muted">
                  {guardian
                    ? t("mobile.family.checklist.intro", { first })
                    : t("mobile.family.checklist.introSelf")}
                </Text>
              </Card>
              {WHEN.map((when) => {
                const rows = items.filter((i) => i.when === when);
                if (!rows.length) return null;
                return (
                  <Section key={when} title={t(`mobile.family.checklist.${when}`)}>
                    <ListGroup className="rounded-md">
                      {rows.map((i) => {
                        const label = t(`mobile.family.checklist.${i.id}` as AcademorixMessageKey);
                        return (
                          <ListGroup.Item
                            key={i.id}
                            testID={`family-checklist.${i.id}`}
                            accessibilityRole="button"
                            accessibilityLabel={t(
                              i.done ? "mobile.checklist.itemDone" : "mobile.checklist.itemTodo",
                              { item: label },
                            )}
                            disabled={i.done}
                            onPress={() => router.push(hrefFor(i.id, athleteId))}
                          >
                            <ListGroup.ItemPrefix>
                              {/* Tick vs empty circle: the state is a shape, not only a colour. */}
                              <Icon
                                as={i.done ? Check : Circle}
                                size={20}
                                color={i.done ? "success" : "muted"}
                              />
                            </ListGroup.ItemPrefix>
                            <ListGroup.ItemContent>
                              <ListGroup.ItemTitle
                                className={`font-body-semibold ${i.done ? "text-muted line-through" : ""}`}
                              >
                                {label}
                              </ListGroup.ItemTitle>
                            </ListGroup.ItemContent>
                            {i.done ? null : <ListGroup.ItemSuffix />}
                          </ListGroup.Item>
                        );
                      })}
                    </ListGroup>
                  </Section>
                );
              })}
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}
