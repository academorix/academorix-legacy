import { PageState } from "@/components/platform/page-states";
import { AttentionChip, EligibilityChip, Notice, ResourceKpis } from "@/components/platform";
import { FileScanChip, fileScanHelpKey, useFileScan } from "@/components/platform/files/file-scan";
import type { PlacementOption, QueueDocument, RegistrationView } from "@academorix/api";
import {
  useAdminRegistration,
  useAdminRegistrations,
  useDecideRegistration,
  useDocumentQueue,
  usePublishedForm,
} from "@academorix/api/react";
import {
  formatMoney,
  REGISTRATION_CHANNEL_LABELS,
  type RegistrationChannel,
  type RegistrationDecision,
  type RegistrationId,
  type RegistrationStatus,
} from "@academorix/domain";
import { describeSubmission, localize, type StoredForm } from "@academorix/forms/stored";
import { CircleCheck, Eye, TriangleExclamation } from "@gravity-ui/icons";
import {
  Checkbox,
  Chip,
  Description,
  Input,
  Label,
  Radio,
  RadioGroup,
  TextField,
} from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { useActionRunner, useDeclareActions, type ActionDef } from "@/components/platform/actions";
import { useI18n } from "@/components/i18n/i18n";

import { ReviewPill, useCareCan } from "../care/kit";
import {
  reviewChecks,
  reviewSummary,
  type ReviewCheck,
  type ReviewCheckId,
} from "./registration-review-model";

import { NotePrompt } from "../commerce/kit";
import { notify } from "@/components/platform/notify";

import {
  bulkConfirm,
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  runBulk,
  runWithToast,
  useResource,
  type ResourceColumn,
} from "../crud";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  useRouteOverlay,
} from "../drawer";
import { ALL } from "../filters";
import { formatDate } from "../format";
import { ErrorNote, RowsSkeleton } from "../ui";
import {
  formatDateTime,
  programmeName,
  RegistrationChip,
  StatusChip,
  useEnrollmentLabels,
} from "./kit";
import { TrialistVideoSection } from "../trials/trial-video";

/*
 * /enrollment/registrations — requests for a place from the family app, the academy's
 * public link and the front desk. Open requests first. A row opens the review drawer:
 * the teams of the requested programme with their places, age fit and plan; accept into a
 * team with a free place (creates the athlete, first membership and first invoice — the
 * same write as Register athlete), put the child on a full team's waitlist, or decline.
 */

const STATUSES: readonly RegistrationStatus[] = [
  "submitted",
  "in_review",
  "waitlisted",
  "accepted",
  "declined",
  "withdrawn",
];

function useColumns(): readonly ResourceColumn<RegistrationView>[] {
  const { t } = useI18n();
  const labels = useEnrollmentLabels();
  return useMemo(
    () => [
      {
        id: "child",
        header: t("console.enrollment.registrations.child"),
        isPrimary: true,
        sortable: true,
        value: (r) => `${r.child.firstName} ${r.child.lastName}`,
        cell: (r) => (
          <span>
            <span className="font-medium">
              {r.child.firstName} {r.child.lastName}
            </span>
            <span className="type-small block text-muted">
              {t("console.enrollment.registrations.ageBorn", {
                age: r.age,
                year: r.child.dateOfBirth.slice(0, 4),
              })}
            </span>
          </span>
        ),
      },
      {
        id: "programme",
        header: t("console.enrollment.registrations.programme"),
        sortable: true,
        group: (r) => programmeName(r.sportKey),
        card: "subtitle",
        value: (r) => `${programmeName(r.sportKey)} ${r.preferredTeamName ?? ""}`,
        cell: (r) => (
          <span>
            {programmeName(r.sportKey)}
            <span className="type-small block text-muted">
              {r.resultTeamName ??
                r.preferredTeamName ??
                t("console.enrollment.registrations.anyTeam")}
            </span>
          </span>
        ),
      },
      {
        id: "guardian",
        header: t("console.enrollment.registrations.guardian"),
        sortable: true,
        value: (r) => `${r.guardian.firstName} ${r.guardian.lastName}`,
        cell: (r) => (
          <span>
            {r.guardian.firstName} {r.guardian.lastName}
            <span className="type-small block text-muted">
              {r.guardian.userId
                ? t("console.enrollment.registrations.familyAccount")
                : t("console.enrollment.registrations.noAccount")}
            </span>
          </span>
        ),
      },
      {
        id: "channel",
        header: t("console.enrollment.registrations.from"),
        sortable: true,
        group: (r) => labels.registrationChannel(r.channel),
        value: (r) => labels.registrationChannel(r.channel),
      },
      {
        id: "submitted",
        header: t("console.enrollment.registrations.received"),
        sortable: true,
        card: "field",
        value: (r) => r.submittedAt,
        cell: (r) => (
          <span className="type-data whitespace-nowrap">{formatDateTime(r.submittedAt)}</span>
        ),
      },
      {
        id: "status",
        header: t("console.enrollment.registrations.status"),
        sortable: true,
        card: "status",
        group: (r) => labels.registrationStatus(r.status),
        value: (r) => labels.registrationStatus(r.status),
        cell: (r) => (
          <span className="inline-flex items-center gap-1.5">
            <RegistrationChip status={r.status} />
            {r.waitlistPosition ? (
              <span className="type-small text-muted">#{r.waitlistPosition}</span>
            ) : null}
          </span>
        ),
      },
    ],
    [t, labels],
  );
}

export function RegistrationsView() {
  const { t } = useI18n();
  const labels = useEnrollmentLabels();
  const columns = useColumns();
  const navigate = useNavigate();
  const list = useAdminRegistrations();
  const rows = useResource<RegistrationView>({
    noun: "registration",
    plural: "registrations",
    module: "M4",
    list,
  });
  const [status, setStatus] = useState<string>("open");
  // Bulk: start review on new requests, or decline with one reason the families see. Accepting
  // stays in the review drawer (it needs a placement per child). `can.review` decides per row.
  const decide = useDecideRegistration();
  const [declining, setDeclining] = useState<readonly RegistrationView[] | null>(null);
  const decidable = (r: RegistrationView) =>
    r.can.review && ["submitted", "in_review", "waitlisted"].includes(r.status);
  // The action system (R1-11): declared once, placed in the row menu and the bulk bar. Accepting
  // stays in the review drawer (it needs a placement per child), which the first action opens.
  const runner = useActionRunner();
  const actionDefs: ActionDef<RegistrationView>[] = [
    {
      id: "open",
      label: t("console.enrollment.registrations.openReview"),
      icon: <Eye aria-hidden className="size-4" />,
      needs: "one",
      cost: "free",
      spots: ["row"],
      run: ([r]) => void navigate(r!.id),
    },
    {
      id: "review",
      label: t("console.enrollment.registrations.markInReview"),
      needs: "many",
      cost: "reversible",
      appliesTo: (r) => r.can.review && r.status === "submitted",
      confirm: (picked) =>
        bulkConfirm(
          t,
          t("console.enrollment.registrations.markInReview"),
          picked.filter((r) => r.can.review && r.status === "submitted").length,
        ),
      run: (picked) =>
        runBulk(
          t,
          picked,
          (r) => decide.mutateAsync({ registrationId: r.id, decision: "start_review" }),
          { applies: (r) => r.can.review && r.status === "submitted" },
        ),
    },
    {
      id: "decline",
      label: t("console.enrollment.registrations.decline"),
      needs: "many",
      // The families see the reason: asked in place, and the reason dialog collects it.
      cost: "people",
      tone: "danger",
      collects: true,
      appliesTo: decidable,
      audience: (picked) => picked.filter(decidable).length,
      run: (picked) => {
        const eligible = picked.filter(decidable);
        if (eligible.length === 0) notify.warning(t("console.bulk.result.none"));
        else setDeclining(eligible);
      },
    },
  ];
  useDeclareActions(t("console.actions.pageHeading"), actionDefs, runner);
  const open = (rows.rows ?? []).filter(
    (r) => r.status === "submitted" || r.status === "in_review",
  ).length;
  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={rows.rows?.length}
        description={
          <>
            {t("console.enrollment.registrations.description")}{" "}
            {open
              ? t("console.enrollment.registrations.waitingReview", { count: open })
              : t("console.enrollment.registrations.nothingWaiting")}
          </>
        }
        module="M4"
        status="live"
        title={t("console.enrollment.registrations.title")}
      />
      <ResourceKpis
        items={[
          {
            id: "total",
            label: t("console.enrollment.registrations.kpi.total"),
            value: (r) => r.length,
          },
          {
            id: "toReview",
            label: t("console.enrollment.registrations.kpi.toReview"),
            warn: "warning",
            value: (r) =>
              r.filter((x) => x.status === "submitted" || x.status === "in_review").length,
          },
          {
            id: "accepted",
            label: t("console.enrollment.registrations.kpi.accepted"),
            value: (r) => r.filter((x) => x.status === "accepted").length,
          },
          {
            id: "waitlisted",
            label: t("console.enrollment.registrations.kpi.waitlisted"),
            value: (r) => r.filter((x) => x.status === "waitlisted").length,
          },
        ]}
        label={t("console.enrollment.registrations.kpi.label")}
        rows={rows.rows}
      />
      <ResourceTable
        actions={{ defs: actionDefs, runner }}
        ariaLabel={t("console.enrollment.registrations.title")}
        columns={columns}
        csvFilename="registrations"
        empty={{
          title: t("console.enrollment.registrations.empty"),
          description: t("console.enrollment.registrations.emptyHint"),
          pictogram: "exam",
        }}
        filters={[
          {
            id: "status",
            label: t("console.enrollment.registrations.status"),
            allLabel: t("console.enrollment.registrations.allRequests"),
            options: [
              { id: "open", label: t("console.enrollment.registrations.openFilter") },
              ...STATUSES.map((s) => ({ id: s, label: labels.registrationStatus(s) })),
            ],
            value: status,
            onChange: setStatus,
            match: (r, v) =>
              v === ALL ||
              (v === "open"
                ? ["submitted", "in_review", "waitlisted"].includes(r.status)
                : r.status === v),
          },
          {
            id: "channel",
            label: t("console.enrollment.registrations.from"),
            allLabel: t("console.enrollment.registrations.everyChannel"),
            options: (Object.keys(REGISTRATION_CHANNEL_LABELS) as RegistrationChannel[]).map(
              (c) => ({ id: c, label: labels.registrationChannel(c) }),
            ),
            match: (r, v) => v === ALL || r.channel === v,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "submitted", direction: "descending" }}
        resource={rows}
        searchPlaceholder={t("console.enrollment.registrations.searchPlaceholder")}
        totals={(picked) => [
          {
            id: "toReview",
            label: t("console.enrollment.registrations.kpi.toReview"),
            value: picked.filter((x) => x.status === "submitted" || x.status === "in_review")
              .length,
          },
        ]}
        onView={(r) => void navigate(r.id)}
      />
      {runner.host}
      <NotePrompt
        required
        confirmLabel={t("console.enrollment.registrations.declineRegistration")}
        description={t("console.enrollment.registrations.declineHint")}
        isOpen={declining !== null}
        label={t("console.enrollment.registrations.reason")}
        title={t("console.enrollment.registrations.declineBulkTitle", {
          count: declining?.length ?? 0,
        })}
        tone="danger"
        onOpenChange={(v) => !v && setDeclining(null)}
        onSubmit={(reason) =>
          runBulk(
            t,
            declining ?? [],
            (r) => decide.mutateAsync({ registrationId: r.id, decision: "decline", reason }),
            { done: (count) => t("console.enrollment.registrations.declinedBulk", { count }) },
          )
        }
      />
    </div>
  );
}

// --- the review drawer ----------------------------------------------------------------------------

export function RegistrationDetailRoute() {
  const { id } = useParams();
  const { t } = useI18n();
  return (
    <RouteDrawer
      kind="registration"
      ariaLabel={t("console.enrollment.registrations.registration")}
      size="lg"
    >
      <RegistrationReview id={id as RegistrationId} />
    </RouteDrawer>
  );
}

function PlacementRow({ p, preferred }: { p: PlacementOption; preferred: boolean }) {
  const { t } = useI18n();
  return (
    <Radio
      className="w-full rounded-control border border-separator data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft"
      value={p.teamId}
    >
      <Radio.Content className="w-full items-start p-3">
        <Radio.Control>
          <Radio.Indicator />
        </Radio.Control>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Label className="flex flex-wrap items-center gap-1.5 font-medium">
            {p.teamName}
            {preferred ? (
              <Chip size="sm" variant="soft">
                <Chip.Label>{t("console.enrollment.registrations.askedFor")}</Chip.Label>
              </Chip>
            ) : null}
            {p.free > 0 ? (
              <StatusChip
                icon={CircleCheck}
                label={t("console.enrollment.registrations.free", { count: p.free })}
                tone="success"
              />
            ) : (
              <StatusChip
                icon={TriangleExclamation}
                label={
                  p.waiting
                    ? t("console.enrollment.registrations.fullWaiting", { count: p.waiting })
                    : t("console.enrollment.registrations.full")
                }
                tone="warning"
              />
            )}
            {!p.eligible ? (
              <StatusChip
                icon={TriangleExclamation}
                label={t("console.enrollment.registrations.age")}
                tone="danger"
              />
            ) : null}
          </Label>
          <p className="type-small text-muted">
            {p.branchName} · {p.ageGroup} · <span className="type-data">{p.enrolled}</span>/
            <span className="type-data">{p.capacity}</span>{" "}
            {t("console.enrollment.registrations.enrolled")}
            {p.openOffers
              ? ` · ${t("console.enrollment.registrations.heldByOffers", { count: p.openOffers })}`
              : ""}
            {p.window
              ? ` · ${p.window.name}${p.window.remaining !== null ? ` (${t("console.enrollment.registrations.left", { count: p.window.remaining })})` : ""}`
              : ""}
          </p>
          {p.ageNote ? <p className="type-small text-danger">{p.ageNote}</p> : null}
          {p.plan ? (
            <p className="type-small text-muted">
              {t("console.enrollment.registrations.firstInvoicePlan", {
                plan: p.plan.name,
                price: formatMoney(p.plan.price),
              })}
            </p>
          ) : null}
        </span>
      </Radio.Content>
    </Radio>
  );
}

/**
 * The academy's own questions (row 12.37), read with the labels of the version the family
 * answered — a newer published version never relabels an older request.
 */
function RegistrationAnswers({ form }: { form: NonNullable<RegistrationView["form"]> }) {
  const { t, locale } = useI18n();
  const version = usePublishedForm({ key: form.key, version: form.version });
  const locales = [locale, "en"];
  // The service validated it with `storedFormSchema` on save and publish.
  const doc = version.data?.document as unknown as StoredForm | undefined;
  const show = (v: unknown): string =>
    v === null || v === undefined || v === ""
      ? "—"
      : typeof v === "boolean"
        ? v
          ? t("console.enrollment.registrations.answerYes")
          : t("console.enrollment.registrations.answerNo")
        : Array.isArray(v)
          ? v.map(show).join(", ")
          : String(v);
  return (
    <DrawerSection
      title={t("console.enrollment.registrations.answers", {
        form: (doc && localize(doc.title, locales)) ?? form.key,
        version: form.version,
      })}
    >
      <PageState
        error={version.error}
        isPending={!doc}
        onRetry={() => void version.refetch()}
        rows={2}
      >
        {doc ? (
          <DrawerFacts
            items={describeSubmission(doc, form.answers, { locales }).map((a) => ({
              label: a.label,
              value: show(a.value),
              wide: true,
            }))}
          />
        ) : null}
      </PageState>
    </DrawerSection>
  );
}

const CHECK_LABEL = {
  duplicate: "console.enrollment.registrations.check.duplicate",
  age: "console.enrollment.registrations.check.age",
  place: "console.enrollment.registrations.check.place",
  plan: "console.enrollment.registrations.check.plan",
  medical: "console.enrollment.registrations.check.medical",
  account: "console.enrollment.registrations.check.account",
} as const satisfies Record<ReviewCheckId, string>;

const CHECK_NOTE = {
  duplicate: {
    ok: "console.enrollment.registrations.check.duplicate.ok",
    review: "console.enrollment.registrations.check.duplicate.review",
    blocked: "console.enrollment.registrations.check.duplicate.review",
  },
  age: {
    ok: "console.enrollment.registrations.check.age.ok",
    review: "console.enrollment.registrations.check.age.review",
    blocked: "console.enrollment.registrations.check.age.blocked",
  },
  place: {
    ok: "console.enrollment.registrations.check.place.ok",
    review: "console.enrollment.registrations.check.place.review",
    blocked: "console.enrollment.registrations.check.place.review",
  },
  plan: {
    ok: "console.enrollment.registrations.check.plan.ok",
    review: "console.enrollment.registrations.check.plan.review",
    blocked: "console.enrollment.registrations.check.plan.review",
  },
  medical: {
    ok: "console.enrollment.registrations.check.medical.ok",
    review: "console.enrollment.registrations.check.medical.review",
    blocked: "console.enrollment.registrations.check.medical.review",
  },
  account: {
    ok: "console.enrollment.registrations.check.account.ok",
    review: "console.enrollment.registrations.check.account.review",
    blocked: "console.enrollment.registrations.check.account.review",
  },
} as const;

/** What the reviewer looks at before deciding: one line each, a word and an icon, never colour alone. */
function ReviewChecks({ checks }: { checks: readonly ReviewCheck[] }) {
  const { t } = useI18n();
  const sum = reviewSummary(checks);
  return (
    <DrawerSection title={t("console.enrollment.registrations.checks")}>
      <p className="type-small text-muted" role="status">
        {sum.blocked
          ? t("console.enrollment.registrations.checksBlocked", { count: sum.blocked })
          : sum.review
            ? t("console.enrollment.registrations.checksReview", { count: sum.review })
            : t("console.enrollment.registrations.checksClear")}
      </p>
      <ul className="divide-y divide-separator rounded-surface border border-separator">
        {checks.map((c) => (
          <li key={c.id} className="flex items-start justify-between gap-3 px-3 py-2">
            <span className="min-w-0">
              <span className="type-small block font-medium">{t(CHECK_LABEL[c.id])}</span>
              <span className="type-small block text-muted">{t(CHECK_NOTE[c.id][c.status])}</span>
            </span>
            {c.status === "ok" ? (
              <EligibilityChip status="eligible" />
            ) : (
              <AttentionChip status={c.status === "blocked" ? "blocked" : "review"} />
            )}
          </li>
        ))}
      </ul>
    </DrawerSection>
  );
}

function DocumentRow({ d }: { d: QueueDocument }) {
  const { t } = useI18n();
  const scan = useFileScan(d.file?.id);
  const help = d.file ? fileScanHelpKey(scan.state) : null;
  return (
    <li className="space-y-1 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="type-small font-medium">{d.label ?? d.typeLabel}</span>
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <ReviewPill state={d.state} />
          {d.file ? (
            <FileScanChip state={scan.state} />
          ) : (
            <span className="type-small text-muted">
              {t("console.enrollment.registrations.docNoFile")}
            </span>
          )}
        </span>
      </div>
      {help ? <p className="type-small text-muted">{t(help)}</p> : null}
    </li>
  );
}

/**
 * The athlete's documents, once the request has become an athlete. The documents service decides
 * who reads them; a person without the right sees nothing here. A request that is not yet an
 * athlete has no documents to show (the server holds none for it).
 */
function RegistrationDocuments({ athleteId }: { athleteId: string }) {
  const { t } = useI18n();
  const can = useCareCan("documents.manage");
  const queue = useDocumentQueue({ athleteId: athleteId as never }, can);
  if (!can) return null;
  return (
    <DrawerSection title={t("console.enrollment.registrations.documents")}>
      <PageState
        error={queue.error}
        isPending={!queue.data}
        onRetry={() => void queue.refetch()}
        rows={2}
      >
        {queue.data ? (
          queue.data.rows.length === 0 ? (
            <p className="type-small text-muted">
              {t("console.enrollment.registrations.docsNone")}
            </p>
          ) : (
            <ul className="divide-y divide-separator rounded-surface border border-separator">
              {queue.data.rows.map((d) => (
                <DocumentRow key={d.id} d={d} />
              ))}
            </ul>
          )
        ) : null}
      </PageState>
    </DrawerSection>
  );
}

function RegistrationReview({ id }: { id: RegistrationId }) {
  const { t } = useI18n();
  const labels = useEnrollmentLabels();
  const q = useAdminRegistration(id);
  const decide = useDecideRegistration();
  const overlay = useRouteOverlay();
  const [teamId, setTeamId] = useState<string | null>(null);
  const [override, setOverride] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [declining, setDeclining] = useState(false);

  if (q.isPending)
    return (
      <ResourceDrawer title={t("console.enrollment.registrations.registration")}>
        <RowsSkeleton label={t("console.enrollment.registrations.loading")} />
      </ResourceDrawer>
    );
  if (q.isError)
    return (
      <ResourceDrawer title={t("console.enrollment.registrations.registration")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );

  const { registration: r, placements, lead, duplicateOf } = q.data;
  const chosen =
    placements.find((p) => p.teamId === (teamId ?? r.preferredTeamId ?? placements[0]?.teamId)) ??
    null;
  const reviewable = r.can.review;
  const checks = reviewChecks(
    { registration: r, placements, duplicateOf },
    chosen?.teamId ?? null,
    override,
  );

  const act = (decision: RegistrationDecision, reason?: string) =>
    runWithToast(
      () =>
        decide.mutateAsync({
          registrationId: r.id,
          decision,
          teamId: chosen?.teamId as never,
          planId: chosen?.plan?.id,
          promoCode: decision === "accept" ? promoCode.trim() || undefined : undefined,
          reason,
          ageOverride: override || undefined,
        }),
      decision === "accept"
        ? t("console.enrollment.registrations.accepted", {
            child: r.child.firstName,
            team: chosen?.teamName ?? "",
            guardian: r.guardian.firstName,
          })
        : decision === "waitlist"
          ? t("console.enrollment.registrations.waitlisted", {
              child: r.child.firstName,
              team: chosen?.teamName ?? "",
            })
          : decision === "decline"
            ? t("console.enrollment.registrations.declined")
            : t("console.enrollment.registrations.markedInReview"),
    ).then((ok) => {
      if (ok && decision !== "start_review") overlay.handleSuccess();
      return ok;
    });

  const primary =
    !reviewable || !chosen
      ? undefined
      : chosen.free > 0
        ? {
            label: t("console.enrollment.registrations.acceptInto", { team: chosen.teamName }),
            onPress: () => void act("accept"),
            isPending: decide.isPending,
            isDisabled: !chosen.eligible && !override,
            access: { resource: "registrations", action: "approve" },
          }
        : {
            label: t("console.enrollment.registrations.addToWaitlist"),
            onPress: () => void act("waitlist"),
            isPending: decide.isPending,
            access: { resource: "registrations", action: "edit" },
          };

  return (
    <ResourceDrawer
      meta={
        <>
          <RegistrationChip status={r.status} />
          <Chip size="sm" variant="soft">
            <Chip.Label>{labels.registrationChannel(r.channel)}</Chip.Label>
          </Chip>
          {r.waitlistPosition ? (
            <Chip size="sm" variant="soft">
              <Chip.Label>
                {t("console.enrollment.registrations.waitlistPosition", {
                  position: r.waitlistPosition,
                })}
              </Chip.Label>
            </Chip>
          ) : null}
        </>
      }
      primary={primary}
      secondary={
        reviewable
          ? [
              ...(r.status === "submitted"
                ? [
                    {
                      label: t("console.enrollment.registrations.markInReview"),
                      onPress: () => void act("start_review"),
                      variant: "secondary" as const,
                    },
                  ]
                : []),
              {
                label: t("console.enrollment.registrations.decline"),
                onPress: () => setDeclining(true),
                variant: "danger-soft" as const,
              },
            ]
          : []
      }
      subtitle={`${programmeName(r.sportKey)} · ${t("console.enrollment.registrations.receivedOn", { date: formatDateTime(r.submittedAt) })}`}
      title={`${r.child.firstName} ${r.child.lastName}`}
    >
      <div className="space-y-6">
        {duplicateOf ? (
          <Notice kind="warning">
            <span>
              <strong>{t("console.enrollment.registrations.duplicateTitle")}</strong>{" "}
              {t("console.enrollment.registrations.duplicateBody", { name: duplicateOf.name })}
            </span>
          </Notice>
        ) : null}
        <DrawerSection title={t("console.enrollment.registrations.child")}>
          <DrawerFacts
            items={[
              {
                label: t("console.enrollment.registrations.dob"),
                value: t("console.enrollment.registrations.dobValue", {
                  date: formatDate(r.child.dateOfBirth),
                  age: r.age,
                }),
              },
              {
                label: t("console.enrollment.registrations.gender"),
                value:
                  r.child.gender === "female"
                    ? t("console.enrollment.registrations.girl")
                    : t("console.enrollment.registrations.boy"),
              },
              ...(r.child.medicalNotes
                ? [
                    {
                      label: t("console.enrollment.registrations.medicalNotes"),
                      value: r.child.medicalNotes,
                      wide: true,
                    },
                  ]
                : []),
              ...(r.message
                ? [
                    {
                      label: t("console.enrollment.registrations.familyMessage"),
                      value: r.message,
                      wide: true,
                    },
                  ]
                : []),
            ]}
          />
        </DrawerSection>
        <DrawerSection title={t("console.enrollment.registrations.guardian")}>
          <DrawerFacts
            items={[
              {
                label: t("console.enrollment.registrations.name"),
                value: `${r.guardian.firstName} ${r.guardian.lastName}`,
              },
              {
                label: t("console.enrollment.registrations.account"),
                value: r.guardian.userId
                  ? t("console.enrollment.registrations.familyAccount")
                  : t("console.enrollment.registrations.accountLater"),
              },
              { label: t("console.enrollment.registrations.email"), value: r.guardian.email },
              {
                label: t("console.enrollment.registrations.phone"),
                value: r.guardian.phone ?? "—",
              },
              {
                label: t("console.enrollment.registrations.marketing"),
                value: r.marketingConsent
                  ? t("console.enrollment.registrations.consented")
                  : t("console.enrollment.registrations.noConsent"),
              },
              ...(lead
                ? [
                    {
                      label: t("console.enrollment.registrations.lead"),
                      value: t("console.enrollment.registrations.fromCrm", {
                        stage: labels.leadStage(lead.stage),
                      }),
                    },
                  ]
                : []),
            ]}
          />
        </DrawerSection>
        {reviewable ? <ReviewChecks checks={checks} /> : null}
        {r.form ? <RegistrationAnswers form={r.form} /> : null}
        {/* Trial-day video (video.trialDay): the trialist's clips and stats when this request
            came from a trial; hidden for anyone the server doesn't answer. */}
        <TrialistVideoSection registrationId={r.id} />
        {r.result?.athleteId ? <RegistrationDocuments athleteId={r.result.athleteId} /> : null}
        {r.status === "declined" && r.declineReason ? (
          <DrawerSection title={t("console.enrollment.registrations.declinedSection")}>
            <p className="type-small">{r.declineReason}</p>
          </DrawerSection>
        ) : null}
        {reviewable ? (
          <DrawerSection title={t("console.enrollment.registrations.placeOnTeam")}>
            {placements.length === 0 ? (
              <p className="type-small text-muted">
                {t("console.enrollment.registrations.noTeams", {
                  programme: programmeName(r.sportKey),
                })}
              </p>
            ) : (
              <RadioGroup
                aria-label={t("console.enrollment.registrations.team")}
                className="gap-2"
                value={chosen?.teamId ?? null}
                onChange={(v) => {
                  setTeamId(v);
                  setOverride(false);
                }}
              >
                {placements.map((p) => (
                  <PlacementRow key={p.teamId} p={p} preferred={p.teamId === r.preferredTeamId} />
                ))}
              </RadioGroup>
            )}
            {chosen && !chosen.eligible && chosen.free > 0 ? (
              <Checkbox isSelected={override} onChange={setOverride}>
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <Label>{t("console.enrollment.registrations.ageOverride")}</Label>
                </Checkbox.Content>
              </Checkbox>
            ) : null}
            {chosen?.plan && chosen.free > 0 ? (
              <TextField
                fullWidth
                maxLength={40}
                name="promoCode"
                value={promoCode}
                onChange={setPromoCode}
              >
                <Label>{t("console.enrollment.registrations.promoCode")}</Label>
                <Input autoCapitalize="characters" autoComplete="off" />
                <Description>{t("console.enrollment.registrations.promoCodeHint")}</Description>
              </TextField>
            ) : null}
            {decide.isError ? (
              <p className="type-small text-danger" role="alert">
                {errorMessage(decide.error)}
              </p>
            ) : null}
          </DrawerSection>
        ) : r.result?.teamId ? (
          <DrawerSection title={t("console.enrollment.registrations.outcome")}>
            <DrawerFacts
              items={[
                {
                  label: t("console.enrollment.registrations.team"),
                  value: r.resultTeamName ?? "—",
                },
                {
                  label: t("console.enrollment.registrations.athlete"),
                  value: r.result.athleteId
                    ? t("console.enrollment.registrations.created")
                    : t("console.enrollment.registrations.notYet"),
                },
                {
                  label: t("console.enrollment.registrations.firstInvoice"),
                  value: r.result.invoiceId ?? "—",
                },
              ]}
            />
          </DrawerSection>
        ) : null}
      </div>
      <NotePrompt
        required
        confirmLabel={t("console.enrollment.registrations.declineRegistration")}
        description={t("console.enrollment.registrations.declineHint")}
        isOpen={declining}
        label={t("console.enrollment.registrations.reason")}
        title={t("console.enrollment.registrations.declineTitle", { child: r.child.firstName })}
        tone="danger"
        onOpenChange={setDeclining}
        onSubmit={(reason) => act("decline", reason)}
      />
    </ResourceDrawer>
  );
}
