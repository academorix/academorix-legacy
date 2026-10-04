import type { AwardView } from "@academorix/api";
import {
  useAdminAthletes,
  useAwards,
  useAwardTemplates,
  useIssueAward,
  useRevokeAward,
  useSaveAwardTemplate,
} from "@academorix/api/react";
import {
  AWARD_KIND_LABEL,
  awardPeriodOf,
  CERTIFICATE_PLACEHOLDERS,
  REGISTRY_SPORTS,
  sport,
  type AwardKind,
  type CertificateAccent,
  type CertificateView,
  type Id,
} from "@academorix/domain";
import { awardIssueForm, type AwardIssueValues } from "@academorix/forms/schemas";
import { Lock, Medal, Plus } from "@gravity-ui/icons";
import { Button, Card, Chip, Table, TextArea, TextField, toast } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { KpiStrip, MetricKpi } from "../analytics";
import type { FormField, FormValues } from "../crud/types";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
} from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { PageShell, PageTabs } from "../layout";
import { EmptyNote, ErrorNote, RowsSkeleton } from "../ui";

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
  gold: "from-[#c9a227]/25 border-[#c9a227]",
  silver: "from-[#9aa4ad]/25 border-[#9aa4ad]",
  bronze: "from-[#b87333]/25 border-[#b87333]",
  navy: "from-[#1f3a5f]/25 border-[#1f3a5f]",
};

export function CertificatePreview({ c }: { c: CertificateView }) {
  return (
    <figure
      aria-label={`Certificate: ${c.title}`}
      className={clsx(
        "relative overflow-hidden rounded-lg border-2 bg-gradient-to-b to-transparent p-6 text-center",
        ACCENT[c.accent],
      )}
    >
      <Medal aria-hidden className="mx-auto size-8 text-muted" />
      <p className="type-label mt-2 tracking-widest text-muted uppercase">{c.academyName}</p>
      <p className="mt-3 text-2xl font-semibold">{c.title}</p>
      <p className="mt-1 text-lg">{c.recipientName}</p>
      <p className="mx-auto mt-3 max-w-md text-sm">{c.body}</p>
      <figcaption className="type-small mt-4 text-muted">
        {c.issuedOn} · <span className="font-mono">#{c.code}</span>
      </figcaption>
    </figure>
  );
}

export function AwardsView() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "templates" ? "templates" : "issued";
  const navigate = useNavigate();
  const awards = useAwards();
  const templates = useAwardTemplates();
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
          <Button onPress={() => void navigate("templates/new")}>
            <Plus aria-hidden className="size-4" />
            New template
          </Button>
        ) : (
          <Button onPress={() => void navigate("issue")}>
            <Plus aria-hidden className="size-4" />
            Issue award
          </Button>
        )
      }
      description="Player of the month, belt gradings, swim levels and milestones — issued to athletes, kept on their profile, shareable as a certificate."
      search={tab === "issued" ? { value: q, onChange: setQ, label: "Search awards" } : undefined}
      title="Awards & certificates"
      variant="list"
    >
      <div className="space-y-5">
        <KpiStrip label="Awards & certificates figures">
          <MetricKpi
            label="Awards issued"
            value={
              awards.data
                ? awards.data.filter((a) => !a.revokedAt).length
                : awards.isPending
                  ? undefined
                  : null
            }
          />
          <MetricKpi
            label="Templates"
            value={
              templates.data
                ? templates.data.filter((t) => t.active).length
                : templates.isPending
                  ? undefined
                  : null
            }
          />
          <MetricKpi
            label="This month"
            value={
              awards.data
                ? awards.data.filter(
                    (a) => a.issuedAt.slice(0, 7) === new Date().toISOString().slice(0, 7),
                  ).length
                : awards.isPending
                  ? undefined
                  : null
            }
          />
          <MetricKpi
            detail="Minors without photo consent"
            label="Not shareable"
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
          ariaLabel="Awards views"
          value={tab}
          onChange={(k) =>
            setParams(k === "templates" ? { tab: "templates" } : {}, { replace: true })
          }
          tabs={[
            { id: "issued", label: "Issued" },
            { id: "templates", label: "Templates" },
          ]}
        >
          <PageTabs.Panel className="pt-4" id="issued">
            {awards.isError ? (
              <ErrorNote error={awards.error} onRetry={() => void awards.refetch()} />
            ) : awards.isPending ? (
              <RowsSkeleton label="Loading awards" rows={6} />
            ) : rows.length === 0 ? (
              <Card>
                <EmptyNote title="No awards yet" />
              </Card>
            ) : (
              <IssuedTable rows={rows} />
            )}
          </PageTabs.Panel>
          <PageTabs.Panel className="pt-4" id="templates">
            {templates.isError ? (
              <ErrorNote error={templates.error} />
            ) : templates.isPending ? (
              <RowsSkeleton label="Loading templates" rows={4} />
            ) : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {templates.data.map((t) => (
                  <Card key={t.id} className="space-y-2 p-4">
                    <p className="flex items-center gap-2 font-semibold">
                      {t.name}
                      <Chip size="sm" variant="soft">
                        <Chip.Label>{AWARD_KIND_LABEL[t.kind]}</Chip.Label>
                      </Chip>
                    </p>
                    <p className="type-small text-muted">{t.description}</p>
                    <p className="type-small">
                      {t.sportKey ? sport(t.sportKey).name : "Any sport"}
                      {t.levels.length
                        ? ` · ${t.levels.length} levels (${t.levels[0]} → ${t.levels[t.levels.length - 1]})`
                        : ""}
                      {t.oncePerPeriod ? " · once per period" : ""}
                    </p>
                    <p className="type-small text-muted tabular-nums">{t.issuedCount} issued</p>
                  </Card>
                ))}
              </div>
            )}
          </PageTabs.Panel>
        </PageTabs>
      </div>
    </PageShell>
  );
}

function IssuedTable({ rows }: { rows: readonly AwardView[] }) {
  const navigate = useNavigate();
  return (
    <Table>
      <Table.ScrollContainer>
        <Table.Content
          aria-label="Issued awards"
          className="min-w-[720px]"
          onRowAction={(k) => void navigate(String(k))}
        >
          <Table.Header>
            <Table.Column isRowHeader>Athlete</Table.Column>
            <Table.Column>Award</Table.Column>
            <Table.Column>Issued</Table.Column>
            <Table.Column>By</Table.Column>
            <Table.Column>Sharing</Table.Column>
          </Table.Header>
          <Table.Body>
            {rows.map((a) => (
              <Table.Row key={a.id} id={a.id}>
                <Table.Cell>
                  <span className={clsx("font-semibold", a.revokedAt && "line-through")}>
                    {a.athleteName}
                  </span>
                  <span className="type-small block text-muted">{a.teamName ?? ""}</span>
                </Table.Cell>
                <Table.Cell>
                  {a.templateName}
                  {a.level ? ` · ${a.level}` : ""}
                  {a.period ? (
                    <span className="type-small block text-muted">{a.period}</span>
                  ) : null}
                </Table.Cell>
                <Table.Cell>{formatDate(a.issuedAt.slice(0, 10))}</Table.Cell>
                <Table.Cell>{a.issuedByName}</Table.Cell>
                <Table.Cell>
                  {a.revokedAt ? (
                    <Chip color="danger" size="sm" variant="soft">
                      <Chip.Label>Revoked</Chip.Label>
                    </Chip>
                  ) : a.share.allowed ? (
                    <Chip color="success" size="sm" variant="soft">
                      <Chip.Label>{a.share.minor ? "First name only" : "Shareable"}</Chip.Label>
                    </Chip>
                  ) : (
                    <Chip color="warning" size="sm" variant="soft">
                      <Lock aria-hidden className="size-3" />
                      <Chip.Label>Needs consent</Chip.Label>
                    </Chip>
                  )}
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}

// --- certificate drawer -------------------------------------------------------------------------

export function AwardDetailRoute() {
  const { awardId } = useParams();
  const q = useAwards();
  const revoke = useRevokeAward();
  const [reason, setReason] = useState("");
  const [revoking, setRevoking] = useState(false);
  const a = q.data?.find((x) => x.id === awardId);
  return (
    <RouteDrawer ariaLabel="Award" size="lg">
      {q.isError ? (
        <ResourceDrawer cancelLabel="Close" title="Award">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : !a ? (
        <ResourceDrawer cancelLabel="Close" title="Award">
          {q.isPending ? (
            <RowsSkeleton label="Loading award" rows={5} />
          ) : (
            <EmptyNote title="Award not found" />
          )}
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel="Close"
          primary={
            a.can.revoke
              ? revoking
                ? {
                    label: "Revoke award",
                    variant: "danger",
                    isDisabled: !reason.trim(),
                    isPending: revoke.isPending,
                    onPress: () =>
                      void revoke
                        .mutateAsync({ awardId: a.id, reason })
                        .then(() => {
                          toast.success("Award revoked");
                          setRevoking(false);
                        })
                        .catch((e: unknown) =>
                          toast.danger(e instanceof Error ? e.message : "Couldn't revoke"),
                        ),
                  }
                : { label: "Revoke…", variant: "danger-soft", onPress: () => setRevoking(true) }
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
            <DrawerFacts
              items={[
                {
                  label: "Issued",
                  value: `${formatDate(a.issuedAt.slice(0, 10))} by ${a.issuedByName}`,
                },
                { label: "Team", value: a.teamName ?? "—" },
                {
                  label: "Sharing",
                  value: a.share.allowed
                    ? a.share.minor
                      ? "Allowed — first name only"
                      : "Allowed"
                    : (a.share.reason ?? "Not allowed"),
                },
                {
                  label: "Status",
                  value: a.revokedAt ? `Revoked — ${a.revokedReason}` : "Live on the profile",
                },
              ]}
            />
            {a.reason ? (
              <DrawerSection title="Why">
                <p className="text-sm">{a.reason}</p>
              </DrawerSection>
            ) : null}
            {revoking ? (
              <TextField value={reason} onChange={setReason}>
                <TextArea
                  aria-label="Reason for revoking"
                  placeholder="Why is this award being revoked?"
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

const issueFlow = defineCreateFlow<AwardIssueValues, IssueData>({
  id: "development.award-issue",
  resource: "awards",
  tier: "drawer",
  module: "M11",
  title: "Issue award",
  description: "The award appears on the athlete's profile and in the family app.",
  submitLabel: "Issue award",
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
      title: "Award",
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
        if (t?.levels.length && !v.level) errors.level = "Choose a level";
        if (t?.oncePerPeriod && !v.period.trim()) errors.period = "Say which period";
        return errors;
      },
    },
  ],
});

export function IssueAwardRoute() {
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
      period: awardPeriodOf(new Date().toISOString()),
      preset: params.get("athlete"),
    };
  }, [templates.data, athletes.data, params]);
  return (
    <CreateFlow
      data={data}
      flow={issueFlow}
      onSubmit={async (v: AwardIssueValues) => {
        const t = data!.templates.find((x) => x.id === v.templateId);
        const a = await issue.mutateAsync({
          templateId: v.templateId as Id<"awardTemplate">,
          athleteId: v.athleteId as Id<"athlete">,
          level: t?.levels.length ? v.level : null,
          period: t?.oncePerPeriod ? v.period : null,
          reason: v.reason || null,
        });
        toast.success(`${a.templateName} issued to ${a.athleteName}`);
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
};

const templateFlow = defineCreateFlow<TemplateValues, null>({
  id: "development.award-template",
  resource: "awards",
  tier: "drawer",
  module: "M11",
  title: "New award template",
  submitLabel: "Save template",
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
    body: "Awarded to {name} at {academy} on {date}.",
    accent: "gold",
  }),
  steps: [
    {
      id: "template",
      title: "Template",
      fields: () => [
        {
          kind: "select",
          name: "kind",
          label: "Kind",
          required: true,
          options: (Object.keys(AWARD_KIND_LABEL) as AwardKind[]).map((k) => ({
            id: k,
            label: AWARD_KIND_LABEL[k],
          })),
        },
        { kind: "text", name: "name", label: "Name", required: true },
        { kind: "textarea", name: "description", label: "Description" },
        {
          kind: "select",
          name: "sportKey",
          label: "Sport",
          options: [
            { id: "any", label: "Any sport" },
            ...REGISTRY_SPORTS.map((k) => ({ id: k, label: sport(k).name })),
          ],
        },
        {
          kind: "textarea",
          name: "levels",
          label: "Levels (one per line, lowest first)",
          description: "Leave empty for an award without levels.",
        },
        {
          kind: "switch",
          name: "oncePerPeriod",
          label: "Once per athlete per period (e.g. monthly)",
        },
        { kind: "text", name: "title", label: "Certificate title", required: true },
        {
          kind: "textarea",
          name: "body",
          label: "Certificate text",
          required: true,
          description: `Placeholders: ${CERTIFICATE_PLACEHOLDERS.map((p) => `{${p}}`).join(" ")}`,
        },
        {
          kind: "select",
          name: "accent",
          label: "Accent",
          options: (["gold", "silver", "bronze", "navy"] as const).map((a) => ({
            id: a,
            label: a[0]!.toUpperCase() + a.slice(1),
          })),
        },
      ],
    },
  ],
});

export function AwardTemplateCreateRoute() {
  const save = useSaveAwardTemplate();
  return (
    <CreateFlow
      data={null}
      flow={templateFlow}
      onSubmit={async (v: TemplateValues) => {
        const t = await save.mutateAsync({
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
        });
        toast.success(`${t.name} saved`);
        return { to: "/development/awards?tab=templates" };
      }}
    />
  );
}
