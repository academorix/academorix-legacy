/*
 * The last step of the incident report: what is about to be sent, as plain rows (label, value) so
 * the coach checks it once before it goes to the guardians. Text only; no colour carries meaning.
 */
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { Card } from "@/src/components/ui/section";
import { Eyebrow } from "@/src/components/ui/typography";

export interface ReviewRow {
  key: string;
  label: string;
  value: ReactNode;
}

export function IncidentReview({ rows, testID }: { rows: readonly ReviewRow[]; testID: string }) {
  return (
    <Card className="gap-4">
      <View testID={testID} className="gap-4">
        {rows.map((r) => (
          <View key={r.key} className="gap-1">
            <Eyebrow>{r.label}</Eyebrow>
            {typeof r.value === "string" ? (
              <Text className="font-body text-base text-foreground">{r.value}</Text>
            ) : (
              r.value
            )}
          </View>
        ))}
      </View>
    </Card>
  );
}
