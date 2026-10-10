import { isApiError, type AdminTeamRow, type FileRef as UploadedFile } from "@academorix/api";
import { useAdminAthletes, useAdminEligibilityPreview } from "@academorix/api/react";
import {
  channelLabel,
  COMMUNICATION_CHANNELS,
  CONSENT_KINDS,
  DEFAULT_COMMUNICATION,
  DOCUMENT_TYPES,
  formatMoney,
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
  type Relationship,
  type SquadRole,
} from "@academorix/domain";
import { CircleCheck, Pencil, Plus, TrashBin, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Chip, Switch, Label, Description } from "@heroui/react";
import type { MutableRefObject, ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";

import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { useT } from "@/lib/i18n";

import { Field } from "../crud/resource-form";
import type { FieldValue, FormField, FormValues } from "../crud/types";
import { useStackedOverlay } from "../drawer";
import { CreateFlow } from "../flows/create-flow";
import { defineCreateFlow, type StepRenderProps } from "../flows/types";
import { isBranch } from "../tenancy/scope-picker";
import { formatDate } from "../format";
import { CheckLine, DocumentStatusChip } from "./chips";
import { FromTo } from "../from-to";

/*
 * M2 "Register athlete" — focus tier (RouteFocusSheet at /athletes/new):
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

export const RELATIONSHIP_LABEL: Readonly<Record<Relationship, string>> = {
  mother: "Mother",
  father: "Father",
  grandparent: "Grandparent",
  guardian: "Legal guardian",
  other_relative: "Other relative",
  carer: "Carer",
  other: "Other",
};
export const CONSENT_LABEL: Readonly<Record<ConsentKind, string>> = {
  photo: "Photos and video",
  medical: "Emergency medical treatment",
  transport: "Transport to fixtures",
};
const SQUAD_LABEL: Readonly<Record<SquadRole, string>> = {
  player: "Player",
  captain: "Captain",
  trialist: "Trialist",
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

export const guardianName = (g: GuardianEntry) =>
  g.userId ? (g.existingName ?? "Existing guardian") : `${g.firstName} ${g.lastName}`.trim();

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
  if (tone === "muted")
    return (
      <p className="type-small rounded-md bg-surface-secondary px-3 py-2 text-muted">{children}</p>
    );
  return (
    <p
      className={
        tone === "danger"
          ? "type-small flex items-start gap-1.5 rounded-md bg-danger-soft px-3 py-2 text-danger-soft-foreground"
          : "type-small flex items-start gap-1.5 rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground"
      }
      role={tone === "danger" ? "alert" : undefined}
    >
      <TriangleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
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
export const guardianFormFlow = defineCreateFlow<GuardianFormValues, GuardianFormData>({
  id: "m2.guardian-link",
  resource: "guardians",
  tier: "drawer",
  module: "M2",
  title: "Guardian",
  description: "Contact, consents and how they'd like to hear from the academy.",
  submitLabel: "Save guardian",
  review: false,
  draft: false,
  initialValues: (d) => toFormValues(d.initial, d.isFirst),
  steps: [
    {
      id: "guardian",
      title: "Guardian details",
      fields: (d) => [
        ...(d.existing.length
          ? [
              {
                name: "mode",
                label: "Guardian",
                kind: "select" as const,
                options: [
                  { id: "new", label: "New guardian" },
                  { id: "existing", label: "Already has a family account" },
                ],
                wide: true,
              },
              {
                name: "userId",
                label: "Family account",
                kind: "select" as const,
                required: true,
                options: d.existing,
                wide: true,
                description: "Brothers and sisters share one family account.",
                hidden: (v: FormValues) => v.mode !== "existing",
              },
            ]
          : []),
        {
          name: "firstName",
          label: "First name",
          kind: "text",
          required: true,
          hidden: (v) => v.mode === "existing",
        },
        {
          name: "lastName",
          label: "Last name",
          kind: "text",
          required: true,
          hidden: (v) => v.mode === "existing",
        },
        {
          name: "email",
          label: "Email",
          kind: "email",
          required: true,
          description: "An account with this email is reused.",
          hidden: (v) => v.mode === "existing",
        },
        {
          name: "phone",
          label: "Phone",
          kind: "phone",
          placeholder: "+971 50 000 0000",
          hidden: (v) => v.mode === "existing",
        },
        {
          name: "relationship",
          label: "Relationship",
          kind: "select",
          required: true,
          options: RELATIONSHIPS.map((r) => ({ id: r, label: RELATIONSHIP_LABEL[r] })),
        },
        {
          name: "language",
          label: "Language",
          kind: "select",
          options: [
            { id: "en", label: "English" },
            { id: "ar", label: "Arabic" },
          ],
        },
        {
          name: "channels",
          label: "Contact by",
          kind: "multiselect",
          required: true,
          options: COMMUNICATION_CHANNELS.map((c) => ({ id: c, label: channelLabel(c) })),
        },
        { name: "isPrimary", label: "Primary contact (called first)", kind: "switch", wide: true },
        {
          name: "canPickUp",
          label: "May collect the athlete from sessions",
          kind: "switch",
          wide: true,
        },
        {
          name: "consentPhoto",
          label: `Consents: ${CONSENT_LABEL.photo.toLowerCase()}`,
          kind: "switch",
          wide: true,
        },
        {
          name: "consentMedical",
          label: `Consents: ${CONSENT_LABEL.medical.toLowerCase()}`,
          kind: "switch",
          wide: true,
        },
        {
          name: "consentTransport",
          label: `Consents: ${CONSENT_LABEL.transport.toLowerCase()}`,
          kind: "switch",
          wide: true,
        },
        {
          name: "custodyNote",
          label: "Custody note",
          kind: "textarea",
          description: "Staff only — e.g. “Collect only by mother on weekdays”.",
        },
      ],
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
          if (taken) out.email ??= "This guardian is already listed";
        }
        if (!v.channels.length) out.channels ??= "Choose at least one channel";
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
        <StepNote>No guardians yet. Athletes under 18 need at least one.</StepNote>
      ) : null}
      <ul className="space-y-3">
        {values.guardians.map((g, i) => {
          const errs = Object.entries(errors).filter(([k]) => k.startsWith(`guardians.${i}.`));
          const consents = CONSENT_KINDS.filter((k) => g.consents[k]);
          return (
            <li key={g.key} className="rounded-lg border border-separator p-4">
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {guardianName(g) || "Unnamed guardian"}
                    {g.isPrimary ? (
                      <Chip color="success" size="sm" variant="soft">
                        <CircleCheck aria-hidden className="size-3" />
                        <Chip.Label>Primary</Chip.Label>
                      </Chip>
                    ) : null}
                  </p>
                  <p className="type-small text-muted">
                    {RELATIONSHIP_LABEL[g.relationship]}
                    {g.userId ? " · existing family account" : g.email ? ` · ${g.email}` : ""}
                    {g.canPickUp ? " · may collect" : " · may not collect"}
                  </p>
                  <p className="type-small mt-1 text-muted">
                    Consents:{" "}
                    {consents.length
                      ? consents.map((k) => CONSENT_LABEL[k].toLowerCase()).join(", ")
                      : "none given"}
                    {" · "}
                    {g.channels.map(channelLabel).join(", ")} (
                    {g.language === "ar" ? "Arabic" : "English"})
                  </p>
                  {g.custodyNote ? (
                    <p className="type-small mt-1">Custody: {g.custodyNote}</p>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    isIconOnly
                    aria-label={`Edit ${guardianName(g)}`}
                    size="sm"
                    variant="ghost"
                    onPress={() => open(g)}
                  >
                    <Pencil aria-hidden className="size-4" />
                  </Button>
                  <Button
                    isIconOnly
                    aria-label={`Remove ${guardianName(g)}`}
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
                    {errs.map(([, m]) => m).join(" · ")} — edit to fix.
                  </StepNote>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Button variant="secondary" onPress={() => open(null)}>
        <Plus aria-hidden className="size-4" />
        Add guardian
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
          flow={{ ...guardianFormFlow, title: editing.entry ? "Edit guardian" : "Add guardian" }}
          mode={{ kind: "stacked", id: "register-guardian" }}
          onDone={(v) => save(fromFormValues(v, editing.entry?.key ?? newKey(), existing))}
          onSubmit={async () => undefined}
        />
      </div>
    </div>
  );
}

// --- documents ----------------------------------------------------------------------------

const DOC_TYPE_OPTIONS = (Object.keys(DOCUMENT_TYPES) as DocumentType[]).map((t) => ({
  id: t,
  label: DOCUMENT_TYPES[t].label,
}));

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
  const meta = DOCUMENT_TYPES[value.type];
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <SubField
        field={{
          name: `${prefix}.type`,
          label: "Document",
          kind: "select",
          required: true,
          options: DOC_TYPE_OPTIONS,
        }}
        value={value.type}
        onChange={(v) => onChange({ type: (v ?? "other") as DocumentType })}
      />
      <SubField
        field={{
          name: `${prefix}.label`,
          label: value.type === "other" ? "Name" : "Name (optional)",
          kind: "text",
          required: value.type === "other",
          placeholder: value.type === "national_id" ? "Emirates ID (front)" : undefined,
        }}
        value={value.label}
        onChange={(v) => onChange({ label: String(v ?? "") })}
      />
      <SubField
        field={{
          name: `${prefix}.number`,
          label: "Number",
          kind: "text",
          description: "Stored securely; only the last 4 characters are ever shown.",
        }}
        value={value.number}
        onChange={(v) => onChange({ number: String(v ?? "") })}
      />
      <SubField
        field={{ name: `${prefix}.issuedOn`, label: "Issued", kind: "date" }}
        value={value.issuedOn}
        onChange={(v) => onChange({ issuedOn: v ? String(v) : null })}
      />
      <SubField
        field={{
          name: `${prefix}.expiresOn`,
          label: meta.expires ? "Expires" : "Expires (if it does)",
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
  const update = (key: string, patch: Partial<DocumentEntry>) =>
    set(
      "documents",
      values.documents.map((d) => (d.key === key ? { ...d, ...patch } : d)),
    );
  return (
    <div className="space-y-3">
      <StepNote>
        Record the details and attach the scan if you have it; you can also add it later in
        Documents &amp; Media. Missing documents never block enrollment — they show as “Action
        needed”.
      </StepNote>
      {values.documents.map((d, i) => (
        <fieldset key={d.key} className="rounded-lg border border-separator p-4">
          <legend className="sr-only">Document {i + 1}</legend>
          <div className="mb-3 flex items-center justify-between">
            <span className="type-label text-muted">Document {i + 1}</span>
            <Button
              isIconOnly
              aria-label={`Remove document ${i + 1}`}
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
              type: values.documents.length ? "medical_form" : "passport",
              label: "",
              number: "",
              issuedOn: null,
              expiresOn: null,
            },
          ])
        }
      >
        <Plus aria-hidden className="size-4" />
        Add document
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

  if (!values.teamId)
    return (
      <StepNote>
        No team yet — the athlete is registered without a placement. You can enroll them later from
        their profile.
      </StepNote>
    );
  if (!values.dateOfBirth)
    return <StepNote>Add a date of birth on the first step to check eligibility.</StepNote>;
  if (preview.isError)
    return (
      <StepNote tone="danger">
        {isApiError(preview.error) ? preview.error.message : "Couldn't check eligibility."}
      </StepNote>
    );
  if (!p)
    return (
      <p aria-busy="true" className="type-small text-muted" role="status">
        Checking eligibility…
      </p>
    );

  const full = p.team.enrolled >= p.team.capacity;
  return (
    <section aria-label="Eligibility" className="space-y-3 rounded-lg border border-separator p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">
          {p.team.name} · {p.team.seasonName}
        </h3>
        <span className={`type-small tabular-nums ${full ? "text-danger" : "text-muted"}`}>
          {p.team.enrolled} of {p.team.capacity} places taken
        </span>
      </div>
      <p className="type-small text-muted">
        {p.team.branchName} · team age group {p.team.ageGroup} · born{" "}
        <FromTo from={formatDate(values.dateOfBirth)} to={p.ageGroupForDob} />
      </p>
      <ul className="divide-y divide-separator">
        {p.result.checks.map((c) => (
          <CheckLine key={c.key} detail={c.detail} label={c.label} state={c.state} />
        ))}
      </ul>
      {p.result.requirements.length ? (
        <ul className="flex flex-wrap gap-2" aria-label="Required documents">
          {p.result.requirements.map((r) => (
            <li key={r.id} className="flex items-center gap-1.5 text-sm">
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
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Switch.Content>
            <Label>Enroll outside the age group (playing up)</Label>
            <Description>Owners and admins only. Recorded on the enrollment.</Description>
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
  const plan = data.plans.find((p) => p.id === values.planId);
  if (!values.teamId)
    return <StepNote>Enroll the athlete in a team to start a membership.</StepNote>;
  if (!plan) return <StepNote>No membership yet — you can add one later.</StepNote>;
  const payer = values.guardians.find((g) => g.key === values.payer);
  return (
    <section aria-label="First invoice" className="rounded-lg border border-separator p-4">
      <h3 className="font-semibold">First invoice</h3>
      <dl className="mt-2 grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="type-label text-muted">Plan</dt>
          <dd>{plan.name}</dd>
        </div>
        <div>
          <dt className="type-label text-muted">Amount</dt>
          <dd className="type-data">
            {formatMoney(plan.price)} <span className="type-small text-muted">+ tax</span>
          </dd>
        </div>
        <div>
          <dt className="type-label text-muted">Billed to</dt>
          <dd>{payer ? guardianName(payer) : "—"}</dd>
        </div>
        <div>
          <dt className="type-label text-muted">Due</dt>
          <dd>Issued today, due in 7 days</dd>
        </div>
      </dl>
      <p className="type-small mt-2 text-muted">
        Tax follows the team's branch region. Proration and discounts come with Memberships (M7).
      </p>
    </section>
  );
}

// --- the flow -------------------------------------------------------------------------------

const cadenceLabel = { monthly: "month", termly: "term", annual: "year" } as const;

/**
 * Build the flow. `serverErrors` holds the last `invalid_argument` details from the
 * commit (with the draft they applied to) so Continue lands on the named field.
 */
export function buildRegisterFlow(
  serverErrors: MutableRefObject<{ sig: string; errors: readonly FieldError[] }>,
  t: ReturnType<typeof useT>,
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
    tier: "focus",
    module: "M2",
    title: "Register athlete",
    description:
      "Athlete, guardians and consents, documents, team and first invoice — saved together.",
    submitLabel: "Register athlete",
    review: true,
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
        title: "Athlete",
        description: "As on their passport or ID.",
        fields: () => [
          { name: "firstName", label: "First name", kind: "text", required: true },
          { name: "lastName", label: "Last name", kind: "text", required: true },
          {
            name: "dateOfBirth",
            label: "Date of birth",
            kind: "date",
            required: true,
            description: "Sets the age group against each season's cut-off.",
          },
          {
            name: "gender",
            label: "Gender",
            kind: "select",
            required: true,
            options: [
              { id: "female", label: "Female" },
              { id: "male", label: "Male" },
            ],
          },
          {
            name: "medicalNotes",
            label: "Medical notes",
            kind: "textarea",
            description:
              "Allergies, conditions. Visible to the athlete's coaches and guardians only.",
          },
        ],
        validate: (v) => withServer("athlete", v),
      },
      {
        id: "guardians",
        title: "Guardians & consents",
        description: "Who we contact, who may collect, and what they consent to.",
        render: (p) => <GuardiansStep {...p} />,
        validate: (v) => {
          const e = withServer("guardians", v);
          // Whole-step problems ("Add at least one guardian") show above the list.
          if (e._step && !e.guardians) e.guardians = e._step;
          return e;
        },
        summarize: (v) =>
          v.guardians.map((g) => ({
            label: `${RELATIONSHIP_LABEL[g.relationship]}${g.isPrimary ? " · primary" : ""}`,
            value: (
              <span>
                {guardianName(g)}
                <span className="type-small block text-muted">
                  Consents:{" "}
                  {CONSENT_KINDS.filter((k) => g.consents[k])
                    .map((k) => CONSENT_LABEL[k].toLowerCase())
                    .join(", ") || "none"}
                </span>
              </span>
            ),
          })),
      },
      {
        id: "documents",
        title: "Documents",
        description: "Passport, ID, medical form — with expiry dates.",
        render: (p) => <DocumentsStep {...p} />,
        validate: (v) => ({
          ...withServer("documents", v),
          ...(v.documents.some((d) => d.busy) ? { documents: t("files.register.waitUpload") } : {}),
        }),
        summarize: (v) =>
          v.documents.map((d) => ({
            label: DOCUMENT_TYPES[d.type].label,
            value: d.expiresOn ? `Expires ${formatDate(d.expiresOn)}` : "No expiry",
          })),
      },
      {
        id: "enrollment",
        title: "Enrollment",
        description: "Team for this season. Eligibility is checked as you choose.",
        fields: (d, v) => [
          {
            name: "branchScopeId",
            label: "Branch",
            kind: "scope",
            wide: true,
            allow: isBranch,
            description: "Narrows the teams below. Leave empty to see every team.",
          },
          {
            name: "teamId",
            label: "Team",
            kind: "select",
            wide: true,
            placeholder: "No team yet",
            options: d.teams
              .filter((t) => t.team.status !== "archived")
              .filter((t) => !v.branchScopeId || t.team.branchScopeId === v.branchScopeId)
              .map((t) => ({ id: t.team.id as string, label: `${t.team.name} · ${t.branchName}` }))
              .sort((a, b) => a.label.localeCompare(b.label)),
          },
          {
            name: "squadRole",
            label: "Squad role",
            kind: "select",
            options: SQUAD_ROLES.map((r) => ({ id: r, label: SQUAD_LABEL[r] })),
            hidden: (v) => !v.teamId,
          },
          {
            name: "jerseyNumber",
            label: "Jersey number",
            kind: "number",
            min: 0,
            max: 99,
            hidden: (v) => !v.teamId,
          },
        ],
        render: (p) => (
          <div className="space-y-3">
            {p.values.teamId ? (
              <Button size="sm" variant="ghost" onPress={() => p.set("teamId", null)}>
                Register without a team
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
            ? [{ label: "Age group", value: "Enrolled outside the age group" }]
            : [],
      },
      {
        id: "membership",
        title: "Membership & first invoice",
        description: "Optional. The first invoice is issued when you register.",
        fields: (d, v) => [
          {
            name: "planId",
            label: "Membership plan",
            kind: "select",
            wide: true,
            placeholder: "No membership yet",
            options: d.plans
              .filter((p) => !p.teamId || p.teamId === v.teamId)
              .map((p) => ({
                id: p.id as string,
                label: `${p.name} · ${formatMoney(p.price)} a ${cadenceLabel[p.cadence]}`,
              })),
            hidden: (x) => !x.teamId,
          },
          {
            name: "payer",
            label: "Paid by",
            kind: "select",
            required: true,
            options: v.guardians.map((g) => ({ id: g.key, label: guardianName(g) })),
            hidden: (x) => !x.planId,
          },
        ],
        render: (p) => (
          <div className="space-y-3">
            {p.values.planId ? (
              <Button size="sm" variant="ghost" onPress={() => p.set("planId", null)}>
                No membership yet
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
