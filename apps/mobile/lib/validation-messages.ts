import { SPECIAL_CARD_TITLE } from "@academorix/domain";

import { SPECIAL_PROMPT_KEY } from "./domain-labels";
import type { AcademorixMessageKey, T } from "./message";
import { serverText } from "./server-text";

/*
 * `@academorix/domain` validators (and the schemas in `@academorix/forms` built on them) return
 * their problem as an English sentence: the same functions run on the API and in the web console,
 * so the package can't change. Mobile shows the user a catalog message instead: the sentence maps
 * to a key (exact text, or a pattern for the ones that carry a name or a number); a sentence this
 * table doesn't know shows a generic localised message, never the raw English.
 */

const EXACT: Readonly<Record<string, AcademorixMessageKey>> = {
  "Choose a special card": "mobile.validation.chooseSpecial",
  "Choose the clearance type": "mobile.validation.clearanceKind",
  "Choose the outcome": "mobile.validation.clearanceOutcome",
  "The clearance date can't be in the future": "mobile.validation.clearanceFuture",
  "Say what the restrictions are": "mobile.validation.clearanceRestrictions",
  "Keep restrictions under 200 characters": "mobile.validation.clearanceRestrictionsLong",
  "Choose the injury this clears": "mobile.validation.clearanceInjury",
  "That injury isn't open": "mobile.validation.clearanceInjuryClosed",
  "Pick at least one way to be contacted": "mobile.validation.commNone",
  "Each channel can be listed once": "mobile.validation.commDuplicate",
  "Language is English, Arabic or Russian": "mobile.validation.commLanguage",
  "Name the document": "mobile.validation.docName",
  "Document numbers are 3–40 letters, digits, spaces or dashes": "mobile.validation.docNumber",
  "Issue date must be a date (YYYY-MM-DD)": "mobile.validation.docIssueFormat",
  "Expiry date must be a date (YYYY-MM-DD)": "mobile.validation.docExpiryFormat",
  "Issue date can't be in the future": "mobile.validation.docIssueFuture",
  "Expiry must be after the issue date": "mobile.validation.docExpiryOrder",
  "Add a value or a note": "mobile.validation.checkInEmpty",
  "The value must be a positive number": "mobile.validation.checkInValue",
  "Choose a date": "mobile.validation.checkInDate",
  "A check-in can't be in the future": "mobile.validation.checkInFuture",
  "That date is before the goal started": "mobile.validation.checkInBeforeStart",
  "Write a short message": "mobile.validation.cheerEmpty",
  "Child's first name is required": "mobile.validation.regFirstName",
  "Child's last name is required": "mobile.validation.regLastName",
  "Date of birth is required (YYYY-MM-DD)": "mobile.validation.regDobRequired",
  "Date of birth must be in the past": "mobile.validation.regDobPast",
  "Your first name is required": "mobile.validation.regGuardianFirst",
  "Your last name is required": "mobile.validation.regGuardianLast",
  "A valid email is required": "mobile.validation.regEmail",
  "Accept the terms to send the request": "mobile.validation.regTerms",
  "Choose a gender": "mobile.validation.regGender",
  "Choose a programme": "mobile.validation.regProgramme",
  "Enter a valid phone number": "mobile.validation.validPhone",
  "Enter the person's full name": "mobile.validation.pickupName",
  "Choose how they're related": "mobile.validation.pickupRelation",
  "Choose a start date": "mobile.validation.pickupStart",
  "The end date must be after the start date": "mobile.validation.pickupEnd",
  "Pick at least one day, or allow any day": "mobile.validation.pickupDays",
  "Add at least one emergency contact": "mobile.validation.medContact",
  "Every emergency contact needs a name": "mobile.validation.medContactName",
  "Name every allergy": "mobile.validation.medAllergyName",
  "Name every condition": "mobile.validation.medConditionName",
  "Choose what happened": "mobile.validation.incKind",
  "When did it happen?": "mobile.validation.incWhen",
  "An incident can't be in the future": "mobile.validation.incFuture",
  "Describe what happened (at least a sentence)": "mobile.validation.incDescribe",
  "Which part of the body was hurt?": "mobile.validation.incBodyPart",
  'Record the first aid given, or "none"': "mobile.validation.incFirstAid",
  "A suspected concussion is recorded as an injury": "mobile.validation.incConcussion",
  "Confirm you've read the form and agree": "mobile.validation.sigAgree",
  "Type your full name": "mobile.validation.sigTyped",
  "Draw your signature in the box": "mobile.validation.sigDraw",
  // An academy's own form (`formFromStored`, row 12.37).
  "This field is required.": "mobile.validation.formRequired",
  "This must be accepted.": "mobile.validation.formAccept",
  "Too long.": "mobile.validation.formTooLong",
  "Enter a valid email.": "mobile.validation.formEmail",
  "Enter a valid phone number.": "mobile.validation.validPhone",
  "Enter a number.": "mobile.validation.formNumber",
  "Enter a date.": "mobile.validation.formDate",
  "Choose an option.": "mobile.validation.formOption",
};

/** The special-card prompts double as the "title is required" message. */
const PROMPTS: Readonly<Record<string, AcademorixMessageKey>> = Object.fromEntries(
  Object.entries(SPECIAL_CARD_TITLE).map(([kind, rule]) => [
    rule.prompt,
    SPECIAL_PROMPT_KEY[kind as keyof typeof SPECIAL_PROMPT_KEY],
  ]),
);

/** The document types whose label the domain puts in "<label> needs an expiry date". */
const EXPIRING_DOC_LABELS: Readonly<Record<string, AcademorixMessageKey>> = {
  Passport: "mobile.labels.documentType.passport",
  "National ID": "mobile.labels.documentType.nationalId",
  "Medical form": "mobile.labels.documentType.medicalForm",
  "Birth certificate": "mobile.labels.documentType.birthCertificate",
  "Photo consent form": "mobile.labels.documentType.photoConsent",
  "Other document": "mobile.labels.documentType.other",
} satisfies Record<string, AcademorixMessageKey>;

type Pattern = [RegExp, (t: T, m: RegExpExecArray) => string];

const PATTERNS: readonly Pattern[] = [
  [
    /^Keep it under (\d+) characters$/,
    (t, m) => t("mobile.validation.keepUnder", { max: Number(m[1]) }),
  ],
  [
    /^Keep the document name under (\d+) characters$/,
    (t, m) => t("mobile.validation.docNameMax", { max: Number(m[1]) }),
  ],
  [
    /^Keep the note under (\d+) characters$/,
    (t, m) => t("mobile.validation.checkInNoteMax", { max: Number(m[1]) }),
  ],
  [
    /^Keep the message under (\d+) characters$/,
    (t, m) => t("mobile.validation.regMessageMax", { max: Number(m[1]) }),
  ],
  [/^Unknown channel "(.*)"$/, (t, m) => t("mobile.validation.commUnknown", { channel: m[1]! })],
  [
    /^Unknown document type "(.*)"$/,
    (t, m) => t("mobile.validation.docUnknownType", { type: m[1]! }),
  ],
  [
    /^(.+) needs an expiry date$/,
    (t, m) => {
      const k = EXPIRING_DOC_LABELS[m[1]!];
      return t("mobile.validation.docNeedsExpiry", { type: k ? t(k) : m[1]! });
    },
  ],
  [
    /^Enter a phone number for (.*)$/,
    (t, m) => t("mobile.validation.medContactPhone", { name: m[1]! }),
  ],
  [/^Say what to do for (.*)$/, (t, m) => t("mobile.validation.medAllergyAction", { name: m[1]! })],
  [
    /^Enter at least (\d+) characters\.$/,
    (t, m) => t("mobile.validation.formMinLength", { min: Number(m[1]) }),
  ],
  [/^Enter (-?[\d.]+) or more\.$/, (t, m) => t("mobile.validation.formMin", { min: m[1]! })],
  [/^Enter (-?[\d.]+) or less\.$/, (t, m) => t("mobile.validation.formMax", { max: m[1]! })],
  [
    /^Type your name as it is on your account \((.*)\)$/,
    (t, m) => t("mobile.validation.sigName", { name: m[1]! }),
  ],
];

/**
 * The user-facing text for a validator's English problem sentence (or null for no problem).
 */
export function validationMessage(t: T, raw: string | null | undefined): string | null {
  if (!raw) return null;
  const exact = EXACT[raw] ?? PROMPTS[raw];
  if (exact) return t(exact);
  for (const [re, make] of PATTERNS) {
    const m = re.exec(raw);
    if (m) return make(t, m);
  }
  // The shared server-text catalogs know most other validator sentences; still never raw English.
  const shared = serverText(raw);
  return shared !== raw ? shared : t("mobile.validation.generic");
}
