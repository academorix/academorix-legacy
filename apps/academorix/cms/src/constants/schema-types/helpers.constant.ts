/**
 * Small field builders over `defineField` / `defineArrayMember` / `defineType`, so the ~70
 * section types stay readable and every field carries the same validation conventions:
 *
 * - `required` mirrors a non-optional property in the landing's TS content model;
 * - `list` mirrors a string-literal union (Studio rejects a value outside the list);
 * - `members` names the `_type` stored on array items (the seed script writes the same name).
 */
import type { ComponentType } from "react";
import {
  defineArrayMember,
  defineField,
  defineType,
  type FieldDefinition,
  type PreviewConfig,
} from "sanity";

import { ICONS, PICTOGRAM_NAMES, TONES, type ListOption } from "./lists.constant";

/**
 * Where prose can carry a price. A price is never typed: write a token, and the site fills it from
 * the price catalogue in the visitor's currency, with two decimals (`{{price:addon.own_domain.starter}}`
 * prints "AED 29.00"; `{{amount:KEY}}` prints the number alone; `{{currency}}` the currency code).
 * Keys: `plan.<plan>.month`, `plan.<plan>.overage`, `addon.<addon>.<plan>[.setup|.unit]`,
 * `meter.<meter>`, `pack.<pack>`, `founding.<offer>.<month|list>`, `example.<line>`; the full
 * grammar is `apps/academorix/landing/src/constants/marketing/prices/tokens.constant.ts`. Leave a token exactly as written.
 *
 * A plan value is never typed either (CTO ruling, ACA-2546): the trial length, a plan's limits and
 * allowances, the number of plans, the card fee, the founding offer's terms and the plan currency
 * are plan-value tokens the site fills from the same catalogue (`{{plan:trial.days}}` prints the
 * trial's days, `{{plan:plans.count|Word}}` the plan count as a word, `{{plan:pro.fee_pct}}%` Pro's
 * card fee). Keys: `trial.days`,
 * `plans.count|currency|annual_months|tolerance_pct`, `<plan>.athletes|branches|staff_logins|…`,
 * `addon.<addon>.<plan>.included`, `pack.<pack>.units|hours|videos`, `meter.<meter>.per`,
 * `founding.<offer>.max_grants|lock_months|notice_days`; the full grammar is
 * `apps/academorix/landing/src/constants/marketing/prices/plan-tokens.constant.ts`.
 */
export const PRICE_TOKEN_NOTE =
  'A price or a plan value is a token, never typed: {{price:addon.own_domain.starter}} prints "AED 29.00" in the visitor\'s currency, {{plan:trial.days}} the trial length, {{plan:pro.branches}} a plan limit. Keys and grammar: apps/academorix/landing/src/constants/marketing/prices/tokens.constant.ts and plan-tokens.ts.';

export interface Common {
  title?: string;
  description?: string;
  required?: boolean;
  hidden?: boolean;
  readOnly?: boolean;
  fieldset?: string;
  group?: string | string[];
}

function toList(list: readonly (ListOption | number)[]) {
  return list.map((v) => (typeof v === "object" ? v : { title: String(v), value: v }));
}

/**
 * A sample person's `initials` on the landing's add-on pictures: no longer drawn (CTO, 27 Nov 2026: a
 * person never gets initials; the landing draws their cast character from a demo id). Kept, hidden
 * and optional, so stored documents still validate; the landing does not read it.
 */
export const RETIRED_INITIALS: Common = {
  hidden: true,
  description: "Not drawn: a person shows their cast character, never initials.",
};

/** Single-line string. `list` restricts it to the literal union it mirrors. */
export function str(
  name: string,
  o: Common & {
    list?: readonly ListOption[];
    radio?: boolean;
    initialValue?: string;
    max?: number;
    regex?: { pattern: RegExp; name: string };
  } = {},
) {
  return defineField({
    name,
    type: "string",
    title: o.title,
    description: o.description,
    hidden: o.hidden,
    readOnly: o.readOnly,
    fieldset: o.fieldset,
    group: o.group,
    initialValue: o.initialValue,
    options: o.list
      ? {
          list: toList(o.list) as { title: string; value: string }[],
          layout: o.radio ? "radio" : "dropdown",
        }
      : undefined,
    validation: (r) => {
      let rule = r;
      if (o.required) rule = rule.required();
      if (o.max) rule = rule.max(o.max);
      if (o.regex) rule = rule.regex(o.regex.pattern, { name: o.regex.name });
      return rule;
    },
  });
}

/** Multi-line plain text. */
export function text(name: string, o: Common & { rows?: number } = {}) {
  return defineField({
    name,
    type: "text",
    rows: o.rows ?? 3,
    title: o.title,
    description: o.description,
    hidden: o.hidden,
    fieldset: o.fieldset,
    group: o.group,
    validation: (r) => (o.required ? r.required() : r),
  });
}

export function num(
  name: string,
  o: Common & { list?: readonly number[]; min?: number; max?: number; integer?: boolean } = {},
) {
  return defineField({
    name,
    type: "number",
    title: o.title,
    description: o.description,
    hidden: o.hidden,
    fieldset: o.fieldset,
    group: o.group,
    options: o.list ? { list: toList(o.list) as { title: string; value: number }[] } : undefined,
    validation: (r) => {
      let rule = r;
      if (o.required) rule = rule.required();
      if (o.integer) rule = rule.integer();
      if (o.min !== undefined) rule = rule.min(o.min);
      if (o.max !== undefined) rule = rule.max(o.max);
      return rule;
    },
  });
}

export function bool(name: string, o: Common & { initialValue?: boolean } = {}) {
  return defineField({
    name,
    type: "boolean",
    title: o.title,
    description: o.description,
    hidden: o.hidden,
    fieldset: o.fieldset,
    group: o.group,
    initialValue: o.initialValue,
    validation: (r) => (o.required ? r.required() : r),
  });
}

/** `string[]`. With `list`, a checkbox grid restricted to the union. */
export function strList(
  name: string,
  o: Common & {
    list?: readonly ListOption[];
    min?: number;
    max?: number;
    multiline?: boolean;
  } = {},
) {
  return defineField({
    name,
    type: "array",
    title: o.title,
    description: o.description,
    hidden: o.hidden,
    fieldset: o.fieldset,
    group: o.group,
    of: [
      defineArrayMember({
        type: o.multiline ? "text" : "string",
        ...(o.multiline ? { rows: 2 } : {}),
      }),
    ],
    options: o.list
      ? { list: toList(o.list) as { title: string; value: string }[], layout: "grid" }
      : undefined,
    validation: (r) => {
      let rule = r;
      if (o.required) rule = rule.required().min(o.min ?? 1);
      else if (o.min) rule = rule.min(o.min);
      if (o.max) rule = rule.max(o.max);
      return rule;
    },
  });
}

/** An inline (anonymous) object field. */
export function obj(
  name: string,
  fields: FieldDefinition[],
  o: Common & { collapsed?: boolean } = {},
) {
  return defineField({
    name,
    type: "object",
    title: o.title,
    description: o.description,
    hidden: o.hidden,
    fieldset: o.fieldset,
    group: o.group,
    options: o.collapsed === undefined ? undefined : { collapsible: true, collapsed: o.collapsed },
    fields,
    validation: (r) => (o.required ? r.required() : r),
  });
}

/** An array of inline objects whose items are stored with `_type: member`. */
export function objList(
  name: string,
  member: string,
  fields: FieldDefinition[],
  o: Common & { preview?: PreviewConfig; min?: number; max?: number; memberTitle?: string } = {},
) {
  return defineField({
    name,
    type: "array",
    title: o.title,
    description: o.description,
    hidden: o.hidden,
    fieldset: o.fieldset,
    group: o.group,
    of: [
      defineArrayMember({
        type: "object",
        name: member,
        title: o.memberTitle,
        fields,
        preview: o.preview,
      }),
    ],
    validation: (r) => {
      let rule = r;
      if (o.required) rule = rule.required().min(o.min ?? 1);
      else if (o.min) rule = rule.min(o.min);
      if (o.max) rule = rule.max(o.max);
      return rule;
    },
  });
}

/** A field whose type is a named (registered) type — `cta`, `linkRef`, `seo`… */
export function typed(name: string, type: string, o: Common = {}) {
  return defineField({
    name,
    type,
    title: o.title,
    description: o.description,
    hidden: o.hidden,
    fieldset: o.fieldset,
    group: o.group,
    validation: (r) => (o.required ? r.required() : r),
  });
}

/** An array of a named type. */
export function typedList(
  name: string,
  type: string,
  o: Common & { min?: number; max?: number } = {},
) {
  return defineField({
    name,
    type: "array",
    title: o.title,
    description: o.description,
    hidden: o.hidden,
    fieldset: o.fieldset,
    group: o.group,
    of: [defineArrayMember({ type })],
    validation: (r) => {
      let rule = r;
      if (o.required) rule = rule.required().min(o.min ?? 1);
      else if (o.min) rule = rule.min(o.min);
      if (o.max) rule = rule.max(o.max);
      return rule;
    },
  });
}

/** `Cta[]` with the brand rule: at most one primary (volt) action per view. */
export function ctaList(name: string, o: Common & { max?: number } = {}) {
  return defineField({
    name,
    type: "array",
    title: o.title ?? "Actions",
    description: o.description ?? "At most one primary (volt) action per view.",
    fieldset: o.fieldset,
    group: o.group,
    of: [defineArrayMember({ type: "ctaLink" })],
    validation: (r) => {
      let rule = r.custom((value: unknown) => {
        const primaries = Array.isArray(value)
          ? value.filter((c) => (c as { variant?: string } | null)?.variant === "primary").length
          : 0;
        return primaries <= 1 || "Only one action may be primary (volt).";
      });
      if (o.required) rule = rule.required().min(1);
      if (o.max) rule = rule.max(o.max);
      return rule;
    },
  });
}

/* ------------------------------------------------------------------ sections */

/**
 * `SectionBase` — the fields every section shares. `title` is required on sections whose TS
 * type redeclares it as `title: string`.
 */
function sectionBaseFields(requireTitle: boolean): FieldDefinition[] {
  return [
    str("eyebrow", { fieldset: "heading" }),
    str("title", { fieldset: "heading", required: requireTitle, description: "Display headline." }),
    defineField({
      name: "titleMark",
      type: "string",
      fieldset: "heading",
      description: "A substring of the title painted in the mark colour.",
      validation: (r) =>
        r.custom((value, ctx) => {
          if (!value) return true;
          const title = (ctx.parent as { title?: string } | undefined)?.title ?? "";
          return title.includes(value) || "Must appear, exactly, in the title.";
        }),
    }),
    text("lede", { fieldset: "heading", rows: 2 }),
    str("anchor", {
      fieldset: "display",
      description: "In-page anchor (#anchor).",
      regex: { pattern: /^[a-z0-9-]+$/, name: "kebab-case" },
    }),
    str("tone", {
      fieldset: "display",
      list: TONES,
      radio: true,
    }),
  ];
}

/** Define a page-builder section object type (`_type` = `name`). */
export function defineSection(
  name: string,
  title: string,
  fields: FieldDefinition[],
  o: {
    requireTitle?: boolean;
    icon?: ComponentType;
    description?: string;
    /** Extra collapsible fieldsets (collapsed by default) beside "Heading" and "Anchor & tone". */
    fieldsets?: { name: string; title: string }[];
  } = {},
) {
  return defineType({
    name,
    title,
    type: "object",
    icon: o.icon,
    description: o.description,
    fieldsets: [
      { name: "heading", title: "Heading", options: { collapsible: true, collapsed: false } },
      { name: "display", title: "Anchor & tone", options: { collapsible: true, collapsed: true } },
      ...(o.fieldsets ?? []).map((f) => ({
        ...f,
        options: { collapsible: true, collapsed: true },
      })),
    ],
    fields: [...sectionBaseFields(o.requireTitle ?? false), ...fields],
    preview: {
      select: { title: "title", eyebrow: "eyebrow" },
      prepare: ({ title: t, eyebrow }: { title?: string; eyebrow?: string }) => ({
        title: t || eyebrow || title,
        subtitle: title,
      }),
    },
  });
}

/** Common item shapes reused across sections. */
export const titleBody = (o: { icon?: boolean; requireIcon?: boolean } = {}) => [
  str("title", { required: true }),
  text("body", { required: true }),
  ...(o.icon ? [iconField("icon", { required: o.requireIcon })] : []),
];

export function iconField(name = "icon", o: Common = {}) {
  return str(name, { ...o, list: ICONS });
}
export function pictogramField(name = "pictogram", o: Common = {}) {
  return str(name, { ...o, list: PICTOGRAM_NAMES });
}
