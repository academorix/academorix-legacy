import {
  formFromStored,
  localize,
  storedFormDefaults,
  type StoredForm,
} from "@academorix/forms/stored";
import { FormFields, useZodForm } from "@academorix/forms/web";
import { Button } from "@heroui/react";
import { useMemo } from "react";

/*
 * An academy-authored form drawn with the shared web renderer (row 12.37): `formFromStored`
 * compiles the stored document into an ordinary definition, so the console preview, and any
 * screen that loads a published version, draw it the way the mobile renderer does.
 * Sections are headed groups; hidden fields follow the document's rules.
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
  const rhf = useZodForm(form, undefined, { defaultValues: storedFormDefaults(document) });
  const fields = form.fieldsFor(undefined);

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={rhf.handleSubmit(async (values) => onSubmit(values))}
    >
      {document.sections.map((s) => {
        const keys = new Set(s.fields.map((f) => f.key));
        const description = localize(s.description, locales);
        return (
          <section
            key={s.id}
            aria-labelledby={`stored-${document.key}-${s.id}`}
            className="space-y-3"
          >
            <div>
              <h3 className="font-semibold" id={`stored-${document.key}-${s.id}`}>
                {localize(s.title, locales) ?? s.id}
              </h3>
              {description ? <p className="type-small text-muted">{description}</p> : null}
            </div>
            <FormFields control={rhf.control} fields={fields.filter((f) => keys.has(f.name))} />
          </section>
        );
      })}
      <Button isPending={rhf.formState.isSubmitting} type="submit">
        {submitLabel}
      </Button>
    </form>
  );
}
