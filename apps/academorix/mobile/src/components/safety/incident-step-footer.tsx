/*
 * Back and Next / Send under a calm step form. Next (or the final send) is the one accent action;
 * Back is the quiet secondary one. Pending shows the spinner on the primary only.
 */
import { Button } from "heroui-native";
import { View } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { useI18n } from "@/src/components/i18n/i18n";

export function StepFooter({
  onBack,
  onNext,
  nextLabel,
  nextA11yLabel,
  pending = false,
  disabled = false,
  testIDPrefix,
}: {
  /** Absent on the first step. */
  onBack?: () => void;
  onNext: () => void;
  nextLabel: string;
  nextA11yLabel?: string;
  pending?: boolean;
  disabled?: boolean;
  /** `incidentReport` gives `incidentReport.back` and `incidentReport.next`. */
  testIDPrefix: string;
}) {
  const { t } = useI18n();
  return (
    <View className="gap-3">
      <Button
        testID={`${testIDPrefix}.next`}
        size="lg"
        isDisabled={pending || disabled}
        onPress={onNext}
        accessibilityLabel={nextA11yLabel ?? nextLabel}
      >
        {pending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">{nextLabel}</Button.Label>
      </Button>
      {onBack ? (
        <Button
          testID={`${testIDPrefix}.back`}
          variant="secondary"
          isDisabled={pending}
          onPress={onBack}
          accessibilityLabel={t("mobile.safety.common.back")}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.safety.common.back")}
          </Button.Label>
        </Button>
      ) : null}
    </View>
  );
}
