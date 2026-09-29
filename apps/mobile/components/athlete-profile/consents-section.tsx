import { isApiError, type ConsentSummary } from "@academorix/api";
import { useSetConsents } from "@academorix/api/react";
import type { ConsentKind, Id } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { ListGroup, Switch, useToast } from "heroui-native";
import { X } from "lucide-react-native";
import { Alert, Text } from "react-native";

import { Pill } from "@/components/ui/pill";
import { Section } from "@/components/ui/section";
import { shortDate } from "@/lib/format";

import { CONSENTS } from "./labels";

/**
 * The child's consents (photo / medical / transport). Guardians change their own decision —
 * each change asks for confirmation first and records who and when; the latest decision by
 * any guardian is what the academy follows. Everyone else sees them read-only.
 */
export function ConsentsSection({
  athleteId,
  firstName,
  consents,
  editable,
}: {
  athleteId: Id<"athlete">;
  firstName: string;
  consents: ConsentSummary;
  editable: boolean;
}) {
  const set = useSetConsents();
  const { toast } = useToast();

  const change = (kind: ConsentKind, title: string, next: boolean) => {
    Alert.alert(
      next ? `Allow ${title.toLowerCase()}?` : `Withdraw ${title.toLowerCase()}?`,
      next
        ? `The academy will follow this for ${firstName} from now on.`
        : `The academy will stop relying on this consent for ${firstName}. Other guardians see the change.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: next ? "Allow" : "Withdraw",
          style: next ? "default" : "destructive",
          onPress: () => {
            set.mutate(
              { athleteId, consents: { [kind]: next } },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({
                    variant: "success",
                    label: next ? "Consent given" : "Consent withdrawn",
                  });
                },
                onError: (e) =>
                  toast.show({
                    variant: "danger",
                    label: "Couldn't save",
                    description: isApiError(e) ? e.message : "Something went wrong.",
                  }),
              },
            );
          },
        },
      ],
    );
  };

  return (
    <Section title="Consents" pictogram="guardian">
      <ListGroup className="rounded-md">
        {CONSENTS.map((c) => {
          const v = consents[c.kind];
          const by = v.byName && v.at ? `${v.byName} · ${shortDate(v.at)}` : "Not recorded yet";
          const state = v.granted ? "Allowed" : "Not allowed";
          return (
            <ListGroup.Item
              key={c.kind}
              accessibilityRole={editable ? "switch" : undefined}
              accessibilityLabel={`${c.title}: ${state}`}
              accessibilityHint={
                editable ? `${c.description}. Double-tap to change.` : c.description
              }
              accessibilityState={
                editable ? { checked: v.granted, disabled: set.isPending } : undefined
              }
              onPress={editable ? () => change(c.kind, c.title, !v.granted) : undefined}
            >
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle className="font-body-semibold">{c.title}</ListGroup.ItemTitle>
                <ListGroup.ItemDescription className="font-body">
                  {c.description}
                </ListGroup.ItemDescription>
                <Text className="pt-1 font-body text-xs text-muted">{by}</Text>
              </ListGroup.ItemContent>
              <ListGroup.ItemSuffix>
                {editable ? (
                  <Switch
                    isSelected={v.granted}
                    isDisabled={set.isPending}
                    onSelectedChange={(next) => change(c.kind, c.title, next)}
                    accessibilityLabel={c.title}
                  />
                ) : (
                  <Pill
                    label={state}
                    tone={v.granted ? "success" : "neutral"}
                    icon={v.granted ? undefined : X}
                  />
                )}
              </ListGroup.ItemSuffix>
            </ListGroup.Item>
          );
        })}
      </ListGroup>
    </Section>
  );
}
