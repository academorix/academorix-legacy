import {
  PICKUP_RELATIONSHIPS,
  validatePickupAuthorisation,
  type PickupRelationship,
  type Weekday,
} from "@academorix/domain";
import { z } from "../core/zod";

import { defineForm } from "../core/define-form";

/*
 * Mobile "Add / edit a person" (safety → pickup people), a formSheet. The one rule set is the
 * domain's `validatePickupAuthorisation` — the same function the API runs — reported as a
 * single form-level message, exactly as the sheet showed it before the port.
 */

export const pickupPersonValues = z.object({
  name: z.string(),
  relationship: z.enum(
    PICKUP_RELATIONSHIPS as unknown as [PickupRelationship, ...PickupRelationship[]],
  ),
  phone: z.string(),
  validFrom: z.string(),
  validUntil: z.string(),
  /** Off = only `days`. */
  anyDay: z.boolean(),
  /** Weekday numbers as option ids ("0" = Sunday). */
  days: z.array(z.enum(["0", "1", "2", "3", "4", "5", "6"])),
});
export type PickupPersonValues = z.input<typeof pickupPersonValues>;

/** Form values → the authorisation draft the API takes (trimmed; empty → null). */
export function toPickupDraft(v: PickupPersonValues) {
  return {
    name: v.name.trim(),
    relationship: v.relationship,
    phone: v.phone.trim() || null,
    validFrom: v.validFrom.trim(),
    validUntil: v.validUntil.trim() || null,
    days: v.anyDay ? null : v.days.map((d) => Number(d) as Weekday),
  };
}
export type PickupDraft = ReturnType<typeof toPickupDraft>;

export const pickupPersonSchema = z.pipe(
  pickupPersonValues.check(
    z.superRefine((v, ctx) => {
      const problem = validatePickupAuthorisation(toPickupDraft(v));
      if (problem) ctx.addIssue({ code: "custom", message: problem, path: [] });
    }),
  ),
  z.transform(toPickupDraft),
);

export interface PickupPersonContext {
  relationshipLabel: (r: PickupRelationship) => string;
  weekdays: readonly { day: Weekday; short: string }[];
}

export const pickupPersonForm = defineForm<typeof pickupPersonSchema, PickupPersonContext>({
  id: "safety.pickup-person",
  schema: pickupPersonSchema,
  fields: (c) => [
    {
      name: "name",
      label: "Full name",
      kind: "text",
      required: true,
      placeholder: "e.g. Yusuf Haddad",
      autoCapitalize: "words",
      maxLength: 80,
    },
    {
      name: "relationship",
      label: "Relationship",
      kind: "select",
      options: PICKUP_RELATIONSHIPS.map((r) => ({ id: r, label: c.relationshipLabel(r) })),
    },
    {
      name: "phone",
      label: "Phone",
      kind: "phone",
      placeholder: "Optional",
      maxLength: 24,
      description: "The coach can call if something doesn't look right at the gate.",
    },
    { name: "validFrom", label: "From", kind: "date", required: true, placeholder: "YYYY-MM-DD" },
    { name: "validUntil", label: "Until", kind: "date", placeholder: "No end date" },
    {
      name: "anyDay",
      label: "Any day",
      kind: "switch",
      description: "Switch off to allow only certain days.",
    },
    {
      name: "days",
      label: "Days allowed",
      kind: "multiselect",
      options: c.weekdays.map((w) => ({ id: String(w.day), label: w.short })),
      hideLabel: true,
      hidden: (v) => v.anyDay,
    },
  ],
});
