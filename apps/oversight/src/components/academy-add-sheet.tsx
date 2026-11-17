import type {
  AddAcademyOptions,
  AddedAcademy,
  ReportsThrough,
  SportKey,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useAddAcademy, useAddAcademyOptions } from "@academorix/oversight-api/react";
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

import { Ltr } from "@/components/case-kit";
import { ChoiceCards } from "@/components/fields";
import { Loading, LoadError } from "@/components/kit";
import { Notice } from "@/components/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay";
import { Picker } from "@/components/picker";
import { SuccessState } from "@/components/success-state";
import { useI18n } from "@/lib/i18n";
import { useNames } from "@/lib/names";
import { notify } from "@/lib/notify";
import { isPersonRefusal } from "@/lib/person";

/*
 * Add an academy (design canvas, board CcRegister "Add an academy"): the name as it will stand on
 * the register, the area of its main branch, its sports and how it reports. The academy joins the
 * register as an applicant, licence pending under an application number, with no score, athletes
 * or branch on the map yet. It is sample data for this demo and nothing is sent anywhere. Nothing
 * is checked here: the server answers what is missing or wrong, field by field, or that the
 * register already has an academy of the name.
 */

const FORM_ID = "oversight-add-academy";
const FIELDS = ["name", "areaId", "sports", "reportsThrough"] as const;
type Field = (typeof FIELDS)[number];

function Form({
  options,
  add,
  onDone,
  onDirty,
}: {
  options: AddAcademyOptions;
  add: ReturnType<typeof useAddAcademy>;
  onDone: (added: AddedAcademy) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const { t, td } = useI18n();
  const names = useNames();
  const [name, setName] = useState("");
  const [areaId, setAreaId] = useState<string | null>(null);
  const [sports, setSports] = useState<string[]>([]);
  const [through, setThrough] = useState<ReportsThrough | null>(null);
  const [fieldErrors, setFieldErrors] = useState<readonly Field[]>([]);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [personFields, setPersonFields] = useState<readonly Field[]>([]);

  const dirty = name !== "" || areaId !== null || sports.length > 0 || through !== null;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  const fieldError = (field: Field) =>
    personFields.includes(field)
      ? t("oversight.person.refused")
      : fieldErrors.includes(field)
        ? t(`oversight.addAcademy.error.field.${field}`)
        : undefined;

  // Nothing is checked here: the server answers what is missing, wrong or not allowed.
  const submit = () => {
    setFieldErrors([]);
    setPersonFields([]);
    setRefusal(null);
    add.mutate(
      {
        name,
        areaId: areaId ?? "",
        sports: sports as SportKey[],
        reportsThrough: through ?? ("" as ReportsThrough),
      },
      {
        onSuccess: onDone,
        onError: (error) => {
          if (isPersonRefusal(error))
            setPersonFields(
              error.details
                .map((d) => FIELDS.find((f) => f === d.field))
                .filter((f): f is Field => f !== undefined),
            );
          else if (isApiError(error, "invalid_argument") && error.details.length)
            setFieldErrors(
              error.details
                .map((d) => FIELDS.find((f) => f === d.field))
                .filter((f): f is Field => f !== undefined),
            );
          else if (isApiError(error, "failed_precondition") && error.reason)
            setRefusal(error.reason);
          else if (isApiError(error, "permission_denied")) setRefusal("permission_denied");
          else notify.error(t("oversight.addAcademy.error.generic"));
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
      <Notice kind="info" role="note" title={t("oversight.addAcademy.noteTitle")}>
        <span className="block">
          {t("oversight.addAcademy.noteBody")}{" "}
          {t("oversight.addAcademy.number", { number: options.nextApplicationNumber })}
        </span>
      </Notice>

      {refusal && !exists ? (
        <Notice
          kind="danger"
          role="alert"
          title={td(
            `oversight.addAcademy.error.${refusal}`,
            t("oversight.addAcademy.error.generic"),
          )}
        />
      ) : null}

      <TextField
        fullWidth
        isRequired
        isInvalid={exists || Boolean(fieldError("name"))}
        maxLength={options.nameLength.max}
        value={name}
        onChange={(value) => {
          setName(value);
          if (exists) setRefusal(null);
        }}
      >
        <Label>{t("oversight.addAcademy.name")}</Label>
        <Input className="text-base sm:text-sm" />
        <p className="text-xs text-muted">{t("oversight.addAcademy.nameNote")}</p>
        {exists || fieldError("name") ? (
          <FieldError>
            {exists ? t("oversight.addAcademy.error.academy_exists") : fieldError("name")}
          </FieldError>
        ) : null}
      </TextField>

      <Picker
        errorMessage={fieldError("areaId")}
        isInvalid={Boolean(fieldError("areaId"))}
        isRequired
        label={t("oversight.addAcademy.area")}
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
        <Label>{t("oversight.addAcademy.sports")}</Label>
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

      <div className="space-y-2">
        <ChoiceCards
          columns={3}
          label={t("oversight.addAcademy.through")}
          options={options.routes.map((r) => ({
            id: r,
            label: td(`oversight.through.${r}`, r),
          }))}
          value={through}
          onChange={setThrough}
        />
        {fieldError("reportsThrough") ? (
          <p className="text-sm text-danger" role="alert">
            {fieldError("reportsThrough")}
          </p>
        ) : null}
      </div>
    </form>
  );
}

export function AcademyAddSheet({ onClose }: { onClose: () => void }) {
  const { t, text } = useI18n();
  const [formDirty, setFormDirty] = useState(false);
  // The last step: the academy that was added.
  const [done, setDone] = useState<AddedAcademy | null>(null);
  const options = useAddAcademyOptions();
  const add = useAddAcademy();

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
              isDisabled={!options.data}
              isPending={add.isPending}
              size="sm"
              type="submit"
              variant="primary"
            >
              {t("oversight.addAcademy.submit")}
            </Button>
          </>
        )
      }
      title={t("oversight.addAcademy.title")}
      onClose={onClose}
    >
      {done !== null ? (
        <SuccessState
          links={[
            {
              label: t("oversight.addAcademy.openIt", { name: text(done.row.academy.name) }),
              href: `/academies/${encodeURIComponent(done.row.academy.id)}`,
            },
          ]}
          next={t("oversight.addAcademy.doneNext", { number: done.applicationNumber })}
          title={t("oversight.addAcademy.done", { name: text(done.row.academy.name) })}
          onFinish={onClose}
        >
          <p className="text-xs text-muted">
            <Ltr>{done.applicationNumber}</Ltr>
          </p>
        </SuccessState>
      ) : options.data ? (
        <Form add={add} options={options.data} onDirty={setFormDirty} onDone={setDone} />
      ) : options.isError ? (
        <LoadError onRetry={() => void options.refetch()} />
      ) : (
        <Loading rows={6} />
      )}
    </OverlaySheet>
  );
}
