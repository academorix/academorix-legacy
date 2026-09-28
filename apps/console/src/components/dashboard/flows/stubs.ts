import type { FormField, FormValues } from "../crud/types";
import type { ModuleId } from "../nav";
import { isBranch } from "../tenancy/scope-picker";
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
              : f.kind === "scope" && f.multiple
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
    [
      { name: "branch", label: "Branch", kind: "scope", required: true, allow: isBranch },
      pick("season", "Season", ["2026/27"], true),
    ],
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
        { name: "branches", label: "Branches", kind: "scope", multiple: true, allow: isBranch },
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

// --- M9 Reception, M11 Competition ------------------------------------------------------------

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
