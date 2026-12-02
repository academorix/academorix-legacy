/**
 * `accountDeletionRequest` — the form on /legal/delete-account (ACA-2557, Legal v2.2 T10: "a web
 * request pathway"). The words beside it, then the client island (`deletion-request-form.tsx`).
 * The same two columns as the DPA request: the head and its sentence, the form on the far side.
 */
import type { AccountDeletionRequestSection } from "@/src/constants/marketing/content";

import { Eyebrow, Section, Title } from "../../kit/base";
import type { SectionProps } from "../types";
import { DeletionRequestForm } from "./deletion-request-form";

export function AccountDeletionRequest({
  section,
  site,
}: SectionProps<AccountDeletionRequestSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section bare head={false} id={id} labelledBy={`${id}-heading`} tight tone={section.tone}>
      <div className="grid items-start gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-w-0 flex-col items-start gap-4">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} size="h2">
            {section.title}
          </Title>
          <p className="ld-body text-muted">{section.body}</p>
        </div>
        <DeletionRequestForm
          copy={{
            emailLabel: section.emailLabel,
            emailPlaceholder: section.emailPlaceholder,
            submit: section.submit,
            note: section.note,
            sentTitle: section.sentTitle,
            sentBody: section.sentBody,
            again: section.again,
            invalidEmail: section.invalidEmail,
            limited: section.limited,
            failed: section.failed,
            honeypot: site.settings.forms.common.honeypot,
          }}
          labelledBy={`${id}-heading`}
        />
      </div>
    </Section>
  );
}
