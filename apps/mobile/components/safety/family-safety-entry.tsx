import { useFamilySafety } from "@academorix/api/react";
import { SESSION_STAGE_LABELS } from "@academorix/domain";
import { router } from "expo-router";
import { ShieldCheck } from "lucide-react-native";
import { View } from "react-native";

import { Pill } from "@/components/ui/pill";
import { Section } from "@/components/ui/section";

import { Callout } from "./callout";
import { LinkRow, RowGroup } from "./link-row";

/**
 * The Safety entry on the family home: an open-emergency banner, then one row per child with
 * where they are right now. Opens the Safety hub. Renders nothing until loaded.
 */
export function FamilySafetyEntry() {
  const q = useFamilySafety();
  const d = q.data;
  if (!d || d.children.length === 0) return null;
  const open = () => router.push("/safety");
  return (
    <Section title="Safety" action="Open" onAction={open}>
      <View className="gap-3">
        {d.openAlerts > 0 ? (
          <Callout
            tone="danger"
            role="alert"
            title={
              d.openAlerts === 1
                ? "Emergency alert — please answer"
                : `${d.openAlerts} emergency alerts — please answer`
            }
            onPress={() => router.push("/safety/alerts")}
            accessibilityHint="Opens the alert so you can tell the academy you're safe"
          >
            Tell the academy you're safe or need help.
          </Callout>
        ) : null}
        <RowGroup>
          {d.children.map((c, i) => {
            const t = c.tracker;
            const first = c.name.split(" ")[0] ?? c.name;
            const where = !t.session
              ? "No session today"
              : t.pickedUpBy
                ? `Picked up by ${t.pickedUpBy}`
                : t.stage
                  ? `${SESSION_STAGE_LABELS[t.stage]} · ${t.session.title}`
                  : `${t.session.title} later today`;
            return (
              <LinkRow
                key={c.athleteId}
                first={i === 0}
                icon={ShieldCheck}
                title={first}
                detail={where}
                trailing={
                  c.incidentsAwaitingSignOff ? (
                    <Pill label="Sign off" tone="warning" />
                  ) : c.liveCodes ? (
                    <Pill
                      label={`${c.liveCodes} code${c.liveCodes === 1 ? "" : "s"}`}
                      tone="success"
                    />
                  ) : null
                }
                onPress={open}
                accessibilityLabel={`Safety for ${first}: ${where}${c.incidentsAwaitingSignOff ? ", incident awaiting your sign-off" : ""}`}
              />
            );
          })}
        </RowGroup>
      </View>
    </Section>
  );
}
