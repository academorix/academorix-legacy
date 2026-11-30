import {
  ocrDocumentFill,
  ocrKindForDocument,
  STAFF_BENEFIT_KINDS,
  STAFF_DOCUMENT_KINDS,
  type FileRef,
  type StaffAchievementKind,
  type StaffBenefitKind,
  type StaffDocumentKind,
  type StaffFile,
  type StaffFileSection,
} from "@academorix/api";
import {
  useAdminStaff,
  useSaveStaffAchievement,
  useSaveStaffBenefit,
  useSaveStaffDocument,
  useSaveStaffExperience,
  useStaffFile,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { useMemo } from "react";
import { useParams } from "react-router";

import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { OcrReview } from "@/components/platform/files/ocr-review";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { CreateFlow, defineCreateFlow } from "../flows";
import { useStaffLabels } from "./staff-labels";
import { academyToday } from "../datetime";

type Translate = ReturnType<typeof useT>;
type Labels = ReturnType<typeof useStaffLabels>;

/*
 * Add / edit one entry of the staff file — a drawer over the staff profile:
 *   /staff/:id/:section/new        /staff/:id/:section/:entryId      (and /coaches/:id/…)
 * Sections: documents (passport, visa, CV … with the scan), experience, benefits, achievements.
 * The server validates and decides access (payroll.manage / structure.edit); the drawer's footer
 * is gated by the matching Refine resource. Saving returns to the profile.
 */

const SECTIONS: readonly StaffFileSection[] = [
  "documents",
  "experience",
  "benefits",
  "achievements",
];
const today = () => academyToday();
const last4 = /^[A-Za-z0-9]{4}$/;

interface Ctx {
  file: StaffFile;
  teams: readonly { id: string; label: string }[];
}

// --- documents ---------------------------------------------------------------------------------

type DocumentValues = {
  kind: string | null;
  title: string;
  numberLast4: string;
  issuedOn: string | null;
  expiresOn: string | null;
  file: FileRef | null;
};

const documentFlow = (t: Translate, l: Labels, entryId: string | null) =>
  defineCreateFlow<DocumentValues, Ctx>({
    id: "staff.document",
    resource: "staff-records",
    tier: "drawer",
    module: "M8",
    action: entryId ? "edit" : "create",
    title: entryId ? t("console.staff.file.document.edit") : t("console.staff.file.document.add"),
    description: t("console.staff.file.document.description"),
    submitLabel: t("console.staff.file.document.save"),
    review: false,
    draft: false,
    initialValues: ({ file }) => {
      const d = file.documents.find((x) => x.id === entryId);
      return {
        kind: d?.kind ?? null,
        title: d?.title ?? "",
        numberLast4: d?.numberLast4 ?? "",
        issuedOn: d?.issuedOn ?? null,
        expiresOn: d?.expiresOn ?? null,
        file: d?.file
          ? { id: d.file.id, name: d.file.name, mime: d.file.mime, sizeBytes: 0, status: "clean" }
          : null,
      };
    },
    steps: [
      {
        id: "document",
        title: t("console.staff.file.document.step"),
        fields: () => [
          {
            kind: "select",
            name: "kind",
            label: t("console.staff.file.document.kind"),
            required: true,
            options: STAFF_DOCUMENT_KINDS.map((k) => ({ id: k, label: l.documentKind(k) })),
          },
          {
            kind: "text",
            name: "title",
            label: t("console.staff.file.document.title"),
            placeholder: t("console.staff.file.document.titlePlaceholder"),
            required: true,
          },
          {
            kind: "text",
            name: "numberLast4",
            label: t("console.staff.file.document.number"),
            description: t("console.staff.file.document.numberHint"),
            validate: (v) =>
              typeof v === "string" && v !== "" && !last4.test(v)
                ? t("console.staff.file.document.numberError")
                : null,
          },
          { kind: "date", name: "issuedOn", label: t("console.staff.file.document.issuedOn") },
          {
            kind: "date",
            name: "expiresOn",
            label: t("console.staff.file.document.expiresOn"),
            validate: (v, values) =>
              typeof v === "string" && typeof values.issuedOn === "string" && v <= values.issuedOn
                ? t("console.staff.file.document.expiryError")
                : null,
          },
        ],
        render: ({ values, set, data }) => {
          const kind = ocrKindForDocument(values.kind);
          // Only a scan uploaded in this drawer can be read (a scan is its uploader's alone).
          const fresh =
            values.file?.status === "clean" &&
            values.file.id !== data.file.documents.find((x) => x.id === entryId)?.file?.id;
          return (
            <div className="mt-4 space-y-2">
              <FileDropzone
                description={t("console.staff.file.document.scanHint")}
                label={t("console.staff.file.document.scan")}
                purpose="staff_document"
                value={values.file}
                onChange={(f) => set("file", f)}
              />
              {fresh && kind && values.file ? (
                <OcrReview
                  fileId={values.file.id}
                  key={`${values.file.id}:${kind}`}
                  kind={kind}
                  onApply={(job) => {
                    const fill = ocrDocumentFill(job, today());
                    // The staff file keeps only the last 4 of a number.
                    if (fill.number) set("numberLast4", fill.number.slice(-4));
                    if (fill.issuedOn) set("issuedOn", fill.issuedOn);
                    if (fill.expiresOn) set("expiresOn", fill.expiresOn);
                    if (fill.title && !values.title.trim()) set("title", fill.title);
                  }}
                />
              ) : null}
            </div>
          );
        },
      },
    ],
  });

// --- experience --------------------------------------------------------------------------------

type ExperienceValues = {
  organisation: string;
  role: string;
  startsOn: string | null;
  endsOn: string | null;
  summary: string;
};

const experienceFlow = (t: Translate, entryId: string | null) =>
  defineCreateFlow<ExperienceValues, Ctx>({
    id: "staff.experience",
    resource: "staff-career",
    tier: "drawer",
    module: "M8",
    action: entryId ? "edit" : "create",
    title: entryId
      ? t("console.staff.file.experience.edit")
      : t("console.staff.file.experience.add"),
    submitLabel: t("console.staff.file.experience.save"),
    review: false,
    draft: false,
    initialValues: ({ file }) => {
      const x = file.experience.find((e) => e.id === entryId);
      return {
        organisation: x?.organisation ?? "",
        role: x?.role ?? "",
        startsOn: x?.startsOn ?? null,
        endsOn: x?.endsOn ?? null,
        summary: x?.summary ?? "",
      };
    },
    steps: [
      {
        id: "experience",
        title: t("console.staff.file.experience.step"),
        fields: () => [
          {
            kind: "text",
            name: "organisation",
            label: t("console.staff.file.experience.organisation"),
            required: true,
          },
          {
            kind: "text",
            name: "role",
            label: t("console.staff.file.experience.role"),
            required: true,
          },
          {
            kind: "date",
            name: "startsOn",
            label: t("console.staff.file.experience.startsOn"),
            required: true,
            validate: (v) =>
              typeof v === "string" && v > today() ? t("console.staff.file.futureError") : null,
          },
          {
            kind: "date",
            name: "endsOn",
            label: t("console.staff.file.experience.endsOn"),
            description: t("console.staff.file.experience.endsOnHint"),
            validate: (v, values) =>
              typeof v === "string" && typeof values.startsOn === "string" && v < values.startsOn
                ? t("console.staff.file.experience.endError")
                : null,
          },
          {
            kind: "textarea",
            name: "summary",
            label: t("console.staff.file.experience.summary"),
            wide: true,
          },
        ],
      },
    ],
  });

// --- benefits ----------------------------------------------------------------------------------

type BenefitValues = {
  kind: string | null;
  provider: string;
  annualMinor: number | null;
  quantity: number | null;
  renewsOn: string | null;
  notes: string;
};

const benefitFlow = (t: Translate, l: Labels, entryId: string | null, currency: string) =>
  defineCreateFlow<BenefitValues, Ctx>({
    id: "staff.benefit",
    resource: "staff-records",
    tier: "drawer",
    module: "M8",
    action: entryId ? "edit" : "create",
    title: entryId ? t("console.staff.file.benefit.edit") : t("console.staff.file.benefit.add"),
    description: t("console.staff.file.benefit.description"),
    submitLabel: t("console.staff.file.benefit.save"),
    review: false,
    draft: false,
    initialValues: ({ file }) => {
      const b = file.benefits.find((x) => x.id === entryId);
      return {
        kind: b?.kind ?? null,
        provider: b?.provider ?? "",
        annualMinor: b?.annual?.amountMinor ?? null,
        quantity: b?.quantity ?? null,
        renewsOn: b?.renewsOn ?? null,
        notes: b?.notes ?? "",
      };
    },
    steps: [
      {
        id: "benefit",
        title: t("console.staff.file.benefit.step"),
        fields: () => [
          {
            kind: "select",
            name: "kind",
            label: t("console.staff.file.benefit.kind"),
            required: true,
            options: STAFF_BENEFIT_KINDS.map((k) => ({ id: k, label: l.benefitKind(k) })),
          },
          {
            kind: "text",
            name: "provider",
            label: t("console.staff.file.benefit.provider"),
            placeholder: t("console.staff.file.benefit.providerPlaceholder"),
          },
          {
            kind: "money",
            name: "annualMinor",
            label: t("console.staff.file.benefit.annual"),
            currency,
          },
          {
            kind: "number",
            name: "quantity",
            label: t("console.staff.file.benefit.quantity"),
            description: t("console.staff.file.benefit.quantityHint"),
            min: 0,
            max: 366,
          },
          { kind: "date", name: "renewsOn", label: t("console.staff.file.benefit.renewsOn") },
          {
            kind: "textarea",
            name: "notes",
            label: t("console.staff.file.benefit.notes"),
            wide: true,
          },
        ],
      },
    ],
  });

// --- achievements ------------------------------------------------------------------------------

type AchievementValues = {
  kind: string | null;
  title: string;
  achievedOn: string | null;
  details: string;
  teamId: string | null;
};

const achievementFlow = (t: Translate, entryId: string | null) =>
  defineCreateFlow<AchievementValues, Ctx>({
    id: "staff.achievement",
    resource: "staff-career",
    tier: "drawer",
    module: "M8",
    action: entryId ? "edit" : "create",
    title: entryId
      ? t("console.staff.file.achievement.edit")
      : t("console.staff.file.achievement.add"),
    submitLabel: t("console.staff.file.achievement.save"),
    review: false,
    draft: false,
    initialValues: ({ file }) => {
      const x = file.achievements.find((a) => a.id === entryId);
      return {
        kind: x?.kind ?? "achievement",
        title: x?.title ?? "",
        achievedOn: x?.achievedOn ?? null,
        details: x?.details ?? "",
        teamId: x?.teamId ?? null,
      };
    },
    steps: [
      {
        id: "achievement",
        title: t("console.staff.file.achievement.step"),
        fields: ({ teams }) => [
          {
            kind: "select",
            name: "kind",
            label: t("console.staff.file.achievement.kind"),
            required: true,
            options: [
              { id: "achievement", label: t("console.staff.file.achievementKind.achievement") },
              { id: "milestone", label: t("console.staff.file.achievementKind.milestone") },
            ],
          },
          {
            kind: "text",
            name: "title",
            label: t("console.staff.file.achievement.title"),
            placeholder: t("console.staff.file.achievement.titlePlaceholder"),
            required: true,
          },
          {
            kind: "date",
            name: "achievedOn",
            label: t("console.staff.file.achievement.date"),
            required: true,
            validate: (v) =>
              typeof v === "string" && v > today() ? t("console.staff.file.futureError") : null,
          },
          ...(teams.length
            ? [
                {
                  kind: "select" as const,
                  name: "teamId",
                  label: t("console.staff.file.achievement.team"),
                  options: teams,
                },
              ]
            : []),
          {
            kind: "textarea",
            name: "details",
            label: t("console.staff.file.achievement.details"),
            wide: true,
          },
        ],
      },
    ],
  });

// --- the route ---------------------------------------------------------------------------------

export function StaffFileEntryRoute() {
  const { id, section: rawSection, entryId: rawEntry } = useParams();
  const t = useT();
  const l = useStaffLabels();
  const staffId = (id ?? null) as Id<"staff"> | null;
  const section = SECTIONS.find((s) => s === rawSection) ?? "documents";
  const entryId = rawEntry && rawEntry !== "new" ? rawEntry : null;
  const q = useStaffFile(staffId);
  const staff = useAdminStaff();
  const row = staff.data?.find((r) => r.staff.id === staffId);
  const ctx = useMemo<Ctx | undefined>(
    () =>
      q.data
        ? {
            file: q.data,
            teams: (row?.teams ?? []).map((tm) => ({ id: tm.id, label: tm.name })),
          }
        : undefined,
    [q.data, row],
  );
  const saveDocument = useSaveStaffDocument();
  const saveExperience = useSaveStaffExperience();
  const saveBenefit = useSaveStaffBenefit();
  const saveAchievement = useSaveStaffAchievement();
  const academy = useAcademyDefaults();
  const currency = q.data?.currency ?? academy.currency;
  const saved = () => notify.success(t("console.staff.file.saved", { name: q.data?.name ?? "" }));
  if (!staffId) return null;

  if (section === "documents")
    return (
      <CreateFlow
        data={ctx}
        flow={documentFlow(t, l, entryId)}
        subtitle={q.data?.name}
        onSubmit={async (v) => {
          await saveDocument.mutateAsync({
            staffId,
            ...(entryId ? { id: entryId as Id<"staffDocument"> } : {}),
            kind: v.kind as StaffDocumentKind,
            title: v.title.trim(),
            numberLast4: v.numberLast4.trim() || null,
            issuedOn: v.issuedOn,
            expiresOn: v.expiresOn,
            fileId: v.file?.id ?? null,
          });
          saved();
        }}
      />
    );
  if (section === "experience")
    return (
      <CreateFlow
        data={ctx}
        flow={experienceFlow(t, entryId)}
        subtitle={q.data?.name}
        onSubmit={async (v) => {
          await saveExperience.mutateAsync({
            staffId,
            ...(entryId ? { id: entryId as Id<"staffExperience"> } : {}),
            organisation: v.organisation.trim(),
            role: v.role.trim(),
            startsOn: v.startsOn!,
            endsOn: v.endsOn,
            summary: v.summary.trim(),
          });
          saved();
        }}
      />
    );
  if (section === "benefits")
    return (
      <CreateFlow
        data={ctx}
        flow={benefitFlow(t, l, entryId, currency)}
        subtitle={q.data?.name}
        onSubmit={async (v) => {
          await saveBenefit.mutateAsync({
            staffId,
            ...(entryId ? { id: entryId as Id<"staffBenefit"> } : {}),
            kind: v.kind as StaffBenefitKind,
            provider: v.provider.trim(),
            annualMinor: v.annualMinor,
            quantity: v.quantity,
            renewsOn: v.renewsOn,
            notes: v.notes.trim(),
            currency,
          });
          saved();
        }}
      />
    );
  return (
    <CreateFlow
      data={ctx}
      flow={achievementFlow(t, entryId)}
      subtitle={q.data?.name}
      onSubmit={async (v) => {
        await saveAchievement.mutateAsync({
          staffId,
          ...(entryId ? { id: entryId as Id<"staffAchievement"> } : {}),
          kind: v.kind as StaffAchievementKind,
          title: v.title.trim(),
          achievedOn: v.achievedOn!,
          details: v.details.trim(),
          teamId: (v.teamId ?? null) as Id<"team"> | null,
        });
        saved();
      }}
    />
  );
}
