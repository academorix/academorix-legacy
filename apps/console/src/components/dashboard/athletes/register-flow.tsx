import { isApiError, type AdminTeamRow, type FileRef as UploadedFile } from "@academorix/api";
import { useAdminAthletes, useAdminEligibilityPreview } from "@academorix/api/react";
import {
  channelLabel,
  COMMUNICATION_CHANNELS,
  CONSENT_KINDS,
  DEFAULT_COMMUNICATION,
  defaultDocumentType,
  DOCUMENT_TYPES,
  offeredDocumentTypes,
  RELATIONSHIPS,
  SQUAD_ROLES,
  toIsoDate,
  validateAthleteDraft,
  type AthleteDraft,
  type AthleteDraftStep,
  type CommunicationChannel,
  type ConsentKind,
  type DocumentDraft,
  type DocumentType,
  type FieldError,
  type GuardianDraft,
  type Id,
  type MembershipPlan,
  type Money,
  type Relationship,
  type SquadRole,
} from "@academorix/domain";
import { CircleCheck, Pencil, Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Chip, Switch, Label, Description } from "@heroui/react";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import type { MutableRefObject, ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";

import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { moduleOn } from "@/lib/config";
import { useHiddenDocumentTypes } from "@/lib/use-hidden-document-types";
import { useT } from "@/lib/i18n";
import { usePriceText } from "@/lib/price";

import { Field, type FieldValue, type FormField, type FormValues } from "../crud";
import { fieldHelp } from "../help/registry";
import { useStackedOverlay } from "../drawer";
import { CreateFlow } from "../flows/create-flow";
import { defineCreateFlow, type StepRenderProps } from "../flows/types";
import { isBranch } from "../tenancy/scope-picker";
import { formatDate } from "../format";
import { CheckLine, DocumentStatusChip } from "./chips";
import { finishLines } from "./register-finish-model";
import { FromTo } from "../from-to";
import { CheckingLine } from "../ui";
import { Notice } from "@/components/platform";

/*
 * M2 "Register athlete" — step drawer (RouteDrawer lg at /athletes/new, step in ?step=):
 *   Athlete → Guardians & consents → Documents → Enrollment → Membership & first invoice → Review
 *
 * Every step validates with `validateAthleteDraft(step, draft, today)` from the domain
 * (the same rules the server runs); its dotted field paths map onto the inputs. The
 * Enrollment step asks the server for a live eligibility preview; only a caller the
 * server says may override age (owner/admin) sees "Enroll outside the age group".
 * One idempotency key per registration (kept in the local draft, reused on retry);
 * the commit is one atomic `createAthlete`. A server `invalid_argument` maps its
 * `details` back onto the steps, so Continue jumps to the field it names.
 */

export const today = () => toIsoDate(new Date());

let seq = 0;
const newKey = () => `g${Date.now().toString(36)}${(seq++).toString(36)}`;

type T = Translate<AcademorixMessageKey>;

/** Catalog keys — translate with `t()`. */
export const RELATIONSHIP_LABEL: Readonly<Record<Relationship, AcademorixMessageKey>> = {
  mother: "console.athletes.relationship.mother",
  father: "console.athletes.relationship.father",
  grandparent: "console.athletes.relationship.grandparent",
  guardian: "console.athletes.relationship.guardian",
  other_relative: "console.athletes.relationship.otherRelative",
  carer: "console.athletes.relationship.carer",
  other: "console.athletes.relationship.other",
};
/** Catalog keys — translate with `t()`. */
export const CONSENT_LABEL: Readonly<Record<ConsentKind, AcademorixMessageKey>> = {
  photo: "console.athletes.consent.photo",
  medical: "console.athletes.consent.medical",
  transport: "console.athletes.consent.transport",
};
const SQUAD_LABEL: Readonly<Record<SquadRole, AcademorixMessageKey>> = {
  player: "console.athletes.squad.player",
  captain: "console.athletes.squad.captain",
  trialist: "console.athletes.squad.trialist",
};
const LANGUAGE_LABEL: Readonly<Record<"en" | "ar" | "ru", AcademorixMessageKey>> = {
  en: "console.athletes.language.en",
  ar: "console.athletes.language.ar",
  ru: "console.signup.language.ru",
};

// --- values -----------------------------------------------------------------------------

export interface GuardianEntry {
  key: string;
  /** Existing family account, or a new guardian. */
  userId: string | null;
  /** Display name for an existing account. */
  existingName: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  relationship: Relationship;
  isPrimary: boolean;
  canPickUp: boolean;
  custodyNote: string;
  consents: Record<ConsentKind, boolean>;
  channels: CommunicationChannel[];
  language: "en" | "ar" | "ru";
}

export interface DocumentEntry {
  key: string;
  type: DocumentType;
  label: string;
  number: string;
  issuedOn: string | null;
  expiresOn: string | null;
  /** The scan, uploaded to the private bucket while the form is open; attached after register. */
  file?: UploadedFile | null;
  /** True while that scan is uploading (not sent): blocks the step. */
  busy?: boolean;
}

export interface RegisterValues {
  [k: string]: unknown;
  idempotencyKey: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  gender: string | null;
  medicalNotes: string;
  guardians: GuardianEntry[];
  documents: DocumentEntry[];
  /** Branch the team list is narrowed to (ScopePicker; not sent). */
  branchScopeId: string | null;
  teamId: string | null;
  squadRole: string | null;
  jerseyNumber: number | null;
  ageOverride: boolean;
  /** From the live eligibility preview (not sent): why enrolling would be refused. */
  enrollmentBlockedReason: string | null;
  canOverrideAge: boolean;
  planId: string | null;
  /** Key of the paying guardian. */
  payer: string | null;
}

export interface RegisterData {
  teams: readonly AdminTeamRow[];
  plans: readonly MembershipPlan[];
}

export const guardianName = (g: GuardianEntry, t?: T) =>
  g.userId
    ? (g.existingName ?? (t ? t("console.athletes.guardian.existing") : ""))
    : `${g.firstName} ${g.lastName}`.trim();

function toGuardianDraft(g: GuardianEntry): GuardianDraft {
  const rest = {
    relationship: g.relationship,
    isPrimary: g.isPrimary,
    consents: g.consents,
    custodyNote: g.custodyNote.trim() || null,
    canPickUp: g.canPickUp,
    communication: { channels: g.channels, language: g.language },
  };
  return g.userId
    ? { userId: g.userId as Id<"user">, ...rest }
    : {
        firstName: g.firstName.trim(),
        lastName: g.lastName.trim(),
        email: g.email.trim(),
        phone: g.phone.trim() || null,
        ...rest,
      };
}

export function toDocumentDraft(d: Omit<DocumentEntry, "key">): DocumentDraft {
  return {
    type: d.type,
    label: d.label.trim() || null,
    number: d.number.trim() || null,
    issuedOn: d.issuedOn || null,
    expiresOn: d.expiresOn || null,
  };
}

export function toDraft(v: RegisterValues): AthleteDraft {
  const payer = v.guardians.findIndex((g) => g.key === v.payer);
  return {
    athlete: {
      firstName: v.firstName.trim(),
      lastName: v.lastName.trim(),
      dateOfBirth: (v.dateOfBirth ?? "") as AthleteDraft["athlete"]["dateOfBirth"],
      gender: (v.gender ?? "") as AthleteDraft["athlete"]["gender"],
      medicalNotes: v.medicalNotes.trim() || null,
    },
    guardians: v.guardians.map(toGuardianDraft),
    documents: v.documents.map(toDocumentDraft),
    enrollment: v.teamId
      ? {
          teamId: v.teamId as Id<"team">,
          squadRole: (v.squadRole ?? "player") as SquadRole,
          jerseyNumber: v.jerseyNumber,
        }
      : null,
    membership: v.planId ? { planId: v.planId as Id<"plan">, payer } : null,
  };
}

/** Domain paths → the flat field names this flow renders. */
const FIELD_OF: Readonly<Record<string, string>> = {
  "athlete.firstName": "firstName",
  "athlete.lastName": "lastName",
  "athlete.dateOfBirth": "dateOfBirth",
  "athlete.gender": "gender",
  "athlete.medicalNotes": "medicalNotes",
  "enrollment.teamId": "teamId",
  "enrollment.squadRole": "squadRole",
  "enrollment.jerseyNumber": "jerseyNumber",
  "membership.planId": "planId",
  "membership.payer": "payer",
};

export function mapErrors(list: readonly FieldError[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of list) {
    const k = FIELD_OF[e.field] ?? (e.field || "_step");
    out[k] ??= e.message;
  }
  return out;
}

const STEP_OF = (path: string): AthleteDraftStep => {
  const head = path.split(".")[0];
  return head === "guardians" ||
    head === "documents" ||
    head === "enrollment" ||
    head === "membership"
    ? head
    : "athlete";
};

// --- small pieces ------------------------------------------------------------------------

function SubField({
  field,
  value,
  error,
  onChange,
}: {
  field: FormField<FormValues>;
  value: FieldValue;
  error?: string;
  onChange: (v: FieldValue) => void;
}) {
  return (
    <div data-field={field.name}>
      <Field
        error={error}
        field={field}
        value={value}
        onBlur={() => undefined}
        onChange={onChange}
      />
    </div>
  );
}

export function StepNote({
  tone = "muted",
  children,
}: {
  tone?: "muted" | "danger" | "warning";
  children: ReactNode;
}) {
  if (tone === "muted") return <Notice kind="info">{children}</Notice>;
  return <Notice kind={tone === "danger" ? "danger" : "warning"}>{children}</Notice>;
}

// --- guardian (stacked drawer) --------------------------------------------------------

interface GuardianFormValues {
  [k: string]: FieldValue;
  mode: string;
  userId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  relationship: string | null;
  isPrimary: boolean;
  canPickUp: boolean;
  custodyNote: string;
  consentPhoto: boolean;
  consentMedical: boolean;
  consentTransport: boolean;
  channels: readonly string[];
  language: string;
}

interface GuardianFormData {
  initial: GuardianEntry | null;
  existing: readonly { id: string; label: string }[];
  /** Emails already on the registration (other guardians). */
  takenEmails: readonly string[];
  isFirst: boolean;
}

function toFormValues(g: GuardianEntry | null, isFirst: boolean): GuardianFormValues {
  return {
    mode: g?.userId ? "existing" : "new",
    userId: g?.userId ?? null,
    firstName: g?.firstName ?? "",
    lastName: g?.lastName ?? "",
    email: g?.email ?? "",
    phone: g?.phone ?? "",
    relationship: g?.relationship ?? null,
    isPrimary: g?.isPrimary ?? isFirst,
    canPickUp: g?.canPickUp ?? true,
    custodyNote: g?.custodyNote ?? "",
    consentPhoto: g?.consents.photo ?? false,
    consentMedical: g?.consents.medical ?? false,
    consentTransport: g?.consents.transport ?? false,
    channels: g?.channels ?? [...DEFAULT_COMMUNICATION.channels],
    language: g?.language ?? DEFAULT_COMMUNICATION.language,
  };
}

function fromFormValues(
  v: GuardianFormValues,
  key: string,
  existing: readonly { id: string; label: string }[],
): GuardianEntry {
  const isExisting = v.mode === "existing";
  return {
    key,
    userId: isExisting ? v.userId : null,
    existingName: isExisting
      ? (existing.find((e) => e.id === v.userId)?.label.split(" · ")[0] ?? null)
      : null,
    firstName: isExisting ? "" : v.firstName,
    lastName: isExisting ? "" : v.lastName,
    email: isExisting ? "" : v.email,
    phone: isExisting ? "" : v.phone,
    relationship: (v.relationship ?? "other") as Relationship,
    isPrimary: v.isPrimary,
    canPickUp: v.canPickUp,
    custodyNote: v.custodyNote,
    consents: { photo: v.consentPhoto, medical: v.consentMedical, transport: v.consentTransport },
    channels: [...v.channels] as CommunicationChannel[],
    language: v.language === "ar" ? "ar" : "en",
  };
}

const GUARDIAN_PATH: Readonly<Record<string, string>> = {
  userId: "userId",
  firstName: "firstName",
  lastName: "lastName",
  email: "email",
  phone: "phone",
  relationship: "relationship",
  custodyNote: "custodyNote",
  communication: "channels",
};

/** The guardian form, shared by the register flow (stacked) and the profile (Add guardian). */
export const guardianFormFlow = (t: T) =>
  defineCreateFlow<GuardianFormValues, GuardianFormData>({
    id: "m2.guardian-link",
    resource: "guardians",
    tier: "drawer",
    module: "M2",
    title: t("console.athletes.guardian.title"),
    description: t("console.athletes.guardian.description"),
    submitLabel: t("console.athletes.guardian.save"),
    review: false,
    draft: false,
    initialValues: (d) => toFormValues(d.initial, d.isFirst),
    steps: [
      {
        id: "guardian",
        title: t("console.athletes.guardian.details"),
        fields: (d) => {
          const contact = t("console.athletes.guardian.section.contact");
          const role = t("console.athletes.guardian.section.role");
          const comms = t("console.athletes.guardian.section.communication");
          const consents = t("console.athletes.guardian.section.consents");
          return [
            ...(d.existing.length
              ? [
                  {
                    name: "mode",
                    label: t("console.athletes.guardian.title"),
                    kind: "select" as const,
                    options: [
                      { id: "new", label: t("console.athletes.guardian.new") },
                      { id: "existing", label: t("console.athletes.guardian.hasAccount") },
                    ],
                    wide: true,
                    section: contact,
                  },
                  {
                    name: "userId",
                    label: t("console.athletes.guardian.familyAccount"),
                    kind: "select" as const,
                    required: true,
                    options: d.existing,
                    wide: true,
                    section: contact,
                    description: t("console.athletes.guardian.familyAccountHint"),
                    hidden: (v: FormValues) => v.mode !== "existing",
                  },
                ]
              : []),
            {
              name: "firstName",
              label: t("console.athletes.field.firstName"),
              kind: "text" as const,
              required: true,
              section: contact,
              hidden: (v: FormValues) => v.mode === "existing",
            },
            {
              name: "lastName",
              label: t("console.athletes.field.lastName"),
              kind: "text" as const,
              required: true,
              section: contact,
              hidden: (v: FormValues) => v.mode === "existing",
            },
            {
              name: "email",
              label: t("console.athletes.guardian.email"),
              kind: "email" as const,
              required: true,
              section: contact,
              description: t("console.athletes.guardian.emailHint"),
              hidden: (v: FormValues) => v.mode === "existing",
            },
            {
              name: "phone",
              label: t("console.athletes.guardian.phone"),
              kind: "phone" as const,
              placeholder: "+971 50 000 0000",
              section: contact,
              hidden: (v: FormValues) => v.mode === "existing",
            },
            {
              name: "relationship",
              label: t("console.athletes.guardian.relationship"),
              kind: "select" as const,
              required: true,
              section: role,
              help: fieldHelp("guardianLink", "relationship"),
              options: RELATIONSHIPS.map((r) => ({ id: r, label: t(RELATIONSHIP_LABEL[r]) })),
            },
            {
              name: "isPrimary",
              label: t("console.athletes.guardian.isPrimary"),
              kind: "switch" as const,
              section: role,
              help: fieldHelp("guardianLink", "isPrimary"),
            },
            {
              name: "canPickUp",
              label: t("console.athletes.guardian.canPickUp"),
              kind: "switch" as const,
              section: role,
              help: fieldHelp("guardianLink", "canPickUp"),
            },
            {
              name: "custodyNote",
              label: t("console.athletes.guardian.custodyNote"),
              kind: "textarea" as const,
              section: role,
              description: t("console.athletes.guardian.custodyNoteHint"),
              help: fieldHelp("guardianLink", "custodyNote"),
            },
            {
              name: "language",
              label: t("console.athletes.guardian.language"),
              kind: "select" as const,
              section: comms,
              options: [
                { id: "en", label: t(LANGUAGE_LABEL.en) },
                { id: "ar", label: t(LANGUAGE_LABEL.ar) },
              ],
            },
            {
              name: "channels",
              label: t("console.athletes.guardian.contactBy"),
              kind: "multiselect" as const,
              required: true,
              section: comms,
              help: fieldHelp("guardianLink", "channels"),
              options: COMMUNICATION_CHANNELS.map((c) => ({ id: c, label: channelLabel(c) })),
            },
            ...(
              [
                ["photo", "consentPhoto", fieldHelp("guardianLink", "consentPhoto")],
                ["medical", "consentMedical", fieldHelp("guardianLink", "consentMedical")],
                ["transport", "consentTransport", fieldHelp("guardianLink", "consentTransport")],
              ] as const
            ).map(([kind, name, help]) => ({
              name,
              label: t("console.athletes.guardian.consentsTo", {
                consent: t(CONSENT_LABEL[kind]).toLowerCase(),
              }),
              kind: "switch" as const,
              section: consents,
              help,
            })),
          ];
        },
        validate: (v, d) => {
          const g = toGuardianDraft(fromFormValues(v, "x", d.existing));
          const errs = validateAthleteDraft(
            "guardians",
            {
              athlete: {
                firstName: "x",
                lastName: "x",
                dateOfBirth: "2000-01-01" as never,
                gender: "male",
              },
              guardians: [g],
              documents: [],
              enrollment: null,
              membership: null,
            },
            today(),
          );
          const out: Record<string, string> = {};
          for (const e of errs) {
            const k = GUARDIAN_PATH[e.field.replace(/^guardians\.0\.?/, "")];
            if (k) out[k] ??= e.message;
          }
          if (v.mode !== "existing" && v.email.trim()) {
            const taken = d.takenEmails.includes(v.email.trim().toLowerCase());
            if (taken) out.email ??= t("console.athletes.guardian.alreadyListed");
          }
          if (!v.channels.length) out.channels ??= t("console.athletes.guardian.chooseChannel");
          return out;
        },
      },
    ],
  });

/** Known family accounts (guardians of any athlete) for "Already has a family account". */
export function useExistingGuardians() {
  const all = useAdminAthletes({ status: "all" });
  return useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of all.data ?? [])
      for (const g of r.guardians)
        if (!seen.has(g.userId)) seen.set(g.userId, `${g.name} · ${g.email}`);
    return [...seen]
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [all.data]);
}

function GuardiansStep({
  values,
  set,
  errors,
  showErrors,
}: StepRenderProps<RegisterValues, RegisterData>) {
  const t = useT();
  const formFlow = useMemo(() => guardianFormFlow(t), [t]);
  const stack = useStackedOverlay();
  const existing = useExistingGuardians();
  const [editing, setEditing] = useState<{ entry: GuardianEntry | null; session: number }>({
    entry: null,
    session: 0,
  });

  const open = (entry: GuardianEntry | null) => {
    setEditing((e) => ({ entry, session: e.session + 1 }));
    stack.setIsOpen("register-guardian", true);
  };

  const save = (entry: GuardianEntry) => {
    let list = values.guardians.some((g) => g.key === entry.key)
      ? values.guardians.map((g) => (g.key === entry.key ? entry : g))
      : [...values.guardians, entry];
    // One primary: the one just marked wins; with none, the first guardian is primary.
    if (entry.isPrimary) list = list.map((g) => ({ ...g, isPrimary: g.key === entry.key }));
    if (!list.some((g) => g.isPrimary) && list[0])
      list = list.map((g, i) => ({ ...g, isPrimary: i === 0 }));
    set("guardians", list);
    if (!values.payer && list[0]) set("payer", list.find((g) => g.isPrimary)?.key ?? list[0].key);
  };

  const remove = (key: string) => {
    let list = values.guardians.filter((g) => g.key !== key);
    if (list.length && !list.some((g) => g.isPrimary))
      list = list.map((g, i) => ({ ...g, isPrimary: i === 0 }));
    set("guardians", list);
    if (values.payer === key) set("payer", list[0]?.key ?? null);
  };

  const stepError = showErrors ? (errors.guardians ?? errors._step) : undefined;
  const editingKey = editing.entry?.key ?? null;

  return (
    <div className="space-y-3">
      {stepError ? <StepNote tone="danger">{stepError}</StepNote> : null}
      {values.guardians.length === 0 && !stepError ? (
        <StepNote>{t("console.athletes.register.noGuardians")}</StepNote>
      ) : null}
      <ul className="space-y-3">
        {values.guardians.map((g, i) => {
          const errs = Object.entries(errors).filter(([k]) => k.startsWith(`guardians.${i}.`));
          const consents = CONSENT_KINDS.filter((k) => g.consents[k]);
          return (
            <li key={g.key} className="rounded-surface border border-separator p-4">
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {guardianName(g, t) || t("console.athletes.guardian.unnamed")}
                    {g.isPrimary ? (
                      <Chip color="success" size="sm" variant="soft">
                        <CircleCheck aria-hidden className="size-3" />
                        <Chip.Label>{t("console.athletes.guardian.primary")}</Chip.Label>
                      </Chip>
                    ) : null}
                  </p>
                  <p className="type-small text-muted">
                    {t(RELATIONSHIP_LABEL[g.relationship])}
                    {g.userId
                      ? ` · ${t("console.athletes.register.existingAccount")}`
                      : g.email
                        ? ` · ${g.email}`
                        : ""}
                    {g.canPickUp
                      ? ` · ${t("console.athletes.register.mayCollect")}`
                      : ` · ${t("console.athletes.register.mayNotCollect")}`}
                  </p>
                  <p className="type-small mt-1 text-muted">
                    {t("console.athletes.register.consentsList", {
                      list: consents.length
                        ? consents.map((k) => t(CONSENT_LABEL[k]).toLowerCase()).join(", ")
                        : t("console.athletes.register.noneGiven"),
                    })}
                    {" · "}
                    {g.channels.map(channelLabel).join(", ")} ({t(LANGUAGE_LABEL[g.language])})
                  </p>
                  {g.custodyNote ? (
                    <p className="type-small mt-1">
                      {t("console.athletes.guardian.custody", { note: g.custodyNote })}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    isIconOnly
                    aria-label={t("console.athletes.common.editName", { name: guardianName(g, t) })}
                    size="sm"
                    variant="ghost"
                    onPress={() => open(g)}
                  >
                    <Pencil aria-hidden className="size-4" />
                  </Button>
                  <Button
                    isIconOnly
                    aria-label={t("console.athletes.common.removeName", {
                      name: guardianName(g, t),
                    })}
                    size="sm"
                    variant="ghost"
                    onPress={() => remove(g.key)}
                  >
                    <TrashBin aria-hidden className="size-4" />
                  </Button>
                </div>
              </div>
              {showErrors && errs.length ? (
                <div className="mt-2">
                  <StepNote tone="danger">
                    {t("console.athletes.register.editToFix", {
                      errors: errs.map(([, m]) => m).join(" · "),
                    })}
                  </StepNote>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Button variant="secondary" onPress={() => open(null)}>
        <Plus aria-hidden className="size-4" />
        {t("console.athletes.guardian.add")}
      </Button>
      {/* The stacked form sits inside this step's <form>; keep its submit from advancing the flow. */}
      <div onSubmit={(e) => e.stopPropagation()}>
        <CreateFlow
          key={editing.session}
          data={{
            initial: editing.entry,
            existing,
            takenEmails: values.guardians
              .filter((g) => g.key !== editingKey && !g.userId)
              .map((g) => g.email.trim().toLowerCase()),
            isFirst: values.guardians.length === 0,
          }}
          flow={{
            ...formFlow,
            title: editing.entry
              ? t("console.athletes.guardian.edit")
              : t("console.athletes.guardian.add"),
          }}
          mode={{ kind: "stacked", id: "register-guardian" }}
          onDone={(v) => save(fromFormValues(v, editing.entry?.key ?? newKey(), existing))}
          onSubmit={async () => undefined}
        />
      </div>
    </div>
  );
}

// --- documents ----------------------------------------------------------------------------

/**
 * The types to offer: identity documents only while the `identityDocuments` module is on (owner
 * decision P-2 keeps it off for pilot academies). The entry's own type is always kept.
 */
function docTypeOptions(current: DocumentType, hidden: readonly DocumentType[]) {
  const offered = offeredDocumentTypes(moduleOn("identityDocuments"), hidden);
  const types = offered.includes(current) ? offered : [current, ...offered];
  return types.map((k) => ({ id: k, label: DOCUMENT_TYPES[k].label }));
}

/** The first document is the first type offered: a passport, or a medical form where identity documents are off. */
const firstDocumentType = (hidden: readonly DocumentType[]): DocumentType =>
  defaultDocumentType(offeredDocumentTypes(moduleOn("identityDocuments"), hidden));

/** One document record's inputs (type, name, number, dates). Shared with the profile's Add document. */
export function DocumentInputs({
  value,
  onChange,
  error,
  prefix,
}: {
  value: Omit<DocumentEntry, "key">;
  onChange: (patch: Partial<DocumentEntry>) => void;
  error?: string;
  prefix: string;
}) {
  const t = useT();
  const hiddenTypes = useHiddenDocumentTypes();
  const meta = DOCUMENT_TYPES[value.type];
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <SubField
        field={{
          name: `${prefix}.type`,
          label: t("console.athletes.documents.document"),
          kind: "select",
          required: true,
          options: docTypeOptions(value.type, hiddenTypes),
        }}
        value={value.type}
        onChange={(v) => onChange({ type: (v ?? "other") as DocumentType })}
      />
      <SubField
        field={{
          name: `${prefix}.label`,
          label:
            value.type === "other"
              ? t("console.athletes.documents.name")
              : t("console.athletes.documents.nameOptional"),
          kind: "text",
          required: value.type === "other",
          placeholder:
            value.type === "national_id"
              ? t("console.athletes.documents.nationalIdPlaceholder")
              : undefined,
        }}
        value={value.label}
        onChange={(v) => onChange({ label: String(v ?? "") })}
      />
      <SubField
        field={{
          name: `${prefix}.number`,
          label: t("console.athletes.documents.number"),
          kind: "text",
          description: t("console.athletes.documents.numberStored"),
        }}
        value={value.number}
        onChange={(v) => onChange({ number: String(v ?? "") })}
      />
      <SubField
        field={{
          name: `${prefix}.issuedOn`,
          label: t("console.athletes.documents.issued"),
          kind: "date",
        }}
        value={value.issuedOn}
        onChange={(v) => onChange({ issuedOn: v ? String(v) : null })}
      />
      <SubField
        field={{
          name: `${prefix}.expiresOn`,
          label: meta.expires
            ? t("console.athletes.documents.expires")
            : t("console.athletes.documents.expiresOptional"),
          kind: "date",
          required: meta.expires,
        }}
        value={value.expiresOn}
        onChange={(v) => onChange({ expiresOn: v ? String(v) : null })}
      />
      {error ? (
        <div className="sm:col-span-2">
          <StepNote tone="danger">{error}</StepNote>
        </div>
      ) : null}
    </div>
  );
}

function DocumentsStep({
  values,
  set,
  errors,
  showErrors,
}: StepRenderProps<RegisterValues, RegisterData>) {
  const t = useT();
  const hiddenTypes = useHiddenDocumentTypes();
  const update = (key: string, patch: Partial<DocumentEntry>) =>
    set(
      "documents",
      values.documents.map((d) => (d.key === key ? { ...d, ...patch } : d)),
    );
  return (
    <div className="space-y-3">
      <StepNote>{t("console.athletes.register.documentsNote")}</StepNote>
      {values.documents.map((d, i) => (
        <fieldset key={d.key} className="rounded-surface border border-separator p-4">
          <legend className="sr-only">
            {t("console.athletes.register.documentN", { n: i + 1 })}
          </legend>
          <div className="mb-3 flex items-center justify-between">
            <span className="type-label text-muted">
              {t("console.athletes.register.documentN", { n: i + 1 })}
            </span>
            <Button
              isIconOnly
              aria-label={t("console.athletes.register.removeDocumentN", { n: i + 1 })}
              size="sm"
              variant="ghost"
              onPress={() =>
                set(
                  "documents",
                  values.documents.filter((x) => x.key !== d.key),
                )
              }
            >
              <TrashBin aria-hidden className="size-4" />
            </Button>
          </div>
          <DocumentInputs
            error={showErrors ? errors[`documents.${i}`] : undefined}
            prefix={`documents.${i}`}
            value={d}
            onChange={(p) => update(d.key, p)}
          />
          <FileDropzone
            className="mt-3"
            label={t("files.document.label", { name: DOCUMENT_TYPES[d.type].label })}
            purpose="document"
            value={d.file ?? null}
            onBusyChange={(busy) => d.busy !== busy && update(d.key, { busy })}
            onChange={(file) => update(d.key, { file })}
          />
        </fieldset>
      ))}
      <Button
        variant="secondary"
        onPress={() =>
          set("documents", [
            ...values.documents,
            {
              key: newKey(),
              type: values.documents.length ? "medical_form" : firstDocumentType(hiddenTypes),
              label: "",
              number: "",
              issuedOn: null,
              expiresOn: null,
            },
          ])
        }
      >
        <Plus aria-hidden className="size-4" />
        {t("console.athletes.documents.add")}
      </Button>
    </div>
  );
}

// --- enrollment: live eligibility -----------------------------------------------------------

function EligibilityPanel({
  values,
  set,
  errors,
  showErrors,
}: StepRenderProps<RegisterValues, RegisterData>) {
  const t = useT();
  const query =
    values.teamId && values.dateOfBirth
      ? {
          teamId: values.teamId as Id<"team">,
          dateOfBirth: values.dateOfBirth as never,
          documents: values.documents.map((d) => ({
            type: d.type,
            expiresOn: d.expiresOn as never,
          })),
        }
      : null;
  const preview = useAdminEligibilityPreview(query);
  const p = query ? preview.data : undefined;

  // Mirror the server's answer into the flow so Continue can refuse a blocked placement.
  const blocked = p?.enrollmentBlockedReason ?? null;
  const canOverride = p?.canOverrideAge ?? false;
  useEffect(() => {
    if (values.enrollmentBlockedReason !== blocked) set("enrollmentBlockedReason", blocked);
    if (values.canOverrideAge !== canOverride) set("canOverrideAge", canOverride);
    if (!canOverride && values.ageOverride) set("ageOverride", false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, canOverride]);

  if (!values.teamId) return <StepNote>{t("console.athletes.register.noTeamNote")}</StepNote>;
  if (!values.dateOfBirth) return <StepNote>{t("console.athletes.register.needDob")}</StepNote>;
  if (preview.isError)
    return (
      <StepNote tone="danger">
        {isApiError(preview.error)
          ? preview.error.message
          : t("console.athletes.register.eligibilityFailed")}
      </StepNote>
    );
  if (!p) return <CheckingLine>{t("console.athletes.register.checkingEligibility")}</CheckingLine>;

  const full = p.team.enrolled >= p.team.capacity;
  return (
    <section
      aria-label={t("console.athletes.field.eligibility")}
      className="space-y-3 rounded-surface border border-separator p-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">
          {p.team.name} · {p.team.seasonName}
        </h3>
        <span className={`type-small tabular-nums ${full ? "text-danger" : "text-muted"}`}>
          {t("console.athletes.register.placesTaken", {
            enrolled: p.team.enrolled,
            capacity: p.team.capacity,
          })}
        </span>
      </div>
      <p className="type-small text-muted">
        {p.team.branchName} ·{" "}
        {t("console.athletes.register.teamAgeGroup", { ageGroup: p.team.ageGroup })} ·{" "}
        {t("console.athletes.register.bornLabel")}{" "}
        <FromTo from={formatDate(values.dateOfBirth)} to={p.ageGroupForDob} />
      </p>
      <ul className="divide-y divide-separator">
        {p.result.checks.map((c) => (
          <CheckLine key={c.key} detail={c.detail} label={c.label} state={c.state} />
        ))}
      </ul>
      {p.result.requirements.length ? (
        <ul
          className="flex flex-wrap gap-2"
          aria-label={t("console.athletes.register.requiredDocuments")}
        >
          {p.result.requirements.map((r) => (
            <li key={r.id} className="flex items-center gap-1.5 type-small">
              {r.label}
              <DocumentStatusChip status={r.state === "ok" ? "valid" : r.state} />
            </li>
          ))}
        </ul>
      ) : null}
      {blocked ? (
        <StepNote tone={p.canOverrideAge ? "warning" : "danger"}>{blocked}</StepNote>
      ) : null}
      {p.canOverrideAge ? (
        <Switch isSelected={values.ageOverride} onChange={(on) => set("ageOverride", on)}>
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label>{t("console.athletes.register.ageOverride")}</Label>
            <Description>{t("console.athletes.register.ageOverrideHint")}</Description>
          </Switch.Content>
        </Switch>
      ) : null}
      {showErrors && errors.eligibility && errors.eligibility !== blocked ? (
        <StepNote tone="danger">{errors.eligibility}</StepNote>
      ) : null}
    </section>
  );
}

function MembershipNote({ values, data }: StepRenderProps<RegisterValues, RegisterData>) {
  const t = useT();
  const priceText = usePriceText();
  const plan = data.plans.find((p) => p.id === values.planId);
  if (!values.teamId)
    return <StepNote>{t("console.athletes.register.membershipNeedsTeam")}</StepNote>;
  if (!plan) return <StepNote>{t("console.athletes.register.membershipLater")}</StepNote>;
  const payer = values.guardians.find((g) => g.key === values.payer);
  return (
    <section
      aria-label={t("console.athletes.register.firstInvoice")}
      className="rounded-surface border border-separator p-4"
    >
      <h3 className="font-semibold">{t("console.athletes.register.firstInvoice")}</h3>
      <dl className="mt-2 grid grid-cols-2 gap-3 type-small">
        <div>
          <dt className="type-label text-muted">{t("console.athletes.register.plan")}</dt>
          <dd>{plan.name}</dd>
        </div>
        <div>
          <dt className="type-label text-muted">{t("console.athletes.register.amount")}</dt>
          <dd className="type-data">{priceText(plan.price)}</dd>
        </div>
        <div>
          <dt className="type-label text-muted">{t("console.athletes.register.billedTo")}</dt>
          <dd>{payer ? guardianName(payer, t) : "—"}</dd>
        </div>
        <div>
          <dt className="type-label text-muted">{t("console.athletes.register.due")}</dt>
          <dd>{t("console.athletes.register.dueTerms")}</dd>
        </div>
      </dl>
      <p className="type-small mt-2 text-muted">{t("console.athletes.register.taxNote")}</p>
    </section>
  );
}

/**
 * "When you finish" (RegisterAthlete): the last press registers the athlete (and places them in
 * the team), invites the guardians staff typed in, links existing family accounts and sends the
 * first invoice when a plan is chosen; worked out from what is entered so far (`finishLines`).
 */
function WhenYouFinish({
  values,
  data,
  priceText,
}: {
  values: RegisterValues;
  data: RegisterData;
  priceText: (price: Money) => string;
}) {
  const t = useT();
  const team = data.teams.find((r) => r.team.id === values.teamId)?.team.name ?? null;
  // A plan needs a team (the Membership step hides it without one).
  const plan = values.teamId ? data.plans.find((p) => p.id === values.planId) : undefined;
  const payer = values.guardians.find((g) => g.key === values.payer);
  const lines = finishLines(
    {
      name: `${values.firstName} ${values.lastName}`,
      teamName: team,
      newGuardians: values.guardians.filter((g) => !g.userId).length,
      linkedGuardians: values.guardians.filter((g) => g.userId).length,
      planPrice: plan ? priceText(plan.price) : null,
      payerName: payer ? guardianName(payer, t) : null,
    },
    t("console.athletes.register.finish.theAthlete"),
  );
  return (
    <ul className="m-0 list-none space-y-2 p-0" data-testid="register-when-you-finish">
      {lines.map((line) => (
        <li key={line.key} className="type-small text-muted">
          {t(line.key, line.values)}
        </li>
      ))}
    </ul>
  );
}

// --- the flow -------------------------------------------------------------------------------

const PLAN_OPTION = {
  monthly: "console.athletes.register.planOption.monthly",
  termly: "console.athletes.register.planOption.termly",
  annual: "console.athletes.register.planOption.annual",
} as const satisfies Record<string, AcademorixMessageKey>;

/**
 * Build the flow. `serverErrors` holds the last `invalid_argument` details from the
 * commit (with the draft they applied to) so Continue lands on the named field.
 */
export function buildRegisterFlow(
  serverErrors: MutableRefObject<{ sig: string; errors: readonly FieldError[] }>,
  t: T,
  priceText: (price: Money) => string,
) {
  const withServer = (step: AthleteDraftStep, v: RegisterValues) => {
    const sig = JSON.stringify(toDraft(v));
    const extra =
      serverErrors.current.sig === sig
        ? serverErrors.current.errors.filter((e) => STEP_OF(e.field) === step)
        : [];
    return mapErrors([...validateAthleteDraft(step, toDraft(v), today()), ...extra]);
  };

  return defineCreateFlow<RegisterValues, RegisterData>({
    id: "m2.register-athlete",
    resource: "athletes",
    // A step drawer (the step is in the address); "Add guardian" stacks over it.
    tier: "drawer",
    size: "lg",
    module: "M2",
    title: t("console.athletes.register.title"),
    description: t("console.athletes.register.description"),
    submitLabel: t("console.athletes.register.title"),
    review: true,
    // The head reads "<name> · draft saved 10:14"; beside the fields, what the last press does.
    draftName: (v) => `${v.firstName} ${v.lastName}`,
    aside: (v, d) => <WhenYouFinish data={d} priceText={priceText} values={v} />,
    initialValues: () => ({
      idempotencyKey: crypto.randomUUID(),
      firstName: "",
      lastName: "",
      dateOfBirth: null,
      gender: null,
      medicalNotes: "",
      guardians: [],
      documents: [],
      branchScopeId: null,
      teamId: null,
      squadRole: "player",
      jerseyNumber: null,
      ageOverride: false,
      enrollmentBlockedReason: null,
      canOverrideAge: false,
      planId: null,
      payer: null,
    }),
    steps: [
      {
        id: "athlete",
        title: t("console.athletes.profile.athlete"),
        description: t("console.athletes.register.athleteHint"),
        fields: () => [
          {
            name: "firstName",
            label: t("console.athletes.field.firstName"),
            kind: "text",
            required: true,
          },
          {
            name: "lastName",
            label: t("console.athletes.field.lastName"),
            kind: "text",
            required: true,
          },
          {
            name: "dateOfBirth",
            help: fieldHelp("registerAthlete", "dateOfBirth"),
            label: t("console.athletes.field.dateOfBirth"),
            kind: "date",
            required: true,
            description: t("console.athletes.register.dobHint"),
          },
          {
            name: "gender",
            label: t("console.athletes.field.gender"),
            kind: "select",
            required: true,
            options: [
              { id: "female", label: t("console.athletes.gender.female") },
              { id: "male", label: t("console.athletes.gender.male") },
            ],
          },
          {
            name: "medicalNotes",
            help: fieldHelp("registerAthlete", "medicalNotes"),
            label: t("console.athletes.field.medicalNotes"),
            kind: "textarea",
            description: t("console.athletes.register.medicalHint"),
          },
        ],
        validate: (v) => withServer("athlete", v),
      },
      {
        id: "guardians",
        title: t("console.athletes.register.step.guardians"),
        description: t("console.athletes.register.step.guardiansHint"),
        render: (p) => <GuardiansStep {...p} />,
        validate: (v) => {
          const e = withServer("guardians", v);
          // Whole-step problems ("Add at least one guardian") show above the list.
          if (e._step && !e.guardians) e.guardians = e._step;
          return e;
        },
        summarize: (v) =>
          v.guardians.map((g) => ({
            label: g.isPrimary
              ? t("console.athletes.register.relationshipPrimary", {
                  relationship: t(RELATIONSHIP_LABEL[g.relationship]),
                })
              : t(RELATIONSHIP_LABEL[g.relationship]),
            value: (
              <span>
                {guardianName(g, t)}
                <span className="type-small block text-muted">
                  {t("console.athletes.register.consentsList", {
                    list:
                      CONSENT_KINDS.filter((k) => g.consents[k])
                        .map((k) => t(CONSENT_LABEL[k]).toLowerCase())
                        .join(", ") || t("console.athletes.register.none"),
                  })}
                </span>
              </span>
            ),
          })),
      },
      {
        id: "documents",
        title: t("console.athletes.profile.tab.documents"),
        description: t("console.athletes.register.step.documentsHint"),
        render: (p) => <DocumentsStep {...p} />,
        validate: (v) => ({
          ...withServer("documents", v),
          ...(v.documents.some((d) => d.busy) ? { documents: t("files.register.waitUpload") } : {}),
        }),
        summarize: (v) =>
          v.documents.map((d) => ({
            label: DOCUMENT_TYPES[d.type].label,
            value: d.expiresOn
              ? t("console.athletes.register.expiresOn", { date: formatDate(d.expiresOn) })
              : t("console.athletes.documents.noExpiry"),
          })),
      },
      {
        id: "enrollment",
        title: t("console.athletes.register.step.enrollment"),
        description: t("console.athletes.register.step.enrollmentHint"),
        fields: (d, v) => [
          {
            name: "branchScopeId",
            help: fieldHelp("registerAthlete", "branch"),
            label: t("console.athletes.register.branch"),
            kind: "scope",
            wide: true,
            allow: isBranch,
            description: t("console.athletes.register.branchHint"),
          },
          {
            name: "teamId",
            help: fieldHelp("registerAthlete", "team"),
            label: t("console.athletes.register.team"),
            kind: "select",
            wide: true,
            placeholder: t("console.athletes.register.noTeam"),
            options: d.teams
              .filter((r) => r.team.status !== "archived")
              .filter((r) => !v.branchScopeId || r.team.branchScopeId === v.branchScopeId)
              .map((r) => ({ id: r.team.id as string, label: `${r.team.name} · ${r.branchName}` }))
              .sort((a, b) => a.label.localeCompare(b.label)),
          },
          {
            name: "squadRole",
            label: t("console.athletes.register.squadRole"),
            kind: "select",
            options: SQUAD_ROLES.map((r) => ({ id: r, label: t(SQUAD_LABEL[r]) })),
            hidden: (vals) => !vals.teamId,
          },
          {
            name: "jerseyNumber",
            label: t("console.athletes.register.jerseyNumber"),
            kind: "number",
            min: 0,
            max: 99,
            hidden: (vals) => !vals.teamId,
          },
        ],
        render: (p) => (
          <div className="space-y-3">
            {p.values.teamId ? (
              <Button size="sm" variant="ghost" onPress={() => p.set("teamId", null)}>
                {t("console.athletes.register.withoutTeam")}
              </Button>
            ) : null}
            <EligibilityPanel {...p} />
          </div>
        ),
        validate: (v) => {
          const e = withServer("enrollment", v);
          if (v.teamId && v.enrollmentBlockedReason && !(v.canOverrideAge && v.ageOverride))
            e.eligibility ??= v.enrollmentBlockedReason;
          return e;
        },
        summarize: (v) =>
          v.teamId && v.ageOverride
            ? [
                {
                  label: t("console.athletes.register.ageGroup"),
                  value: t("console.athletes.register.outsideAgeGroup"),
                },
              ]
            : [],
      },
      {
        id: "membership",
        title: t("console.athletes.register.step.membership"),
        description: t("console.athletes.register.step.membershipHint"),
        fields: (d, v) => [
          {
            name: "planId",
            help: fieldHelp("registerAthlete", "membershipPlan"),
            label: t("console.athletes.register.membershipPlan"),
            kind: "select",
            wide: true,
            placeholder: t("console.athletes.register.noMembership"),
            options: d.plans
              .filter((p) => !p.teamId || p.teamId === v.teamId)
              .map((p) => ({
                id: p.id as string,
                label: t(PLAN_OPTION[p.cadence], { plan: p.name, price: priceText(p.price) }),
              })),
            hidden: (x) => !x.teamId,
          },
          {
            name: "payer",
            help: fieldHelp("registerAthlete", "payer"),
            label: t("console.athletes.field.paidBy"),
            kind: "select",
            required: true,
            options: v.guardians.map((g) => ({ id: g.key, label: guardianName(g, t) })),
            hidden: (x) => !x.planId,
          },
        ],
        render: (p) => (
          <div className="space-y-3">
            {p.values.planId ? (
              <Button size="sm" variant="ghost" onPress={() => p.set("planId", null)}>
                {t("console.athletes.register.noMembership")}
              </Button>
            ) : null}
            <MembershipNote {...p} />
            {p.showErrors && p.errors.membership ? (
              <StepNote tone="danger">{p.errors.membership}</StepNote>
            ) : null}
          </div>
        ),
        validate: (v) => withServer("membership", v),
      },
    ],
  });
}
