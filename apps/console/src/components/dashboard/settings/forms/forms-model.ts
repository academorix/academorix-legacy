import type {
  FormDocument,
  FormFieldDoc,
  FormFieldKind,
  FormLocalizedText,
  FormSubmitTarget,
} from "@academorix/api";
import { storedFormSchema, type StoredForm } from "@academorix/forms/stored";

/*
 * Settings → Forms editor model (row 12.37): pure edits on a `FormDocument`. The editor edits one
 * language at a time (the console's); other languages' text is kept untouched. `checkDocument`
 * runs the same `storedFormSchema` the service runs on save and publish.
 */

export const FORM_KEY = /^[a-z][a-zA-Z0-9_]{0,63}$/;

export const FIELD_KINDS: readonly FormFieldKind[] = [
  "text",
  "textarea",
  "email",
  "phone",
  "number",
  "date",
  "select",
  "multiselect",
  "switch",
];

export const hasOptions = (k: FormFieldKind) => k === "select" || k === "multiselect";

/** The 2-letter language the editor writes (`en-XA` QA builds write `en`). */
export const editLanguage = (locale: string) => locale.slice(0, 2).toLowerCase();

/** Set one language's text; an empty value removes that language. */
export function setText(
  text: FormLocalizedText | undefined,
  lang: string,
  value: string,
): FormLocalizedText {
  const next = { ...text };
  if (value.trim()) next[lang] = value;
  else delete next[lang];
  return next;
}

export function blankForm(
  key: string,
  target: FormSubmitTarget,
  lang: string,
  title: string,
  sectionTitle: string,
): FormDocument {
  return {
    format: 1,
    key,
    version: 1,
    title: { [lang]: title },
    sections: [{ id: "main", title: { [lang]: sectionTitle }, fields: [] }],
    submit: { target },
  };
}

const allKeys = (doc: FormDocument) => doc.sections.flatMap((s) => s.fields.map((f) => f.key));

/** `base`, `base_2`, `base_3`… — the first one not taken. */
export function uniqueKey(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) if (!taken.includes(`${base}_${n}`)) return `${base}_${n}`;
}

export function addField(
  doc: FormDocument,
  sectionIndex: number,
  kind: FormFieldKind,
  lang: string,
  label: string,
): FormDocument {
  const field: FormFieldDoc = {
    key: uniqueKey("field", allKeys(doc)),
    kind,
    label: { [lang]: label },
    ...(hasOptions(kind) ? { options: [{ id: "option", label: { [lang]: label } }] } : {}),
  };
  return mapSection(doc, sectionIndex, (s) => ({ ...s, fields: [...s.fields, field] }));
}

export function addSection(doc: FormDocument, lang: string, title: string): FormDocument {
  const id = uniqueKey(
    "section",
    doc.sections.map((s) => s.id),
  );
  return { ...doc, sections: [...doc.sections, { id, title: { [lang]: title }, fields: [] }] };
}

export function removeSection(doc: FormDocument, sectionIndex: number): FormDocument {
  return { ...doc, sections: doc.sections.filter((_, i) => i !== sectionIndex) };
}

export function updateField(
  doc: FormDocument,
  key: string,
  patch: (f: FormFieldDoc) => FormFieldDoc,
): FormDocument {
  return {
    ...doc,
    sections: doc.sections.map((s) => ({
      ...s,
      fields: s.fields.map((f) => (f.key === key ? patch(f) : f)),
    })),
  };
}

/** Remove a field and every rule that depended on it (a rule on a missing field never shows). */
export function removeField(doc: FormDocument, key: string): FormDocument {
  return {
    ...doc,
    sections: doc.sections.map((s) => ({
      ...s,
      fields: s.fields
        .filter((f) => f.key !== key)
        .map((f) => (f.visibleWhen?.field === key ? withoutRule(f) : f)),
    })),
  };
}

const withoutRule = ({ visibleWhen: _, ...f }: FormFieldDoc): FormFieldDoc => f;

/** Rename a field key and the rules that point at it. */
export function renameField(doc: FormDocument, from: string, to: string): FormDocument {
  return {
    ...doc,
    sections: doc.sections.map((s) => ({
      ...s,
      fields: s.fields.map((f) => ({
        ...f,
        key: f.key === from ? to : f.key,
        ...(f.visibleWhen?.field === from ? { visibleWhen: { ...f.visibleWhen, field: to } } : {}),
      })),
    })),
  };
}

/** Drag-and-drop within a section: put `activeKey` where `overKey` is. */
export function moveField(
  doc: FormDocument,
  sectionIndex: number,
  activeKey: string,
  overKey: string,
): FormDocument {
  return mapSection(doc, sectionIndex, (s) => {
    const from = s.fields.findIndex((f) => f.key === activeKey);
    const to = s.fields.findIndex((f) => f.key === overKey);
    if (from < 0 || to < 0 || from === to) return s;
    const fields = [...s.fields];
    const [moved] = fields.splice(from, 1);
    fields.splice(to, 0, moved!);
    return { ...s, fields };
  });
}

/** Keys of the fields before `key` — the only ones a rule on `key` may depend on. */
export function earlierFields(doc: FormDocument, key: string): FormFieldDoc[] {
  const all = doc.sections.flatMap((s) => s.fields);
  const i = all.findIndex((f) => f.key === key);
  return i < 0 ? [] : all.slice(0, i);
}

/** One option per line; ids come from the line's position so re-labelling keeps answers. */
export function optionsFromLines(
  lines: string,
  lang: string,
  previous: FormFieldDoc["options"] = [],
): NonNullable<FormFieldDoc["options"]> {
  const labels = lines
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const taken: string[] = [];
  return labels.map((label, i) => {
    const prev = previous[i];
    const id = prev?.id ?? uniqueKey(`option_${i + 1}`, [...previous.map((o) => o.id), ...taken]);
    taken.push(id);
    return { id, label: setText(prev?.label, lang, label) };
  });
}

export type DocumentCheck =
  | { ok: true; document: StoredForm }
  | { ok: false; issues: { path: string; message: string }[] };

export function checkDocument(doc: FormDocument): DocumentCheck {
  const r = storedFormSchema.safeParse(doc);
  if (r.success) return { ok: true, document: r.data };
  return {
    ok: false,
    issues: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  };
}

function mapSection(
  doc: FormDocument,
  index: number,
  fn: (s: FormDocument["sections"][number]) => FormDocument["sections"][number],
): FormDocument {
  return { ...doc, sections: doc.sections.map((s, i) => (i === index ? fn(s) : s)) };
}
