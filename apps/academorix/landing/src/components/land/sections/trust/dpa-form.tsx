"use client";

/**
 * The DPA request form (moved here from `components/marketing/safety/dpa-form.tsx`, same logic):
 * validated here for inline errors, then posted to `/api/forms/dpa` (the same schema server-side,
 * emailed to the team). Words from `siteSettings.forms` (`common`, `dpa`); the line beside the
 * button from the section (`formNote`).
 */
import { CircleCheck } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  FieldError,
  Form,
  Input,
  Label,
  ListBox,
  Select,
  Spinner,
  TextField,
} from "@heroui/react";
import { cn } from "@heroui/styles";
import { localizeFieldErrors, submitForm } from "@/src/functions/forms/submit.function";
import { fill, fillNodes } from "@/src/constants/marketing/copy.constant";
import type { FormServerCopy, FormsCopy } from "@/src/constants/marketing/content";

import { useLandForm } from "../../kit/use-land-form";
import { FormAlert, Honeypot } from "../../util/honeypot";
import { LegalSpan, LegalText } from "../../util/legal-lang";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface Values {
  name: string;
  email: string;
  organisation: string;
  country: string | null;
  consent: boolean;
}
type Errors = Partial<Record<keyof Values, string>>;

const EMPTY: Values = { name: "", email: "", organisation: "", country: null, consent: false };

function messages({ common, dpa }: FormsCopy): Required<Errors> {
  return {
    name: common.errors.fullName,
    email: common.errors.email,
    organisation: dpa.errors.organisation,
    country: common.errors.country,
    consent: dpa.errors.consent,
  };
}

function validate(v: Values, m: Required<Errors>): Errors {
  const e: Errors = {};
  if (v.name.trim().length < 2) e.name = m.name;
  if (!EMAIL.test(v.email.trim())) e.email = m.email;
  if (v.organisation.trim().length < 2) e.organisation = m.organisation;
  if (!v.country) e.country = m.country;
  if (!v.consent) e.consent = m.consent;
  return e;
}

const fieldCls = "flex flex-col gap-1.5";

/** What takes focus for a field with an error: its input, button or (a check group) label. */
const FOCUS_TARGETS = ["input", "button", "label"] as const;

export function DpaForm({
  copy,
  note,
  labelledBy,
}: {
  copy: FormsCopy;
  /** One line beside the button ("Takes a minute. …"). */
  note?: string;
  /** The id of the section's heading, which names the form. */
  labelledBy?: string;
}) {
  const { common, dpa } = copy;
  const m = messages(copy);
  const form = useLandForm<Values, keyof FormServerCopy>({
    empty: EMPTY,
    validate: (v) => validate(v, m),
    post: async (v) => {
      const res = await submitForm("dpa", v);
      if (res.ok) return { kind: "sent" };
      return {
        kind: "failed",
        failure: res.failure,
        errors: localizeFieldErrors<keyof Values>(res.errors, m) as Record<string, string>,
      };
    },
    focusTargets: FOCUS_TARGETS,
  });
  const { values, errors, submitted, done, pending, failure } = form.state;
  const { successRef } = form;
  const set = form.set;
  const onSubmit = form.submit;
  const alert = failure === null ? null : common.server[failure];

  if (done) {
    return (
      <div
        ref={successRef}
        aria-live="polite"
        className="ld-form gap-5! focus:outline-none"
        role="status"
        tabIndex={-1}
      >
        <h3 className="ld-h3 flex items-center gap-2">
          <CircleCheck aria-hidden="true" className="size-5 text-mark" />
          {dpa.successTitle}
        </h3>
        <p className="ld-body text-muted">
          {fillNodes(dpa.successBody, {
            organisation: done.values.organisation.trim(),
            email: <strong className="text-foreground">{done.values.email.trim()}</strong>,
          })}
        </p>
        <Button className="self-start" variant="ghost" onPress={form.reset}>
          {common.sendAnother}
        </Button>
      </div>
    );
  }

  const errorCount = Object.keys(errors).length;

  return (
    <Form
      aria-label={labelledBy ? undefined : dpa.formLabel}
      aria-labelledby={labelledBy}
      className="ld-form relative gap-5!"
      validationBehavior="aria"
      onSubmit={onSubmit}
    >
      <Honeypot label={common.honeypot} value={form.state.trap} onChange={form.setTrap} />
      <FormAlert message={alert} />
      <p aria-live="polite" className="sr-only">
        {submitted && errorCount > 0
          ? errorCount === 1
            ? common.attentionOne
            : fill(common.attentionMany, { count: errorCount })
          : ""}
      </p>
      <div className="ld-fgrid2 max-sm:grid-cols-1!">
        <TextField
          isRequired
          autoComplete="name"
          className={fieldCls}
          data-field="name"
          isInvalid={Boolean(errors.name)}
          name="name"
          value={values.name}
          variant="secondary"
          onChange={(v) => set("name", v)}
        >
          <Label>{common.fullName}</Label>
          <Input placeholder={common.namePlaceholder} />
          <FieldError>{errors.name}</FieldError>
        </TextField>
        <TextField
          isRequired
          autoComplete="email"
          className={fieldCls}
          data-field="email"
          isInvalid={Boolean(errors.email)}
          name="email"
          type="email"
          value={values.email}
          variant="secondary"
          onChange={(v) => set("email", v)}
        >
          <Label>{common.email}</Label>
          <Input placeholder={common.emailPlaceholder} />
          <FieldError>{errors.email}</FieldError>
        </TextField>
        <TextField
          isRequired
          autoComplete="organization"
          className={fieldCls}
          data-field="organisation"
          isInvalid={Boolean(errors.organisation)}
          name="organisation"
          value={values.organisation}
          variant="secondary"
          onChange={(v) => set("organisation", v)}
        >
          <Label>{dpa.organisation}</Label>
          <Input placeholder={dpa.organisationPlaceholder} />
          <FieldError>{errors.organisation}</FieldError>
        </TextField>
        <Select
          isRequired
          className={fieldCls}
          data-field="country"
          isInvalid={Boolean(errors.country)}
          placeholder={common.countryPlaceholder}
          selectedKey={values.country}
          variant="secondary"
          onSelectionChange={(k) => set("country", k === null ? null : String(k))}
        >
          <Label>{common.country}</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <FieldError>{errors.country}</FieldError>
          <Select.Popover>
            <ListBox>
              {common.countries.map((c) => (
                <ListBox.Item key={c.id} id={c.id} textValue={c.label}>
                  {c.label}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      </div>

      <div className="flex flex-col gap-2" data-field="consent">
        <Checkbox
          isInvalid={Boolean(errors.consent)}
          isSelected={values.consent}
          variant="secondary"
          onChange={(on) => set("consent", on)}
        >
          <Checkbox.Content className="text-sm">
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            <LegalText>{dpa.consent}</LegalText>
          </Checkbox.Content>
        </Checkbox>
        {errors.consent ? (
          <p className="text-sm text-danger">
            <LegalText>{errors.consent}</LegalText>
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* loading: the spinner takes the label's place and the button keeps its size */}
        <Button
          className="relative h-(--ld-control-lg)"
          data-volt=""
          isPending={pending}
          size="lg"
          type="submit"
        >
          <span className={cn(pending && "invisible")}>{dpa.submit}</span>
          {pending ? (
            <span className="absolute inset-0 flex items-center justify-center">
              <Spinner color="current" size="sm" />
            </span>
          ) : null}
        </Button>
        {note ? <LegalSpan className="ld-small text-muted">{note}</LegalSpan> : null}
      </div>
    </Form>
  );
}
