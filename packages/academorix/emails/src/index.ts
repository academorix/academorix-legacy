/**
 * Academorix emails (React Email). One frame (`components/layout.tsx`), one set of body parts
 * (`components/parts.tsx`), English + Arabic copy in every template. Templates take
 * pre-formatted strings (money via `formatMoney`, times in the recipient's zone) so rendering
 * has no formatting logic; `locale` picks the language and the direction.
 *
 * Sending: services render with `renderEmail()` and send through the notifications service's
 * Resend adapter. The API key is an application secret named `ResendApiKey` (declared with
 * `secret()` in the service, value set by a human per environment) — never in this package.
 */
import { render } from "./react-email";
import { createElement, type ReactElement } from "react";

import { FRAME } from "./components/frame";
import type { Academy } from "./components/layout";
import type { EmailLocale } from "./i18n";

import AcademyInviteEmail, {
  subject as academyInviteSubject,
  type AcademyInviteEmailProps,
} from "./emails/academy-invite";
import AcademyWelcomeEmail, {
  subject as academyWelcomeSubject,
  type AcademyWelcomeEmailProps,
} from "./emails/academy-welcome";
import MembershipSuspendedEmail, {
  subject as membershipSuspendedSubject,
  type MembershipSuspendedEmailProps,
} from "./emails/membership-suspended";
import NewMessageEmail, {
  subject as newMessageSubject,
  type NewMessageEmailProps,
} from "./emails/new-message";
import RegistrationNoticeEmail, {
  subject as registrationNoticeSubject,
  type RegistrationNoticeEmailProps,
} from "./emails/registration-notice";
import EventNoticeEmail, {
  subject as eventNoticeSubject,
  type EventNoticeEmailProps,
} from "./emails/event-notice";
import StaffNoticeEmail, {
  subject as staffNoticeSubject,
  type StaffNoticeEmailProps,
} from "./emails/staff-notice";
import AccountChangeEmail, {
  subject as accountChangeSubject,
  type AccountChangeEmailProps,
} from "./emails/account-change";
import EmailChangeCodeEmail, {
  subject as emailChangeCodeSubject,
  type EmailChangeCodeEmailProps,
} from "./emails/email-change-code";
import EmailChangeTakenEmail, {
  subject as emailChangeTakenSubject,
  type EmailChangeTakenEmailProps,
} from "./emails/email-change-taken";
import AccountExistsEmail, {
  subject as accountExistsSubject,
  type AccountExistsEmailProps,
} from "./emails/account-exists";
import AssistantAnswerEmail, {
  preview as assistantAnswerPreview,
  subject as assistantAnswerSubject,
  type AssistantAnswerEmailProps,
} from "./emails/assistant-answer";
import AnnouncementEmail, {
  subject as announcementSubject,
  type AnnouncementEmailProps,
} from "./emails/announcement";
import DataExportReadyEmail, {
  subject as dataExportReadySubject,
  type DataExportReadyEmailProps,
} from "./emails/data-export-ready";
import DigestEmail, { subject as digestSubject, type DigestEmailProps } from "./emails/digest";
import DocumentRequestEmail, {
  subject as documentRequestSubject,
  type DocumentRequestEmailProps,
} from "./emails/document-request";
import IncidentReportEmail, {
  subject as incidentReportSubject,
  type IncidentReportEmailProps,
} from "./emails/incident-report";
import LeadMessageEmail, {
  subject as leadMessageSubject,
  type LeadMessageEmailProps,
} from "./emails/lead-message";
import LeadAcknowledgedEmail, {
  subject as leadAcknowledgedSubject,
  type LeadAcknowledgedEmailProps,
  type LeadAcknowledgedKind,
} from "./emails/lead-acknowledged";
import LeadReceivedEmail, {
  subject as leadReceivedSubject,
  type LeadReceivedEmailProps,
} from "./emails/lead-received";
import MarketingCampaignEmail, {
  subject as marketingCampaignSubject,
  type MarketingCampaignEmailProps,
} from "./emails/marketing-campaign";
import MagicLinkEmail, {
  subject as magicLinkSubject,
  type MagicLinkEmailProps,
} from "./emails/magic-link";
import OperatorSignInEmail, {
  subject as operatorSignInSubject,
  type OperatorSignInEmailProps,
} from "./emails/operator-sign-in";
import OneTimeCodeEmail, {
  subject as oneTimeCodeSubject,
  type OneTimeCodeEmailProps,
} from "./emails/one-time-code";
import PasswordBreachedEmail, {
  subject as passwordBreachedSubject,
  type PasswordBreachedEmailProps,
} from "./emails/password-breached";
import PasswordChangedEmail, {
  subject as passwordChangedSubject,
  type PasswordChangedEmailProps,
} from "./emails/password-changed";
import DomainStatusEmail, {
  subject as domainStatusSubject,
  type DomainStatusEmailProps,
} from "./emails/domain-status";
import FactorChangedEmail, {
  subject as factorChangedSubject,
  type FactorChangedEmailProps,
} from "./emails/factor-changed";
import AccountRecoveryEmail, {
  subject as accountRecoverySubject,
  type AccountRecoveryEmailProps,
  type AccountRecoveryStage,
} from "./emails/account-recovery";
import EmailUnlockedEmail, {
  subject as emailUnlockedSubject,
  type EmailUnlockedEmailProps,
} from "./emails/email-unlocked";
import NewSignInEmail, {
  subject as newSignInSubject,
  type NewSignInEmailProps,
} from "./emails/new-sign-in";
import SignInAttemptsEmail, {
  subject as signInAttemptsSubject,
  type SignInAttemptsEmailProps,
} from "./emails/sign-in-attempts";
import PaymentDueEmail, {
  subject as paymentDueSubject,
  type PaymentDueEmailProps,
} from "./emails/payment-due";
import PaymentFailedEmail, {
  subject as paymentFailedSubject,
  type PaymentFailedEmailProps,
} from "./emails/payment-failed";
import PaymentReceiptEmail, {
  subject as paymentReceiptSubject,
  type PaymentReceiptEmailProps,
} from "./emails/payment-receipt";
import PickupNoticeEmail, {
  subject as pickupNoticeSubject,
  type PickupNoticeEmailProps,
} from "./emails/pickup-notice";
import ReportDigestEmail, {
  subject as reportDigestSubject,
  type ReportDigestEmailProps,
} from "./emails/report-digest";
import ResetPasswordEmail, {
  subject as resetPasswordSubject,
  type ResetPasswordEmailProps,
} from "./emails/reset-password";
import SessionChangeEmail, {
  subject as sessionChangeSubject,
  type SessionChangeEmailProps,
} from "./emails/session-change";
import FamilyInviteEmail, {
  subject as familyInviteSubject,
  type FamilyInviteEmailProps,
} from "./emails/family-invite";
import StaffInviteEmail, {
  subject as staffInviteSubject,
  type StaffInviteEmailProps,
  type StaffInviteRole,
} from "./emails/staff-invite";
import StaffTaskEmail, {
  subject as staffTaskSubject,
  type StaffTaskEmailProps,
  type StaffTaskKind,
} from "./emails/staff-task";
import TrialReminderEmail, {
  subject as trialReminderSubject,
  type TrialReminderEmailProps,
} from "./emails/trial-reminder";
import VerifyEmail, {
  subject as verifyEmailSubject,
  type VerifyEmailProps,
} from "./emails/verify-email";

export { color, font, radius } from "./tokens";
export { oklchToHex, parseOklch } from "./oklch";
export {
  EMAIL_LOCALES,
  emailLocale,
  isRtl,
  type EmailCopy,
  type EmailLocale,
  type FullCopy,
} from "./i18n";
export {
  accountRecoveryNotice,
  type AccountRecoveryNoticeStage,
  type AccountRecoveryNoticeWords,
} from "./account-recovery-notice";
export { Blocks } from "./components/blocks";
export { EVENT_NOTICE_KINDS, type EventNoticeKind } from "./emails/event-notice";
export {
  SAFEGUARDING_NOTICE_KINDS,
  type SafeguardingNoticeKind,
  type StaffNoticeKind,
} from "./emails/staff-notice";
export type { EmailBlock } from "./components/blocks";
export type { Academy, AcademyContact } from "./components/layout";
export { brandOf, type EmailBrand } from "./components/brand";
export { personName } from "./names";
export { assistantAnswerPreview };
export {
  ACCOUNT_CHANGES,
  accountChangeDevice,
  accountChangeLine,
  accountChangePushBody,
  type AccountChange,
  type AccountChangeDevice,
} from "./emails/account-change";
export type {
  AcademyInviteEmailProps,
  AcademyWelcomeEmailProps,
  AccountChangeEmailProps,
  AccountExistsEmailProps,
  AccountRecoveryEmailProps,
  AccountRecoveryStage,
  EmailChangeCodeEmailProps,
  EmailChangeTakenEmailProps,
  AnnouncementEmailProps,
  AssistantAnswerEmailProps,
  DigestEmailProps,
  DocumentRequestEmailProps,
  FactorChangedEmailProps,
  EmailUnlockedEmailProps,
  FamilyInviteEmailProps,
  IncidentReportEmailProps,
  LeadAcknowledgedEmailProps,
  LeadAcknowledgedKind,
  LeadMessageEmailProps,
  LeadReceivedEmailProps,
  MagicLinkEmailProps,
  MarketingCampaignEmailProps,
  MembershipSuspendedEmailProps,
  NewMessageEmailProps,
  NewSignInEmailProps,
  PasswordBreachedEmailProps,
  PasswordChangedEmailProps,
  DomainStatusEmailProps,
  PaymentDueEmailProps,
  PaymentFailedEmailProps,
  PaymentReceiptEmailProps,
  PickupNoticeEmailProps,
  RegistrationNoticeEmailProps,
  ReportDigestEmailProps,
  ResetPasswordEmailProps,
  SessionChangeEmailProps,
  SignInAttemptsEmailProps,
  StaffInviteEmailProps,
  StaffInviteRole,
  StaffNoticeEmailProps,
  EventNoticeEmailProps,
  StaffTaskEmailProps,
  StaffTaskKind,
  TrialReminderEmailProps,
  VerifyEmailProps,
};
export {
  AcademyInviteEmail,
  AcademyWelcomeEmail,
  AccountChangeEmail,
  AccountExistsEmail,
  AccountRecoveryEmail,
  EmailChangeCodeEmail,
  EmailChangeTakenEmail,
  AnnouncementEmail,
  AssistantAnswerEmail,
  DigestEmail,
  DocumentRequestEmail,
  FactorChangedEmail,
  EmailUnlockedEmail,
  FamilyInviteEmail,
  IncidentReportEmail,
  LeadAcknowledgedEmail,
  LeadMessageEmail,
  LeadReceivedEmail,
  MagicLinkEmail,
  MarketingCampaignEmail,
  MembershipSuspendedEmail,
  NewMessageEmail,
  NewSignInEmail,
  PasswordBreachedEmail,
  PasswordChangedEmail,
  DomainStatusEmail,
  PaymentDueEmail,
  PaymentFailedEmail,
  PaymentReceiptEmail,
  PickupNoticeEmail,
  RegistrationNoticeEmail,
  ReportDigestEmail,
  ResetPasswordEmail,
  SessionChangeEmail,
  SignInAttemptsEmail,
  StaffInviteEmail,
  StaffNoticeEmail,
  EventNoticeEmail,
  StaffTaskEmail,
  TrialReminderEmail,
  VerifyEmail,
};

export interface EmailTemplates {
  // Academy → family / staff (academy frame, signed "by ACADEMORIX")
  announcement: AnnouncementEmailProps;
  "session-change": SessionChangeEmailProps;
  "payment-due": PaymentDueEmailProps;
  "payment-failed": PaymentFailedEmailProps;
  "payment-receipt": PaymentReceiptEmailProps;
  "document-request": DocumentRequestEmailProps;
  "pickup-notice": PickupNoticeEmailProps;
  "incident-report": IncidentReportEmailProps;
  digest: DigestEmailProps;
  "report-digest": ReportDigestEmailProps;
  "staff-invite": StaffInviteEmailProps;
  "staff-task": StaffTaskEmailProps;
  "family-invite": FamilyInviteEmailProps;
  "lead-message": LeadMessageEmailProps;
  "marketing-campaign": MarketingCampaignEmailProps;
  "membership-suspended": MembershipSuspendedEmailProps;
  "new-message": NewMessageEmailProps;
  "registration-notice": RegistrationNoticeEmailProps;
  "staff-notice": StaffNoticeEmailProps;
  "event-notice": EventNoticeEmailProps;
  "assistant-answer": AssistantAnswerEmailProps;
  // Academorix's own (account, security, plan)
  "verify-email": VerifyEmailProps;
  "magic-link": MagicLinkEmailProps;
  "one-time-code": OneTimeCodeEmailProps;
  "operator-sign-in": OperatorSignInEmailProps;
  "academy-invite": AcademyInviteEmailProps;
  "account-exists": AccountExistsEmailProps;
  "reset-password": ResetPasswordEmailProps;
  "new-sign-in": NewSignInEmailProps;
  "sign-in-attempts": SignInAttemptsEmailProps;
  "factor-changed": FactorChangedEmailProps;
  "account-recovery": AccountRecoveryEmailProps;
  "account-change": AccountChangeEmailProps;
  "email-change-code": EmailChangeCodeEmailProps;
  "email-change-taken": EmailChangeTakenEmailProps;
  "email-unlocked": EmailUnlockedEmailProps;
  "password-breached": PasswordBreachedEmailProps;
  "password-changed": PasswordChangedEmailProps;
  "domain-status": DomainStatusEmailProps;
  "academy-welcome": AcademyWelcomeEmailProps;
  "trial-reminder": TrialReminderEmailProps;
  "data-export-ready": DataExportReadyEmailProps;
  // Website → the Academorix team inbox
  "lead-received": LeadReceivedEmailProps;
  // Website → the visitor who sent a landing form (NL2)
  "lead-acknowledged": LeadAcknowledgedEmailProps;
}
export type EmailTemplateName = keyof EmailTemplates;

type Template<P> = ((p: P) => ReactElement) & { PreviewProps?: P };

/** Name → component; the names match `NotificationTemplate.emailTemplate` in `@academorix/api`. */
export const EMAIL_TEMPLATES: { [K in EmailTemplateName]: Template<EmailTemplates[K]> } = {
  announcement: AnnouncementEmail,
  "session-change": SessionChangeEmail,
  "payment-due": PaymentDueEmail,
  "payment-failed": PaymentFailedEmail,
  "payment-receipt": PaymentReceiptEmail,
  "document-request": DocumentRequestEmail,
  "pickup-notice": PickupNoticeEmail,
  "incident-report": IncidentReportEmail,
  digest: DigestEmail,
  "report-digest": ReportDigestEmail,
  "staff-invite": StaffInviteEmail,
  "staff-task": StaffTaskEmail,
  "family-invite": FamilyInviteEmail,
  "lead-message": LeadMessageEmail,
  "marketing-campaign": MarketingCampaignEmail,
  "membership-suspended": MembershipSuspendedEmail,
  "new-message": NewMessageEmail,
  "registration-notice": RegistrationNoticeEmail,
  "staff-notice": StaffNoticeEmail,
  "event-notice": EventNoticeEmail,
  "assistant-answer": AssistantAnswerEmail,
  "verify-email": VerifyEmail,
  "magic-link": MagicLinkEmail,
  "one-time-code": OneTimeCodeEmail,
  "operator-sign-in": OperatorSignInEmail,
  "academy-invite": AcademyInviteEmail,
  "account-exists": AccountExistsEmail,
  "reset-password": ResetPasswordEmail,
  "new-sign-in": NewSignInEmail,
  "sign-in-attempts": SignInAttemptsEmail,
  "factor-changed": FactorChangedEmail,
  "account-recovery": AccountRecoveryEmail,
  "account-change": AccountChangeEmail,
  "email-change-code": EmailChangeCodeEmail,
  "email-change-taken": EmailChangeTakenEmail,
  "email-unlocked": EmailUnlockedEmail,
  "password-breached": PasswordBreachedEmail,
  "password-changed": PasswordChangedEmail,
  "domain-status": DomainStatusEmail,
  "academy-welcome": AcademyWelcomeEmail,
  "trial-reminder": TrialReminderEmail,
  "data-export-ready": DataExportReadyEmail,
  "lead-received": LeadReceivedEmail,
  "lead-acknowledged": LeadAcknowledgedEmail,
};

/** Subject line per template, in the template's locale. */
export const SUBJECTS: { [K in EmailTemplateName]: (p: EmailTemplates[K]) => string } = {
  announcement: announcementSubject,
  "session-change": sessionChangeSubject,
  "payment-due": paymentDueSubject,
  "payment-failed": paymentFailedSubject,
  "payment-receipt": paymentReceiptSubject,
  "document-request": documentRequestSubject,
  "pickup-notice": pickupNoticeSubject,
  "incident-report": incidentReportSubject,
  digest: digestSubject,
  "report-digest": reportDigestSubject,
  "staff-invite": staffInviteSubject,
  "staff-task": staffTaskSubject,
  "family-invite": familyInviteSubject,
  "lead-message": leadMessageSubject,
  "marketing-campaign": marketingCampaignSubject,
  "membership-suspended": membershipSuspendedSubject,
  "new-message": newMessageSubject,
  "registration-notice": registrationNoticeSubject,
  "staff-notice": staffNoticeSubject,
  "event-notice": eventNoticeSubject,
  "assistant-answer": assistantAnswerSubject,
  "verify-email": verifyEmailSubject,
  "magic-link": magicLinkSubject,
  "one-time-code": oneTimeCodeSubject,
  "operator-sign-in": operatorSignInSubject,
  "academy-invite": academyInviteSubject,
  "account-exists": accountExistsSubject,
  "reset-password": resetPasswordSubject,
  "new-sign-in": newSignInSubject,
  "sign-in-attempts": signInAttemptsSubject,
  "factor-changed": factorChangedSubject,
  "account-recovery": accountRecoverySubject,
  "account-change": accountChangeSubject,
  "email-change-code": emailChangeCodeSubject,
  "email-change-taken": emailChangeTakenSubject,
  "email-unlocked": emailUnlockedSubject,
  "password-breached": passwordBreachedSubject,
  "password-changed": passwordChangedSubject,
  "domain-status": domainStatusSubject,
  "academy-welcome": academyWelcomeSubject,
  "trial-reminder": trialReminderSubject,
  "data-export-ready": dataExportReadySubject,
  "lead-received": leadReceivedSubject,
  "lead-acknowledged": leadAcknowledgedSubject,
};

export interface RenderedEmail {
  subject: string;
  html: string;
  /** The plain-text part — always present (clients that block HTML, screen readers, spam filters). */
  text: string;
}

/** Render a template to subject + HTML + plain text, ready for the Resend adapter. */
export async function renderEmail<K extends EmailTemplateName>(
  name: K,
  props: EmailTemplates[K],
): Promise<RenderedEmail> {
  const component = EMAIL_TEMPLATES[name] as Template<EmailTemplates[K]>;
  const element = createElement(component, props);
  const [html, text] = await Promise.all([
    render(element),
    // Headings keep their case (html-to-text upper-cases h1 by default — wrong for names). The
    // frame's header is branding: the plain text starts with the message (a one-time code first).
    render(element, {
      plainText: true,
      htmlToTextOptions: {
        selectors: [
          { selector: "h1", options: { uppercase: false } },
          { selector: `.${FRAME.head}`, format: "skip" },
        ],
      },
    }),
  ]);
  return { subject: SUBJECTS[name](props), html, text };
}

/**
 * #65: the emails Settings → Notifications → Email branding previews and test-sends — one per
 * kind the academy's families and staff get (sign-in link, invite, reset, verify, invoice,
 * receipt, reminder). Each renders from its sample `PreviewProps` (no real person, link or
 * amount) inside the academy's own frame.
 */
export const BRANDING_PREVIEW_TEMPLATES = [
  "magic-link",
  "staff-invite",
  "family-invite",
  "reset-password",
  "verify-email",
  "payment-due",
  "payment-receipt",
  "session-change",
] as const satisfies readonly EmailTemplateName[];
export type BrandingPreviewTemplate = (typeof BRANDING_PREVIEW_TEMPLATES)[number];

export function renderBrandingPreview(
  name: BrandingPreviewTemplate,
  academy: Academy,
  locale: EmailLocale = "en",
): Promise<RenderedEmail> {
  const sample = EMAIL_TEMPLATES[name].PreviewProps as EmailTemplates[typeof name];
  return renderEmail(name, { ...sample, academy, locale } as never);
}

/**
 * SMS body in the domain-bound one-time-code format: iOS / Android autofill and WebOTP read the
 * last line (`@host #code`) and only offer the code on that origin.
 */
export function otpSmsBody(code: string, host = "academorix.com"): string {
  return `${code} is your Academorix code. Do not share it.\n\n@${host} #${code}`;
}
