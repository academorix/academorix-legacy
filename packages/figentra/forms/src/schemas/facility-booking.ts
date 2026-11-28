import { z } from "../core/zod";

import { defineForm } from "../core/define-form";

/*
 * Console "New booking" (Facilities → Bookings): an internal hold or a hire. Times are
 * entered as academy-local wall time (`YYYY-MM-DDTHH:mm`); the page converts them with the
 * branch's zone. Space conflicts are the API's (the scheduling conflict engine) — this form
 * only checks what can be checked without the calendar.
 */

export const facilityBookingValues = z.object({
  resourceId: z.string().check(z.minLength(1, "Choose a space")),
  kind: z.enum(["hold", "hire"]),
  title: z
    .string()
    .check(
      z.trim(),
      z.minLength(1, "Give the booking a title"),
      z.maxLength(120, "Keep it under 120 characters"),
    ),
  start: z.string().check(z.regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose a start")),
  end: z.string().check(z.regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose an end")),
  headcount: z.number().check(z.int("Whole people only"), z.gte(1, "At least 1")),
  customerKind: z.enum(["internal", "member", "external"]),
  memberUserId: z.nullable(z.string()),
  hirerName: z.string(),
  hirerEmail: z.string(),
  hirerPhone: z.string(),
});
export type FacilityBookingValues = z.input<typeof facilityBookingValues>;

export const facilityBookingSchema = facilityBookingValues.check(
  z.superRefine((v, ctx) => {
    if (v.start && v.end && v.end <= v.start)
      ctx.addIssue({ code: "custom", path: ["end"], message: "Ends after it starts" });
    if (v.kind === "hold" && v.customerKind !== "internal")
      ctx.addIssue({
        code: "custom",
        path: ["customerKind"],
        message: "A hold is for academy use",
      });
    if (v.kind === "hire" && v.customerKind === "internal")
      ctx.addIssue({ code: "custom", path: ["customerKind"], message: "A hire needs a hirer" });
    if (v.kind === "hire" && v.customerKind === "member" && !v.memberUserId)
      ctx.addIssue({ code: "custom", path: ["memberUserId"], message: "Choose the member" });
    if (v.kind === "hire" && v.customerKind === "external" && !v.hirerName.trim())
      ctx.addIssue({ code: "custom", path: ["hirerName"], message: "Who is hiring it?" });
    if (v.hirerEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.hirerEmail.trim()))
      ctx.addIssue({ code: "custom", path: ["hirerEmail"], message: "Enter a valid email" });
  }),
);

export interface FacilityBookingContext {
  spaces: readonly { id: string; label: string }[];
  members: readonly { id: string; label: string }[];
}

export const facilityBookingForm = defineForm<typeof facilityBookingSchema, FacilityBookingContext>(
  {
    id: "facilities.booking",
    schema: facilityBookingSchema,
    fields: (c) => [
      {
        name: "resourceId",
        label: "Space",
        kind: "select",
        required: true,
        options: c.spaces,
        wide: true,
      },
      {
        name: "kind",
        label: "Type",
        kind: "select",
        required: true,
        options: [
          { id: "hold", label: "Internal hold" },
          { id: "hire", label: "Hire" },
        ],
      },
      { name: "headcount", label: "People", kind: "number", min: 1, required: true },
      { name: "title", label: "Title", kind: "text", required: true, wide: true, maxLength: 120 },
      { name: "start", label: "Starts", kind: "datetime", required: true },
      { name: "end", label: "Ends", kind: "datetime", required: true },
      {
        name: "customerKind",
        label: "Hirer",
        kind: "select",
        required: true,
        options: [
          { id: "member", label: "A member (billed through an order)" },
          { id: "external", label: "External customer (billed offline)" },
        ],
        hidden: (v) => v.kind !== "hire",
        wide: true,
      },
      {
        name: "memberUserId",
        label: "Member",
        kind: "select",
        options: c.members,
        hidden: (v) => v.kind !== "hire" || v.customerKind !== "member",
        wide: true,
      },
      {
        name: "hirerName",
        label: "Hirer's name",
        kind: "text",
        hidden: (v) => v.kind !== "hire" || v.customerKind !== "external",
        wide: true,
      },
      {
        name: "hirerEmail",
        label: "Email (optional)",
        kind: "email",
        hidden: (v) => v.kind !== "hire" || v.customerKind !== "external",
      },
      {
        name: "hirerPhone",
        label: "Phone (optional)",
        kind: "phone",
        hidden: (v) => v.kind !== "hire" || v.customerKind !== "external",
      },
    ],
  },
);
