import { Label } from "@heroui/react";
import type { ReactNode } from "react";

import { useI18n } from "@/components/i18n/i18n";

/*
 * Required and optional (ui.md 5g.6, design lane 16 Nov): a required field is unmarked (it still
 * passes `isRequired`, so the field gets `aria-required`, and `styles.css` takes HeroUI's red
 * asterisk off the label); an optional field says "(optional)" after its label. Every form field
 * of the app writes its label through here (the shared Picker, DayField, ClockField, CountedText
 * and ChoiceCards do it themselves), so the words are one catalogue key.
 */

/** "(optional)", set after a label's words. */
export function OptionalMark() {
  const { t } = useI18n();
  return <span className="font-normal text-muted"> {t("oversight.field.optional")}</span>;
}

/** A field's label: its words, and "(optional)" when the field is. */
export function FieldLabel({
  children,
  optional = false,
  className,
}: {
  children: ReactNode;
  optional?: boolean;
  className?: string;
}) {
  return (
    <Label className={className}>
      {children}
      {optional ? <OptionalMark /> : null}
    </Label>
  );
}
