/**
 * The ⓘ button's accessible name and description (InlineHelp). A section's help is named after
 * what it explains ("About Notification settings"). A field's help is named without the field's
 * label, and the label goes in the description: the button sits next to the field's own control,
 * and a name that carries the label also answers a query for the control, so two buttons had one
 * name (ACA-2000: "Repeats", "About Repeats").
 */
export function helpButtonNames(input: {
  label: string;
  /** The default name, "About {label}" in the person's language. */
  about: string;
  /** A name that does not repeat the label (a field's help). */
  buttonName?: string;
}): { name: string; description: string | undefined } {
  return input.buttonName
    ? { name: input.buttonName, description: input.label }
    : { name: input.about, description: undefined };
}
