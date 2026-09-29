/**
 * Academorix transactional emails (React Email). Templates take pre-formatted strings
 * (money via `formatMoney`, times in the recipient's zone) so rendering has no locale logic.
 *
 * Sending: the notification service renders with `renderEmail()` and sends through Resend.
 * The API key is an application secret named `ResendApiKey` (declared with `secret()` in the
 * service, value set by a human per environment) — never in this package.
 */
import { render } from "@react-email/components";
import { createElement } from "react";

import AnnouncementEmail, { type AnnouncementEmailProps } from "./emails/announcement";
import DigestEmail, { type DigestEmailProps } from "./emails/digest";
import PaymentDueEmail, { type PaymentDueEmailProps } from "./emails/payment-due";
import PaymentFailedEmail, { type PaymentFailedEmailProps } from "./emails/payment-failed";
import PickupNoticeEmail, { type PickupNoticeEmailProps } from "./emails/pickup-notice";
import ReportDigestEmail, { type ReportDigestEmailProps } from "./emails/report-digest";
import SessionChangeEmail, { type SessionChangeEmailProps } from "./emails/session-change";

export { color, font, radius } from "./tokens";
export { oklchToHex, parseOklch } from "./oklch";
export type { Academy } from "./components/layout";
export type {
  AnnouncementEmailProps,
  DigestEmailProps,
  PaymentDueEmailProps,
  PaymentFailedEmailProps,
  PickupNoticeEmailProps,
  ReportDigestEmailProps,
  SessionChangeEmailProps,
};
export {
  AnnouncementEmail,
  DigestEmail,
  PaymentDueEmail,
  PaymentFailedEmail,
  PickupNoticeEmail,
  ReportDigestEmail,
  SessionChangeEmail,
};

export interface EmailTemplates {
  announcement: AnnouncementEmailProps;
  "session-change": SessionChangeEmailProps;
  "payment-due": PaymentDueEmailProps;
  "payment-failed": PaymentFailedEmailProps;
  "pickup-notice": PickupNoticeEmailProps;
  digest: DigestEmailProps;
  "report-digest": ReportDigestEmailProps;
}
export type EmailTemplateName = keyof EmailTemplates;

/** Name → component; the names match `NotificationTemplate.emailTemplate` in `@academorix/api`. */
export const EMAIL_TEMPLATES = {
  announcement: AnnouncementEmail,
  "session-change": SessionChangeEmail,
  "payment-due": PaymentDueEmail,
  "payment-failed": PaymentFailedEmail,
  "pickup-notice": PickupNoticeEmail,
  digest: DigestEmail,
  "report-digest": ReportDigestEmail,
} as const satisfies { [K in EmailTemplateName]: (p: EmailTemplates[K]) => unknown };

const SUBJECTS: { [K in EmailTemplateName]: (p: EmailTemplates[K]) => string } = {
  announcement: (p) => p.title,
  "session-change": (p) =>
    p.change === "cancelled" ? `Cancelled: ${p.sessionTitle}` : `Moved: ${p.sessionTitle}`,
  "payment-due": (p) => `Invoice ${p.invoiceNumber} is due on ${p.dueOn}`,
  "payment-failed": (p) => `Action needed: payment for ${p.invoiceNumber} failed`,
  "pickup-notice": (p) => `${p.athleteName} was collected at ${p.at}`,
  digest: (p) => `Your daily update from ${p.academy.name}`,
  "report-digest": (p) => `${p.reportTitle} · ${p.academy.name}`,
};

/** Render a template to HTML + plain text + subject, ready for the Resend adapter. */
export async function renderEmail<K extends EmailTemplateName>(
  name: K,
  props: EmailTemplates[K],
): Promise<{ subject: string; html: string; text: string }> {
  const component = EMAIL_TEMPLATES[name] as unknown as (
    p: EmailTemplates[K],
  ) => ReturnType<typeof AnnouncementEmail>;
  const element = createElement(component, props);
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  return { subject: (SUBJECTS[name] as (p: EmailTemplates[K]) => string)(props), html, text };
}
