import {
  formFromStored,
  localize,
  storedFormDefaults,
  type StoredForm,
} from "@academorix/forms/stored";
import { useWatch, useZodForm, type NativeFieldSlots } from "@academorix/forms/native";
import { Button } from "heroui-native";
import { useMemo } from "react";
import { Text, View } from "react-native";

import { FilterChip } from "@/src/components/coach/filter-chip";
import { LocalizedFormField } from "@/src/components/shared/localized-form-field";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import * as Haptics from "@/src/functions/haptics.function";

const SLOTS: NativeFieldSlots = {
  Chip: FilterChip,
  onSelectionFeedback: () => void Haptics.selectionAsync(),
};

/*
 * An academy-authored form (row 12.37) drawn with the native renderer: `formFromStored` compiles
 * the stored document into the same definition the console's web `StoredFormView` uses, so a
 * published version reads the same on both. Sections are headed groups; hidden fields follow the
 * document's rules.
 */
export function StoredFormView({
  document,
  locales,
  submitLabel,
  onSubmit,
}: {
  document: StoredForm;
  locales: readonly string[];
  submitLabel: string;
  onSubmit: (values: Record<string, unknown>) => void | Promise<void>;
}) {
  const form = useMemo(() => formFromStored(document, { locales }), [document, locales]);
  const rhf = useZodForm(form, undefined, {
    mode: "onSubmit",
    defaultValues: storedFormDefaults(document),
  });
  const values = useWatch({ control: rhf.control }) as Record<string, unknown>;
  const fields = form.fieldsFor(undefined);
  const send = rhf.handleSubmit(async (v) => onSubmit(v));

  return (
    <View className="gap-6">
      {document.sections.map((s) => {
        const keys = new Set(s.fields.map((f) => f.key));
        const description = localize(s.description, locales);
        return (
          <View key={s.id} className="gap-3">
            <View className="gap-1">
              <Text
                accessibilityRole="header"
                className="font-heading-semibold text-lg text-foreground"
              >
                {localize(s.title, locales) ?? s.id}
              </Text>
              {description ? (
                <Text className="font-body text-sm text-muted">{description}</Text>
              ) : null}
            </View>
            {fields
              .filter((f) => keys.has(f.name) && !f.hidden?.(values as never))
              .map((f) => (
                <LocalizedFormField key={f.name} control={rhf.control} field={f} slots={SLOTS} />
              ))}
          </View>
        );
      })}
      <Button
        testID="form.submit"
        size="lg"
        isDisabled={rhf.formState.isSubmitting}
        onPress={() => void send()}
      >
        {rhf.formState.isSubmitting ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">{submitLabel}</Button.Label>
      </Button>
    </View>
  );
}
