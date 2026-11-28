import { NEVER_SHARED, SHARE_FIELD_LABEL, SHARE_FIELDS, type ShareField } from "@academorix/domain";
import { z } from "../core/zod";

import { defineForm } from "../core/define-form";

/*
 * Console "Request a link" (People → Global ID links). The academy enters an Academorix ID
 * and date of birth, what it would like shared and why. Medical and safeguarding are not
 * options at all — the domain refuses them too.
 */

export const personLinkRequestValues = z.object({
  personId: z
    .string()
    .check(
      z.trim(),
      z.regex(
        /^(per_)?[0-9A-Za-z]{4}-?[0-9A-Za-z]{4}-?[0-9A-Za-z]{4}$/,
        "An Academorix ID looks like 01JZ-AIN7-F3K9",
      ),
    ),
  dateOfBirth: z.string().check(z.regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date of birth")),
  fields: z
    .array(z.enum(SHARE_FIELDS as unknown as [ShareField, ...ShareField[]]))
    .check(z.minLength(1, "Ask for at least one thing")),
  purpose: z
    .string()
    .check(
      z.trim(),
      z.minLength(10, "Tell the family why (at least 10 characters)"),
      z.maxLength(500, "Keep it under 500 characters"),
    ),
});
export type PersonLinkRequestValues = z.input<typeof personLinkRequestValues>;

export const PERSON_LINK_NEVER_SHARED_NOTE = `Never shared: ${NEVER_SHARED.join(" and ")} records.`;

export const personLinkRequestForm = defineForm({
  id: "people.person-link-request",
  schema: personLinkRequestValues,
  fields: [
    {
      name: "personId",
      label: "Academorix ID",
      kind: "text",
      required: true,
      placeholder: "01JZ-AIN7-F3K9",
      autoCapitalize: "characters",
    },
    { name: "dateOfBirth", label: "Date of birth", kind: "date", required: true },
    {
      name: "fields",
      label: "Ask to see",
      kind: "multiselect",
      required: true,
      wide: true,
      description: PERSON_LINK_NEVER_SHARED_NOTE,
      options: SHARE_FIELDS.map((f) => ({ id: f, label: SHARE_FIELD_LABEL[f] })),
    },
    {
      name: "purpose",
      label: "Why (the family reads this)",
      kind: "textarea",
      required: true,
      wide: true,
      maxLength: 500,
    },
  ],
});
