import type { CredentialBoard, CredentialCell, CredentialRow } from "@academorix/api";
import { useCredentialBoard, useSaveCredential } from "@academorix/api/react";
import {
  CREDENTIAL_LABELS,
  REQUIRED_CREDENTIALS,
  type CredentialKind,
  type Id,
} from "@academorix/domain";
import { CircleExclamation } from "@gravity-ui/icons";
import { Button, Card, Table, toast } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { KpiStrip, MetricKpi } from "../analytics";
import { ResourcePageHeader } from "../crud";
import { FilterSelect, ALL } from "../filters";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { STAFF_TITLE } from "../labels";
import { EmptyNote, ErrorNote, RowsSkeleton } from "../ui";
import { CREDENTIAL_STATUS_LABEL, CredentialChip, VerifiedBadge } from "./kit";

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
  onRenew: () => void;
}) {
  const status = cell?.status ?? "missing";
  const action = status === "missing" ? "Add" : status === "valid" ? "Update" : "Renew";
  return (
    <span className="flex flex-col items-start gap-1">
      <CredentialChip status={status} />
      {cell?.expiresOn ? (
        <span className="type-small text-muted">
          {status === "expired" ? "Expired" : "Expires"} {formatDate(cell.expiresOn)}
        </span>
      ) : null}
      {cell?.referenceLast4 ? (
        <span className="type-small font-mono text-muted">…{cell.referenceLast4}</span>
      ) : null}
      {status !== "valid" ? (
        <Button
          aria-label={`${action} ${CREDENTIAL_LABELS[cell?.kind ?? "background_check"]} for ${row.name}`}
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
  const q = useCredentialBoard();
  const navigate = useNavigate();
  const [status, setStatus] = useState(ALL);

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
        description={`Everyone working with children needs a valid ${REQUIRED_CREDENTIALS.map((k) =>
          CREDENTIAL_LABELS[k].toLowerCase(),
        ).join(", ")}. An expired or missing one blocks assignment to teams and sessions.`}
        module="M11"
        primary={{ label: "Add credential", onPress: () => void navigate("new"), module: "M11" }}
        status="live"
        title="Staff credentials"
      />
      <KpiStrip label="Credential totals">
        <MetricKpi
          isActive={status === ALL}
          label="Staff"
          value={q.data ? q.data.rows.length : q.isError ? null : undefined}
          onPress={() => setStatus(ALL)}
        />
        <MetricKpi
          isActive={status === "verified"}
          label="Verified coaches"
          value={q.data ? q.data.counts.verified : q.isError ? null : undefined}
          onPress={() => toggle("verified")}
        />
        <MetricKpi
          detail={q.data?.counts.expiring ? "Renew within 30 days" : undefined}
          isActive={status === "expiring"}
          label="Expiring soon"
          tone={q.data?.counts.expiring ? "warning" : undefined}
          value={q.data ? q.data.counts.expiring : q.isError ? null : undefined}
          onPress={() => toggle("expiring")}
        />
        <MetricKpi
          detail={q.data?.counts.blocked ? "Can't be assigned" : undefined}
          isActive={status === "blocked"}
          label="Not verified"
          tone={q.data?.counts.blocked ? "danger" : undefined}
          value={q.data ? q.data.counts.blocked : q.isError ? null : undefined}
          onPress={() => toggle("blocked")}
        />
      </KpiStrip>
      <div className="flex flex-wrap items-end gap-3">
        <FilterSelect
          allLabel="Everyone"
          label="Show"
          options={[
            { id: "verified", label: "Verified coaches" },
            { id: "blocked", label: "Blocked from assignment" },
            ...(["expiring", "expired", "missing", "unverified"] as const).map((s) => ({
              id: s,
              label: `Has ${CREDENTIAL_STATUS_LABEL[s].toLowerCase()} credential`,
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
          <RowsSkeleton label="Loading credentials" rows={6} />
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyNote title="No staff match this filter" />
        </Card>
      ) : (
        <Board board={q.data} rows={rows} onRenew={renew} />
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
  onRenew: (staffId: string, kind?: CredentialKind) => void;
}) {
  return (
    <Table>
      <Table.ScrollContainer>
        <Table.Content aria-label="Staff credentials" className="min-w-[900px]">
          <Table.Header>
            <Table.Column isRowHeader>Staff member</Table.Column>
            {board.kinds.map((k) => (
              <Table.Column key={k}>
                {CREDENTIAL_LABELS[k]}
                {REQUIRED_CREDENTIALS.includes(k) ? (
                  <span className="sr-only"> (required)</span>
                ) : (
                  <span className="type-small ms-1 font-normal text-muted">optional</span>
                )}
              </Table.Column>
            ))}
          </Table.Header>
          <Table.Body>
            {rows.map((r) => (
              <Table.Row key={r.staffId} id={r.staffId}>
                <Table.Cell>
                  <span className="flex min-w-48 flex-col items-start gap-1">
                    <span className="font-semibold">{r.name}</span>
                    <span className="type-small text-muted">
                      {STAFF_TITLE[r.title as keyof typeof STAFF_TITLE] ?? r.title}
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
                </Table.Cell>
                {board.kinds.map((k) => (
                  <Table.Cell key={k}>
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
                      onRenew={() => onRenew(r.staffId, k)}
                    />
                  </Table.Cell>
                ))}
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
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

const credentialFlow = defineCreateFlow<CredentialValues, CredentialFlowData>({
  id: "safety.credential",
  resource: "safety-credentials",
  tier: "drawer",
  module: "M11",
  title: "Add credential",
  description:
    "Record a check or certificate. Only the last 4 characters of its reference are stored here — the full number stays in the document store.",
  submitLabel: "Save credential",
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
      title: "Credential",
      fields: (d) => [
        {
          kind: "select",
          name: "staffId",
          label: "Staff member",
          required: true,
          options: d.board.rows.map((r) => ({
            id: r.staffId,
            label: `${r.name} · ${STAFF_TITLE[r.title as keyof typeof STAFF_TITLE] ?? r.title}`,
          })),
        },
        {
          kind: "select",
          name: "kind",
          label: "Credential",
          required: true,
          options: d.board.kinds.map((k) => ({ id: k, label: CREDENTIAL_LABELS[k] })),
        },
        {
          kind: "text",
          name: "issuer",
          label: "Issuer",
          required: true,
          placeholder: "e.g. Red Crescent",
        },
        {
          kind: "text",
          name: "referenceLast4",
          label: "Reference (last 4 only)",
          description: "Optional. Letters and digits.",
          validate: (v) =>
            typeof v === "string" && v !== "" && !/^[A-Za-z0-9]{4}$/.test(v)
              ? "Enter exactly the last 4 characters"
              : null,
        },
        { kind: "date", name: "issuedOn", label: "Issued on", required: true },
        {
          kind: "date",
          name: "expiresOn",
          label: "Expires on",
          required: true,
          validate: (v, values) =>
            typeof v === "string" && typeof values.issuedOn === "string" && v <= values.issuedOn
              ? "The expiry must be after the issue date"
              : null,
        },
      ],
    },
  ],
});

export function CredentialCreateRoute() {
  const q = useCredentialBoard();
  const save = useSaveCredential();
  const [params] = useSearchParams();
  const staff = params.get("staff");
  const kind = params.get("kind");
  const data = useMemo(
    () => (q.data ? { board: q.data, staff, kind } : undefined),
    [q.data, staff, kind],
  );
  return (
    <CreateFlow
      data={data}
      flow={credentialFlow}
      onSubmit={async (v) => {
        const row = await save.mutateAsync({
          staffId: v.staffId as Id<"staff">,
          kind: v.kind as CredentialKind,
          issuer: v.issuer.trim(),
          referenceLast4: v.referenceLast4.trim() || null,
          issuedOn: v.issuedOn!,
          expiresOn: v.expiresOn!,
        });
        toast.success(`${CREDENTIAL_LABELS[v.kind as CredentialKind]} saved for ${row.name}`, {
          description: row.verified ? "Verified coach" : (row.assignmentBlocked ?? undefined),
        });
        return { to: "/health/credentials" };
      }}
    />
  );
}
