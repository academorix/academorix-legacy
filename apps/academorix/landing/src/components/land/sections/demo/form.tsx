"use client";

/**
 * The demo request's fields, drawn as on the canvas v43 LandDemo board: the heading, the plan
 * notice, the error summary, two columns of fields (name, email, phone, academy, then role, size
 * and country as one-choice pickers), the sports, the message, the consent, the action and the
 * privacy line with the flag of the country the copy names (Qatar, beside the Doha line). The
 * board draws the sports as toggle chips; the UI standard's picker rule ("several choices: the
 * Picker in multiple mode") wins, so they stay the picker. Values, errors and submitting live in
 * `./booking-client.tsx` (they survive a failed request); this file only draws them.
 *
 * Every field state: rest, hover, focus, invalid (danger edge, the message under it with its icon,
 * linked from the summary), disabled while the request is on its way, and submitting (the button's
 * spinner, its size unchanged).
 */
import { CircleInfo, TriangleExclamation } from "@gravity-ui/icons";
import {
  Button,
  Checkbox,
  Description,
  FieldError,
  Form,
  Input,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import type { FormEvent } from "react";

import type { FormsCopy, LabeledOption } from "@/src/constants/marketing/content";
import type { DemoBookingCopy } from "@/src/constants/marketing/content/schema/land/demo.constant";
import { fill, fillNodes } from "@/src/constants/marketing/copy.constant";

import { SmartLink } from "../../util/smart-link";
import { CountryFlag } from "../../kit/country-flag";
import { Honeypot } from "../../util/honeypot";
import { LegalSpan, LegalText } from "../../util/legal-lang";
import { FieldMessage, LabelText, Picker } from "./pickers";
import { FIELD_ORDER, type Errors, type Field, type Values } from "./values";

const fieldCls = "flex min-w-0 flex-col gap-1.5";
const errorCls = "flex items-start gap-1.5 px-0 text-[13px] leading-snug font-medium";

/** A text field's message under it: icon and words on one line. */
function TextError({ children }: { children?: string }) {
  return (
    <FieldError className={errorCls}>
      <TriangleExclamation aria-hidden="true" className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </FieldError>
  );
}

export function DemoFields({
  locale,
  formId,
  copy,
  booking,
  values,
  errors,
  summary,
  alert,
  pending,
  plans,
  sports,
  trap,
  onTrap,
  onChange,
  onBlur,
  onFocusField,
  onSubmit,
}: {
  /** The page's language (the error summary joins field names the way it does). */
  locale: string;
  formId: string;
  copy: FormsCopy;
  booking: DemoBookingCopy;
  values: Values;
  errors: Errors;
  /** Fields listed in the error summary (after a press on the action). */
  summary: Field[];
  /** A form-level message (a request the server refused without naming a field). */
  alert: string | null;
  pending: boolean;
  /** The plans `?plan=` may name (the notice of the named one shows). */
  plans: readonly LabeledOption[];
  sports: readonly LabeledOption[];
  trap: string;
  onTrap: (v: string) => void;
  onChange: <K extends keyof Values>(k: K, v: Values[K]) => void;
  onBlur: (k: Field) => void;
  onFocusField: (k: Field) => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
}) {
  const { common, demo } = copy;
  const labels: Record<Field, string> = {
    name: common.fullName,
    email: common.email,
    phone: demo.phone,
    academy: demo.academy,
    role: demo.role,
    size: demo.size,
    country: common.country,
    sports: demo.sports,
    consent: booking.consentName,
  };
  const listed = FIELD_ORDER.filter((k) => summary.includes(k));
  const listParts = new Intl.ListFormat(locale, { type: "conjunction" }).formatToParts(
    listed.map((k) => k),
  );
  const [privacyBefore = "", privacyAfter = ""] = booking.privacy.split("{link}");

  return (
    <Form
      aria-labelledby={`${formId}-title`}
      className="ld-form relative min-w-0 gap-5!"
      validationBehavior="aria"
      onSubmit={onSubmit}
    >
      <div className="flex flex-col gap-2">
        <h2 className="ld-h3" id={`${formId}-title`}>
          {booking.formTitle}
        </h2>
        {/* One notice per plan, hidden; `?plan=` shows its own before the first paint
            (`./booking.tsx`), so nothing moves after load. */}
        {plans.map((p) => (
          <p
            key={p.id}
            className="hidden items-start gap-2 rounded-(--radius-lg) bg-accent-soft px-3 py-2.5 text-[14px] leading-snug text-accent-soft-foreground"
            data-plan-notice={p.id}
          >
            <CircleInfo aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{fillNodes(demo.planNotice, { plan: <strong>{p.label}</strong> })}</span>
          </p>
        ))}
      </div>

      <Honeypot label={common.honeypot} value={trap} onChange={onTrap} />

      <div aria-live="assertive" className={listed.length || alert ? "contents" : "sr-only"}>
        {listed.length ? (
          <div
            className="flex items-start gap-2 rounded-(--radius-lg) bg-danger-soft px-3 py-2.5 text-[14px] leading-snug text-danger-soft-foreground"
            role="alert"
          >
            <TriangleExclamation aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>
              <b>
                {listed.length === 1
                  ? common.attentionOne
                  : fill(common.attentionMany, { count: listed.length })}
              </b>{" "}
              {listParts.map((p, i) =>
                p.type === "element" ? (
                  <button
                    key={i}
                    className="rounded-[2px] font-semibold underline underline-offset-3 hover:decoration-2 active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    type="button"
                    onClick={() => onFocusField(p.value as Field)}
                  >
                    <LabelText>{labels[p.value as Field]}</LabelText>
                  </button>
                ) : (
                  <span key={i}>{p.value}</span>
                ),
              )}
              .
            </span>
          </div>
        ) : alert ? (
          <p
            className="flex items-start gap-2 rounded-(--radius-lg) bg-danger-soft px-3 py-2.5 text-[14px] leading-snug text-danger-soft-foreground"
            role="alert"
          >
            <TriangleExclamation aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{alert}</span>
          </p>
        ) : null}
      </div>

      <div className="ld-fgrid2 items-start">
        <TextField
          autoComplete="name"
          className={fieldCls}
          data-field="name"
          isDisabled={pending}
          isInvalid={Boolean(errors.name)}
          name="name"
          value={values.name}
          variant="secondary"
          onBlur={() => onBlur("name")}
          onChange={(v) => onChange("name", v)}
        >
          <Label>{common.fullName}</Label>
          <Input placeholder={common.namePlaceholder} />
          <TextError>{errors.name}</TextError>
        </TextField>
        <TextField
          autoComplete="email"
          className={fieldCls}
          data-field="email"
          isDisabled={pending}
          isInvalid={Boolean(errors.email)}
          name="email"
          type="email"
          value={values.email}
          variant="secondary"
          onBlur={() => onBlur("email")}
          onChange={(v) => onChange("email", v)}
        >
          <Label>{common.email}</Label>
          <Input dir="ltr" placeholder={common.emailPlaceholder} />
          <TextError>{errors.email}</TextError>
        </TextField>
        <TextField
          autoComplete="tel"
          className={fieldCls}
          data-field="phone"
          isDisabled={pending}
          isInvalid={Boolean(errors.phone)}
          name="phone"
          type="tel"
          value={values.phone}
          variant="secondary"
          onBlur={() => onBlur("phone")}
          onChange={(v) => onChange("phone", v)}
        >
          <Label>
            <LabelText>{demo.phone}</LabelText>
          </Label>
          <Input dir="ltr" placeholder={demo.phonePlaceholder} />
          <TextError>{errors.phone}</TextError>
        </TextField>
        <TextField
          autoComplete="organization"
          className={fieldCls}
          data-field="academy"
          isDisabled={pending}
          isInvalid={Boolean(errors.academy)}
          name="academy"
          value={values.academy}
          variant="secondary"
          onBlur={() => onBlur("academy")}
          onChange={(v) => onChange("academy", v)}
        >
          <Label>{demo.academy}</Label>
          <Input placeholder={demo.academyPlaceholder} />
          <TextError>{errors.academy}</TextError>
        </TextField>
        <Picker
          copy={booking.picker}
          error={errors.role}
          field="role"
          isDisabled={pending}
          label={demo.role}
          mode="single"
          options={demo.roles}
          placeholder={common.chooseOne}
          value={values.role ? [values.role] : []}
          onChange={(v) => onChange("role", v.at(-1) ?? null)}
        />
        <Picker
          copy={booking.picker}
          error={errors.size}
          field="size"
          isDisabled={pending}
          label={demo.size}
          mode="single"
          options={demo.sizes}
          placeholder={common.chooseOne}
          value={values.size ? [values.size] : []}
          onChange={(v) => onChange("size", v.at(-1) ?? null)}
        />
        <Picker
          copy={booking.picker}
          error={errors.country}
          field="country"
          isDisabled={pending}
          label={common.country}
          mode="single"
          options={common.countries}
          placeholder={common.countryPlaceholder}
          value={values.country ? [values.country] : []}
          onChange={(v) => onChange("country", v.at(-1) ?? null)}
        />
        {booking.time ? (
          <Picker
            copy={booking.picker}
            field="time"
            isDisabled={pending}
            label={booking.time.label}
            mode="single"
            options={booking.time.options}
            placeholder={common.chooseOne}
            value={values.time ? [values.time] : []}
            onChange={(v) => onChange("time", v.at(-1) ?? null)}
          />
        ) : null}
      </div>

      <Picker
        copy={booking.picker}
        error={errors.sports}
        field="sports"
        isDisabled={pending}
        label={`${demo.sports} ${common.chooseAll}`}
        mode="multiple"
        options={sports}
        placeholder={common.chooseOne}
        value={values.sports}
        onChange={(v) => onChange("sports", v)}
      />

      <TextField
        className={fieldCls}
        data-field="message"
        isDisabled={pending}
        name="message"
        value={values.message}
        variant="secondary"
        onChange={(v) => onChange("message", v)}
      >
        <Label>
          <LabelText>{demo.message}</LabelText>
        </Label>
        <TextArea maxLength={2000} placeholder={demo.messagePlaceholder} rows={3} />
        <Description className="text-[13px]">{demo.messageHint}</Description>
      </TextField>

      <div className="flex flex-col gap-1.5" data-field="consent">
        <Checkbox
          isDisabled={pending}
          isInvalid={Boolean(errors.consent)}
          isSelected={values.consent}
          variant="secondary"
          onChange={(on) => onChange("consent", on)}
        >
          <Checkbox.Content className="min-h-11 items-start py-1 text-[14px] leading-snug">
            <Checkbox.Control className="mt-0.5">
              <Checkbox.Indicator />
            </Checkbox.Control>
            <LegalText>{demo.consent}</LegalText>
          </Checkbox.Content>
        </Checkbox>
        {errors.consent ? (
          <FieldMessage>
            <LegalText>{errors.consent}</LegalText>
          </FieldMessage>
        ) : null}
      </div>

      {booking.marketing ? (
        // ACA-2153: a separate, optional opt-in, unticked until the visitor ticks it.
        <div className="-mt-3 flex flex-col gap-0.5" data-field="marketing">
          <Checkbox
            aria-describedby={`${formId}-marketing-hint`}
            isDisabled={pending}
            isSelected={values.marketing}
            name="marketing"
            variant="secondary"
            onChange={(on) => onChange("marketing", on)}
          >
            <Checkbox.Content className="min-h-11 items-start py-1 text-[14px] leading-snug">
              <Checkbox.Control className="mt-0.5">
                <Checkbox.Indicator />
              </Checkbox.Control>
              <span>
                <LabelText>{booking.marketing.label}</LabelText>
              </span>
            </Checkbox.Content>
          </Checkbox>
          <span className="-mt-2.5 ps-7 text-[13px] text-muted" id={`${formId}-marketing-hint`}>
            {booking.marketing.hint}
          </span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          className="whitespace-nowrap"
          data-volt=""
          isPending={pending}
          size="lg"
          type="submit"
        >
          {demo.submit}
        </Button>
        <span className="ld-small text-muted">{common.requiredUnlessOptional}</span>
      </div>

      <p className="ld-fine flex items-start gap-2.5 border-t border-separator pt-4 text-muted">
        <CountryFlag className="mt-0.5" code="QA" label={booking.flag} size="sm" />
        <LegalSpan>
          {privacyBefore}
          <SmartLink
            className="rounded-[2px] text-link underline underline-offset-3 hover:text-foreground active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={booking.privacyLink.href}
          >
            {booking.privacyLink.label}
          </SmartLink>
          {privacyAfter}
        </LegalSpan>
      </p>
    </Form>
  );
}
