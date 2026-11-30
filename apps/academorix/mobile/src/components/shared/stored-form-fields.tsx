import type { FormDocument } from "@academorix/api";
import {
  Controller,
  NativeFieldControl,
  useWatch,
  useZodForm,
  type NativeFieldSlots,
  type NativeFieldValue,
} from "@academorix/forms/native";
import {
  formFromStored,
  localize,
  storedFormDefaults,
  type StoredForm,
} from "@academorix/forms/stored";
import { forwardRef, useImperativeHandle, useMemo } from "react";
import { Text, View } from "react-native";

import { useI18n } from "@/src/components/i18n/i18n";
import { validationMessage } from "@/src/functions/validation-messages.function";

/*
 * An academy-authored form (row 12.37, services/platform/forms) drawn with the native renderer:
 * `formFromStored` compiles the published document into the same definition the console preview
 * uses, so a version renders with the same sections, fields, rules and checks on both. Labels
 * come from the document (the academy wrote them per language); the error sentence is localised.
 * The parent collects the answers through the handle when it submits its own form.
 */

export interface StoredFormHandle {
  /** The visible answers when valid (errors shown on the fields otherwise → null). */
  answers(): Promise<Record<string, unknown> | null>;
}

export const StoredFormFields = forwardRef<
  StoredFormHandle,
  { document: FormDocument; slots?: NativeFieldSlots }
>(function StoredFormFields({ document: wire, slots }, ref) {
  // The service validated it with `storedFormSchema` on save and publish.
  const document = wire as unknown as StoredForm;
  const { t, locale } = useI18n();
  const locales = useMemo(() => [locale, "en"], [locale]);
  const definition = useMemo(() => formFromStored(document, { locales }), [document, locales]);
  const form = useZodForm(definition, undefined, {
    mode: "onSubmit",
    defaultValues: storedFormDefaults(document),
  });
  const values = useWatch({ control: form.control }) as Record<string, unknown>;
  useImperativeHandle(
    ref,
    () => ({
      answers: () =>
        new Promise((resolve) => {
          void form.handleSubmit(
            (v) => resolve(v as Record<string, unknown>),
            () => resolve(null),
          )();
        }),
    }),
    [form],
  );
  const fields = definition.fieldsFor(undefined);

  return (
    <View className="gap-4">
      {document.sections.map((s) => {
        const keys = new Set(s.fields.map((f) => f.key));
        const description = localize(s.description, locales);
        return (
          <View key={s.id} className="gap-3">
            <View className="gap-0.5">
              <Text accessibilityRole="header" className="font-heading text-lg text-foreground">
                {localize(s.title, locales) ?? s.id}
              </Text>
              {description ? (
                <Text className="font-body text-sm text-muted">{description}</Text>
              ) : null}
            </View>
            {fields
              .filter((f) => keys.has(f.name) && !f.hidden?.(values))
              .map((f) => (
                <Controller
                  key={f.name}
                  control={form.control}
                  name={f.name as never}
                  render={({ field: rhf, fieldState }) => (
                    <NativeFieldControl
                      error={validationMessage(t, fieldState.error?.message) ?? undefined}
                      field={f}
                      slots={slots}
                      value={(rhf.value ?? null) as NativeFieldValue}
                      onBlur={rhf.onBlur}
                      onChange={rhf.onChange}
                    />
                  )}
                />
              ))}
          </View>
        );
      })}
    </View>
  );
});
