import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { certificatesPdfBytes, type AwardView } from "@academorix/api";
import { notify } from "@/components/platform";
import {
  useAdminAthletes,
  useAwards,
  useAwardTemplates,
  useExportCertificatesPdf,
  useIssueAward,
  useRevokeAward,
  useSaveAwardTemplate,
} from "@academorix/api/react";
import {
  ATTENDANCE_STREAK_MAX,
  ATTENDANCE_STREAK_MIN,
  awardPeriodOf,
  CERTIFICATE_PLACEHOLDERS,
  REGISTRY_SPORTS,
  sport,
  type AwardAutoRule,
  type AwardAutoTrigger,
  type AwardKind,
  type CertificateAccent,
  type CertificateView,
  type Id,
} from "@academorix/domain";
import { awardIssueForm, type AwardIssueValues } from "@academorix/forms/schemas";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { ArrowDownToLine, Ban, CircleCheck, Lock, Medal, Plus } from "@gravity-ui/icons";
import { Button, Card, Chip, TextArea, TextField } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { useT } from "@/components/i18n/i18n";
import { StatusChip } from "@/components/platform/status";
import { saveFile } from "@/functions/save-file.function";

import { AwardsNightPanel } from "./award-night";
import { TrophiesPanel } from "./award-trophies";
import { PrintCertificateButton } from "./certificate-sheet";
import { PrintStyles } from "../reports/kit";
import { KpiStrip, MetricKpi } from "../analytics";
import { useHolds } from "@/functions/access.function";
import {
  type BulkAction,
  type FormField,
  type FormValues,
  type ResourceColumn,
  ResourceTable,
  runBulk,
  useResource,
} from "../crud";
import { ReasonDialog } from "../reason-dialog";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
} from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { academyToday } from "../datetime";
import { formatDate } from "../format";
import { PageShell, PageTabs } from "../layout";
import { ErrorNote, RowsSkeleton } from "../ui";
import { fieldHelp } from "../help/registry";
import { useNow } from "@/hooks/use-now";

/*
 * Development → Awards & certificates
 *   /development/awards                    issued awards · templates
 *   /development/awards/issue              issue an award (drawer flow; fields from @academorix/forms)
 *   /development/awards/templates/new      new template (drawer flow)
 *   /development/awards/:awardId           certificate preview, share rule, revoke (drawer)
 * Sharing a minor's certificate needs the guardian's photo consent and shows the first name
 * only — the same rule as the player card.
 */

const ACCENT: Record<CertificateAccent, string> = {
  gold: "from-certificate-gold/25 border-certificate-gold",
  silver: "from-certificate-silver/25 border-certificate-silver",
  bronze: "from-certificate-bronze/25 border-certificate-bronze",
  navy: "from-certificate-navy/25 border-certificate-navy",
};

const TRIGGER_LABEL: Record<AwardAutoTrigger, AcademorixMessageKey> = {
  attendance_streak: "console.development.awards.auto.streak",
  goal_achieved: "console.development.awards.auto.goal",
  grade_passed: "console.development.awards.auto.grade",
};

/** "Every 10 sessions in a row" / "When Green is passed" — the rule as the screen says it. */
function useAutoRuleText() {
  const tr = useT();
  return (rule: AwardAutoRule | null) => {
    if (!rule) return tr("console.development.awards.auto.byHand");
    if (rule.trigger === "attendance_streak")
      return tr("console.development.awards.auto.streakRule", { count: rule.sessions });
    if (rule.trigger === "goal_achieved") return tr("console.development.awards.auto.goalRule");
    return rule.grade
      ? tr("console.development.awards.auto.gradeRuleOne", { grade: rule.grade })
      : tr("console.development.awards.auto.gradeRuleAny");
  };
}

/** Download live certificates as one printable PDF (the server keeps only what the caller may print). */
function useCertificateExport() {
  const tr = useT();
  const pdf = useExportCertificatesPdf();
  const run = async (q: Parameters<typeof pdf.mutateAsync>[0]) => {
    try {
      const f = await pdf.mutateAsync(q);
      saveFile(f.filename, new Blob([certificatesPdfBytes(f)], { type: f.contentType }));
      notify.success(tr("console.development.awards.exported", { count: f.count }));
    } catch (e) {
      notify.apiError(e);
    }
  };
  return { run, pending: pdf.isPending };
}

const KIND_LABEL: Record<AwardKind, AcademorixMessageKey> = {
  player_of_month: "console.development.awards.kind.playerOfMonth",
  belt_grading: "console.development.awards.kind.beltGrading",
  swim_level: "console.development.awards.kind.swimLevel",
  milestone: "console.development.awards.kind.milestone",
  custom: "console.development.awards.kind.custom",
};

const ACCENT_LABEL: Record<CertificateAccent, AcademorixMessageKey> = {
  gold: "console.development.awards.accent.gold",
  silver: "console.development.awards.accent.silver",
  bronze: "console.development.awards.accent.bronze",
  navy: "console.development.awards.accent.navy",
};

export function CertificatePreview({ c }: { c: CertificateView }) {
  const t = useT();
  return (
    <>
      <PrintStyles />
      <figure
        aria-label={t("console.development.awards.certificateAria", { title: c.title })}
        className={clsx(
          "report-print relative overflow-hidden rounded-surface border-2 bg-gradient-to-b to-transparent p-6 text-center",
          ACCENT[c.accent],
        )}
      >
        <Medal aria-hidden className="mx-auto size-8 text-muted" />
        <p className="type-label mt-2 tracking-widest text-muted uppercase">{c.academyName}</p>
        <p className="mt-3 type-h2 font-semibold">{c.title}</p>
        <p className="mt-1 type-body-lg">{c.recipientName}</p>
        <p className="mx-auto mt-3 max-w-md type-small">{c.body}</p>
        <figcaption className="type-small mt-4 text-muted">
          {c.issuedOn} · <span className="font-mono">#{c.code}</span>
        </figcaption>
      </figure>
    </>
  );
}

export function AwardsView() {
  const tr = useT();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab");
  const tab =
    rawTab === "templates" || rawTab === "trophies" || rawTab === "night" ? rawTab : "issued";
  const navigate = useNavigate();
  const holds = useHolds();
  const canIssue = holds("awards.issue");
  const canTemplate = holds("awards.manage");
  const awards = useAwards();
  const templates = useAwardTemplates();
  const ruleText = useAutoRuleText();
  const exporter = useCertificateExport();
  const [q, setQ] = useState("");
  const rows = (awards.data ?? []).filter((a) =>
    `${a.athleteName} ${a.templateName} ${a.level ?? ""} ${a.period ?? ""}`
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  return (
    <PageShell
      actions={
        tab === "templates" ? (
          canTemplate ? (
            <Button onPress={() => void navigate("templates/new")}>
              <Plus aria-hidden className="size-4" />
              {tr("console.development.awards.newTemplate")}
            </Button>
          ) : undefined
        ) : (
          <>
            {canIssue && rows.some((a) => !a.revokedAt) ? (
              <Button
                isPending={exporter.pending}
                variant="secondary"
                onPress={() =>
                  void exporter.run({
                    awardIds: rows
                      .filter((a) => !a.revokedAt)
                      .slice(0, 200)
                      .map((a) => a.id),
                  })
                }
              >
                <ArrowDownToLine aria-hidden className="size-4" />
                {tr("console.development.awards.exportPdf")}
              </Button>
            ) : null}
            {canIssue ? (
              <Button onPress={() => void navigate("issue")}>
                <Plus aria-hidden className="size-4" />
                {tr("console.development.awards.issueAward")}
              </Button>
            ) : null}
          </>
        )
      }
      description={tr("console.development.awards.description")}
      search={
        tab === "issued" || tab === "trophies"
          ? { value: q, onChange: setQ, label: tr("console.development.awards.search") }
          : undefined
      }
      title={tr("console.development.awards.title")}
      variant="list"
    >
      <div className="space-y-5">
        <KpiStrip label={tr("console.development.awards.figures")}>
          <MetricKpi
            label={tr("console.development.awards.kpiIssued")}
            value={
              awards.data
                ? awards.data.filter((a) => !a.revokedAt).length
                : awards.isPending
                  ? undefined
                  : null
            }
          />
          <MetricKpi
            label={tr("console.development.awards.kpiTemplates")}
            value={
              templates.data
                ? templates.data.filter((t) => t.active).length
                : templates.isPending
                  ? undefined
                  : null
            }
          />
          <MetricKpi
            label={tr("console.development.awards.kpiThisMonth")}
            value={
              awards.data
                ? awards.data.filter(
                    // This month is the academy's month, not UTC's (ACA-1213).
                    (a) => a.issuedAt.slice(0, 7) === academyToday().slice(0, 7),
                  ).length
                : awards.isPending
                  ? undefined
                  : null
            }
          />
          <MetricKpi
            detail={tr("console.development.awards.kpiNotShareableDetail")}
            label={tr("console.development.awards.kpiNotShareable")}
            value={
              awards.data
                ? awards.data.filter((a) => !a.share.allowed && !a.revokedAt).length
                : awards.isPending
                  ? undefined
                  : null
            }
          />
        </KpiStrip>
        <PageTabs
          ariaLabel={tr("console.development.awards.views")}
          value={tab}
          onChange={(k) => setParams(k === "issued" ? {} : { tab: String(k) }, { replace: true })}
          tabs={[
            { id: "issued", label: tr("console.development.awards.tabIssued") },
            { id: "trophies", label: tr("console.development.awards.tabTrophies") },
            { id: "night", label: tr("console.development.awards.tabNight") },
            { id: "templates", label: tr("console.development.awards.tabTemplates") },
          ]}
        >
          <PageTabs.Panel className="pt-4" id="issued">
            <PageState
              error={awards.error}
              isPending={awards.isPending}
              label={tr("console.development.awards.loadingAwards")}
              onRetry={() => void awards.refetch()}
              rows={6}
            >
              {rows.length === 0 ? (
                <Card>
                  <EmptyState
                    title={tr("console.development.awards.empty")}
                    why={tr("console.development.awards.emptyWhy")}
                  />
                </Card>
              ) : (
                <IssuedTable rows={rows} query={awards} />
              )}
            </PageState>
          </PageTabs.Panel>
          <PageTabs.Panel className="pt-4" id="trophies">
            <TrophiesPanel query={q} />
          </PageTabs.Panel>
          <PageTabs.Panel className="pt-4" id="night">
            <AwardsNightPanel />
          </PageTabs.Panel>
          <PageTabs.Panel className="pt-4" id="templates">
            <PageState
              error={templates.error}
              isPending={templates.isPending}
              label={tr("console.development.awards.loadingTemplates")}
              onRetry={() => void templates.refetch()}
            >
              {templates.data ? (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {templates.data.map((t) => (
                    <Card key={t.id} className="space-y-2 p-4">
                      <p className="flex items-center gap-2 font-semibold">
                        {t.name}
                        <Chip size="sm" variant="soft">
                          <Chip.Label>{tr(KIND_LABEL[t.kind])}</Chip.Label>
                        </Chip>
                      </p>
                      <p className="type-small text-muted">{t.description}</p>
                      <p className="type-small">
                        {t.sportKey
                          ? sport(t.sportKey).name
                          : tr("console.development.awards.anySport")}
                        {t.levels.length
                          ? tr("console.development.awards.levelsRange", {
                              count: t.levels.length,
                              first: t.levels[0],
                              last: t.levels[t.levels.length - 1],
                            })
                          : ""}
                        {t.oncePerPeriod
                          ? tr("console.development.awards.oncePerPeriodSuffix")
                          : ""}
                      </p>
                      <p className="type-small">
                        {t.autoRule ? (
                          <Chip color="accent" size="sm" variant="soft">
                            <Chip.Label>{ruleText(t.autoRule)}</Chip.Label>
                          </Chip>
                        ) : (
                          <span className="text-muted">{ruleText(null)}</span>
                        )}
                      </p>
                      <p className="type-small text-muted tabular-nums">
                        {tr("console.development.awards.issuedCount", { count: t.issuedCount })}
                      </p>
                    </Card>
                  ))}
                </div>
              ) : null}
            </PageState>
          </PageTabs.Panel>
        </PageTabs>
      </div>
    </PageShell>
  );
}

function useAwardColumns(): readonly ResourceColumn<AwardView>[] {
  const t = useT();
  return useMemo(
    () => [
      {
        id: "athlete",
        header: t("console.development.awards.colAthlete"),
        isPrimary: true,
        minWidth: 180,
        value: (r) => r.athleteName,
        cell: (r) => (
          <span className={clsx("font-semibold", r.revokedAt && "line-through")}>
            {r.athleteName}
          </span>
        ),
      },
      {
        id: "award",
        header: t("console.development.awards.colAward"),
        value: (r) => `${r.templateName}${r.level ? ` · ${r.level}` : ""}`,
        cell: (r) => (
          <span>
            {r.templateName}
            {r.level ? ` · ${r.level}` : ""}
            {r.period ? <span className="type-small block text-muted">{r.period}</span> : null}
          </span>
        ),
      },
      {
        id: "issued",
        header: t("console.development.awards.colIssued"),
        sortable: true,
        value: (r) => r.issuedAt,
        cell: (r) => (
          <span className="whitespace-nowrap">{formatDate(r.issuedAt.slice(0, 10))}</span>
        ),
      },
      {
        id: "issuedBy",
        header: t("console.development.awards.colBy"),
        value: (r) => r.issuedByName,
      },
      {
        id: "sharing",
        header: t("console.development.awards.colSharing"),
        value: (r) =>
          r.revokedAt
            ? t("console.development.awards.revoked")
            : r.share.allowed
              ? t("console.development.awards.shareable")
              : t("console.development.awards.needsConsent"),
        cell: (r) =>
          // Tone + icon + word for every sharing state (S7): revoked, shareable, needs consent.
          r.revokedAt ? (
            <StatusChip icon={Ban} label={t("console.development.awards.revoked")} tone="danger" />
          ) : r.share.allowed ? (
            <StatusChip
              icon={CircleCheck}
              label={
                r.share.minor
                  ? t("console.development.awards.firstNameOnly")
                  : t("console.development.awards.shareable")
              }
              tone="success"
            />
          ) : (
            <StatusChip
              icon={Lock}
              label={t("console.development.awards.needsConsent")}
              tone="warning"
            />
          ),
      },
    ],
    [t],
  );
}

function IssuedTable({
  rows,
  query,
}: {
  rows: readonly AwardView[];
  query: ReturnType<typeof useAwards>;
}) {
  const t = useT();
  const columns = useAwardColumns();
  const navigate = useNavigate();
  const list = {
    data: rows,
    isPending: false,
    isError: query.isError,
    error: query.error,
    isFetching: query.isFetching,
    refetch: query.refetch,
  };
  const resource = useResource<AwardView>({
    noun: "award",
    plural: "awards",
    module: "M11",
    list,
  });
  const revoke = useRevokeAward();
  // Revoke needs a reason, like the drawer; each award's own `can.revoke` decides.
  const [revoking, setRevoking] = useState<readonly AwardView[] | null>(null);
  const bulkActions: readonly BulkAction<AwardView>[] = [
    {
      id: "revoke",
      label: t("console.development.awards.revoke"),
      tone: "danger",
      onAction: (picked) => {
        const eligible = picked.filter((a) => a.can.revoke && !a.revokedAt);
        if (eligible.length === 0) notify.warning(t("console.bulk.result.none"));
        else setRevoking(eligible);
      },
    },
  ];

  return (
    <>
      <ReasonDialog
        body={t("console.development.awards.revokeBulkBody")}
        confirmLabel={t("console.development.awards.revokeAward")}
        isOpen={revoking !== null}
        reasonLabel={t("console.development.awards.revokeReasonLabel")}
        title={t("console.development.awards.revokeBulkTitle", { count: revoking?.length ?? 0 })}
        onConfirm={async (reason) => {
          if (!revoking?.length) return;
          await runBulk(t, revoking, (a) => revoke.mutateAsync({ awardId: a.id, reason }), {
            done: (count) => t("console.development.awards.revokedBulk", { count }),
          });
        }}
        onOpenChange={(o) => !o && setRevoking(null)}
      />
      <ResourceTable
        ariaLabel={t("console.development.awards.issuedAwards")}
        bulkActions={bulkActions}
        columns={columns}
        csvFilename="awards"
        empty={{
          title: t("console.empty.awards.title"),
          description: t("console.empty.awards.body"),
          illustration: "pennant-win",
        }}
        getRowId={(r) => r.id}
        resource={resource}
        onView={(a) => void navigate(a.id)}
      />
    </>
  );
}

// --- certificate drawer -------------------------------------------------------------------------

export function AwardDetailRoute() {
  const t = useT();
  const { awardId } = useParams();
  const q = useAwards();
  const revoke = useRevokeAward();
  const exporter = useCertificateExport();
  const [reason, setReason] = useState("");
  const [revoking, setRevoking] = useState(false);
  const a = q.data?.find((x) => x.id === awardId);
  return (
    <RouteDrawer kind="award" ariaLabel={t("console.development.awards.award")} size="lg">
      {q.isError ? (
        <ResourceDrawer
          cancelLabel={t("console.development.awards.close")}
          title={t("console.development.awards.award")}
        >
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : !a ? (
        <ResourceDrawer
          cancelLabel={t("console.development.awards.close")}
          title={t("console.development.awards.award")}
        >
          {q.isPending ? (
            <RowsSkeleton label={t("console.development.awards.loadingAward")} rows={5} />
          ) : (
            <EmptyState
              title={t("console.development.awards.notFound")}
              why={t("console.development.awards.notFoundWhy")}
            />
          )}
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel={t("console.development.awards.close")}
          primary={
            a.can.revoke
              ? revoking
                ? {
                    label: t("console.development.awards.revokeAward"),
                    variant: "danger",
                    isDisabled: !reason.trim(),
                    isPending: revoke.isPending,
                    onPress: () =>
                      void revoke
                        .mutateAsync({ awardId: a.id, reason })
                        .then(() => {
                          notify.success(t("console.development.awards.revokedToast"));
                          setRevoking(false);
                        })
                        .catch((e: unknown) =>
                          notify.danger(
                            e instanceof Error
                              ? e.message
                              : t("console.development.awards.revokeFailed"),
                          ),
                        ),
                  }
                : {
                    label: t("console.development.awards.revoke"),
                    variant: "danger-soft",
                    onPress: () => setRevoking(true),
                  }
              : undefined
          }
          secondary={
            !a.revokedAt && !revoking
              ? [
                  {
                    label: t("console.development.awards.downloadPdf"),
                    isPending: exporter.pending,
                    onPress: () => void exporter.run({ awardIds: [a.id] }),
                  },
                ]
              : undefined
          }
          subtitle={`${a.templateName}${a.level ? ` · ${a.level}` : ""}`}
          title={a.athleteName}
        >
          {/* A typed revoke reason: closing or navigating away asks first. Enter doesn't revoke. */}
          <RouteOverlayForm
            className="space-y-6"
            id="award-revoke"
            isDirty={revoking && reason.trim() !== ""}
            onSubmit={() => undefined}
          >
            <CertificatePreview c={a.certificate} />
            {!a.revokedAt ? (
              <div className="flex justify-end">
                <PrintCertificateButton />
              </div>
            ) : null}
            <DrawerFacts
              items={[
                {
                  label: t("console.development.awards.colIssued"),
                  value: t("console.development.awards.issuedOnBy", {
                    date: formatDate(a.issuedAt.slice(0, 10)),
                    name: a.issuedByName,
                  }),
                },
                { label: t("console.development.awards.team"), value: a.teamName ?? "—" },
                {
                  label: t("console.development.awards.colSharing"),
                  value: a.share.allowed
                    ? a.share.minor
                      ? t("console.development.awards.allowedFirstName")
                      : t("console.development.awards.allowed")
                    : (a.share.reason ?? t("console.development.awards.notAllowed")),
                },
                {
                  label: t("console.development.awards.status"),
                  value: a.revokedAt
                    ? t("console.development.awards.revokedReason", { reason: a.revokedReason })
                    : t("console.development.awards.live"),
                },
              ]}
            />
            {a.reason ? (
              <DrawerSection title={t("console.development.awards.why")}>
                <p className="type-small">{a.reason}</p>
              </DrawerSection>
            ) : null}
            {revoking ? (
              <TextField value={reason} onChange={setReason}>
                <TextArea
                  aria-label={t("console.development.awards.revokeReasonLabel")}
                  placeholder={t("console.development.awards.revokeReasonPlaceholder")}
                />
              </TextField>
            ) : null}
          </RouteOverlayForm>
        </ResourceDrawer>
      )}
    </RouteDrawer>
  );
}

// --- issue an award (drawer flow; fields + rules from @academorix/forms) --------------------------

interface IssueData {
  templates: readonly {
    id: string;
    name: string;
    levels: readonly string[];
    oncePerPeriod: boolean;
  }[];
  athletes: readonly { id: string; label: string }[];
  period: string;
  preset: string | null;
}

function useIssueFlow() {
  const tr = useT();
  return useMemo(
    () =>
      defineCreateFlow<AwardIssueValues, IssueData>({
        id: "development.award-issue",
        resource: "awards",
        tier: "drawer",
        module: "M11",
        title: tr("console.development.awards.issueAward"),
        description: tr("console.development.awards.issueDescription"),
        submitLabel: tr("console.development.awards.issueAward"),
        review: false,
        draft: false,
        initialValues: (d) => ({
          templateId: d.templates[0]?.id ?? "",
          athleteId: d.preset ?? "",
          level: "",
          period: d.period,
          reason: "",
        }),
        steps: [
          {
            id: "award",
            title: tr("console.development.awards.award"),
            fields: (d, v) =>
              awardIssueForm
                .fieldsFor({
                  templates: d.templates,
                  athletes: d.athletes,
                  selectedTemplateId: v.templateId,
                })
                .filter((f) => !f.hidden?.(v)) as unknown as readonly FormField<FormValues>[],
            validate: (v, d) => {
              const errors: Record<string, string> = {
                ...awardIssueForm.validate(v, {
                  templates: d.templates,
                  athletes: d.athletes,
                  selectedTemplateId: v.templateId,
                }),
              };
              const t = d.templates.find((x) => x.id === v.templateId);
              if (t?.levels.length && !v.level)
                errors.level = tr("console.development.awards.chooseLevel");
              if (t?.oncePerPeriod && !v.period.trim())
                errors.period = tr("console.development.awards.sayPeriod");
              return errors;
            },
          },
        ],
      }),
    [tr],
  );
}

export function IssueAwardRoute() {
  const openedAt = useNow();
  const tr = useT();
  const issueFlow = useIssueFlow();
  const templates = useAwardTemplates();
  const athletes = useAdminAthletes();
  const issue = useIssueAward();
  const [params] = useSearchParams();
  const data = useMemo((): IssueData | undefined => {
    if (!templates.data || !athletes.data) return undefined;
    return {
      templates: templates.data.filter((t) => t.active),
      athletes: athletes.data
        .filter((r) => r.athlete.status === "active")
        .map((r) => ({ id: r.athlete.id, label: `${r.athlete.firstName} ${r.athlete.lastName}` }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      period: awardPeriodOf(new Date(openedAt).toISOString()),
      preset: params.get("athlete"),
    };
  }, [openedAt, templates.data, athletes.data, params]);
  return (
    <CreateFlow
      data={data}
      flow={issueFlow}
      onSubmit={async (v: AwardIssueValues, { idempotencyKey }) => {
        const t = data!.templates.find((x) => x.id === v.templateId);
        const a = await issue.mutateAsync({
          idempotencyKey,
          templateId: v.templateId as Id<"awardTemplate">,
          athleteId: v.athleteId as Id<"athlete">,
          level: t?.levels.length ? v.level : null,
          period: t?.oncePerPeriod ? v.period : null,
          reason: v.reason || null,
        });
        notify.success(
          tr("console.development.awards.issuedToast", {
            award: a.templateName,
            name: a.athleteName,
          }),
        );
        return { to: `/development/awards/${a.id}` };
      }}
    />
  );
}

// --- new template (drawer flow) ------------------------------------------------------------------

type TemplateValues = {
  kind: string | null;
  name: string;
  description: string;
  sportKey: string | null;
  levels: string;
  oncePerPeriod: boolean;
  title: string;
  body: string;
  accent: string | null;
  autoTrigger: string | null;
  autoSessions: number | null;
  autoGrade: string;
};

function useTemplateFlow() {
  const tr = useT();
  return useMemo(
    () =>
      defineCreateFlow<TemplateValues, null>({
        id: "development.award-template",
        resource: "awards",
        tier: "drawer",
        module: "M11",
        title: tr("console.development.awards.newTemplateTitle"),
        submitLabel: tr("console.development.awards.saveTemplate"),
        review: false,
        draft: false,
        initialValues: () => ({
          kind: "custom",
          name: "",
          description: "",
          sportKey: "any",
          levels: "",
          oncePerPeriod: false,
          title: "{award}",
          body: tr("console.development.awards.defaultBody"),
          accent: "gold",
          autoTrigger: "none",
          autoSessions: 10,
          autoGrade: "",
        }),
        steps: [
          {
            id: "template",
            title: tr("console.development.awards.template"),
            fields: () => [
              {
                kind: "select",
                name: "kind",
                label: tr("console.development.awards.kind"),
                required: true,
                options: (Object.keys(KIND_LABEL) as AwardKind[]).map((k) => ({
                  id: k,
                  label: tr(KIND_LABEL[k]),
                })),
              },
              {
                kind: "text",
                name: "name",
                label: tr("console.development.awards.name"),
                required: true,
              },
              {
                kind: "textarea",
                name: "description",
                label: tr("console.development.awards.descriptionField"),
              },
              {
                kind: "select",
                name: "sportKey",
                label: tr("console.development.awards.sport"),
                options: [
                  { id: "any", label: tr("console.development.awards.anySport") },
                  ...REGISTRY_SPORTS.map((k) => ({ id: k, label: sport(k).name })),
                ],
              },
              {
                kind: "textarea",
                name: "levels",
                help: fieldHelp("awardType", "levels"),
                label: tr("console.development.awards.levels"),
                description: tr("console.development.awards.levelsHint"),
              },
              {
                kind: "switch",
                name: "oncePerPeriod",
                help: fieldHelp("awardType", "oncePerPeriod"),
                label: tr("console.development.awards.oncePerPeriod"),
              },
              {
                kind: "text",
                name: "title",
                label: tr("console.development.awards.certTitle"),
                required: true,
              },
              {
                kind: "textarea",
                name: "body",
                label: tr("console.development.awards.certText"),
                required: true,
                description: tr("console.development.awards.placeholders", {
                  list: CERTIFICATE_PLACEHOLDERS.map((p) => `{${p}}`).join(" "),
                }),
              },
              {
                kind: "select",
                name: "accent",
                label: tr("console.development.awards.accent"),
                options: (["gold", "silver", "bronze", "navy"] as const).map((a) => ({
                  id: a,
                  label: tr(ACCENT_LABEL[a]),
                })),
              },
              {
                kind: "select",
                name: "autoTrigger",
                section: tr("console.development.awards.auto.section"),
                label: tr("console.development.awards.auto.when"),
                description: tr("console.development.awards.auto.hint"),
                options: [
                  { id: "none", label: tr("console.development.awards.auto.byHand") },
                  ...(Object.keys(TRIGGER_LABEL) as AwardAutoTrigger[]).map((k) => ({
                    id: k,
                    label: tr(TRIGGER_LABEL[k]),
                  })),
                ],
              },
              {
                kind: "number",
                name: "autoSessions",
                label: tr("console.development.awards.auto.sessions"),
                min: ATTENDANCE_STREAK_MIN,
                max: ATTENDANCE_STREAK_MAX,
                required: true,
                hidden: (v) => v.autoTrigger !== "attendance_streak",
              },
              {
                kind: "text",
                name: "autoGrade",
                label: tr("console.development.awards.auto.grade"),
                description: tr("console.development.awards.auto.gradeHint"),
                hidden: (v) => v.autoTrigger !== "grade_passed",
              },
            ],
          },
        ],
      }),
    [tr],
  );
}

function autoRuleOf(v: TemplateValues): AwardAutoRule | null {
  if (v.autoTrigger === "attendance_streak")
    return { trigger: "attendance_streak", sessions: Number(v.autoSessions ?? 10) };
  if (v.autoTrigger === "goal_achieved") return { trigger: "goal_achieved" };
  if (v.autoTrigger === "grade_passed")
    return { trigger: "grade_passed", grade: v.autoGrade.trim() || null };
  return null;
}

export function AwardTemplateCreateRoute() {
  const tr = useT();
  const templateFlow = useTemplateFlow();
  const save = useSaveAwardTemplate();
  return (
    <CreateFlow
      data={null}
      flow={templateFlow}
      onSubmit={async (v: TemplateValues, { idempotencyKey }) => {
        const t = await save.mutateAsync({
          idempotencyKey,
          kind: (v.kind ?? "custom") as AwardKind,
          name: v.name,
          description: v.description,
          sportKey: v.sportKey && v.sportKey !== "any" ? (v.sportKey as never) : null,
          levels: v.levels
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean),
          oncePerPeriod: v.oncePerPeriod,
          certificate: {
            title: v.title,
            body: v.body,
            accent: (v.accent ?? "gold") as CertificateAccent,
          },
          autoRule: autoRuleOf(v),
        });
        notify.success(tr("console.development.awards.savedToast", { name: t.name }));
        return { to: "/development/awards?tab=templates" };
      }}
    />
  );
}
