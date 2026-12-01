import type {
  AcademyPlanId,
  AcademyPlanStatus,
  AddOnId,
  AppStoreCategoryId,
  InstallRefusal,
  StoreDataKind,
} from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import type { InstallStep, ShownRole } from "./install-model";

/*
 * The install drawer's words by id (ACA-2606): each map is typed against the catalogue's keys, so a
 * missing word fails the build. Its own module so the Apps page's Requests tab and the drawer share
 * them without the page loading the drawer.
 */

export const CATEGORY_NAME: Record<AppStoreCategoryId, AcademorixMessageKey> = {
  grow: "console.apps.install.category.grow",
  money: "console.apps.install.category.money",
  brand: "console.apps.install.category.brand",
  reach: "console.apps.install.category.reach",
  pitch: "console.apps.install.category.pitch",
  developers: "console.apps.install.category.developers",
  room: "console.apps.install.category.room",
};

/** The store's apps by name; an add-on the store does not list has none (the server refuses it). */
export const APP_NAME: Partial<Record<AddOnId, AcademorixMessageKey>> = {
  own_domain: "console.apps.install.app.own_domain",
  white_label: "console.apps.install.app.white_label",
  email_sender: "console.apps.install.app.email_sender",
  whatsapp_number: "console.apps.install.app.whatsapp_number",
  payroll: "console.apps.install.app.payroll",
  live_streaming: "console.apps.install.app.live_streaming",
  developer_api: "console.apps.install.app.developer_api",
  branded_app: "console.apps.install.app.branded_app",
  ads_connector: "console.apps.install.app.ads_connector",
  premium_support: "console.apps.install.app.premium_support",
  guided_onboarding: "console.apps.install.app.guided_onboarding",
  identity_checks: "console.apps.install.app.identity_checks",
  background_checks: "console.apps.install.app.background_checks",
  wearables: "console.apps.install.app.wearables",
  sms_sender_ae: "console.apps.install.app.sms_sender_ae",
  sms_sender_sa: "console.apps.install.app.sms_sender_sa",
};

export const DATA_KIND: Record<StoreDataKind, AcademorixMessageKey> = {
  academy_name: "console.apps.install.data.academy_name",
  academy_records: "console.apps.install.data.academy_records",
  academy_address: "console.apps.install.data.academy_address",
  ad_click_ids: "console.apps.install.data.ad_click_ids",
  api_records: "console.apps.install.data.api_records",
  app_listing: "console.apps.install.data.app_listing",
  brand_look: "console.apps.install.data.brand_look",
  busy_times: "console.apps.install.data.busy_times",
  calendar_entries: "console.apps.install.data.calendar_entries",
  card_numbers: "console.apps.install.data.card_numbers",
  check_result: "console.apps.install.data.check_result",
  check_subject: "console.apps.install.data.check_subject",
  children_data: "console.apps.install.data.children_data",
  chosen_events: "console.apps.install.data.chosen_events",
  community_posts: "console.apps.install.data.community_posts",
  domain_records: "console.apps.install.data.domain_records",
  email_recipients: "console.apps.install.data.email_recipients",
  email_text: "console.apps.install.data.email_text",
  hashed_contacts: "console.apps.install.data.hashed_contacts",
  home_addresses: "console.apps.install.data.home_addresses",
  identity_document: "console.apps.install.data.identity_document",
  imported_records: "console.apps.install.data.imported_records",
  invoices: "console.apps.install.data.invoices",
  leads: "console.apps.install.data.leads",
  medical: "console.apps.install.data.medical",
  message_text: "console.apps.install.data.message_text",
  names: "console.apps.install.data.names",
  national_id_number: "console.apps.install.data.national_id_number",
  passwords: "console.apps.install.data.passwords",
  pay_runs: "console.apps.install.data.pay_runs",
  payer_billing: "console.apps.install.data.payer_billing",
  payments: "console.apps.install.data.payments",
  phone_numbers: "console.apps.install.data.phone_numbers",
  player_stats: "console.apps.install.data.player_stats",
  powered_by: "console.apps.install.data.powered_by",
  provider_account: "console.apps.install.data.provider_account",
  safeguarding: "console.apps.install.data.safeguarding",
  sender_address: "console.apps.install.data.sender_address",
  sender_name: "console.apps.install.data.sender_name",
  staff_credentials: "console.apps.install.data.staff_credentials",
  staff_pay: "console.apps.install.data.staff_pay",
  stream_video: "console.apps.install.data.stream_video",
  support_conversations: "console.apps.install.data.support_conversations",
  verified_identity: "console.apps.install.data.verified_identity",
  wearable_sessions: "console.apps.install.data.wearable_sessions",
};

export const ROLE: Record<ShownRole, AcademorixMessageKey> = {
  owner: "console.apps.install.role.owner",
  admin: "console.apps.install.role.admin",
  branch_manager: "console.apps.install.role.branch_manager",
  finance: "console.apps.install.role.finance",
  head_coach: "console.apps.install.role.head_coach",
  coach: "console.apps.install.role.coach",
  front_desk: "console.apps.install.role.front_desk",
  medical: "console.apps.install.role.medical",
  dsl: "console.apps.install.role.dsl",
  viewer: "console.apps.install.role.viewer",
  guardian: "console.apps.install.role.guardian",
  athlete: "console.apps.install.role.athlete",
};

export const PLAN: Record<AcademyPlanId, AcademorixMessageKey> = {
  starter: "console.apps.install.plan.starter",
  pro: "console.apps.install.plan.pro",
  business: "console.apps.install.plan.business",
  enterprise: "console.apps.install.plan.enterprise",
};

export const PLAN_STATUS: Record<AcademyPlanStatus, AcademorixMessageKey> = {
  active: "console.apps.install.planStatus.active",
  trialing: "console.apps.install.planStatus.trialing",
  read_only: "console.apps.install.planStatus.read_only",
};

export const REFUSAL: Record<InstallRefusal, AcademorixMessageKey> = {
  coming: "console.apps.install.refused.coming",
  unlisted: "console.apps.install.refused.unlisted",
  included: "console.apps.install.refused.included",
  not_sold: "console.apps.install.refused.not_sold",
  unpriced: "console.apps.install.refused.unpriced",
  running: "console.apps.install.refused.running",
  not_staff: "console.apps.install.refused.not_staff",
  billing_pending: "console.apps.install.refused.billing_pending",
};

export const STEP_TITLE: Record<InstallStep, AcademorixMessageKey> = {
  academy: "console.apps.install.step.academy",
  access: "console.apps.install.step.access",
  on: "console.apps.install.step.on",
};
