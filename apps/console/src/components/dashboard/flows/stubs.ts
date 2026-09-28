import type { FormField, FormValues } from "../crud/types";
import type { ModuleId } from "../nav";
import { defineCreateFlow, type CreateFlowDefinition, type FlowTier } from "./types";

/*
 * Typed stubs for the create flows of modules that haven't shipped their write API.
 * Each is the real step map (TASKS.md "CreateFlow step map") with representative
 * fields, marked `stub: true`: the flow opens and can be walked through, saving is
 * gated "Available in M#". When a module lands, its flow moves next to its resource
 * with an `onSubmit`, and the fields fill out — the shape here doesn't change.
 */

type F = FormField<FormValues>;
type StepSpec = readonly [id: string, title: string, fields?: readonly F[]];

const text = (name: string, label: string, required = false, extra: Partial<F> = {}): F =>
  ({ name, label, kind: "text", required, ...extra }) as F;
const date = (name: string, label: string, required = false): F => ({
  name,
  label,
  kind: "date",
  required,
});
const num = (name: string, label: string, min = 0): F => ({ name, label, kind: "number", min });
const area = (name: string, label: string): F => ({ name, label, kind: "textarea" });
const toggle = (name: string, label: string, description?: string): F => ({
  name,
  label,
  kind: "switch",
  description,
});
const pick = (name: string, label: string, options: readonly string[], required = false): F => ({
  name,
  label,
  kind: "select",
  required,
  options: options.map((o) => ({ id: o.toLowerCase().replace(/\W+/g, "-"), label: o })),
});
const money = (name: string, label: string, currency = "AED"): F => ({
  name,
  label,
  kind: "money",
  currency,
});

function stub(
  id: string,
  resource: string,
  module: ModuleId,
  tier: FlowTier,
  title: string,
  submitLabel: string,
  review: boolean,
  steps: readonly StepSpec[],
): CreateFlowDefinition<FormValues, unknown> {
  const fields = steps.flatMap(([, , f]) => f ?? []);
  return defineCreateFlow<FormValues, unknown>({
    id,
    resource,
    tier,
    module,
    title,
    submitLabel,
    review,
    stub: true,
    initialValues: () =>
      Object.fromEntries(
        fields.map((f) => [
          f.name,
          f.kind === "switch"
            ? false
            : f.kind === "multiselect"
              ? []
              : f.kind === "number" || f.kind === "money"
                ? null
                : "",
        ]),
      ),
    steps: steps.map(([sid, stitle, f]) => ({
      id: sid,
      title: stitle,
      ...(f ? { fields: () => f } : {}),
    })),
  });
}

// --- M2 Athletes -------------------------------------------------------------------------

export const registerAthleteFlow = stub(
  "m2.register-athlete",
  "athletes",
  "M2",
  "focus",
  "Register athlete",
  "Register athlete",
  true,
  [
    [
      "athlete",
      "Athlete",
      [
        text("firstName", "First name", true),
        text("lastName", "Last name", true),
        date("dateOfBirth", "Date of birth", true),
        pick("gender", "Gender", ["Female", "Male"], true),
      ],
    ],
    [
      "guardians",
      "Guardians & consents",
      [
        text("guardianName", "Primary guardian", true),
        { name: "guardianEmail", label: "Guardian email", kind: "email", required: true },
        { name: "guardianPhone", label: "Guardian phone", kind: "phone" },
        toggle("consentPhoto", "Photo consent"),
        toggle("consentMedical", "Emergency medical consent"),
        toggle("consentTransport", "Transport consent"),
      ],
    ],
    [
      "documents",
      "Documents",
      [
        pick("documentType", "Document", ["Passport", "National ID", "Birth certificate"]),
        date("documentExpiry", "Expires on"),
      ],
    ],
    [
      "enrollment",
      "Enrollment",
      [
        pick("season", "Season", ["2026/27"], true),
        pick("team", "Team", ["Choose after eligibility check"], true),
      ],
    ],
    [
      "membership",
      "Membership & first invoice",
      [
        pick("plan", "Membership plan", ["Monthly", "Termly", "Annual"], true),
        money("firstInvoice", "First invoice"),
        date("dueOn", "Due on"),
      ],
    ],
  ],
);
export const transferFlow = stub(
  "m2.transfer",
  "transfers",
  "M2",
  "focus",
  "Transfer athlete",
  "Request transfer",
  true,
  [
    ["from", "From", [text("athlete", "Athlete", true)]],
    [
      "to",
      "To",
      [
        pick("toBranch", "Branch", ["Same branch"]),
        text("toTeam", "Team", true),
        date("effectiveOn", "Effective date", true),
      ],
    ],
    [
      "carry",
      "What carries over",
      [
        toggle("carryMembership", "Keep membership"),
        toggle("carryCredits", "Move session credits"),
      ],
    ],
    ["approval", "Approval", [area("reason", "Reason")]],
  ],
);
export const documentFlow = stub(
  "m2.document",
  "athletes",
  "M2",
  "drawer",
  "Add document",
  "Add document",
  false,
  [
    [
      "document",
      "Document",
      [
        pick("type", "Type", ["Passport", "National ID", "Medical form"], true),
        date("expiresOn", "Expires on"),
      ],
    ],
  ],
);
export const guardianFlow = stub(
  "m2.guardian",
  "guardians",
  "M2",
  "drawer",
  "Add guardian",
  "Link guardian",
  false,
  [
    [
      "guardian",
      "Guardian",
      [
        text("name", "Full name", true),
        { name: "email", label: "Email", kind: "email", required: true },
        { name: "phone", label: "Phone", kind: "phone" },
        pick("relationship", "Relationship", ["Mother", "Father", "Guardian"], true),
        toggle("isPayer", "Pays invoices"),
      ],
    ],
  ],
);

// --- M3 Teams & Coaching -----------------------------------------------------------------

export const teamFlow = stub("m3.team", "teams", "M3", "focus", "New team", "Create team", true, [
  [
    "details",
    "Details",
    [
      text("name", "Name", true),
      pick("sport", "Sport", ["Football", "Swimming"], true),
      text("ageGroup", "Age group", true),
    ],
  ],
  [
    "placement",
    "Branch & season",
    [pick("branch", "Branch", ["Main branch"], true), pick("season", "Season", ["2026/27"], true)],
  ],
  ["coaches", "Coaches", [text("headCoach", "Head coach"), text("assistant", "Assistant coach")]],
  [
    "capacity",
    "Capacity & squad rules",
    [num("capacity", "Capacity", 1), toggle("trialsOpen", "Accepts trials")],
  ],
]);
export const trialFlow = stub(
  "m3.trial",
  "trials",
  "M3",
  "drawer",
  "Book trial",
  "Book trial",
  false,
  [
    [
      "trial",
      "Trial",
      [
        text("candidate", "Candidate", true),
        date("date", "Date", true),
        text("team", "Team", true),
      ],
    ],
  ],
);

// --- M4 Enrollment & Waitlist --------------------------------------------------------------

export const registrationFlow = stub(
  "m4.registration",
  "registrations",
  "M4",
  "focus",
  "New registration",
  "Submit registration",
  true,
  [
    [
      "applicant",
      "Applicant",
      [text("firstName", "First name", true), date("dateOfBirth", "Date of birth", true)],
    ],
    [
      "programme",
      "Programme & season",
      [
        pick("programme", "Programme", ["Football", "Swimming"], true),
        pick("season", "Season", ["2026/27"], true),
      ],
    ],
    ["trial", "Trial slot", [date("trialOn", "Trial date")]],
    ["waitlist", "Waitlist / offer", [toggle("joinWaitlist", "Join the waitlist when full")]],
  ],
);
export const offerFlow = stub(
  "m4.offer",
  "registrations",
  "M4",
  "drawer",
  "Make offer",
  "Send offer",
  false,
  [
    [
      "offer",
      "Offer",
      [
        text("applicant", "Applicant", true),
        text("team", "Team", true),
        date("expiresOn", "Offer expires", true),
      ],
    ],
  ],
);

// --- M5 Scheduling & Attendance --------------------------------------------------------------

export const trainingScheduleFlow = stub(
  "m5.training",
  "events",
  "M5",
  "focus",
  "Training schedule",
  "Create schedule",
  true,
  [
    ["team", "Team & venue", [text("team", "Team", true), text("venue", "Venue", true)]],
    [
      "recurrence",
      "Recurrence",
      [
        pick("frequency", "Repeats", ["Weekly", "Twice weekly"], true),
        date("from", "From", true),
        date("until", "Until", true),
        area("exceptions", "Exceptions (one date per line)"),
      ],
    ],
    [
      "invites",
      "Invitations & reminders",
      [
        toggle("invite", "Invite the squad"),
        pick("reminder", "Reminder", ["24 hours before", "2 hours before", "None"]),
      ],
    ],
  ],
);
export const matchFlow = stub(
  "m5.match",
  "events",
  "M11",
  "focus",
  "New match",
  "Schedule match",
  true,
  [
    [
      "teams",
      "Teams / opponent",
      [text("team", "Our team", true), text("opponent", "Opponent", true)],
    ],
    [
      "when",
      "Date, venue, meet time",
      [
        { name: "kickoff", label: "Kick-off", kind: "datetime", required: true },
        text("venue", "Venue", true),
        { name: "meetAt", label: "Meet time", kind: "datetime" },
      ],
    ],
    ["squad", "Squad", [area("squad", "Selected athletes")]],
    [
      "notify",
      "Notify",
      [toggle("notifyFamilies", "Notify families"), toggle("notifyCoaches", "Notify coaches")],
    ],
  ],
);
export const sessionFlow = stub(
  "m5.session",
  "events",
  "M5",
  "drawer",
  "One-off session",
  "Add session",
  false,
  [
    [
      "session",
      "Session",
      [
        text("team", "Team", true),
        { name: "startsAt", label: "Starts", kind: "datetime", required: true },
        num("durationMin", "Duration (min)", 15),
        text("venue", "Venue"),
      ],
    ],
  ],
);

// --- M6 Billing & Payments -------------------------------------------------------------------

export const invoiceFlow = stub(
  "m6.invoice",
  "invoices",
  "M6",
  "focus",
  "New invoice",
  "Issue invoice",
  true,
  [
    ["payer", "Payer & athlete", [text("payer", "Payer", true), text("athlete", "Athlete", true)]],
    ["lines", "Lines", [text("line1", "Description", true), money("amount1", "Amount")]],
    ["tax", "Tax & discounts preview", [toggle("siblingDiscount", "Apply sibling discount")]],
    [
      "delivery",
      "Delivery & due date",
      [date("dueOn", "Due on", true), toggle("email", "Email the payer")],
    ],
  ],
);
export const refundFlow = stub(
  "m6.refund",
  "refunds",
  "M6",
  "focus",
  "Refund or credit",
  "Request refund",
  true,
  [
    ["payment", "Payment", [text("payment", "Payment", true)]],
    [
      "amount",
      "Amount",
      [pick("kind", "Refund", ["Full", "Partial"], true), money("amount", "Amount")],
    ],
    ["reason", "Reason & approval", [area("reason", "Reason")]],
  ],
);

// --- M7 Memberships ----------------------------------------------------------------------

export const membershipPlanFlow = stub(
  "m7.plan",
  "membership-plans",
  "M7",
  "drawer",
  "New membership plan",
  "Create plan",
  false,
  [
    [
      "plan",
      "Plan",
      [
        text("name", "Name", true),
        money("price", "Price"),
        pick("interval", "Billed", ["Monthly", "Termly", "Annually"], true),
      ],
    ],
  ],
);
export const membershipFlow = stub(
  "m7.membership",
  "memberships",
  "M7",
  "focus",
  "New membership",
  "Start membership",
  true,
  [
    ["who", "Athlete & payer", [text("athlete", "Athlete", true), text("payer", "Payer", true)]],
    [
      "plan",
      "Plan & start",
      [
        pick("plan", "Plan", ["Monthly", "Termly", "Annual"], true),
        date("startsOn", "Starts on", true),
      ],
    ],
    ["proration", "Proration preview"],
    ["discount", "Sibling discount", [toggle("sibling", "Apply sibling discount")]],
  ],
);

// --- M8 Staff & HR -----------------------------------------------------------------------------

export const staffFlow = stub(
  "m8.staff",
  "staff",
  "M8",
  "focus",
  "Add staff member",
  "Add staff member",
  true,
  [
    [
      "person",
      "Person",
      [
        text("firstName", "First name", true),
        text("lastName", "Last name", true),
        { name: "email", label: "Email", kind: "email", required: true },
      ],
    ],
    [
      "role",
      "Role & branches",
      [
        pick("role", "Role", ["Head coach", "Coach", "Front desk", "Admin"], true),
        text("branches", "Branches"),
      ],
    ],
    ["pay", "Pay", [money("rate", "Rate per session")]],
    [
      "documents",
      "Documents & right to work",
      [date("rightToWorkExpiry", "Right to work expires")],
    ],
    [
      "safeguarding",
      "Safeguarding check",
      [date("checkedOn", "Checked on"), text("reference", "Reference")],
    ],
  ],
);
export const leaveFlow = stub(
  "m8.leave",
  "leave",
  "M8",
  "drawer",
  "Request leave",
  "Request leave",
  false,
  [
    [
      "leave",
      "Leave",
      [
        text("staff", "Staff member", true),
        date("from", "From", true),
        date("until", "Until", true),
        pick("type", "Type", ["Annual", "Sick", "Unpaid"], true),
      ],
    ],
  ],
);

// --- M9 Reception, M10 Communication, M11 Competition ------------------------------------------

export const visitorFlow = stub(
  "m9.visitor",
  "visitors",
  "M9",
  "drawer",
  "Visitor or day pass",
  "Check in",
  false,
  [
    [
      "visitor",
      "Visitor",
      [
        text("name", "Name", true),
        { name: "phone", label: "Phone", kind: "phone" },
        pick("purpose", "Purpose", ["Trial", "Day pass", "Meeting"], true),
        money("fee", "Fee"),
      ],
    ],
  ],
);
export const announcementFlow = stub(
  "m10.announcement",
  "announcements",
  "M10",
  "focus",
  "New announcement",
  "Publish",
  true,
  [
    [
      "message",
      "Message (EN/AR)",
      [
        text("titleEn", "Title (English)", true),
        area("bodyEn", "Message (English)"),
        text("titleAr", "Title (Arabic)"),
        area("bodyAr", "Message (Arabic)"),
      ],
    ],
    [
      "audience",
      "Audience",
      [pick("audience", "Send to", ["Everyone", "A team", "A branch"], true)],
    ],
    [
      "channels",
      "Channels & schedule",
      [
        toggle("push", "Push"),
        toggle("email", "Email"),
        { name: "sendAt", label: "Send at", kind: "datetime" },
      ],
    ],
    ["preview", "Preview"],
  ],
);
export const competitionFlow = stub(
  "m11.competition",
  "competitions",
  "M11",
  "focus",
  "New competition",
  "Create competition",
  true,
  [
    [
      "format",
      "Format",
      [
        text("name", "Name", true),
        pick("format", "Format", ["League", "Knockout", "Groups + knockout"], true),
      ],
    ],
    ["teams", "Teams", [area("teams", "Teams (one per line)")]],
    [
      "fixtures",
      "Fixtures generation",
      [date("startsOn", "First round", true), pick("cadence", "Rounds", ["Weekly", "Fortnightly"])],
    ],
    [
      "scoring",
      "Scoring rules",
      [num("win", "Points for a win"), num("draw", "Points for a draw")],
    ],
  ],
);
