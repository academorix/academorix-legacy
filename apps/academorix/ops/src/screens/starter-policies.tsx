import type {
  OperatorStarterKind,
  OperatorStarterVersion,
  StarterPolicyKind,
} from "@academorix/api";
import {
  useApproveOperatorStarterVersion,
  useDiscardOperatorStarterDraft,
  useOperatorStarterPolicies,
  useSaveOperatorStarterDraft,
} from "@academorix/api/react";
import {
  AlertDialog,
  Button,
  Chip,
  Description,
  FieldError,
  Input,
  Label,
  TextArea,
  TextField,
  toast,
} from "@heroui/react";
import { useState } from "react";

import { useI18n } from "@/components/i18n/i18n";
import {
  previewOf,
  servingOf,
  startText,
  unknownWords,
} from "@/functions/starter-policies.function";
import {
  ActionError,
  Empty,
  Facts,
  LoadError,
  Loading,
  PageHeader,
  ReasonDialog,
  RefreshAction,
  Section,
  StatusNote,
} from "@/components/ui";

/*
 * Starter policies (HARDCODED-SCAN-PLAN move 6): the academies' starter terms, refund and privacy
 * texts as versioned records. The code's wording is the built-in text, served until a version is
 * approved and the fallback after that. Counsel approves OUTSIDE Ops: an operator keeps a draft,
 * and a different operator records counsel's name and a reference; only then do academies get the
 * text. Every operator reads; changing needs the roster's `platform_config` (the server's answer,
 * `canEdit`, hides the controls; the service refuses anyway), a fresh second factor and a reason.
 * The not-legal-advice notice is added by the code to every text and cannot be removed here.
 */

type Dialog =
  | { kind: StarterPolicyKind; action: "edit"; text: string }
  | { kind: StarterPolicyKind; action: "discard" }
  | { kind: StarterPolicyKind; action: "approve"; version: number; etag: string; body: string };

export function StarterPoliciesScreen() {
  const { t } = useI18n();
  const q = useOperatorStarterPolicies();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const save = useSaveOperatorStarterDraft();
  const discard = useDiscardOperatorStarterDraft();
  const approve = useApproveOperatorStarterVersion();

  const close = () => {
    save.reset();
    discard.reset();
    approve.reset();
    setDialog(null);
  };
  const done = (message: string) => {
    toast.success(message);
    close();
  };
  const nameOf = (k: StarterPolicyKind) => t(`ops.starter.kind.${k}`);
  const kind = dialog ? q.data?.kinds.find((k) => k.kind === dialog.kind) : undefined;
  const canEdit = q.data?.canEdit === true;

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.desc.starterPolicies")}
        title={t("ops.nav.starterPolicies")}
      />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : (
        <>
          {!canEdit ? <StatusNote status="default" title={t("ops.starter.needsRole")} /> : null}
          <p className="max-w-3xl text-sm text-muted">
            {t("ops.starter.notice", { notice: q.data.notice })} {t("ops.starter.switchNote")}
          </p>
          {q.data.kinds.map((k) => (
            <KindSection
              key={k.kind}
              canEdit={canEdit}
              kind={k}
              name={nameOf(k.kind)}
              onApprove={(version, etag, body) =>
                setDialog({ kind: k.kind, action: "approve", version, etag, body })
              }
              onDiscard={() => setDialog({ kind: k.kind, action: "discard" })}
              onEdit={(text) => setDialog({ kind: k.kind, action: "edit", text })}
            />
          ))}
        </>
      )}
      {dialog?.action === "edit" && kind ? (
        <ReasonDialog
          key={`edit:${dialog.kind}`}
          wide
          body={t("ops.starter.editBody")}
          canConfirm={
            dialog.text.trim() !== "" &&
            unknownWords(dialog.text, q.data?.placeholders ?? []).length === 0
          }
          confirmLabel={t("ops.starter.save")}
          error={save.error}
          isOpen
          isPending={save.isPending}
          title={t("ops.starter.editOf", { name: nameOf(dialog.kind) })}
          onClose={close}
          onConfirm={(changeNote) =>
            save.mutate(
              { kind: dialog.kind, body: dialog.text, changeNote },
              { onSuccess: () => done(t("ops.starter.saved")) },
            )
          }
        >
          <Editor
            placeholders={q.data?.placeholders ?? []}
            text={dialog.text}
            onChange={(text) => setDialog({ ...dialog, text })}
          />
        </ReasonDialog>
      ) : null}
      {dialog?.action === "discard" ? (
        <ReasonDialog
          key={`discard:${dialog.kind}`}
          danger
          body={t("ops.starter.discardBody")}
          confirmLabel={t("ops.starter.discard")}
          error={discard.error}
          isOpen
          isPending={discard.isPending}
          title={t("ops.starter.discardTitle", { name: nameOf(dialog.kind) })}
          onClose={close}
          onConfirm={(reason) =>
            discard.mutate(
              { kind: dialog.kind, reason },
              { onSuccess: () => done(t("ops.starter.discardDone")) },
            )
          }
        />
      ) : null}
      {dialog?.action === "approve" ? (
        <ApproveDialog
          key={`approve:${dialog.kind}`}
          error={approve.error}
          isPending={approve.isPending}
          name={nameOf(dialog.kind)}
          body={dialog.body}
          version={dialog.version}
          onClose={close}
          onConfirm={(counselName, counselReference) =>
            approve.mutate(
              {
                kind: dialog.kind,
                version: dialog.version,
                etag: dialog.etag,
                counselName,
                counselReference,
              },
              { onSuccess: () => done(t("ops.starter.approveDone")) },
            )
          }
        />
      ) : null}
    </div>
  );
}

function KindSection({
  kind,
  name,
  canEdit,
  onEdit,
  onDiscard,
  onApprove,
}: {
  kind: OperatorStarterKind;
  name: string;
  canEdit: boolean;
  onEdit: (text: string) => void;
  onDiscard: () => void;
  onApprove: (version: number, etag: string, body: string) => void;
}) {
  const { t, format } = useI18n();
  const serving = servingOf(kind);
  const { draft, active } = kind;
  return (
    <Section
      title={name}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Chip color={serving === "approved" ? "success" : "default"} size="sm" variant="soft">
            <Chip.Label>
              {serving === "approved" && active
                ? t("ops.starter.serving.approved", { version: active.version })
                : t("ops.starter.serving.seed")}
            </Chip.Label>
          </Chip>
          {draft ? (
            <Chip color="accent" size="sm" variant="soft">
              <Chip.Label>{t("ops.starter.draft.chip", { version: draft.version })}</Chip.Label>
            </Chip>
          ) : null}
        </div>
      }
    >
      {active ? (
        <Facts
          items={[
            { label: t("ops.starter.fact.version"), value: active.version },
            {
              label: t("ops.starter.fact.counsel"),
              value: <span dir="auto">{active.counselName}</span>,
            },
            {
              label: t("ops.starter.fact.reference"),
              value: <span dir="auto">{active.counselReference}</span>,
            },
            {
              label: t("ops.starter.fact.recordedBy"),
              value: <span dir="auto">{active.approvedByName || "—"}</span>,
            },
            {
              label: t("ops.starter.fact.recordedAt"),
              value: active.approvedAt ? format.dateTime(active.approvedAt) : "—",
            },
            {
              label: t("ops.starter.fact.note"),
              value: <span dir="auto">{active.changeNote}</span>,
            },
          ]}
        />
      ) : (
        <p className="text-sm text-muted">{t("ops.starter.seedNote")}</p>
      )}
      {draft ? (
        <div className="space-y-2 rounded-surface border border-separator p-3">
          <Facts
            items={[
              { label: t("ops.starter.fact.version"), value: draft.version },
              {
                label: t("ops.starter.fact.editedBy"),
                value: <span dir="auto">{draft.draftedByName || "—"}</span>,
              },
              { label: t("ops.starter.fact.editedAt"), value: format.dateTime(draft.draftedAt) },
              {
                label: t("ops.starter.fact.note"),
                value: <span dir="auto">{draft.changeNote}</span>,
              },
            ]}
          />
        </div>
      ) : null}
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            aria-label={t("ops.starter.editOf", { name })}
            size="sm"
            variant="secondary"
            onPress={() => onEdit(startText(kind))}
          >
            {t("ops.starter.edit")}
          </Button>
          {draft ? (
            <>
              <Button
                size="sm"
                variant="primary"
                onPress={() => onApprove(draft.version, draft.etag, draft.body)}
              >
                {t("ops.starter.approve")}
              </Button>
              <Button size="sm" variant="ghost" onPress={onDiscard}>
                {t("ops.starter.discard")}
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
      <Versions canEdit={canEdit} kind={kind} onEdit={onEdit} />
    </Section>
  );
}

/** The text each version carries, the built-in one included, one under each fold. */
function Versions({
  kind,
  canEdit,
  onEdit,
}: {
  kind: OperatorStarterKind;
  canEdit: boolean;
  onEdit: (text: string) => void;
}) {
  const { t, format } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  const rows: { id: string; label: string; detail: string; body: string; use: string }[] = [
    ...kind.history.map((v: OperatorStarterVersion) => ({
      id: `v${v.version}`,
      label: t("ops.starter.serving.approved", { version: v.version }),
      detail: [v.counselName, v.approvedAt ? format.dateTime(v.approvedAt) : ""]
        .filter(Boolean)
        .join(" · "),
      body: v.body,
      use: t("ops.starter.useAsDraft"),
    })),
    {
      id: "seed",
      label: t("ops.starter.seed"),
      detail: "",
      body: kind.seed,
      use: t("ops.starter.useSeed"),
    },
  ];
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t("ops.starter.history")}</p>
      {kind.history.length === 0 ? <Empty>{t("ops.starter.historyEmpty")}</Empty> : null}
      <ul className="divide-y divide-separator rounded-surface border border-separator">
        {rows.map((r) => (
          <li key={r.id} className="space-y-2 px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium">{r.label}</p>
                {r.detail ? (
                  <p className="text-xs text-muted">
                    <span dir="auto">{r.detail}</span>
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  aria-expanded={open === r.id}
                  size="sm"
                  variant="ghost"
                  onPress={() => setOpen(open === r.id ? null : r.id)}
                >
                  {t("ops.starter.show")}
                </Button>
                {canEdit ? (
                  <Button size="sm" variant="ghost" onPress={() => onEdit(r.body)}>
                    {r.use}
                  </Button>
                ) : null}
              </div>
            </div>
            {open === r.id ? (
              <pre
                className="max-h-72 overflow-auto whitespace-pre-wrap rounded-surface bg-surface-secondary p-3 text-sm"
                dir="auto"
              >
                {r.body}
              </pre>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The text box, the words it may use, and the same text filled in for a sample academy. */
function Editor({
  text,
  placeholders,
  onChange,
}: {
  text: string;
  placeholders: readonly string[];
  onChange: (v: string) => void;
}) {
  const { t } = useI18n();
  const unknown = unknownWords(text, placeholders);
  return (
    <div className="space-y-3">
      <TextField isInvalid={unknown.length > 0} name="text" value={text} onChange={onChange}>
        <Label>{t("ops.starter.text")}</Label>
        <TextArea dir="auto" maxLength={50000} rows={14} />
        <Description>
          {t("ops.starter.words", { list: placeholders.map((p) => `{${p}}`).join(" ") })}
        </Description>
        <FieldError>
          {t("ops.starter.unknown", { words: unknown.map((w) => `{${w}}`).join(" ") })}
        </FieldError>
      </TextField>
      <div className="space-y-1">
        <p className="text-sm font-medium">{t("ops.starter.preview")}</p>
        <p className="text-xs text-muted">{t("ops.starter.previewNote")}</p>
        <pre
          aria-label={t("ops.starter.preview")}
          className="max-h-60 overflow-auto whitespace-pre-wrap rounded-surface bg-surface-secondary p-3 text-sm"
          dir="auto"
        >
          {previewOf(text)}
        </pre>
      </div>
    </div>
  );
}

/** Counsel's name and the reference of their approval, recorded by an operator other than the editor. */
function ApproveDialog({
  name,
  version,
  body,
  isPending,
  error,
  onClose,
  onConfirm,
}: {
  name: string;
  version: number;
  /** The exact text counsel's approval is recorded for (the one the etag names). */
  body: string;
  isPending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: (counselName: string, counselReference: string) => void;
}) {
  const { t } = useI18n();
  const [counsel, setCounsel] = useState("");
  const [reference, setReference] = useState("");
  const [tried, setTried] = useState(false);
  const nameOk = counsel.trim().length >= 2;
  const refOk = reference.trim().length >= 2;
  return (
    <AlertDialog.Backdrop isOpen onOpenChange={(o) => (o ? null : onClose())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[520px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status="accent" />
            <AlertDialog.Heading>{t("ops.starter.approveTitle", { name })}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            <p className="text-sm text-muted">{t("ops.starter.approveBody", { version })}</p>
            <pre
              className="max-h-48 overflow-auto whitespace-pre-wrap rounded-surface bg-surface-secondary p-3 text-sm"
              dir="auto"
            >
              {body}
            </pre>
            <TextField
              isInvalid={tried && !nameOk}
              isRequired
              maxLength={120}
              name="counsel"
              value={counsel}
              onChange={setCounsel}
            >
              <Label>{t("ops.starter.counselName")}</Label>
              <Input dir="auto" />
              <FieldError>{t("ops.starter.counselName")}</FieldError>
            </TextField>
            <TextField
              isInvalid={tried && !refOk}
              isRequired
              maxLength={200}
              name="reference"
              value={reference}
              onChange={setReference}
            >
              <Label>{t("ops.starter.counselRef")}</Label>
              <Input dir="auto" />
              <Description>{t("ops.starter.counselRefHint")}</Description>
              <FieldError>{t("ops.starter.counselRef")}</FieldError>
            </TextField>
            <ActionError error={error} />
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="tertiary">
              {t("ops.tenants.cancel")}
            </Button>
            <Button
              isPending={isPending}
              variant="primary"
              onPress={() => {
                setTried(true);
                if (nameOk && refOk) onConfirm(counsel.trim(), reference.trim());
              }}
            >
              {t("ops.starter.approve")}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
