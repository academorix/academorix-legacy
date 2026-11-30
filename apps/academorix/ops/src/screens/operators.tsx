import {
  OPERATOR_CAPABILITIES,
  type OperatorCapability,
  type OperatorRosterEntry,
} from "@academorix/api";
import {
  useInviteOperator,
  useOperatorRoster,
  useRemoveOperatorRoster,
  useSetOperatorRoster,
} from "@academorix/api/react";
import { CircleCheck, PersonPlus } from "@gravity-ui/icons";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  AlertDialog,
  Button,
  Checkbox,
  CheckboxGroup,
  Description,
  FieldError,
  Input,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { nextChoices } from "@/functions/choice.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  operatorInviteInput,
  operatorInviteProblems,
  type OperatorInviteField,
} from "@/functions/operator-invite.function";
import { ActionError, LoadError, Loading, PageHeader, ReasonDialog } from "@/components/ui";

/*
 * Operators (ACA-505, roster `roster` only; the server answers `not_found` to anyone else).
 * Operator roles are least-privilege capabilities on the roster — none implies another — and
 * every change takes a reason and a fresh second factor. Each capability is a checkbox with the
 * one line of what it carries; the roster's changes are in Change history (the operator trail).
 *
 * "Add operator" invites by work email and name (support `inviteOperator`, ACA-2432): the account
 * is made if the address has none and joins the roster "invited" for 7 days, in which the person
 * opens Ops, signs in with the code emailed to them and sets up a second step. "Change" edits an
 * existing operator's capabilities.
 */

type Edit =
  | { kind: "add" }
  | { kind: "edit"; op: OperatorRosterEntry }
  | { kind: "remove"; op: OperatorRosterEntry };

type I18n = ReturnType<typeof useI18n>;

/** The grid's columns. A module-level function, not a component's local: its cells are not components defined during render. */
function rosterColumns({
  t,
  format,
  cap,
  setEdit,
}: Pick<I18n, "t" | "format"> & {
  cap: (c: string) => string;
  setEdit: (e: Edit) => void;
}): DataGridColumn<OperatorRosterEntry>[] {
  return [
    {
      id: "name",
      header: t("ops.operators.col.name"),
      isRowHeader: true,
      cell: (o) => (
        <div>
          <p className="font-medium">
            {o.name || "—"}
            {o.you ? (
              <span className="ms-2 text-xs text-muted">{t("ops.operators.you")}</span>
            ) : null}
          </p>
          <code className="text-xs text-muted" dir="ltr">
            {o.userId}
          </code>
        </div>
      ),
    },
    {
      id: "caps",
      header: t("ops.operators.col.capabilities"),
      cell: (o) => o.capabilities.map(cap).join(", "),
    },
    { id: "added", header: t("ops.operators.col.added"), cell: (o) => format.date(o.addedAt) },
    {
      id: "actions",
      header: t("ops.tenants.col.actions"),
      align: "end",
      cell: (o) => (
        <div className="flex justify-end gap-1">
          <Button
            aria-label={t("ops.operators.editOf", { name: o.name || o.userId })}
            size="sm"
            variant="secondary"
            onPress={() => setEdit({ kind: "edit", op: o })}
          >
            {t("ops.operators.edit")}
          </Button>
          {o.you ? null : (
            <Button
              aria-label={t("ops.operators.removeOf", { name: o.name || o.userId })}
              size="sm"
              variant="danger-soft"
              onPress={() => setEdit({ kind: "remove", op: o })}
            >
              {t("ops.operators.remove")}
            </Button>
          )}
        </div>
      ),
    },
  ];
}

export function OperatorsScreen() {
  const { t, format } = useI18n();
  const q = useOperatorRoster();
  const [edit, setEdit] = useState<Edit | null>(null);
  const cap = (c: string) => t(`ops.operators.cap.${c as OperatorCapability}`);

  const columns = rosterColumns({ t, format, cap, setEdit });

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <Button size="sm" variant="primary" onPress={() => setEdit({ kind: "add" })}>
            {t("ops.operators.add")}
          </Button>
        }
        description={t("ops.operators.note")}
        title={t("ops.operators.title")}
      />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : (
        <OpsGrid<OperatorRosterEntry>
          aria-label={t("ops.operators.title")}
          columns={columns}
          contentClassName="min-w-[720px]"
          data={[...q.data]}
          getRowId={(o) => o.userId}
        />
      )}
      {edit ? <RosterDialog edit={edit} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}

const knownCaps = (caps: readonly string[] | undefined): OperatorCapability[] =>
  (caps?.filter((c) => (OPERATOR_CAPABILITIES as readonly string[]).includes(c)) as
    | OperatorCapability[]
    | undefined) ?? ["support"];

function RosterDialog({ edit, onClose }: { edit: Edit; onClose: () => void }) {
  const { t } = useI18n();
  const set = useSetOperatorRoster();
  const remove = useRemoveOperatorRoster();
  const [caps, setCaps] = useState<OperatorCapability[]>(() =>
    knownCaps(edit.kind === "add" ? undefined : edit.op.capabilities),
  );
  if (edit.kind === "add") return <InviteOperatorDialog onClose={onClose} />;
  if (edit.kind === "remove")
    return (
      <ReasonDialog
        body={t("ops.operators.removeBody")}
        confirmLabel={t("ops.operators.remove")}
        danger
        error={remove.error}
        isOpen
        isPending={remove.isPending}
        title={t("ops.operators.removeOf", { name: edit.op.name || edit.op.userId })}
        onClose={onClose}
        onConfirm={(reason) =>
          remove.mutate({ userId: edit.op.userId, reason }, { onSuccess: onClose })
        }
      />
    );
  const op = edit.op;
  return (
    <ReasonDialog
      body={t("ops.operators.dialogBody")}
      canConfirm={caps.length > 0}
      confirmLabel={t("ops.flags.save")}
      error={set.error}
      isOpen
      isPending={set.isPending}
      title={t("ops.operators.editOf", { name: op.name || op.userId })}
      onClose={onClose}
      onConfirm={(reason) =>
        set.mutate({ userId: op.userId, capabilities: caps, reason }, { onSuccess: onClose })
      }
    >
      <CapabilityPicker value={caps} onChange={setCaps} />
    </ReasonDialog>
  );
}

/**
 * The capabilities as a HeroUI checkbox group: one per row, left-aligned (start-aligned in
 * Arabic), each with the one line of what it carries. None implies another. A capability this
 * build doesn't know is kept as is on save (`nextChoices`).
 */
function CapabilityPicker({
  value,
  isInvalid = false,
  onChange,
}: {
  value: OperatorCapability[];
  isInvalid?: boolean;
  onChange: (caps: OperatorCapability[]) => void;
}) {
  const { t } = useI18n();
  const options = OPERATOR_CAPABILITIES.map((c) => ({ id: c }));
  return (
    <CheckboxGroup
      isInvalid={isInvalid}
      isRequired
      name="capabilities"
      value={value}
      onChange={(keys) => onChange(nextChoices(value, options, keys))}
    >
      <Label>{t("ops.operators.col.capabilities")}</Label>
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        {OPERATOR_CAPABILITIES.map((c) => (
          <Checkbox key={c} className="items-start" value={c}>
            <Checkbox.Content className="items-start">
              <Checkbox.Control className="mt-0.5">
                <Checkbox.Indicator />
              </Checkbox.Control>
              <span className="flex min-w-0 flex-col gap-0.5 text-start">
                <span className="text-sm font-medium">{t(`ops.operators.cap.${c}`)}</span>
                <span className="text-xs text-muted">{t(`ops.operators.capHint.${c}`)}</span>
              </span>
            </Checkbox.Content>
          </Checkbox>
        ))}
      </div>
      <FieldError>{t("ops.operators.invite.capabilitiesNeeded")}</FieldError>
    </CheckboxGroup>
  );
}

/**
 * "Add operator": invite by work email and name. The server makes the account if the address has
 * none (no password) and puts it on the roster "invited" for 7 days; the person opens Ops, signs in
 * with the code emailed to them, and sets up a second step there. Roster `roster`, a fresh second
 * factor (the step-up dialog asks) and a reason; the change is in the operator trail.
 */
function InviteOperatorDialog({ onClose }: { onClose: () => void }) {
  const { t, format } = useI18n();
  const invite = useInviteOperator();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [caps, setCaps] = useState<OperatorCapability[]>(["support"]);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<{ email: string; until: string | null } | null>(null);
  const draft = { email, name, capabilities: caps, reason };
  const problems = operatorInviteProblems(draft);
  const bad = (f: OperatorInviteField) => tried && problems.includes(f);

  const send = () => {
    setTried(true);
    if (problems.length) return;
    const input = operatorInviteInput(draft);
    invite.mutate(input, {
      onSuccess: (r) => setDone({ email: input.email, until: r.enrolUntil }),
    });
  };

  return (
    <AlertDialog.Backdrop isOpen onOpenChange={(o) => (o ? null : onClose())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[600px]">
          <AlertDialog.Header className="flex-row items-center gap-3">
            <span
              aria-hidden
              className={`grid size-10 shrink-0 place-items-center rounded-control ${done ? "bg-success-soft text-success" : "bg-accent-soft text-accent-soft-foreground"}`}
            >
              {done ? <CircleCheck className="size-5" /> : <PersonPlus className="size-5" />}
            </span>
            <AlertDialog.Heading className="text-xl font-semibold">
              {t(done ? "ops.operators.invite.doneTitle" : "ops.operators.add")}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          {done ? (
            <AlertDialog.Body className="space-y-2" role="status">
              <p className="text-sm font-medium">
                {/* The address is isolated so it reads left to right inside Arabic. */}
                {t("ops.operators.invite.doneOnRoster", { email: `⁨${done.email}⁩` })}
              </p>
              <p className="text-sm">{t("ops.operators.invite.doneNext")}</p>
              {done.until ? (
                <p className="text-xs text-muted">
                  {t("ops.operators.invite.doneUntil", { date: format.date(done.until) })}
                </p>
              ) : null}
            </AlertDialog.Body>
          ) : (
            <AlertDialog.Body className="space-y-4">
              <p className="text-sm text-muted">{t("ops.operators.invite.body")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  isInvalid={bad("email")}
                  isRequired
                  name="email"
                  type="email"
                  value={email}
                  onChange={setEmail}
                >
                  <Label>{t("ops.operators.invite.email")}</Label>
                  <Input autoComplete="off" autoFocus dir="ltr" maxLength={254} />
                  <FieldError>{t("ops.operators.invite.emailNeeded")}</FieldError>
                </TextField>
                <TextField
                  isInvalid={bad("name")}
                  isRequired
                  name="name"
                  value={name}
                  onChange={setName}
                >
                  <Label>{t("ops.operators.invite.name")}</Label>
                  <Input autoComplete="off" maxLength={120} />
                  <FieldError>{t("ops.operators.invite.nameNeeded")}</FieldError>
                </TextField>
              </div>
              <CapabilityPicker isInvalid={bad("capabilities")} value={caps} onChange={setCaps} />
              <TextField
                isInvalid={bad("reason")}
                isRequired
                name="reason"
                value={reason}
                onChange={setReason}
              >
                <Label>{t("ops.tenants.reason")}</Label>
                <TextArea maxLength={500} rows={3} />
                <Description>{t("ops.tenants.reasonHint")}</Description>
                <FieldError>{t("ops.detail.reasonShort")}</FieldError>
              </TextField>
              <ActionError error={invite.error} />
            </AlertDialog.Body>
          )}
          <AlertDialog.Footer>
            {done ? (
              <Button variant="primary" onPress={onClose}>
                {t("ops.operators.invite.close")}
              </Button>
            ) : (
              <>
                <Button slot="close" variant="secondary">
                  {t("ops.tenants.cancel")}
                </Button>
                <Button isPending={invite.isPending} variant="primary" onPress={send}>
                  {t("ops.operators.invite.send")}
                </Button>
              </>
            )}
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
