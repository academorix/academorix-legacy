import type {
  CaseOrigin,
  CaseView,
  OpenCaseOptions,
  OversightSession,
  StandardKey,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useIntentKey, useOpenCase, useOpenCaseOptions } from "@academorix/oversight-api/react";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";

import { useCaseWords } from "@/components/case-kit/case-kit";
import { ChoiceCards, CountedText } from "@/components/fields/fields";
import { Loading, LoadError } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { SuccessState } from "@/components/success-state/success-state";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";
import { useTextRef } from "@/functions/text-ref.function";

/*
 * Open a case (design canvas, board CcCases "Open a case"): the academy, the grounds taken from
 * what its record offers or from any standard of the pack, where it comes from, the official's
 * own words and the owner. Opening issues no step and has no approval of its own: the ladder
 * starts from the owner's first step, and the second approver is named on the step that needs one
 * (the issue-step sheet). Nothing is checked here: the server answers what is
 * missing, wrong or not allowed, field by field, and says which approver rule applies. The
 * academy reads the grounds word for word, so they never carry a child's name.
 */

const FORM_ID = "oversight-open-case";
const GROUNDS_FIELDS = ["academyId", "standardKey", "origin", "grounds", "ownerId"] as const;
type Field = (typeof GROUNDS_FIELDS)[number];

function Form({
  options,
  academyId,
  open,
  onDone,
  onDirty,
  session,
}: {
  options: OpenCaseOptions;
  academyId: string | null;
  open: ReturnType<typeof useOpenCase>;
  onDone: (view: CaseView) => void;
  onDirty: (dirty: boolean) => void;
  session: OversightSession;
}) {
  const { t, td, text } = useI18n();
  const { n } = useFmt();
  const words = useCaseWords();
  const sentence = useTextRef();
  // One key for this form: a press after a failure nobody saw replays the first one, never opens a second case.
  const intent = useIntentKey();

  const [standardKey, setStandardKey] = useState<StandardKey | null>(null);
  const [origin, setOrigin] = useState<CaseOrigin | null>(null);
  const [grounds, setGrounds] = useState("");
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<readonly Field[]>([]);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [personFields, setPersonFields] = useState<readonly Field[]>([]);

  const dirty = standardKey !== null || origin !== null || grounds !== "" || ownerId !== null;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  const fieldError = (field: Field) =>
    personFields.includes(field)
      ? t("oversight.person.refused")
      : fieldErrors.includes(field)
        ? t(`oversight.openCase.error.field.${field}`)
        : undefined;
  const ownerRefusal = refusal === "owner_not_allowed";

  // Nothing is checked here: the server answers what is missing, wrong or not allowed.
  const submit = () => {
    setFieldErrors([]);
    setPersonFields([]);
    setRefusal(null);
    open.mutate(
      {
        academyId: academyId ?? "",
        standardKey: standardKey ?? ("" as StandardKey),
        origin: origin ?? ("" as CaseOrigin),
        grounds,
        ...(ownerId ? { ownerId } : {}),
      },
      {
        intentKey: intent,
        onSuccess: onDone,
        onError: (error) => {
          if (isPersonRefusal(error))
            setPersonFields(
              error.details
                .map((d) => GROUNDS_FIELDS.find((f) => f === d.field))
                .filter((f): f is Field => f !== undefined),
            );
          else if (isApiError(error, "invalid_argument") && error.details.length)
            setFieldErrors(
              error.details
                .map((d) => GROUNDS_FIELDS.find((f) => f === d.field))
                .filter((f): f is Field => f !== undefined),
            );
          else if (isApiError(error, "failed_precondition") && error.reason)
            setRefusal(error.reason);
          else if (isApiError(error, "permission_denied")) setRefusal("permission_denied");
          else notify.error(t("oversight.openCase.error.generic"));
        },
      },
    );
  };

  const standardLabel = (key: StandardKey) =>
    options.standards.find((s) => s.key === key)?.gate
      ? t("oversight.openCase.optionGate", { standard: words.standard(key) })
      : words.standard(key);
  const suggestion = options.suggestions.find((s) => s.standardKey === standardKey);

  return (
    <form
      noValidate
      className="space-y-5"
      id={FORM_ID}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {refusal && !ownerRefusal ? (
        <Notice
          kind="danger"
          role="alert"
          title={td(`oversight.openCase.error.${refusal}`, t("oversight.openCase.error.generic"))}
        />
      ) : null}

      {academyId === null ? (
        <p className="text-sm text-muted">{t("oversight.openCase.academyChoose")}</p>
      ) : options.suggestions.length ? (
        <ChoiceCards
          label={t("oversight.openCase.suggested")}
          options={options.suggestions.map((s) => ({
            id: s.standardKey,
            label: words.standard(s.standardKey),
            description: [
              words.origin(s.origin),
              s.detail ? sentence("oversight.requirementDetail.", s.detail) : "",
              s.hasOpenCase ? t("oversight.openCase.suggestionOpen") : "",
            ]
              .filter(Boolean)
              .join(" · "),
          }))}
          value={suggestion ? suggestion.standardKey : null}
          onChange={(key) => {
            const next = options.suggestions.find((s) => s.standardKey === key);
            if (!next) return;
            setStandardKey(next.standardKey);
            setOrigin(next.origin);
            setRefusal(null);
          }}
        />
      ) : (
        <p className="text-sm text-muted">{t("oversight.openCase.suggestedNone")}</p>
      )}

      <Picker
        errorMessage={fieldError("standardKey")}
        isInvalid={Boolean(fieldError("standardKey"))}
        isRequired
        label={t("oversight.openCase.standard")}
        options={options.standards.map((s) => ({
          id: s.key,
          label: standardLabel(s.key),
          textValue: t(`oversight.pillar.${s.pillar}`),
        }))}
        value={standardKey}
        onChange={(id) => {
          setStandardKey(options.standards.find((s) => s.key === id)?.key ?? null);
          setRefusal(null);
        }}
      />

      <div className="space-y-2">
        <ChoiceCards
          columns={2}
          label={t("oversight.openCase.origin")}
          options={options.origins.map((o) => ({ id: o, label: words.origin(o) }))}
          value={origin}
          onChange={setOrigin}
        />
        {fieldError("origin") ? (
          <p className="text-sm text-danger" role="alert">
            {fieldError("origin")}
          </p>
        ) : null}
      </div>

      <CountedText
        counter={t("oversight.issue.counter", {
          count: n(grounds.length),
          max: n(options.groundsLength.max),
        })}
        description={t("oversight.openCase.groundsNote")}
        errorMessage={fieldError("grounds")}
        label={t("oversight.openCase.grounds")}
        max={options.groundsLength.max}
        value={grounds}
        onChange={setGrounds}
      />

      <Picker
        description={t("oversight.openCase.ownerNote")}
        errorMessage={
          ownerRefusal ? t("oversight.openCase.error.owner_not_allowed") : fieldError("ownerId")
        }
        isInvalid={ownerRefusal || Boolean(fieldError("ownerId"))}
        isOptional
        label={t("oversight.openCase.owner")}
        options={options.owners.map((o) => ({
          id: o.id,
          label:
            o.id === session.official.id
              ? t("oversight.issue.you", { name: text(o.name) })
              : text(o.name),
        }))}
        value={ownerId ?? session.official.id}
        onChange={(id) => {
          setOwnerId(id === session.official.id ? null : id);
          if (ownerRefusal) setRefusal(null);
        }}
      />
    </form>
  );
}

export function CaseOpenSheet({
  academyId: preset,
  session,
  onClose,
}: {
  /** The academy the sheet was opened from, or `null` to choose one here. */
  academyId: string | null;
  session: OversightSession;
  onClose: () => void;
}) {
  const { t, text } = useI18n();
  const [picked, setPicked] = useState<string | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  // The last step: the case that was opened.
  const [done, setDone] = useState<CaseView | null>(null);
  const academyId = preset ?? picked;
  const options = useOpenCaseOptions(academyId);
  const open = useOpenCase();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(open.error);
  const chosen = options.data?.academies.find((a) => a.academy.id === academyId);

  return (
    <OverlaySheet
      dirty={done === null && (formDirty || picked !== null)}
      footer={
        done !== null ? (
          <Button size="sm" variant="primary" onPress={onClose}>
            {t("oversight.success.finish")}
          </Button>
        ) : (
          <>
            <OverlayCancel>{t("oversight.plan.cancel")}</OverlayCancel>
            <Button
              form={FORM_ID}
              isDisabled={!options.data || wait.waiting}
              isPending={open.isPending}
              size="sm"
              type="submit"
              variant="primary"
            >
              {t("oversight.openCase.submit")}
            </Button>
          </>
        )
      }
      kicker={chosen ? text(chosen.academy.name) : undefined}
      title={t("oversight.openCase.title")}
      onClose={onClose}
    >
      <RateLimitNotice error={open.error} />
      {done !== null ? (
        <SuccessState
          links={[
            {
              label: t("oversight.openCase.openIt", { caseId: done.id }),
              href: `/cases/${encodeURIComponent(done.id)}`,
            },
          ]}
          next={t("oversight.openCase.doneNext")}
          title={t("oversight.openCase.done", { caseId: done.id })}
          onFinish={onClose}
        />
      ) : (
        <>
          {preset ? null : (
            <Picker
              isRequired
              label={t("oversight.drawer.academy.label")}
              options={(options.data?.academies ?? []).map((a) => ({
                id: a.academy.id,
                label: text(a.academy.name),
              }))}
              value={picked}
              onChange={setPicked}
            />
          )}
          {options.data ? (
            <Form
              academyId={academyId}
              // A new academy offers other grounds: start the form over.
              key={academyId ?? "none"}
              open={open}
              options={options.data}
              session={session}
              onDirty={setFormDirty}
              onDone={setDone}
            />
          ) : options.isError ? (
            <LoadError error={options.error} onRetry={() => void options.refetch()} />
          ) : (
            <Loading rows={6} />
          )}
        </>
      )}
    </OverlaySheet>
  );
}
