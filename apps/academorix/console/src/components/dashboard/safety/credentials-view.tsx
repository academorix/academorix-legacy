import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { SummaryTable, type SummaryColumn } from "@/components/platform/summary-table";
import type { CredentialBoard, CredentialCell, CredentialRow } from "@academorix/api";
import { useCredentialBoard, useSaveCredential } from "@academorix/api/react";
import { REQUIRED_CREDENTIALS, type CredentialKind, type Id } from "@academorix/domain";
import { useScopeLabel, useScopeLevels } from "@academorix/tenancy";
import { CircleExclamation } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { KpiStrip, MetricKpi } from "../analytics";
import { useAllowed } from "../athletes/use-allowed";
import { ResourcePageHeader } from "../crud";
import { FilterSelect, ALL } from "../filters";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { ErrorNote, RowsSkeleton } from "../ui";
import { CredentialChip, useSafetyLabels, VerifiedBadge } from "./kit";
import { credentialScopeLine } from "./credentials-scope";
import { fieldHelp } from "../help/registry";

type Translate = ReturnType<typeof useT>;

/*
 * Staff credentials (the "Verified coach" board):
 *   /health/credentials        staff × credential kinds, with status chips and expiry
 *   /health/credentials/new    add or renew a credential (drawer flow; `?staff=&kind=` presets)
 * An expired or missing required credential blocks assignment to teams and sessions.
 */

function CellView({
  cell,
  row,
  onRenew,
}: {
  cell: CredentialCell | undefined;
  row: CredentialRow;
  onRenew?: () => void;
}) {
  const t = useT();
  const labels = useSafetyLabels();
  const status = cell?.status ?? "missing";
  const action =
    status === "missing"
      ? t("console.care.safety.credentials.add")
      : status === "valid"
        ? t("console.care.safety.credentials.update")
        : t("console.care.safety.credentials.renew");
  return (
    <span className="flex flex-col items-start gap-1">
      <CredentialChip status={status} />
      {cell?.expiresOn ? (
        <span className="type-small text-muted">
          {status === "expired"
            ? t("console.care.safety.credentials.expiredOn", { date: formatDate(cell.expiresOn) })
            : t("console.care.safety.credentials.expiresOn", { date: formatDate(cell.expiresOn) })}
        </span>
      ) : null}
      {cell?.referenceLast4 ? (
        <span className="type-small font-mono text-muted">…{cell.referenceLast4}</span>
      ) : null}
      {status !== "valid" && onRenew ? (
        <Button
          aria-label={t("console.care.safety.credentials.actionFor", {
            action,
            credential: labels.credentialKind(cell?.kind ?? "background_check"),
            name: row.name,
          })}
          className="-ms-2"
          size="sm"
          variant="ghost"
          onPress={onRenew}
        >
          {action}
        </Button>
      ) : null}
    </span>
  );
}

export function CredentialsView() {
  const t = useT();
  const labels = useSafetyLabels();
  const q = useCredentialBoard();
  const navigate = useNavigate();
  const canManage = useAllowed("safety-credentials", "create");
  const scopeLabel = useScopeLabel();
  const { scopes } = useScopeLevels();
  const [status, setStatus] = useState(ALL);
  // The server says the level the rows are narrowed at (ACA-3192): academy, node or team; the
  // node's level is named from the academy's own tree.
  const scopeLine = credentialScopeLine(
    q.data,
    t,
    scopeLabel,
    (path) => scopes.find((n) => n.path === path)?.type ?? null,
  );

  const rows = useMemo(() => {
    const all = q.data?.rows ?? [];
    if (status === ALL) return all;
    if (status === "blocked") return all.filter((r) => r.assignmentBlocked);
    if (status === "verified") return all.filter((r) => r.verified);
    return all.filter((r) => r.credentials.some((c) => c.status === status));
  }, [q.data, status]);

  const toggle = (next: string) => setStatus((cur) => (cur === next ? ALL : next));

  const renew = (staffId: string, kind?: CredentialKind) => {
    const p = new URLSearchParams({ staff: staffId });
    if (kind) p.set("kind", kind);
    void navigate(`new?${p.toString()}`);
  };

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={q.data?.rows.length}
        description={t("console.care.safety.credentials.description", {
          credentials: REQUIRED_CREDENTIALS.map((k) => labels.credentialKind(k).toLowerCase()).join(
            ", ",
          ),
        })}
        module="M11"
        primary={
          canManage
            ? {
                label: t("console.care.safety.credentials.addCredential"),
                onPress: () => void navigate("new"),
                module: "M11",
              }
            : undefined
        }
        status="live"
        title={t("console.care.safety.credentials.title")}
      />
      {scopeLine ? <p className="type-small text-muted">{scopeLine}</p> : null}
      <KpiStrip label={t("console.care.safety.credentials.totals")}>
        <MetricKpi
          isActive={status === ALL}
          label={t("console.care.safety.credentials.staff")}
          value={q.data ? q.data.rows.length : q.isError ? null : undefined}
          onPress={() => setStatus(ALL)}
        />
        <MetricKpi
          isActive={status === "verified"}
          label={t("console.care.safety.credentials.verifiedCoaches")}
          value={q.data ? q.data.counts.verified : q.isError ? null : undefined}
          onPress={() => toggle("verified")}
        />
        <MetricKpi
          detail={
            q.data?.counts.expiring ? t("console.care.safety.credentials.renewWithin30") : undefined
          }
          isActive={status === "expiring"}
          label={t("console.care.safety.credentials.expiringSoon")}
          tone={q.data?.counts.expiring ? "warning" : undefined}
          value={q.data ? q.data.counts.expiring : q.isError ? null : undefined}
          onPress={() => toggle("expiring")}
        />
        <MetricKpi
          detail={
            q.data?.counts.blocked ? t("console.care.safety.credentials.cantAssign") : undefined
          }
          isActive={status === "blocked"}
          label={t("console.care.safety.credentials.notVerified")}
          tone={q.data?.counts.blocked ? "danger" : undefined}
          value={q.data ? q.data.counts.blocked : q.isError ? null : undefined}
          onPress={() => toggle("blocked")}
        />
      </KpiStrip>
      <div className="flex flex-wrap items-end gap-3">
        <FilterSelect
          allLabel={t("console.care.safety.credentials.everyone")}
          label={t("console.care.safety.credentials.show")}
          options={[
            { id: "verified", label: t("console.care.safety.credentials.verifiedCoaches") },
            { id: "blocked", label: t("console.care.safety.credentials.blocked") },
            ...(["expiring", "expired", "missing", "unverified"] as const).map((s) => ({
              id: s,
              label: t("console.care.safety.credentials.hasStatus", {
                status: labels.credentialStatus(s).toLowerCase(),
              }),
            })),
          ]}
          value={status}
          onChange={setStatus}
        />
      </div>
      {q.isError ? (
        <Card>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Card>
      ) : q.isPending ? (
        <Card className="p-4">
          <RowsSkeleton label={t("console.care.safety.credentials.loading")} rows={6} />
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            title={t("console.care.safety.credentials.noMatch")}
            why={t("console.care.safety.credentials.noMatchWhy")}
          />
        </Card>
      ) : (
        <Board board={q.data} rows={rows} onRenew={canManage ? renew : undefined} />
      )}
    </div>
  );
}

function Board({
  board,
  rows,
  onRenew,
}: {
  board: CredentialBoard;
  rows: readonly CredentialRow[];
  onRenew?: (staffId: string, kind?: CredentialKind) => void;
}) {
  const t = useT();
  const labels = useSafetyLabels();
  // Build columns: staff member + one per credential kind
  const columns: SummaryColumn<CredentialRow>[] = useMemo(() => {
    const cols: SummaryColumn<CredentialRow>[] = [
      {
        id: "staff",
        header: t("console.care.safety.credentials.staffMember"),
        cell: (r) => (
          <span className="flex min-w-48 flex-col items-start gap-1">
            <span className="font-semibold">{r.name}</span>
            <span className="type-small text-muted">
              {t.dynamic(`console.labels.staffTitle.${r.title}`, r.title)}
              {r.teams.length ? ` · ${r.teams.join(", ")}` : ""}
            </span>
            {r.verified ? <VerifiedBadge /> : null}
            {r.assignmentBlocked ? (
              <span className="type-small flex items-start gap-1 text-danger" role="note">
                <CircleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {r.assignmentBlocked}
              </span>
            ) : null}
          </span>
        ),
      },
      ...board.kinds.map((k): SummaryColumn<CredentialRow> => ({
        id: k,
        header: (
          <>
            {labels.credentialKind(k)}
            {REQUIRED_CREDENTIALS.includes(k) ? (
              <span className="sr-only"> {t("console.care.safety.credentials.required")}</span>
            ) : (
              <span className="type-small ms-1 font-normal text-muted">
                {t("console.care.safety.credentials.optional")}
              </span>
            )}
          </>
        ),
        cell: (r) => (
          <CellView
            cell={
              r.credentials.find((c) => c.kind === k) ?? {
                kind: k,
                status: "missing",
                expiresOn: null,
                issuer: null,
                referenceLast4: null,
              }
            }
            row={r}
            onRenew={onRenew ? () => onRenew(r.staffId, k) : undefined}
          />
        ),
      })),
    ];
    return cols;
  }, [board.kinds, onRenew, t, labels]);

  return (
    <SummaryTable
      caption={t("console.care.safety.credentials.title")}
      columns={columns}
      rows={rows}
      getRowId={(r) => r.staffId}
      minWidth={900}
    />
  );
}

// --- add / renew ------------------------------------------------------------------------------

type CredentialValues = {
  staffId: string | null;
  kind: string | null;
  issuer: string;
  referenceLast4: string;
  issuedOn: string | null;
  expiresOn: string | null;
};

interface CredentialFlowData {
  board: CredentialBoard;
  staff: string | null;
  kind: string | null;
}

const credentialFlow = (t: Translate, labels: ReturnType<typeof useSafetyLabels>) =>
  defineCreateFlow<CredentialValues, CredentialFlowData>({
    id: "safety.credential",
    resource: "safety-credentials",
    tier: "drawer",
    module: "M11",
    title: t("console.care.safety.credentials.addCredential"),
    description: t("console.care.safety.credentials.flowDescription"),
    submitLabel: t("console.care.safety.credentials.saveCredential"),
    review: false,
    draft: false,
    initialValues: (d) => ({
      staffId: d.staff,
      kind: d.kind,
      issuer: "",
      referenceLast4: "",
      issuedOn: null,
      expiresOn: null,
    }),
    steps: [
      {
        id: "credential",
        title: t("console.care.safety.credentials.credential"),
        fields: (d) => [
          {
            kind: "select",
            name: "staffId",
            label: t("console.care.safety.credentials.staffMember"),
            required: true,
            options: d.board.rows.map((r) => ({
              id: r.staffId,
              label: `${r.name} · ${t.dynamic(`console.labels.staffTitle.${r.title}`, r.title)}`,
            })),
          },
          {
            kind: "select",
            name: "kind",
            label: t("console.care.safety.credentials.credential"),
            required: true,
            options: d.board.kinds.map((k) => ({ id: k, label: labels.credentialKind(k) })),
          },
          {
            kind: "text",
            name: "issuer",
            label: t("console.care.safety.credentials.issuer"),
            required: true,
            placeholder: t("console.care.safety.credentials.issuerPlaceholder"),
          },
          {
            kind: "text",
            name: "referenceLast4",
            help: fieldHelp("credential", "referenceLast4"),
            label: t("console.care.safety.credentials.reference"),
            description: t("console.care.safety.credentials.referenceHint"),
            validate: (v) =>
              typeof v === "string" && v !== "" && !/^[A-Za-z0-9]{4}$/.test(v)
                ? t("console.care.safety.credentials.referenceError")
                : null,
          },
          {
            kind: "date",
            name: "issuedOn",
            label: t("console.care.safety.credentials.issuedOn"),
            required: true,
          },
          {
            kind: "date",
            name: "expiresOn",
            help: fieldHelp("credential", "expiresOn"),
            label: t("console.care.safety.credentials.expiresOnField"),
            required: true,
            validate: (v, values) =>
              typeof v === "string" && typeof values.issuedOn === "string" && v <= values.issuedOn
                ? t("console.care.safety.credentials.expiryError")
                : null,
          },
        ],
      },
    ],
  });

export function CredentialCreateRoute() {
  const [params] = useSearchParams();
  return (
    <CredentialFlow
      done="/health/credentials"
      kind={params.get("kind")}
      staff={params.get("staff")}
    />
  );
}

/** Add a credential from a staff profile (/staff/:id/certifications/new) — back to the profile. */
export function StaffCredentialRoute() {
  const { id } = useParams();
  return <CredentialFlow done={null} kind={null} staff={id ?? null} />;
}

function CredentialFlow({
  staff,
  kind,
  done,
}: {
  staff: string | null;
  kind: string | null;
  /** Where to land after saving; null = back to the parent route. */
  done: string | null;
}) {
  const t = useT();
  const labels = useSafetyLabels();
  const flow = useMemo(() => credentialFlow(t, labels), [t, labels]);
  const q = useCredentialBoard();
  const save = useSaveCredential();
  const data = useMemo(
    () => (q.data ? { board: q.data, staff, kind } : undefined),
    [q.data, staff, kind],
  );
  return (
    <CreateFlow
      data={data}
      flow={flow}
      onSubmit={async (v, { idempotencyKey }) => {
        const row = await save.mutateAsync({
          idempotencyKey,
          staffId: v.staffId as Id<"staff">,
          kind: v.kind as CredentialKind,
          issuer: v.issuer.trim(),
          referenceLast4: v.referenceLast4.trim() || null,
          issuedOn: v.issuedOn!,
          expiresOn: v.expiresOn!,
        });
        notify.success(
          t("console.care.safety.credentials.savedFor", {
            credential: labels.credentialKind(v.kind as CredentialKind),
            name: row.name,
          }),
          {
            description: row.verified
              ? t("console.care.safety.kit.verifiedCoach")
              : (row.assignmentBlocked ?? undefined),
          },
        );
        return done ? { to: done } : undefined;
      }}
    />
  );
}
