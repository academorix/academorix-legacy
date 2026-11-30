import type { RosterEntry, TestBatteryView } from "@academorix/api";
import { Input } from "heroui-native";
import { Text } from "react-native";

import { StripeRow } from "@/src/components/ui/stripe-row";
import { Face } from "@/src/components/ui/staff-avatar";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";

type Test = TestBatteryView["tests"][number];

/**
 * One athlete on the test entry (kit: stripe row, athlete face): their drawn character on the
 * programme-toned kit tile, the name, and a numeric field for the result of the chosen test. An
 * out-of-range value is flagged with words under the row, never only a colour. The field is
 * read-only where the server says the coach may not add results to the session.
 */
export function TestAthleteRow({
  entry,
  sportKey,
  test,
  raw,
  invalid,
  editable,
  onChange,
}: {
  entry: RosterEntry;
  sportKey: string;
  test: Test | null;
  raw: string;
  invalid: boolean;
  editable: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const { athlete } = entry;
  const name = `${athlete.firstName} ${athlete.lastName}`;
  return (
    <StripeRow
      testID={`tests.row.${athlete.id}`}
      programme={programmeOf(sportKey)}
      title={memberText(name)}
      leading={
        <Face
          kind="athlete"
          size="base"
          firstName={athlete.firstName}
          lastName={athlete.lastName}
          photoUrl={athlete.photoUrl}
          seed={athlete.id}
          sportKey={sportKey}
        />
      }
      trailing={
        <Input
          testID={`tests.value.${athlete.id}`}
          accessibilityLabel={t("mobile.tests.valueA11y", { name, test: test?.label ?? "" })}
          value={raw}
          editable={editable}
          onChangeText={onChange}
          placeholder={test?.unit ?? ""}
          keyboardType="decimal-pad"
          autoCorrect={false}
          className="w-24 font-body"
        />
      }
    >
      {invalid && test ? (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-danger">
          {t("mobile.tests.outOfRange", { min: test.min, max: test.max })}
        </Text>
      ) : null}
    </StripeRow>
  );
}
