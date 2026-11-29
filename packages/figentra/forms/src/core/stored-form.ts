/*
 * Tenant-authored forms (spec 056 D2): a versioned JSON document an academy edits in the console
 * form builder, compiled here into an ordinary `defineForm` definition so the existing web and
 * native renderers draw it unchanged. The document is data the service stores and validates with
 * `storedFormSchema`; `formFromStored` is the only way to turn it into a form.
 *
 * Deliberately small: a closed set of field kinds and rules, no tenant-supplied regex (ReDoS) and
 * no expressions. Visibility is one comparison against an earlier field.
 */
import { z } from "./zod";

import { defineForm, type FormDefinition } from "./define-form";
import type { FieldDef, FormValuesShape } from "./fields";

/** Bumped only on a breaking change to the document shape; stored rows keep theirs. */
export const STORED_FORM_FORMAT = 1;

const KEY = /^[a-z][a-zA-Z0-9_]{0,63}$/;
const PHONE = /^\+?[\d\s()-]{7,20}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `{ en: "Name", ar: "الاسم" }` — at least one locale; the renderer falls back in order. */
const localizedText = (max: number) =>
  z
    .record(
      z.string().check(z.regex(/^[a-z]{2}(-[A-Z]{2})?$/)),
      z.string().check(z.trim(), z.minLength(1), z.maxLength(max)),
    )
    .check(z.refine((r) => Object.keys(r).length > 0, "Add a label in at least one language."));

const scalar = z.union([z.string().check(z.maxLength(200)), z.number(), z.boolean()]);

const visibleWhenSchema = z.object({
  field: z.string().check(z.regex(KEY)),
  op: z.enum(["equals", "notEquals", "in", "filled", "empty"]),
  value: z.optional(z.union([scalar, z.array(scalar).check(z.maxLength(50))])),
});

const storedFieldSchema = z.object({
  key: z
    .string()
    .check(z.regex(KEY, "Field keys are letters, digits and _, starting with a letter.")),
  kind: z.enum([
    "text",
    "textarea",
    "email",
    "phone",
    "number",
    "date",
    "select",
    "multiselect",
    "switch",
  ]),
  label: localizedText(200),
  description: z.optional(localizedText(500)),
  placeholder: z.optional(localizedText(200)),
  required: z.optional(z.boolean()),
  options: z.optional(
    z
      .array(z.object({ id: z.string().check(z.regex(KEY)), label: localizedText(200) }))
      .check(z.maxLength(200)),
  ),
  validation: z.optional(
    z.object({
      minLength: z.optional(z.number().check(z.int(), z.gte(0), z.lte(5000))),
      maxLength: z.optional(z.number().check(z.int(), z.gte(1), z.lte(5000))),
      min: z.optional(z.number()),
      max: z.optional(z.number()),
    }),
  ),
  visibleWhen: z.optional(visibleWhenSchema),
});

export const storedFormSchema = z
  .object({
    format: z.literal(STORED_FORM_FORMAT),
    /** Stable form key within the tenant (`registration`, `trial_day`). */
    key: z.string().check(z.regex(KEY)),
    /** Published version number; a submission records the version it was made against. */
    version: z.number().check(z.int(), z.gte(1)),
    title: localizedText(200),
    sections: z
      .array(
        z.object({
          id: z.string().check(z.regex(KEY)),
          title: localizedText(200),
          description: z.optional(localizedText(500)),
          fields: z.array(storedFieldSchema).check(z.maxLength(100)),
        }),
      )
      .check(z.minLength(1), z.maxLength(20)),
    /** Where a submission goes; the owning service checks it against its own list. */
    submit: z.object({ target: z.string().check(z.regex(/^[a-z][a-z0-9_.-]{0,63}$/)) }),
  })
  .check(
    z.superRefine((doc, ctx) => {
      const seen = new Set<string>();
      doc.sections.forEach((s, si) =>
        s.fields.forEach((f, fi) => {
          const path = ["sections", si, "fields", fi];
          if (seen.has(f.key))
            ctx.addIssue({
              code: "custom",
              path: [...path, "key"],
              message: "Field keys must be unique.",
            });
          if ((f.kind === "select" || f.kind === "multiselect") && !f.options?.length)
            ctx.addIssue({
              code: "custom",
              path: [...path, "options"],
              message: "Add at least one option.",
            });
          // Only an earlier field: no cycles, and a step never depends on a later one.
          if (f.visibleWhen && !seen.has(f.visibleWhen.field))
            ctx.addIssue({
              code: "custom",
              path: [...path, "visibleWhen", "field"],
              message: "A rule can only depend on an earlier field.",
            });
          seen.add(f.key);
        }),
      );
      if (seen.size === 0)
        ctx.addIssue({ code: "custom", path: ["sections"], message: "Add a field." });
    }),
  );

export type StoredForm = z.output<typeof storedFormSchema>;
export type StoredField = StoredForm["sections"][number]["fields"][number];
export type VisibleWhen = z.output<typeof visibleWhenSchema>;

export interface StoredFormContext {
  /** Preferred locales, first match wins; falls back to the document's first label. */
  locales: readonly string[];
}

export const localize = (text: Record<string, string> | undefined, locales: readonly string[]) => {
  if (!text) return undefined;
  for (const l of locales) if (text[l]) return text[l];
  return Object.values(text)[0];
};

const isEmpty = (v: unknown) =>
  v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && v.length === 0);

export function isVisible(rule: VisibleWhen | undefined, values: FormValuesShape): boolean {
  if (!rule) return true;
  const v = values[rule.field];
  const list = Array.isArray(rule.value) ? rule.value : [rule.value];
  switch (rule.op) {
    case "equals":
      return v === rule.value;
    case "notEquals":
      return v !== rule.value;
    case "in":
      return Array.isArray(v) ? v.some((x) => list.includes(x)) : list.includes(v as never);
    case "filled":
      return !isEmpty(v);
    case "empty":
      return isEmpty(v);
  }
}

/** The value rule for one field, ignoring `required` (applied after visibility). */
function valueSchema(f: StoredField): z.ZodMiniType {
  const val = f.validation ?? {};
  switch (f.kind) {
    case "text":
    case "textarea": {
      let s = z
        .string()
        .check(
          z.trim(),
          z.maxLength(val.maxLength ?? (f.kind === "text" ? 200 : 5000), "Too long."),
        );
      if (val.minLength)
        s = s.check(z.minLength(val.minLength, `Enter at least ${val.minLength} characters.`));
      return z.union([s, z.literal("")]);
    }
    case "email":
      return z.union([z.literal(""), z.email("Enter a valid email.")]);
    case "phone":
      return z.string().check(
        z.trim(),
        z.refine((v) => v === "" || PHONE.test(v), "Enter a valid phone number."),
      );
    case "number": {
      let n = z.number("Enter a number.");
      if (val.min !== undefined) n = n.check(z.gte(val.min, `Enter ${val.min} or more.`));
      if (val.max !== undefined) n = n.check(z.lte(val.max, `Enter ${val.max} or less.`));
      return z.nullable(n);
    }
    case "date":
      return z.union([z.literal(""), z.string().check(z.regex(DATE, "Enter a date."))]);
    case "select":
      return z.union([
        z.literal(""),
        z.enum(
          (f.options ?? []).map((o) => o.id),
          "Choose an option.",
        ),
      ]);
    case "multiselect":
      return z.array(
        z.enum(
          (f.options ?? []).map((o) => o.id),
          "Choose an option.",
        ),
      );
    case "switch":
      return z.boolean();
  }
}

const emptyValue = (f: StoredField): unknown =>
  f.kind === "number" ? null : f.kind === "multiselect" ? [] : f.kind === "switch" ? false : "";

/** Initial values for a stored form — what the renderer's `defaultValues` should be. */
export function storedFormDefaults(doc: StoredForm): FormValuesShape {
  return Object.fromEntries(
    doc.sections.flatMap((s) => s.fields).map((f) => [f.key, emptyValue(f)]),
  );
}

/**
 * Compile a stored document into a `defineForm` definition. Sections become steps; hidden fields
 * are neither required nor validated, and their values are dropped from the parsed output.
 * The caller validates `doc` with `storedFormSchema` first (the service does, on save and read).
 */
export function formFromStored(
  doc: StoredForm,
  ctx: StoredFormContext,
): FormDefinition<z.ZodMiniType<FormValuesShape, FormValuesShape>> {
  const all = doc.sections.flatMap((s) => s.fields);
  const t = (x: Record<string, string> | undefined) => localize(x, ctx.locales);

  // Every rule runs only for visible fields, so a value left in a hidden field never blocks a submit.
  const schema: z.ZodMiniType<FormValuesShape, FormValuesShape> = z.pipe(
    z.looseObject({}).check(
      z.superRefine((values, rc) => {
        for (const f of all) {
          if (!isVisible(f.visibleWhen, values)) continue;
          const v = values[f.key];
          if (isEmpty(v)) {
            if (f.required)
              rc.addIssue({
                code: "custom",
                path: [f.key],
                message: f.kind === "switch" ? "This must be accepted." : "This field is required.",
              });
            continue;
          }
          const r = valueSchema(f).safeParse(v);
          if (!r.success)
            for (const issue of r.error.issues)
              rc.addIssue({
                code: "custom",
                path: [f.key, ...issue.path],
                message: issue.message,
              });
        }
      }),
    ),
    z.transform((values) =>
      Object.fromEntries(
        all
          .filter((f) => isVisible(f.visibleWhen, values))
          .map((f) => [f.key, values[f.key] ?? emptyValue(f)]),
      ),
    ),
  );

  const fields: FieldDef[] = all.map((f) => {
    const base = {
      name: f.key,
      label: t(f.label) ?? f.key,
      description: t(f.description),
      placeholder: t(f.placeholder),
      required: f.required,
      wide: f.kind === "textarea" || f.kind === "multiselect",
      hidden: f.visibleWhen ? (v: FormValuesShape) => !isVisible(f.visibleWhen, v) : undefined,
      maxLength: f.validation?.maxLength,
    };
    if (f.kind === "select" || f.kind === "multiselect")
      return {
        ...base,
        kind: f.kind,
        options: (f.options ?? []).map((o) => ({ id: o.id, label: t(o.label) ?? o.id })),
      };
    if (f.kind === "number")
      return { ...base, kind: f.kind, min: f.validation?.min, max: f.validation?.max };
    return { ...base, kind: f.kind };
  });

  return defineForm({
    id: `stored.${doc.key}.v${doc.version}`,
    schema,
    fields,
    steps:
      doc.sections.length > 1
        ? doc.sections.map((s) => ({
            id: s.id,
            title: t(s.title) ?? s.id,
            description: t(s.description),
            fields: s.fields.map((f) => f.key),
          }))
        : undefined,
  });
}

/**
 * A stored submission as label/value rows, against the version it was made with — so a v1
 * submission stays readable after v2 is published. Keys the definition no longer has keep
 * their raw key as the label rather than disappearing.
 */
export function describeSubmission(
  doc: StoredForm,
  values: FormValuesShape,
  ctx: StoredFormContext,
): { key: string; label: string; value: unknown }[] {
  const byKey = new Map(doc.sections.flatMap((s) => s.fields).map((f) => [f.key, f]));
  return Object.entries(values).map(([key, value]) => {
    const f = byKey.get(key);
    const opt = (id: unknown) =>
      localize(f?.options?.find((o) => o.id === id)?.label, ctx.locales) ?? id;
    return {
      key,
      label: localize(f?.label, ctx.locales) ?? key,
      value: Array.isArray(value) ? value.map(opt) : f?.options ? opt(value) : value,
    };
  });
}
