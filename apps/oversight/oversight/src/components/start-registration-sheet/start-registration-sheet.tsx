import {
  APPLICANT_CONTACT_ROLES,
  type Application,
  type ApplicantContactRole,
  type RegistrationOptions,
  type ReportsThrough,
  type SportKey,
} from "@academorix/oversight-api";
import {
  useIntentKey,
  useRegistrationOptions,
  useStartRegistration,
} from "@academorix/oversight-api/react";
import {
  Button,
  Checkbox,
  CheckboxGroup,
  FieldError,
  Input,
  Label,
  TextField,
} from "@heroui/react";
import { useEffect, useState } from "react";

import { ApplicationStatusChip } from "@/components/application-kit/application-kit";
import { Ltr } from "@/components/case-kit/case-kit";
import { Loading, LoadError } from "@/components/kit/kit";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { SuccessState } from "@/components/success-state/success-state";
import { useWriteFail } from "@/components/settings/write-fail";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";
import { knownFields, writeFailureOf } from "@/functions/write-failure.function";

/*
 * Start a registration (board CcRegister, "Start a registration"): the intake of an academy's application for a
 * licence. The academy's name as it will stand on the register, the area of its main branch, its sports, who
 * the contact is and, if it is known, how the academy sends its figures (left empty: the portal). An application is looked at, may be sent back for more information, and is approved or
 * declined: only an approved one becomes a register entry. Nothing is checked here: the server answers what is
 * missing or wrong, field by field, a name that holds a person, or that the register already has the academy (or
 * an open application does). The form has one intent key, so a retry after a lost answer starts one application.
 */

const FORM_ID = "oversight-start-registration";
const FIELDS = ["academyName", "areaId", "sports", "contactRole", "reportsThrough"] as const;
type Field = (typeof FIELDS)[number];

function Form({
  options,
  start,
  onDone,
  onDirty,
}: {
  options: RegistrationOptions;
  start: ReturnType<typeof useStartRegistration>;
  onDone: (application: Application) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const { t, td } = useI18n();
  const names = useNames();
  const fail = useWriteFail("oversight.registration.refused.");
  const intent = useIntentKey();
  const [name, setName] = useState("");
  const [areaId, setAreaId] = useState<string | null>(null);
  const [sports, setSports] = useState<string[]>([]);
  const [role, setRole] = useState<string | null>(null);
  const [through, setThrough] = useState<string | null>(null);
  const [marked, setMarked] = useState<readonly Field[]>([]);
  const [person, setPerson] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const dirty =
    name !== "" || areaId !== null || sports.length > 0 || role !== null || through !== null;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  const fieldError = (field: Field) =>
    field === "academyName" && person
      ? t("oversight.person.refused")
      : marked.includes(field)
        ? t(`oversight.registration.error.field.${field}`)
        : undefined;

  const submit = () => {
    setMarked([]);
    setPerson(false);
    setRefusal(null);
    start.mutate(
      {
        academyName: name,
        areaId: areaId ?? "",
        sports: sports as SportKey[],
        contactRole: (role ?? "") as ApplicantContactRole,
        ...(through ? { reportsThrough: through as ReportsThrough } : {}),
      },
      {
        intentKey: intent,
        onSuccess: onDone,
        onError: (error) => {
          const failure = writeFailureOf(error);
          if (failure?.kind === "person") setPerson(true);
          else if (failure?.kind === "fields") setMarked(knownFields(failure, FIELDS));
          else if (failure?.kind === "refused") setRefusal(failure.reason);
          else void fail(error);
        },
      },
    );
  };
  const exists = refusal === "academy_exists";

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
      <Notice kind="info" role="note" title={t("oversight.registration.noteTitle")}>
        {t("oversight.registration.noteBody")}
      </Notice>

      {refusal && !exists ? (
        <Notice
          kind="danger"
          role="alert"
          title={td(
            `oversight.registration.refused.${refusal}`,
            t("oversight.registration.error.generic"),
          )}
        />
      ) : null}

      <TextField
        fullWidth
        isRequired
        isInvalid={exists || Boolean(fieldError("academyName"))}
        maxLength={options.nameLength.max}
        value={name}
        onChange={(value) => {
          setName(value);
          setPerson(false);
          if (exists) setRefusal(null);
        }}
      >
        <Label>{t("oversight.registration.name")}</Label>
        <Input className="text-base sm:text-sm" />
        <p className="text-xs text-muted">{t("oversight.registration.nameNote")}</p>
        {exists || fieldError("academyName") ? (
          <FieldError>
            {exists
              ? t("oversight.registration.refused.academy_exists")
              : fieldError("academyName")}
          </FieldError>
        ) : null}
      </TextField>

      <Picker
        isRequired
        errorMessage={fieldError("areaId")}
        isInvalid={Boolean(fieldError("areaId"))}
        label={t("oversight.registration.area")}
        options={options.areas.map((a) => ({
          id: a.areaId,
          label: names.area(a.areaId),
          textValue: names.office(a.officeId),
        }))}
        value={areaId}
        onChange={setAreaId}
      />

      <CheckboxGroup
        isRequired
        isInvalid={Boolean(fieldError("sports"))}
        value={sports}
        onChange={setSports}
      >
        <Label>{t("oversight.registration.sports")}</Label>
        <div className="grid gap-2 sm:grid-cols-2">
          {options.sports.map((s) => (
            <Checkbox key={s} value={s}>
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <Label className="text-sm">{td(`oversight.sport.${s}`, s)}</Label>
              </Checkbox.Content>
            </Checkbox>
          ))}
        </div>
        {fieldError("sports") ? <FieldError>{fieldError("sports")}</FieldError> : null}
      </CheckboxGroup>

      <Picker
        isRequired
        errorMessage={fieldError("contactRole")}
        isInvalid={Boolean(fieldError("contactRole"))}
        label={t("oversight.registration.contact")}
        options={APPLICANT_CONTACT_ROLES.map((r) => ({
          id: r,
          label: t(`oversight.applications.contact.${r}`),
        }))}
        value={role}
        onChange={setRole}
      />

      <Picker
        isOptional
        description={t("oversight.registration.reportsThrough.hint")}
        errorMessage={fieldError("reportsThrough")}
        isInvalid={Boolean(fieldError("reportsThrough"))}
        label={t("oversight.registration.reportsThrough")}
        options={options.routes.map((r) => ({ id: r, label: td(`oversight.through.${r}`, r) }))}
        value={through}
        onChange={setThrough}
      />
    </form>
  );
}

export function StartRegistrationSheet({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [formDirty, setFormDirty] = useState(false);
  const [done, setDone] = useState<Application | null>(null);
  const options = useRegistrationOptions();
  const start = useStartRegistration();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(start.error);

  return (
    <OverlaySheet
      dirty={done === null && formDirty}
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
              isPending={start.isPending}
              size="sm"
              type="submit"
              variant="primary"
            >
              {t("oversight.registration.submit")}
            </Button>
          </>
        )
      }
      title={t("oversight.registration.title")}
      onClose={onClose}
    >
      <RateLimitNotice error={start.error} />
      {done !== null ? (
        <SuccessState
          links={[
            {
              label: t("oversight.registration.open"),
              href: `/academies/applications/${encodeURIComponent(done.id)}`,
            },
            { label: t("oversight.registration.seeAll"), href: "/academies/applications" },
          ]}
          next={t("oversight.registration.doneNext")}
          title={t("oversight.registration.done", { name: done.academyName })}
          onFinish={onClose}
        >
          <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <Ltr>{done.reference}</Ltr>
            <ApplicationStatusChip status={done.status} />
          </p>
        </SuccessState>
      ) : options.data ? (
        <Form
          options={options.data}
          start={start}
          onDirty={setFormDirty}
          onDone={(application) => {
            notify.success(t("oversight.registration.done", { name: application.academyName }));
            setDone(application);
          }}
        />
      ) : options.isError ? (
        <LoadError error={options.error} onRetry={() => void options.refetch()} />
      ) : (
        <Loading rows={6} />
      )}
    </OverlaySheet>
  );
}
