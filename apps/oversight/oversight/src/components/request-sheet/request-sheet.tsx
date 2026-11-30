import type {
  OversightSession,
  RecordKind,
  RequestOptions,
  RequestScope,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useAcademy,
  useCreateRequest,
  useIntentKey,
  useRequestOptions,
} from "@academorix/oversight-api/react";
import { Button, Description, FieldError, Input, Label, Switch, TextField } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { AuthorityMark } from "@/components/authority-mark/authority-mark";
import { ChoiceCards, CountedText, DayField } from "@/components/fields/fields";
import { Facts, Fact, PersonAvatar, QueryState } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { AcademyPicker } from "@/components/academy-picker/academy-picker";
import { Picker } from "@/components/picker/picker";
import { useRequestWords } from "@/components/request-kit/request-kit";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";
import { TextBlock } from "@/components/text-block/text-block";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";

/*
 * Ask for a record (design canvas, board CcRequestNew): one academy, one kind of record, the
 * narrowest scope, a legal basis, a reason, how long, and a second approver who is never the
 * asker. Identity is off unless asked for. Nothing is checked here: the server answers what is
 * missing or not allowed, and its refusal is shown beside the field. The kinds, bases, days and
 * approvers all come from the server; medical and safeguarding records are not among them.
 */

const FORM_ID = "oversight-request-new";
const APPROVER_REFUSALS = ["same_approver", "approver_not_allowed", "senior_approver_required"];
const DAYS = (d: number) => `d${d}`;

function Step({ n, title, children }: { n: string; title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span
          aria-hidden
          className="inline-grid size-5 place-items-center rounded-full bg-surface-tertiary text-xs"
        >
          {n}
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function Form({
  options,
  session,
  preset,
  onClose,
}: {
  options: RequestOptions;
  session: OversightSession;
  preset: string | null;
  onClose: () => void;
}) {
  const { t, td, text } = useI18n();
  const { n } = useFmt();
  const words = useRequestWords();
  const navigate = useNavigate();
  const create = useCreateRequest();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(create.error);
  // One key for this form: a press after a failure nobody saw replays the first one, never asks twice.
  const intent = useIntentKey();

  const [academyId, setAcademyId] = useState<string | null>(preset);
  const [kind, setKind] = useState<RecordKind | null>(null);
  const [scopeKind, setScopeKind] = useState<RequestScope["kind"] | null>(null);
  const [recordRef, setRecordRef] = useState("");
  const [date, setDate] = useState("");
  // The pack's first basis is the one for records (board CcRequestNew shows it filled in).
  const [basisId, setBasisId] = useState<string | null>(options.legalBases[0]?.id ?? null);
  const [reason, setReason] = useState("");
  const [days, setDays] = useState<number>(options.maxDays);
  const [identity, setIdentity] = useState(false);
  const onlyApprover = options.approvers.length === 1 ? options.approvers[0]!.official.id : null;
  const [approverId, setApproverId] = useState<string | null>(onlyApprover);
  const [fieldErrors, setFieldErrors] = useState<readonly string[]>([]);
  const [personFields, setPersonFields] = useState<readonly string[]>([]);
  const [refusal, setRefusal] = useState<string | null>(null);

  const kindOption = options.recordKinds.find((k) => k.kind === kind);
  const scopes = kindOption?.scopes ?? [];
  const scope = scopes.length === 1 ? scopes[0]! : scopeKind;
  const fieldError = (field: string) =>
    personFields.includes(field)
      ? t("oversight.person.refused")
      : fieldErrors.includes(field)
        ? td(`oversight.requestNew.error.field.${field}`, t("oversight.requestNew.error.generic"))
        : undefined;
  const approverRefusal = refusal !== null && APPROVER_REFUSALS.includes(refusal);
  // The chosen academy's name for the preview: one read of the academy, whether it came with the
  // address or from the search.
  const chosenAcademy = useAcademy(academyId);
  const academyName = chosenAcademy.data?.academy.name ?? null;
  const approver = options.approvers.find((a) => a.official.id === approverId);
  const basis = options.legalBases.find((b) => b.id === basisId);
  const scopeLine = scope === "record" ? recordRef.trim() : scope === "date" && date ? date : "";

  const submit = () => {
    setFieldErrors([]);
    setPersonFields([]);
    setRefusal(null);
    create.mutate(
      {
        academyId: academyId ?? "",
        recordKind: kind ?? ("" as RecordKind),
        scope: scope === "date" ? { date } : { recordRef },
        legalBasisId: basisId ?? "",
        reason,
        days,
        includeIdentity: identity && Boolean(kindOption?.aboutChild),
        download: false,
        approverId: approverId ?? "",
      },
      {
        intentKey: intent,
        onSuccess: (row) => {
          notify.success(t("oversight.requestNew.done", { id: row.id }));
          // In place of the form's address, so Back from the request does not open the form again.
          void navigate(`/requests/${encodeURIComponent(row.id)}`, { replace: true });
        },
        onError: (error) => {
          if (isPersonRefusal(error)) setPersonFields(error.details.map((d) => d.field));
          else if (isApiError(error, "invalid_argument") && error.details.length)
            setFieldErrors(error.details.map((d) => d.field));
          else if (isApiError(error, "failed_precondition") && error.reason)
            setRefusal(error.reason);
          else if (isApiError(error, "permission_denied")) setRefusal("permission_denied");
          else if (isApiError(error, "not_found")) setRefusal("not_found");
          else notify.error(t("oversight.requestNew.error.generic"));
        },
      },
    );
  };

  return (
    <OverlaySheet
      dirty={
        academyId !== preset ||
        kind !== null ||
        scopeKind !== null ||
        recordRef !== "" ||
        date !== "" ||
        basisId !== (options.legalBases[0]?.id ?? null) ||
        reason !== "" ||
        days !== options.maxDays ||
        identity ||
        approverId !== onlyApprover
      }
      footer={
        <>
          <p className="me-auto max-w-64 text-xs text-muted">
            {t("oversight.requestNew.submitNote")}
          </p>
          <OverlayCancel>{t("oversight.plan.cancel")}</OverlayCancel>
          <Button
            form={FORM_ID}
            isDisabled={wait.waiting}
            isPending={create.isPending}
            size="sm"
            type="submit"
            variant="primary"
          >
            {t("oversight.requestNew.submit")}
          </Button>
        </>
      }
      kicker={t("oversight.requests.title")}
      title={t("oversight.requestNew.title")}
      onClose={onClose}
    >
      <form
        noValidate
        className="space-y-6"
        id={FORM_ID}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <RateLimitNotice error={create.error} />
        {refusal && !approverRefusal ? (
          <Notice
            kind="danger"
            role="alert"
            title={td(
              `oversight.requestNew.error.${refusal}`,
              t("oversight.requestNew.error.generic"),
            )}
          />
        ) : null}

        <Step n={n(1)} title={t("oversight.requestNew.step.record")}>
          <AcademyPicker
            isRequired
            errorMessage={fieldError("academyId")}
            isInvalid={Boolean(fieldError("academyId"))}
            label={t("oversight.requestNew.academy")}
            selectedLabel={academyName ? text(academyName) : undefined}
            value={academyId}
            onChange={setAcademyId}
          />
          <div className="space-y-2">
            <ChoiceCards
              columns={2}
              label={t("oversight.requestNew.kind")}
              options={options.recordKinds.map((k) => ({
                id: k.kind,
                label: words.kind(k.kind),
                description: t(`oversight.requests.kindHint.${k.kind}`),
              }))}
              value={kind}
              onChange={(k) => {
                setKind(k);
                setScopeKind(null);
                setIdentity(false);
              }}
            />
            {fieldError("recordKind") ? (
              <p className="text-sm text-danger" role="alert">
                {fieldError("recordKind")}
              </p>
            ) : null}
            <p className="text-xs text-muted">
              {t("oversight.requestNew.notOffered")}{" "}
              {t("oversight.requestNew.fromPack", { version: options.packVersion })}
            </p>
          </div>
          {kindOption ? (
            <div className="space-y-3">
              {scopes.length > 1 ? (
                <ChoiceCards
                  columns={2}
                  label={t("oversight.requestNew.scope")}
                  options={scopes.map((s) => ({
                    id: s,
                    label: t(`oversight.requests.scope.${s}`),
                  }))}
                  value={scopeKind}
                  onChange={setScopeKind}
                />
              ) : null}
              {scope === "record" ? (
                <TextField
                  fullWidth
                  isRequired
                  isInvalid={Boolean(fieldError("scope.recordRef") ?? fieldError("scope"))}
                  value={recordRef}
                  onChange={setRecordRef}
                >
                  <Label>{t("oversight.requestNew.recordRef")}</Label>
                  <Input className="text-base sm:text-sm" />
                  <Description>{t("oversight.requestNew.recordRefHint")}</Description>
                  <FieldError>{fieldError("scope.recordRef") ?? fieldError("scope")}</FieldError>
                </TextField>
              ) : null}
              {scope === "date" ? (
                <DayField
                  isRequired
                  description={t("oversight.requestNew.dateHint")}
                  errorMessage={fieldError("scope.date") ?? fieldError("scope")}
                  label={t("oversight.requestNew.date")}
                  onChange={setDate}
                />
              ) : null}
              {scope === null && fieldError("scope") ? (
                <p className="text-sm text-danger" role="alert">
                  {fieldError("scope")}
                </p>
              ) : null}
            </div>
          ) : null}
        </Step>

        <Step n={n(2)} title={t("oversight.requestNew.step.basis")}>
          <Picker
            isRequired
            errorMessage={fieldError("legalBasisId")}
            isInvalid={Boolean(fieldError("legalBasisId"))}
            label={t("oversight.requestNew.basis")}
            options={options.legalBases.map((b) => ({ id: b.id, label: text(b.label) }))}
            value={basisId}
            onChange={setBasisId}
          />
          <CountedText
            counter={t("oversight.requestNew.reasonCounter", {
              count: n(reason.length),
              max: n(options.reasonLength.max),
              min: n(options.reasonLength.min),
            })}
            description={t("oversight.requestNew.reasonHint")}
            errorMessage={fieldError("reason")}
            label={t("oversight.requestNew.reason")}
            max={options.reasonLength.max}
            rows={4}
            value={reason}
            onChange={setReason}
          />
        </Step>

        <Step n={n(3)} title={t("oversight.requestNew.step.access")}>
          <div className="space-y-2">
            <ChoiceCards
              columns={3}
              label={t("oversight.requestNew.days")}
              options={options.dayChoices.map((d) => ({
                id: DAYS(d),
                label: t("oversight.requestNew.dayChoice", { days: d }),
              }))}
              value={DAYS(days)}
              onChange={(id) => setDays(Number(id.slice(1)))}
            />
            <p className="text-xs text-muted">
              {t("oversight.requestNew.daysHint", { max: n(options.maxDays) })}
            </p>
            {fieldError("days") ? (
              <p className="text-sm text-danger" role="alert">
                {fieldError("days")}
              </p>
            ) : null}
          </div>
          <div className="rounded-surface border border-separator p-3 text-sm">
            <p className="font-medium">{t("oversight.requestNew.download")}</p>
            <p className="text-xs text-muted">{t("oversight.requestNew.downloadOff")}</p>
          </div>
          <div className="rounded-surface border border-separator p-3">
            <Switch
              isDisabled={!kindOption?.aboutChild}
              isSelected={identity}
              onChange={setIdentity}
            >
              <Switch.Content className="flex w-full items-center justify-between gap-4">
                <Label>{t("oversight.requestNew.identity")}</Label>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
              </Switch.Content>
            </Switch>
            <p className="mt-1 text-xs text-muted">
              {kindOption && !kindOption.aboutChild
                ? t("oversight.requestNew.identityNone")
                : identity
                  ? t("oversight.requestNew.identityOn")
                  : t("oversight.requestNew.identityOff")}
            </p>
            {fieldError("includeIdentity") ? (
              <p className="text-sm text-danger" role="alert">
                {fieldError("includeIdentity")}
              </p>
            ) : null}
          </div>
        </Step>

        <Step n={n(4)} title={t("oversight.requestNew.step.approver")}>
          <Picker
            isRequired
            description={t("oversight.requestNew.approverHint")}
            errorMessage={
              approverRefusal
                ? td(
                    `oversight.requestNew.error.${refusal}`,
                    t("oversight.requestNew.error.generic"),
                  )
                : fieldError("approverId")
            }
            isInvalid={approverRefusal || Boolean(fieldError("approverId"))}
            label={t("oversight.requestNew.approver")}
            options={options.approvers.map((a) => ({
              id: a.official.id,
              label: t(
                a.senior
                  ? "oversight.requestNew.approverSenior"
                  : "oversight.requestNew.approverOption",
                { name: text(a.official.name), role: td(`oversight.role.${a.role}`, a.role) },
              ),
            }))}
            value={approverId}
            onChange={(id) => {
              setApproverId(id);
              if (approverRefusal) setRefusal(null);
            }}
          />
        </Step>

        <section className="space-y-2.5 rounded-surface border border-separator p-3 text-sm">
          <header>
            <h3 className="font-semibold">
              {t("oversight.requestNew.preview", {
                academy: academyName ? text(academyName) : t("oversight.requestNew.previewAcademy"),
              })}
            </h3>
            <p className="text-xs text-muted">{t("oversight.requestNew.previewWhen")}</p>
          </header>
          <div className="flex items-center gap-2.5">
            <AuthorityMark authority={session.authority} tone="brand" />
            <p className="font-semibold">
              {t("oversight.requestNew.previewFrom", { authority: text(session.authority.name) })}
            </p>
          </div>
          <Facts>
            <Fact label={t("oversight.requestNew.previewAskedBy")}>
              <span className="inline-flex items-center gap-2">
                <PersonAvatar person={session.official} size="sm" />
                <span>
                  {text(session.official.name)},{" "}
                  {td(`oversight.role.${session.official.role}`, session.official.role)}
                </span>
              </span>
            </Fact>
            <Fact label={t("oversight.requestNew.previewApprover")}>
              {approver ? (
                <span className="inline-flex items-center gap-2">
                  <PersonAvatar person={approver.official} size="sm" />
                  <span>
                    {text(approver.official.name)},{" "}
                    {td(`oversight.role.${approver.role}`, approver.role)}
                  </span>
                </span>
              ) : (
                <span className="text-muted">{t("oversight.requestNew.previewEmpty")}</span>
              )}
            </Fact>
            <Fact label={t("oversight.requestNew.previewRecord")}>
              {kind ? (
                <>
                  {words.kind(kind)}
                  {scopeLine ? <bdi>{`: ${scopeLine}`}</bdi> : null}
                </>
              ) : (
                <span className="text-muted">{t("oversight.requestNew.previewEmpty")}</span>
              )}
            </Fact>
            <Fact label={t("oversight.requestNew.previewBasis")}>
              {basis ? (
                text(basis.label)
              ) : (
                <span className="text-muted">{t("oversight.requestNew.previewEmpty")}</span>
              )}
            </Fact>
            <Fact label={t("oversight.requestNew.previewReadable")}>
              {t("oversight.requestNew.previewReadableValue", { days })}
            </Fact>
          </Facts>
          <TextBlock>
            {reason.trim() ? (
              reason
            ) : (
              <span className="text-muted">{t("oversight.requestNew.previewReasonEmpty")}</span>
            )}
          </TextBlock>
          <p className="text-xs text-muted">
            {t("oversight.requestNew.previewChoices")} {t("oversight.requestNew.previewNote")}
          </p>
        </section>
      </form>
    </OverlaySheet>
  );
}

export function RequestSheet({
  session,
  academyId,
  onClose,
}: {
  session: OversightSession;
  /** The academy the request starts from, when it was opened from one. */
  academyId: string | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const options = useRequestOptions(session.can.requestRecords);
  if (!session.can.requestRecords) return null;
  if (options.data)
    return <Form options={options.data} preset={academyId} session={session} onClose={onClose} />;
  return (
    <OverlaySheet
      footer={<OverlayCancel>{t("oversight.plan.cancel")}</OverlayCancel>}
      title={t("oversight.requestNew.title")}
      onClose={onClose}
    >
      <QueryState query={options}>{() => null}</QueryState>
    </OverlaySheet>
  );
}
