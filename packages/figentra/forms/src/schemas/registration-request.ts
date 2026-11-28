import {
  validateRegistrationRequest,
  type Id,
  type IsoDate,
  type SportKey,
} from "@academorix/domain";
import { z } from "../core/zod";

import { defineForm } from "../core/define-form";

/*
 * M4 "Request a place" — the family app's registration request (a formSheet). The rules are
 * the domain's `validateRegistrationRequest`, the same function the API runs; its field paths
 * (`child.firstName`) map onto this form's flat names. The guardian is the signed-in family
 * account, so only the child and the programme are asked for.
 */

export const registrationRequestValues = z.object({
  /** An existing child's athlete id, or "new". */
  child: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  dateOfBirth: z.string(),
  gender: z.enum(["", "male", "female"]),
  sportKey: z.string(),
  /** "" = any team that fits. */
  teamId: z.string(),
  message: z.string(),
  marketingConsent: z.boolean(),
});
export type RegistrationRequestValues = z.input<typeof registrationRequestValues>;

export const REGISTRATION_REQUEST_EMPTY: RegistrationRequestValues = {
  child: "new",
  firstName: "",
  lastName: "",
  dateOfBirth: "",
  gender: "",
  sportKey: "",
  teamId: "",
  message: "",
  marketingConsent: false,
};

/** Form values → the request draft the API takes (the guardian comes from the session). */
export function toRegistrationDraft(v: RegistrationRequestValues) {
  const existing = v.child !== "new" && v.child !== "";
  return {
    child: {
      firstName: v.firstName.trim(),
      lastName: v.lastName.trim(),
      dateOfBirth: v.dateOfBirth.trim() as IsoDate,
      gender: (v.gender || "male") as "male" | "female",
    },
    athleteId: existing ? (v.child as Id<"athlete">) : null,
    // The server fills the signed-in guardian; these satisfy the shared draft shape.
    guardian: { firstName: "-", lastName: "-", email: "family@app.invalid", phone: null },
    sportKey: v.sportKey as SportKey | "",
    preferredTeamId: (v.teamId || null) as Id<"team"> | null,
    marketingConsent: v.marketingConsent,
    message: v.message.trim() || null,
  };
}

const PATHS: Record<string, keyof RegistrationRequestValues> = {
  "child.firstName": "firstName",
  "child.lastName": "lastName",
  "child.dateOfBirth": "dateOfBirth",
  "child.gender": "gender",
  sportKey: "sportKey",
  preferredTeamId: "teamId",
  message: "message",
};

/** Build the schema for a given "today" (dates are checked against it). */
export function registrationRequestSchema(today: IsoDate) {
  return z.pipe(
    registrationRequestValues.check(
      z.superRefine((v, ctx) => {
        const d = toRegistrationDraft(v);
        const errors = validateRegistrationRequest(
          { ...d, child: { ...d.child, gender: (v.gender || "") as "male" } },
          today,
          "family_app",
        );
        for (const e of errors) {
          const path = PATHS[e.field];
          if (path) ctx.addIssue({ code: "custom", message: e.message, path: [path] });
        }
      }),
    ),
    z.transform(toRegistrationDraft),
  );
}

export interface RegistrationRequestContext {
  /** The family's children (an existing child skips the name / birth date fields). */
  children: readonly { id: string; name: string }[];
  programmes: readonly { sportKey: string; label: string }[];
  /** Teams of the chosen programme. */
  teams: readonly { id: string; label: string }[];
}

export const registrationRequestForm = (today: IsoDate) =>
  defineForm<ReturnType<typeof registrationRequestSchema>, RegistrationRequestContext>({
    id: "enrollment.registration-request",
    schema: registrationRequestSchema(today),
    fields: (c) => [
      {
        name: "child",
        label: "Who is it for?",
        kind: "select",
        options: [
          ...c.children.map((x) => ({ id: x.id, label: x.name })),
          { id: "new", label: "A new child" },
        ],
      },
      {
        name: "firstName",
        label: "Child's first name",
        kind: "text",
        required: true,
        autoCapitalize: "words",
        maxLength: 40,
        hidden: (v) => v.child !== "new",
      },
      {
        name: "lastName",
        label: "Child's last name",
        kind: "text",
        required: true,
        autoCapitalize: "words",
        maxLength: 40,
        hidden: (v) => v.child !== "new",
      },
      {
        name: "dateOfBirth",
        label: "Date of birth",
        kind: "date",
        required: true,
        placeholder: "YYYY-MM-DD",
        hidden: (v) => v.child !== "new",
      },
      {
        name: "gender",
        label: "Gender",
        kind: "select",
        options: [
          { id: "female", label: "Girl" },
          { id: "male", label: "Boy" },
        ],
        hidden: (v) => v.child !== "new",
      },
      {
        name: "sportKey",
        label: "Programme",
        kind: "select",
        required: true,
        options: c.programmes.map((p) => ({ id: p.sportKey, label: p.label })),
      },
      {
        name: "teamId",
        label: "Team (optional)",
        kind: "select",
        description: "Leave it for the academy to place your child in the right group.",
        options: [{ id: "", label: "Any team" }, ...c.teams],
        hidden: (v) => !v.sportKey,
      },
      {
        name: "message",
        label: "Anything the academy should know?",
        kind: "textarea",
        maxLength: 1000,
        placeholder: "Experience, availability, questions",
      },
      {
        name: "marketingConsent",
        label: "Send me news and offers",
        kind: "switch",
        description: "Optional. You'll always get messages about this request.",
      },
    ],
  });
