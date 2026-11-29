/**
 * The Apps store catalogue, as written by people (ACA-2603, wave a2): one row per app, holding only
 * what the product cannot tell by itself. Everything else (category, status, prices, plans, the
 * four captures of each screenshot, partner marks, processing countries) is read from the product
 * by `catalogue.ts`, and `scripts/gen-apps-store-catalogue.mjs` writes the result to
 * `catalogue.generated.json`, failing on any problem `catalogue-check.ts` finds.
 *
 * One row for every provider of the integrations directory (`INTEGRATION_DIRECTORY`, in its order)
 * and every add-on the shared category list files as an app (`STORE_ADD_ON_IDS`, in the price
 * book's order); the check fails on a missing, extra or repeated row.
 *
 * What each row says is read from the code, not hoped for:
 *   - the disclosure (reads / changes / never) follows what the service sends or keeps
 *     (the processor catalogue's `personalData`, the landing's add-on pages, the service code), and
 *     `notBuilt` is written only while the app is Coming;
 *   - `permission` is the permission the service checks before the change (e.g. SMS providers and
 *     webhooks: `settings.tenant.edit`; Stripe Connect: `finance.manage`); anything sold at a price
 *     or under a contract is decided by `settings.billing.manage` ("staff ask, an owner decides");
 *   - `processors` are the processor catalogue's keys; `untracedProvider` marks an outside provider
 *     the catalogue has not traced yet (never a guessed country);
 *   - screenshots are shots of the docs screenshot catalogue (apps/docs/lib/shots.catalogue.json),
 *     captured by the pipeline in en and ar, light and dark (ACA-2688);
 *   - `icon` is the partner's own mark (or its name) for a partner's app, and the tile of the app
 *     icon family for one of ours (board AppsStoreIcons; `STORE_APP_ICON_NAMES`);
 *   - `ifDisconnected` says what happens if the academy disconnects it, in the closed words of
 *     `DISCONNECT_KINDS`;
 *   - `pilotFlag` names the switch that turns the app on (a flag catalogue key). It is not a
 *     status: wherever the switch is off the app is Coming, and the landing's own answer stands
 *     wherever it is on (`store-status.ts`). No row says Live or Coming itself; the check refuses
 *     a row or a line of this file that does;
 *   - the Arabic is drafted in Modern Standard Arabic and joins the native read through
 *     docs/reviews/language-review/extra/apps-store-catalogue.json (written by the generator).
 */
import type { DataKind, StoreAppSource } from "./catalogue-model";

/** Who decides on anything sold at a price or under a contract. */
export const BILLING_PERMISSION = "settings.billing.manage";

const NEVER_SHARED: readonly DataKind[] = ["card_numbers", "passwords"];

export const STORE_APP_SOURCES: readonly StoreAppSource[] = [
  // ── Providers of the integrations directory ──────────────────────────────────────────────────
  {
    ref: { kind: "connection", slug: "stripe" },
    icon: { kind: "mark", partner: "stripe" },
    tagline: {
      en: "Take card payments and get paid out to your bank.",
      ar: "استقبل المدفوعات بالبطاقات واستلم أموالك في حسابك المصرفي.",
    },
    screens: { shots: ["store-payments"] },
    worksWith: ["stripe"],
    permission: "finance.manage",
    access: {
      reads: ["academy_name", "payer_billing", "invoices"],
      changes: ["payments"],
      never: ["passwords", "medical", "safeguarding"],
      ifDisconnected: ["card_payments_stop", "access_removed", "provider_keeps_copy"],
    },
    processors: ["stripe"],
    pilotFlag: "apps.payments.live",
  },
  {
    ref: { kind: "connection", slug: "unifonic" },
    icon: { kind: "mark", partner: "unifonic" },
    tagline: {
      en: "Send text messages through your own Unifonic account.",
      ar: "أرسل الرسائل النصية عبر حسابك الخاص في Unifonic.",
    },
    screens: { shots: ["store-sms"] },
    worksWith: ["unifonic"],
    permission: "settings.tenant.edit",
    access: {
      reads: ["phone_numbers", "message_text"],
      changes: [],
      never: [...NEVER_SHARED, "medical", "safeguarding"],
      ifDisconnected: ["stops_sending", "sender_returns", "provider_keeps_copy"],
    },
    processors: ["unifonic"],
  },
  {
    ref: { kind: "connection", slug: "twilio" },
    icon: { kind: "mark", partner: "twilio" },
    tagline: {
      en: "Send text messages through your own Twilio account.",
      ar: "أرسل الرسائل النصية عبر حسابك الخاص في Twilio.",
    },
    screens: { shots: ["store-sms"] },
    worksWith: ["twilio"],
    permission: "settings.tenant.edit",
    access: {
      reads: ["phone_numbers", "message_text"],
      changes: [],
      never: [...NEVER_SHARED, "medical", "safeguarding"],
      ifDisconnected: ["stops_sending", "sender_returns", "provider_keeps_copy"],
    },
    processors: ["twilio"],
  },
  {
    ref: { kind: "connection", slug: "whatsapp" },
    icon: { kind: "mark", partner: "whatsapp" },
    tagline: {
      en: "Message families on WhatsApp from your own number.",
      ar: "راسل العائلات على واتساب من رقمك الخاص.",
    },
    screens: { none: "notBuilt" },
    worksWith: ["whatsapp"],
    permission: "settings.tenant.edit",
    access: "notBuilt",
    processors: [],
  },
  {
    ref: { kind: "connection", slug: "resend" },
    icon: { kind: "mark", partner: "resend" },
    tagline: {
      en: "Every Academorix email is delivered through Resend.",
      ar: "تُرسل كل رسائل أكاديموريكس الإلكترونية عبر Resend.",
    },
    screens: { none: "behindTheScenes" },
    worksWith: ["resend"],
    permission: "settings.tenant.edit",
    access: {
      reads: ["email_recipients", "email_text"],
      changes: [],
      never: [...NEVER_SHARED, "medical"],
      ifDisconnected: ["stops_sending", "provider_keeps_copy"],
    },
    processors: ["resend"],
  },
  {
    ref: { kind: "connection", slug: "quickbooks" },
    icon: { kind: "mark", partner: "quickbooks" },
    tagline: {
      en: "Send your invoices and payments to QuickBooks.",
      ar: "أرسل فواتيرك ومدفوعاتك إلى QuickBooks.",
    },
    screens: { none: "notBuilt" },
    worksWith: ["quickbooks"],
    permission: "settings.tenant.edit",
    access: "notBuilt",
    processors: [],
  },
  {
    ref: { kind: "connection", slug: "xero" },
    icon: { kind: "mark", partner: "xero" },
    tagline: {
      en: "Send your invoices and payments to Xero.",
      ar: "أرسل فواتيرك ومدفوعاتك إلى Xero.",
    },
    screens: { none: "notBuilt" },
    worksWith: ["xero"],
    permission: "settings.tenant.edit",
    access: "notBuilt",
    processors: [],
  },
  {
    ref: { kind: "connection", slug: "odoo" },
    icon: { kind: "mark", partner: "odoo" },
    tagline: {
      en: "Send your invoices and payments to Odoo.",
      ar: "أرسل فواتيرك ومدفوعاتك إلى Odoo.",
    },
    screens: { none: "notBuilt" },
    worksWith: ["odoo"],
    permission: "settings.tenant.edit",
    access: "notBuilt",
    processors: [],
  },
  {
    ref: { kind: "connection", slug: "google-calendar" },
    icon: { kind: "mark", partner: "google-calendar" },
    tagline: {
      en: "Put sessions in each coach's own calendar.",
      ar: "أضف الحصص إلى تقويم كل مدرب الخاص.",
    },
    screens: { shots: ["store-calendar"] },
    worksWith: ["google-calendar"],
    permission: "console.access",
    access: {
      reads: ["busy_times"],
      changes: ["calendar_entries"],
      never: [...NEVER_SHARED, "medical", "safeguarding"],
      ifDisconnected: ["stops_sending", "access_removed", "records_stay"],
    },
    processors: ["googleCalendar"],
  },
  {
    ref: { kind: "connection", slug: "footbar" },
    icon: { kind: "mark", partner: "footbar" },
    tagline: {
      en: "Bring match and training data from Footbar wearables.",
      ar: "اجلب بيانات المباريات والتدريب من أجهزة Footbar القابلة للارتداء.",
    },
    screens: { shots: ["store-footbar"] },
    worksWith: ["footbar"],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["provider_account", "wearable_sessions"],
      changes: ["player_stats"],
      never: [...NEVER_SHARED, "medical", "safeguarding"],
      ifDisconnected: ["stops_receiving", "access_removed", "wearable_data_retention"],
    },
    processors: ["footbar"],
    pilotFlag: "wearables",
  },
  {
    ref: { kind: "connection", slug: "meta" },
    category: "grow",
    icon: { kind: "mark", partner: "meta" },
    tagline: {
      en: "Report trial bookings to your Meta ads.",
      ar: "أبلغ إعلاناتك على Meta بحجوزات الحصص التجريبية.",
    },
    screens: { none: "notBuilt" },
    worksWith: ["meta"],
    permission: "settings.tenant.edit",
    access: "notBuilt",
    processors: [],
  },
  {
    ref: { kind: "connection", slug: "tiktok" },
    category: "grow",
    icon: { kind: "mark", partner: "tiktok" },
    tagline: {
      en: "Report trial bookings to your TikTok ads.",
      ar: "أبلغ إعلاناتك على TikTok بحجوزات الحصص التجريبية.",
    },
    screens: { none: "notBuilt" },
    worksWith: ["tiktok"],
    permission: "settings.tenant.edit",
    access: "notBuilt",
    processors: [],
  },
  {
    ref: { kind: "connection", slug: "uae-pass" },
    category: "room",
    icon: { kind: "nameTile", partner: "uae-pass" },
    tagline: {
      en: "Sign in with the UAE's national digital identity.",
      ar: "سجّل الدخول بالهوية الرقمية الوطنية لدولة الإمارات.",
    },
    screens: { none: "behindTheScenes" },
    worksWith: ["uae-pass"],
    permission: "console.access",
    access: {
      reads: ["verified_identity"],
      changes: [],
      never: ["national_id_number", "passwords"],
      ifDisconnected: ["sign_in_returns", "records_stay"],
    },
    processors: ["uaePass"],
  },
  {
    ref: { kind: "connection", slug: "zendesk" },
    category: "room",
    icon: { kind: "nameTile", partner: "zendesk" },
    tagline: {
      en: "Answer families from your own Zendesk desk.",
      ar: "أجب العائلات من مكتب الدعم الخاص بك في Zendesk.",
    },
    screens: { none: "notBuilt" },
    worksWith: ["zendesk"],
    permission: "settings.tenant.edit",
    access: "notBuilt",
    processors: [],
  },
  {
    ref: { kind: "connection", slug: "freshdesk" },
    category: "room",
    icon: { kind: "nameTile", partner: "freshdesk" },
    tagline: {
      en: "Answer families from your own Freshdesk desk.",
      ar: "أجب العائلات من مكتب الدعم الخاص بك في Freshdesk.",
    },
    screens: { none: "notBuilt" },
    worksWith: ["freshdesk"],
    permission: "settings.tenant.edit",
    access: "notBuilt",
    processors: [],
  },
  {
    ref: { kind: "connection", slug: "tawk-to" },
    category: "room",
    icon: { kind: "nameTile", partner: "tawk-to" },
    tagline: {
      en: "Answer families from your own Tawk.to chat.",
      ar: "أجب العائلات من محادثة Tawk.to الخاصة بك.",
    },
    screens: { none: "notBuilt" },
    worksWith: ["tawk-to"],
    permission: "settings.tenant.edit",
    access: "notBuilt",
    processors: [],
  },
  {
    ref: { kind: "connection", slug: "zapier" },
    icon: { kind: "mark", partner: "zapier" },
    tagline: {
      en: "Send the events you choose to your other tools through Zapier.",
      ar: "أرسل الأحداث التي تختارها إلى أدواتك الأخرى عبر Zapier.",
    },
    screens: { shots: ["store-webhooks"] },
    worksWith: ["zapier"],
    permission: "settings.tenant.edit",
    access: {
      reads: ["chosen_events"],
      changes: [],
      never: [...NEVER_SHARED],
      ifDisconnected: ["stops_sending", "keys_revoked", "provider_keeps_copy"],
    },
    processors: ["outgoingWebhooks"],
  },
  {
    ref: { kind: "connection", slug: "webhooks-api" },
    icon: { kind: "app", name: "developer-api" },
    tagline: {
      en: "Connect your own systems with signed webhooks and the API.",
      ar: "اربط أنظمتك الخاصة عبر خطافات الويب الموقّعة والواجهة البرمجية.",
    },
    screens: { shots: ["store-webhooks"] },
    worksWith: [],
    permission: "settings.tenant.edit",
    access: {
      reads: ["chosen_events", "api_records"],
      changes: ["api_records"],
      never: [...NEVER_SHARED],
      ifDisconnected: ["stops_sending", "keys_revoked"],
    },
    processors: ["outgoingWebhooks", "aws"],
  },

  // ── Add-ons of the price book ────────────────────────────────────────────────────────────────
  {
    ref: { kind: "addOn", id: "own_domain" },
    icon: { kind: "app", name: "own-domain" },
    name: { en: "Own domain", ar: "نطاق خاص" },
    tagline: {
      en: "Serve your academy at your own web address.",
      ar: "اعرض أكاديميتك على عنوان الويب الخاص بك.",
    },
    screens: { shots: ["store-domains"] },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["domain_records"],
      changes: ["academy_address"],
      never: [...NEVER_SHARED],
      ifDisconnected: ["address_returns", "billing_stops"],
    },
    processors: ["cloudflare"],
  },
  {
    ref: { kind: "addOn", id: "white_label" },
    icon: { kind: "app", name: "white-label" },
    name: { en: "White label", ar: "علامة بيضاء" },
    tagline: {
      en: "Hide “Powered by Academorix” and use your own fonts.",
      ar: "أخفِ عبارة «بدعم من أكاديموريكس» واستخدم خطوطك الخاصة.",
    },
    screens: { shots: ["store-branding"] },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["brand_look"],
      changes: ["powered_by"],
      never: [...NEVER_SHARED],
      ifDisconnected: ["branding_returns", "billing_stops"],
    },
    processors: ["aws"],
  },
  {
    ref: { kind: "addOn", id: "email_sender" },
    icon: { kind: "app", name: "own-email-sender" },
    name: { en: "Own email sender", ar: "مرسل بريد خاص" },
    tagline: {
      en: "Send emails from your academy's own address.",
      ar: "أرسل الرسائل الإلكترونية من عنوان أكاديميتك الخاص.",
    },
    screens: { shots: ["store-email-sender"] },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["domain_records"],
      changes: ["sender_address"],
      never: [...NEVER_SHARED],
      ifDisconnected: ["sender_returns", "billing_stops"],
    },
    processors: ["resend"],
  },
  {
    ref: { kind: "addOn", id: "whatsapp_number" },
    icon: { kind: "app", name: "whatsapp" },
    name: { en: "Own WhatsApp number", ar: "رقم واتساب خاص" },
    tagline: {
      en: "Message families on WhatsApp from your academy's own number.",
      ar: "راسل العائلات على واتساب من رقم أكاديميتك الخاص.",
    },
    screens: { none: "noConsoleScreen" },
    worksWith: ["whatsapp"],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["phone_numbers", "message_text"],
      changes: [],
      never: [...NEVER_SHARED, "medical"],
      ifDisconnected: ["stops_sending", "sender_returns", "billing_stops"],
    },
    processors: ["whatsapp"],
  },
  {
    ref: { kind: "addOn", id: "payroll" },
    icon: { kind: "app", name: "payroll-wps" },
    name: { en: "Payroll and WPS", ar: "الرواتب ونظام حماية الأجور" },
    tagline: {
      en: "Run pay and export WPS salary files.",
      ar: "شغّل الرواتب وصدّر ملفات نظام حماية الأجور.",
    },
    screens: { shots: ["store-payroll"] },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["staff_pay"],
      changes: ["pay_runs"],
      never: [...NEVER_SHARED, "medical"],
      ifDisconnected: ["pay_history_stays", "billing_stops"],
    },
    processors: ["aws"],
    pilotFlag: "apps.payrollWps.live",
  },
  {
    ref: { kind: "addOn", id: "live_streaming" },
    icon: { kind: "app", name: "live-streaming" },
    name: { en: "Live streaming", ar: "البث المباشر" },
    tagline: {
      en: "Stream sessions and matches to your academy community.",
      ar: "بث الحصص والمباريات مباشرة إلى مجتمع أكاديميتك.",
    },
    screens: { shots: ["store-streaming"] },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["stream_video"],
      changes: ["community_posts"],
      never: [...NEVER_SHARED, "medical"],
      ifDisconnected: ["replays_stay", "billing_stops"],
    },
    processors: ["cloudflareStream"],
    pilotFlag: "apps.liveStreaming.live",
  },
  {
    ref: { kind: "addOn", id: "developer_api" },
    icon: { kind: "app", name: "developer-api" },
    name: { en: "Developer API", ar: "الواجهة البرمجية للمطورين" },
    tagline: {
      en: "Read and write your academy's records from your own code.",
      ar: "اقرأ سجلات أكاديميتك واكتبها من شيفرتك الخاصة.",
    },
    screens: { shots: ["store-webhooks"] },
    worksWith: [],
    permission: "settings.tenant.edit",
    access: {
      reads: ["api_records"],
      changes: ["api_records"],
      never: [...NEVER_SHARED],
      ifDisconnected: ["keys_revoked", "records_stay"],
    },
    processors: ["aws", "outgoingWebhooks"],
  },
  {
    ref: { kind: "addOn", id: "branded_app" },
    icon: { kind: "app", name: "branded-store-app" },
    name: { en: "Branded store app", ar: "تطبيق بعلامتك في المتاجر" },
    tagline: {
      en: "Your academy's own app in the Apple and Google stores.",
      ar: "تطبيق أكاديميتك الخاص في متجري Apple وGoogle.",
    },
    screens: { shots: ["store-branding"] },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["brand_look", "academy_records"],
      changes: ["app_listing"],
      never: [...NEVER_SHARED],
      ifDisconnected: ["app_withdrawn", "billing_stops"],
    },
    processors: ["aws", "expoPush"],
    pilotFlag: "apps.brandedStoreApp.live",
  },
  {
    ref: { kind: "addOn", id: "ads_connector" },
    icon: { kind: "app", name: "ads-connector" },
    name: { en: "Ads connector", ar: "موصل الإعلانات" },
    tagline: {
      en: "Report trial bookings to Meta and Google, only with an adult's own yes.",
      ar: "أبلغ Meta وGoogle بحجوزات الحصص التجريبية، فقط بموافقة الشخص البالغ نفسه.",
    },
    screens: { none: "noConsoleScreen" },
    worksWith: ["meta", "google-ads"],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["hashed_contacts", "ad_click_ids"],
      changes: ["leads"],
      never: ["names", "children_data", "home_addresses"],
      ifDisconnected: ["stops_sending", "provider_keeps_copy", "billing_stops"],
    },
    processors: ["metaPixel", "googleAds"],
    pilotFlag: "apps.adsConnector.live",
  },
  {
    ref: { kind: "addOn", id: "premium_support" },
    icon: { kind: "app", name: "premium-support" },
    name: { en: "Premium support", ar: "الدعم المميز" },
    tagline: {
      en: "Answers within 4 hours, a WhatsApp line and a quarterly review.",
      ar: "ردود خلال 4 ساعات وخط واتساب ومراجعة كل ثلاثة أشهر.",
    },
    screens: { none: "peopleService" },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["support_conversations"],
      changes: [],
      never: [...NEVER_SHARED],
      ifDisconnected: ["service_ends", "billing_stops"],
    },
    processors: ["aws"],
    untracedProvider: true,
  },
  {
    ref: { kind: "addOn", id: "guided_onboarding" },
    icon: { kind: "app", name: "guided-onboarding" },
    name: { en: "Guided onboarding", ar: "إعداد بمرافقة فريقنا" },
    tagline: {
      en: "We import your data and train your team in two sessions.",
      ar: "نستورد بياناتك وندرّب فريقك في جلستين.",
    },
    screens: { none: "peopleService" },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["imported_records"],
      changes: ["academy_records"],
      never: [...NEVER_SHARED],
      ifDisconnected: ["records_stay", "service_ends"],
    },
    processors: ["aws"],
  },
  {
    ref: { kind: "addOn", id: "identity_checks" },
    icon: { kind: "app", name: "identity-checks" },
    name: { en: "Identity checks", ar: "التحقق من الهوية" },
    tagline: {
      en: "Check a person's identity document and selfie.",
      ar: "تحقق من وثيقة هوية الشخص وصورته الذاتية.",
    },
    screens: { none: "noConsoleScreen" },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["identity_document"],
      changes: ["check_result"],
      never: [...NEVER_SHARED],
      ifDisconnected: ["records_stay", "stops_sending", "billing_stops"],
    },
    processors: ["didit"],
  },
  {
    ref: { kind: "addOn", id: "background_checks" },
    icon: { kind: "app", name: "background-checks" },
    name: { en: "Background checks (UAE)", ar: "التحقق من السجل (الإمارات)" },
    tagline: {
      en: "Background checks for the people who work with you in the UAE.",
      ar: "التحقق من سجل من يعملون معك في الإمارات.",
    },
    screens: { none: "noConsoleScreen" },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["check_subject"],
      changes: ["staff_credentials"],
      never: [...NEVER_SHARED, "medical"],
      ifDisconnected: ["records_stay", "stops_sending", "billing_stops"],
    },
    processors: ["aws"],
    untracedProvider: true,
  },
  {
    ref: { kind: "addOn", id: "wearables" },
    icon: { kind: "app", name: "wearables" },
    name: { en: "Wearables", ar: "الأجهزة القابلة للارتداء" },
    tagline: {
      en: "Footbar data for each connected athlete, with a guardian's consent.",
      ar: "بيانات Footbar لكل رياضي متصل، بموافقة وليّ الأمر.",
    },
    screens: { shots: ["store-footbar"] },
    worksWith: ["footbar"],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["provider_account", "wearable_sessions"],
      changes: ["player_stats"],
      never: [...NEVER_SHARED, "medical", "safeguarding"],
      ifDisconnected: ["stops_receiving", "wearable_data_retention", "billing_stops"],
    },
    processors: ["footbar"],
    pilotFlag: "wearables",
  },
  {
    ref: { kind: "addOn", id: "sms_sender_ae" },
    icon: { kind: "app", name: "text-messages" },
    name: { en: "Own SMS sender ID, UAE", ar: "اسم مرسل خاص للرسائل النصية، الإمارات" },
    tagline: {
      en: "Texts in the UAE arrive under your academy's name.",
      ar: "تصل رسائلك النصية في الإمارات باسم أكاديميتك.",
    },
    screens: { shots: ["store-sms"] },
    worksWith: ["unifonic"],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["phone_numbers", "message_text"],
      changes: ["sender_name"],
      never: [...NEVER_SHARED],
      ifDisconnected: ["sender_returns", "billing_stops"],
    },
    processors: ["unifonic"],
  },
  {
    ref: { kind: "addOn", id: "sms_sender_sa" },
    icon: { kind: "app", name: "text-messages" },
    name: { en: "Own SMS sender ID, KSA", ar: "اسم مرسل خاص للرسائل النصية، السعودية" },
    tagline: {
      en: "Texts in Saudi Arabia arrive under your academy's name.",
      ar: "تصل رسائلك النصية في السعودية باسم أكاديميتك.",
    },
    screens: { shots: ["store-sms"] },
    worksWith: ["unifonic"],
    permission: BILLING_PERMISSION,
    access: {
      reads: ["phone_numbers", "message_text"],
      changes: ["sender_name"],
      never: [...NEVER_SHARED],
      ifDisconnected: ["sender_returns", "billing_stops"],
    },
    processors: ["unifonic"],
  },
];
