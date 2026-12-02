/**
 * The Apps store catalogue, as written by people (ACA-2603, wave a2): one row per app, holding only
 * what the product cannot tell by itself. Everything else (category, status, prices, plans, the
 * four captures of each screenshot, partner marks, processing countries) is read from the product
 * by `catalogue.function.ts`, and `scripts/gen-apps-store-catalogue.mjs` writes the result to
 * `catalogue.generated.json`, failing on any problem `catalogue-check.function.ts` finds.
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
 *   - screenshots are shots of the docs screenshot catalogue (apps/academorix/docs/src/constants/shots.catalogue.json),
 *     captured by the pipeline in en and ar, light and dark (ACA-2688);
 *   - `icon` is the partner's own mark (or its name) for a partner's app, and the tile of the app
 *     icon family for one of ours (board AppsStoreIcons; `STORE_APP_ICON_NAMES`);
 *   - `ifDisconnected` says what happens if the academy disconnects it, in the closed words of
 *     `DISCONNECT_KINDS`;
 *   - `pilotFlag` names the switch that turns the app on (a flag catalogue key). It is not a
 *     status: wherever the switch is off the app is Coming, and the landing's own answer stands
 *     wherever it is on (`store-status.function.ts`). No row says Live or Coming itself; the check refuses
 *     a row or a line of this file that does;
 *   - `tagline` is the line shown where the app is Live or Beta; `comingTagline` (lt6, ACA-2971)
 *     the line shown where it is Coming, "Coming: …" / "قريباً: …" and never the present tense, on
 *     every app Coming in any environment (the check says so); the page picks by the status it
 *     shows (`storeTagline`), so the line follows the same source as the chip;
 *   - `searchWords` (wave a3) are what people call the thing the app does, in English and Arabic,
 *     for the store's search; the partners' other spellings (`STORE_PARTNER_WORDS`) and the search
 *     band's examples (`STORE_SEARCH_EXAMPLES`) follow the rows. A word finds an app; it is never
 *     shown as a claim, never ranks one and never says its status;
 *   - the Arabic is drafted in Modern Standard Arabic and joins the native read through
 *     apps/academorix/docs/src/internal/standards/reviews/language-review/extra/apps-store-catalogue.json (written by the generator).
 */
import { ADD_ON_DATA_ACCESS } from "@academorix/domain";

import type { DataKind, StoreAppSource, StoreWords } from "./catalogue-model.function";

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
    comingTagline: {
      en: "Coming: card payments, paid out to your bank.",
      ar: "قريباً: مدفوعات بالبطاقات تُحوَّل إلى حسابك المصرفي.",
    },
    searchWords: {
      en: [
        "card payments",
        "credit card",
        "debit card",
        "online payments",
        "pay online",
        "payouts",
        "checkout",
        "take payments",
      ],
      ar: ["دفع", "مدفوعات", "بطاقة", "بطاقات", "بطاقة ائتمان", "دفع إلكتروني", "تحويلات"],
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
    searchWords: {
      en: ["sms", "text message", "text messages", "texts", "sms provider"],
      ar: ["رسائل نصية", "رسالة نصية", "رسائل قصيرة", "مزود الرسائل"],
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
    searchWords: {
      en: ["sms", "text message", "text messages", "texts", "sms provider"],
      ar: ["رسائل نصية", "رسالة نصية", "رسائل قصيرة", "مزود الرسائل"],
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
    comingTagline: {
      en: "Coming: messages to families on WhatsApp from your own number.",
      ar: "قريباً: رسائل إلى العائلات على واتساب من رقمك الخاص.",
    },
    searchWords: {
      en: ["messaging", "chat", "message families", "business messaging"],
      ar: ["رسائل", "محادثة", "مراسلة العائلات", "مراسلة"],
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
    searchWords: {
      en: ["email", "emails", "e-mail", "mail", "email delivery", "transactional email"],
      ar: ["بريد", "بريد إلكتروني", "ايميل", "رسائل البريد"],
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
    comingTagline: {
      en: "Coming: your invoices and payments sent to QuickBooks.",
      ar: "قريباً: إرسال فواتيرك ومدفوعاتك إلى QuickBooks.",
    },
    searchWords: {
      en: ["accounting", "accounts", "books", "bookkeeping", "invoices", "intuit"],
      ar: ["محاسبة", "حسابات", "دفاتر", "فواتير", "مسك الدفاتر"],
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
    comingTagline: {
      en: "Coming: your invoices and payments sent to Xero.",
      ar: "قريباً: إرسال فواتيرك ومدفوعاتك إلى Xero.",
    },
    searchWords: {
      en: ["accounting", "accounts", "books", "bookkeeping", "invoices"],
      ar: ["محاسبة", "حسابات", "دفاتر", "فواتير", "مسك الدفاتر"],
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
    comingTagline: {
      en: "Coming: your invoices and payments sent to Odoo.",
      ar: "قريباً: إرسال فواتيرك ومدفوعاتك إلى Odoo.",
    },
    searchWords: {
      en: ["erp", "accounting", "accounts", "crm", "bookkeeping", "invoices"],
      ar: ["محاسبة", "حسابات", "نظام تخطيط الموارد", "فواتير"],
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
    searchWords: {
      en: ["calendar", "schedule", "diary", "agenda", "sync sessions"],
      ar: ["تقويم", "جدول", "مواعيد", "جدولة"],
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
    comingTagline: {
      en: "Coming: match and training data from Footbar wearables.",
      ar: "قريباً: بيانات المباريات والتدريب من أجهزة Footbar القابلة للارتداء.",
    },
    searchWords: {
      en: ["wearable", "wearables", "tracker", "fitness tracker", "sensor", "player data"],
      ar: ["جهاز قابل للارتداء", "أجهزة قابلة للارتداء", "تتبع", "حساسات", "بيانات اللاعب"],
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
  // ACA-2628: XbotGo AI sports camera, in development (nothing to disclose yet). Name tile, no logo.
  {
    ref: { kind: "connection", slug: "xbotgo" },
    icon: { kind: "nameTile", partner: "xbotgo" },
    tagline: {
      en: "Bring match recordings from your XbotGo camera to your sessions and matches.",
      ar: "أضف تسجيلات المباريات من كاميرا XbotGo إلى حصصك ومبارياتك.",
    },
    comingTagline: {
      en: "Coming: match recordings from your XbotGo camera, now in development.",
      ar: "قريباً: تسجيلات المباريات من كاميرا XbotGo، قيد التطوير الآن.",
    },
    searchWords: {
      en: ["camera", "sports camera", "ai camera", "match video", "match recording", "video"],
      ar: ["كاميرا", "كاميرا رياضية", "فيديو المباراة", "تسجيل المباريات", "تصوير المباريات"],
    },
    screens: { none: "notBuilt" },
    worksWith: ["xbotgo"],
    permission: "settings.tenant.edit",
    access: "notBuilt",
    processors: [],
  },
  {
    ref: { kind: "connection", slug: "meta" },
    category: "grow",
    icon: { kind: "mark", partner: "meta" },
    tagline: {
      en: "Report trial bookings to your Meta ads.",
      ar: "أبلغ إعلاناتك على Meta بحجوزات الحصص التجريبية.",
    },
    comingTagline: {
      en: "Coming: trial bookings reported to your Meta ads.",
      ar: "قريباً: إبلاغ إعلاناتك على Meta بحجوزات الحصص التجريبية.",
    },
    searchWords: {
      en: ["ads", "advertising", "campaign", "pixel", "conversions", "social ads"],
      ar: ["إعلانات", "اعلان", "حملة", "حملات", "بكسل", "تحويلات"],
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
    comingTagline: {
      en: "Coming: trial bookings reported to your TikTok ads.",
      ar: "قريباً: إبلاغ إعلاناتك على TikTok بحجوزات الحصص التجريبية.",
    },
    searchWords: {
      en: ["ads", "advertising", "campaign", "pixel", "conversions", "social ads", "video ads"],
      ar: ["إعلانات", "اعلان", "حملة", "حملات", "بكسل", "تحويلات"],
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
    searchWords: {
      en: [
        "sign in",
        "login",
        "log in",
        "digital identity",
        "national identity",
        "emirates id",
        "single sign on",
        "sso",
      ],
      ar: ["تسجيل الدخول", "دخول", "هوية رقمية", "الهوية الوطنية", "هوية إماراتية"],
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
    comingTagline: {
      en: "Coming: answers to families from your own Zendesk desk.",
      ar: "قريباً: الرد على العائلات من مكتب الدعم الخاص بك في Zendesk.",
    },
    searchWords: {
      en: ["help desk", "helpdesk", "support desk", "support", "tickets", "customer support"],
      ar: ["مكتب مساعدة", "دعم", "دعم فني", "تذاكر", "خدمة العملاء"],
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
    comingTagline: {
      en: "Coming: answers to families from your own Freshdesk desk.",
      ar: "قريباً: الرد على العائلات من مكتب الدعم الخاص بك في Freshdesk.",
    },
    searchWords: {
      en: ["help desk", "helpdesk", "support desk", "support", "tickets", "customer support"],
      ar: ["مكتب مساعدة", "دعم", "دعم فني", "تذاكر", "خدمة العملاء"],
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
    comingTagline: {
      en: "Coming: answers to families from your own Tawk.to chat.",
      ar: "قريباً: الرد على العائلات من محادثة Tawk.to الخاصة بك.",
    },
    searchWords: {
      en: ["live chat", "chat widget", "support chat", "support", "customer support"],
      ar: ["محادثة مباشرة", "دردشة", "دعم", "دعم فني", "خدمة العملاء"],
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
    searchWords: {
      en: ["automation", "automate", "zaps", "no code", "workflows", "connect apps"],
      ar: ["أتمتة", "أتمتة المهام", "ربط التطبيقات", "سير العمل"],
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
    searchWords: {
      en: ["webhook", "web hook", "webhooks", "api", "events", "developer", "developers", "rest"],
      ar: ["ويب هوك", "خطاف", "خطافات", "خطاف ويب", "واجهة برمجية", "مطورين", "أحداث"],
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
    searchWords: {
      en: [
        "domain",
        "custom domain",
        "web address",
        "website address",
        "url",
        "dns",
        "your address",
      ],
      ar: ["نطاق", "دومين", "نطاق خاص", "عنوان الموقع", "عنوان ويب"],
    },
    screens: { shots: ["store-domains"] },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.own_domain,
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
    searchWords: {
      en: [
        "whitelabel",
        "branding",
        "rebrand",
        "your brand",
        "remove branding",
        "your logo",
        "powered by",
      ],
      ar: ["علامة بيضاء", "وايت ليبل", "هوية", "هويتك", "إزالة الشعار", "شعارك"],
    },
    screens: { shots: ["store-branding"] },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.white_label,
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
    searchWords: {
      en: ["email", "sender", "from address", "own email", "email domain", "spf", "dkim"],
      ar: ["مرسل", "بريد", "بريد إلكتروني", "عنوان المرسل", "بريد خاص"],
    },
    screens: { shots: ["store-email-sender"] },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.email_sender,
      ifDisconnected: ["sender_returns", "billing_stops"],
    },
    processors: ["resend"],
  },
  {
    ref: { kind: "addOn", id: "whatsapp_number" },
    icon: { kind: "app", name: "whatsapp" },
    name: { en: "Own WhatsApp number", ar: "رقم واتساب خاص" },
    // lt6 (ACA-2971): the live line where it is Live (staging and development, Meta's test number),
    // the Coming line where it is Coming (production, no number): `storeTagline` picks by the status
    // the page shows, which reads `storeAddOnConfig`.
    tagline: {
      en: "Message families on WhatsApp from your academy's own number.",
      ar: "راسل العائلات على واتساب من رقم أكاديميتك الخاص.",
    },
    comingTagline: {
      en: "Coming: messages to families on WhatsApp from your academy's own number.",
      ar: "قريباً: رسائل إلى العائلات على واتساب من رقم أكاديميتك الخاص.",
    },
    searchWords: {
      en: [
        "whatsapp",
        "whats app",
        "number",
        "own number",
        "business number",
        "business messaging",
      ],
      ar: ["واتساب", "واتس اب", "رقم", "رقم خاص", "رقم واتساب", "رقم تجاري"],
    },
    // Coming in production while it has no WhatsApp number, Live in staging and development, which
    // read their own configuration (Meta's test number; ACA-2971 lt5: `storeAddOnConfig`). Live
    // somewhere, so it is no longer "notBuilt": the console has no screen of its own for it yet.
    screens: { none: "noConsoleScreen" },
    worksWith: ["whatsapp"],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.whatsapp_number,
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
    comingTagline: {
      en: "Coming: pay runs and WPS salary files.",
      ar: "قريباً: تشغيل الرواتب وتصدير ملفات نظام حماية الأجور.",
    },
    searchWords: {
      en: ["salaries", "salary", "wages", "wps", "pay staff", "payslips", "pay run", "mol"],
      ar: ["رواتب", "راتب", "مسير الرواتب", "نظام حماية الأجور", "أجور", "كشف الرواتب"],
    },
    screens: { shots: ["store-payroll"] },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.payroll,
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
    comingTagline: {
      en: "Coming: sessions and matches streamed to your academy community.",
      ar: "قريباً: بث الحصص والمباريات مباشرة إلى مجتمع أكاديميتك.",
    },
    searchWords: {
      en: ["stream", "streaming", "live video", "broadcast", "video", "replays"],
      ar: ["بث", "بث مباشر", "فيديو", "بث حي", "تسجيلات"],
    },
    screens: { shots: ["store-streaming"] },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.live_streaming,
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
    searchWords: {
      en: ["api", "developer", "developers", "rest", "api key", "keys", "build your own", "sdk"],
      ar: ["واجهة برمجية", "مطور", "مطورين", "مفتاح", "مفاتيح", "برمجة"],
    },
    screens: { shots: ["store-webhooks"] },
    worksWith: [],
    permission: "settings.tenant.edit",
    access: {
      ...ADD_ON_DATA_ACCESS.developer_api,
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
    comingTagline: {
      en: "Coming: your academy's own app in the Apple and Google stores.",
      ar: "قريباً: تطبيق أكاديميتك الخاص في متجري Apple وGoogle.",
    },
    searchWords: {
      en: ["own app", "mobile app", "your app", "app store", "play store", "ios", "android"],
      ar: ["تطبيق خاص", "تطبيق", "تطبيق جوال", "متجر التطبيقات", "آيفون", "أندرويد"],
    },
    screens: { shots: ["store-branding"] },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.branded_app,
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
    comingTagline: {
      en: "Coming: trial bookings reported to Meta and Google, only with an adult's own yes.",
      ar: "قريباً: إبلاغ Meta وGoogle بحجوزات الحصص التجريبية، فقط بموافقة الشخص البالغ نفسه.",
    },
    searchWords: {
      en: ["ads", "advertising", "campaign", "campaigns", "pixel", "conversions", "marketing"],
      ar: ["إعلانات", "اعلان", "حملة", "حملات إعلانية", "بكسل", "تسويق", "تحويلات"],
    },
    // Off sale until it connects something (CTO 28 Nov): Coming everywhere, so nothing built to show.
    screens: { none: "notBuilt" },
    worksWith: ["meta", "google-ads"],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.ads_connector,
      ifDisconnected: ["stops_sending", "provider_keeps_copy", "billing_stops"],
    },
    processors: ["metaPixel", "googleAds"],
    pilotFlag: "apps.adsConnector.live",
  },
  {
    ref: { kind: "addOn", id: "premium_support" },
    icon: { kind: "app", name: "premium-support" },
    name: { en: "Premium support", ar: "الدعم المميز" },
    // No WhatsApp line: our own WhatsApp Business account is not set up (landing truth, ACA-2971).
    tagline: {
      en: "Answers within 4 hours and a quarterly review.",
      ar: "ردود خلال 4 ساعات ومراجعة كل ثلاثة أشهر.",
    },
    searchWords: {
      en: ["support", "priority support", "help", "premium support", "contact us"],
      ar: ["دعم", "دعم مميز", "دعم فني", "مساعدة", "أولوية الدعم"],
    },
    screens: { none: "peopleService" },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.premium_support,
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
    searchWords: {
      en: ["onboarding", "set up", "setup", "get started", "import", "migration", "training"],
      ar: ["إعداد", "تهيئة", "بداية", "استيراد", "نقل البيانات", "تدريب"],
    },
    screens: { none: "peopleService" },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.guided_onboarding,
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
    searchWords: {
      en: ["id check", "identity", "verification", "verify", "kyc", "selfie", "emirates id"],
      ar: ["التحقق من الهوية", "هوية", "تحقق", "توثيق", "هوية إماراتية", "صورة ذاتية"],
    },
    screens: { none: "noConsoleScreen" },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.identity_checks,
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
    searchWords: {
      en: [
        "background",
        "criminal record",
        "screening",
        "vetting",
        "police clearance",
        "staff checks",
      ],
      ar: ["فحص الخلفية", "خلفية", "سجل جنائي", "فحص", "تدقيق", "شهادة حسن سيرة"],
    },
    screens: { none: "noConsoleScreen" },
    worksWith: [],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.background_checks,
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
    comingTagline: {
      en: "Coming: Footbar data for each connected athlete, with a guardian's consent.",
      ar: "قريباً: بيانات Footbar لكل رياضي متصل، بموافقة وليّ الأمر.",
    },
    searchWords: {
      en: ["wearable", "tracker", "fitness tracker", "sensor", "player data", "stats"],
      ar: ["قابلة للارتداء", "جهاز قابل للارتداء", "أجهزة", "تتبع", "حساسات", "بيانات اللاعب"],
    },
    screens: { shots: ["store-footbar"] },
    worksWith: ["footbar"],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.wearables,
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
    searchWords: {
      en: ["sms", "sender id", "sender name", "text sender", "uae", "emirates", "alphanumeric"],
      ar: ["اسم المرسل", "مرسل", "رسائل نصية", "الإمارات", "معرف المرسل"],
    },
    screens: { shots: ["store-sms"] },
    worksWith: ["unifonic"],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.sms_sender_ae,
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
    searchWords: {
      en: ["sms", "sender id", "sender name", "text sender", "saudi", "saudi arabia", "ksa"],
      ar: [
        "اسم المرسل",
        "مرسل",
        "رسائل نصية",
        "السعودية",
        "المملكة العربية السعودية",
        "معرف المرسل",
      ],
    },
    screens: { shots: ["store-sms"] },
    worksWith: ["unifonic"],
    permission: BILLING_PERMISSION,
    access: {
      ...ADD_ON_DATA_ACCESS.sms_sender_sa,
      ifDisconnected: ["sender_returns", "billing_stops"],
    },
    processors: ["unifonic"],
  },
];

/**
 * Other ways people write or say a partner's name ("Facebook" and "ميتا" for Meta, "تويليو" for
 * Twilio), by the partner's key in `worksWith` (ACA-2603, wave a3). The store's search finds every
 * app that works with the partner by them; a result still names the partner by its own product name
 * ("Works with Meta"), never by one of these. Loan words keep the spellings people actually type
 * ("قوقل" and "جوجل"); hamza, ta marbuta, alef maqsura, tashkeel and tatweel variants need no second
 * entry, the search folds them (`search-normalise.function.ts`). Drafted Modern Standard Arabic, in the
 * native-review queue with the rest of the store's Arabic.
 */
export const STORE_PARTNER_WORDS: Readonly<Record<string, StoreWords>> = {
  stripe: { en: [], ar: ["ستريب", "سترايب"] },
  unifonic: { en: ["uni fonic"], ar: ["يونيفونيك", "يوني فونيك"] },
  twilio: { en: ["twillio"], ar: ["تويليو", "توليو"] },
  whatsapp: { en: ["whats app", "wa"], ar: ["واتساب", "واتس اب"] },
  resend: { en: [], ar: ["ريسند", "ريسيند"] },
  quickbooks: { en: ["quick books", "qb"], ar: ["كويك بوكس", "كويكبوكس"] },
  xero: { en: [], ar: ["زيرو"] },
  odoo: { en: [], ar: ["أودو"] },
  "google-calendar": {
    en: ["google cal", "gcal"],
    ar: ["تقويم قوقل", "تقويم جوجل", "قوقل كالندر", "جوجل كالندر"],
  },
  footbar: { en: ["foot bar"], ar: ["فوتبار", "فوت بار"] },
  xbotgo: { en: ["xbot go", "xbot"], ar: ["إكس بوت جو", "اكس بوت قو"] },
  meta: {
    en: ["facebook", "instagram", "meta ads", "meta pixel", "fb"],
    ar: ["ميتا", "فيسبوك", "فيس بوك", "انستغرام", "إنستجرام"],
  },
  tiktok: { en: ["tik tok"], ar: ["تيك توك", "تيكتوك", "تك توك"] },
  "uae-pass": { en: ["uaepass", "uae pass"], ar: ["الإمارات باس", "يو ايه اي باس"] },
  zendesk: { en: ["zen desk"], ar: ["زندسك", "زن ديسك"] },
  freshdesk: { en: ["fresh desk"], ar: ["فريش ديسك", "فرشدسك"] },
  "tawk-to": { en: ["tawk", "tawkto"], ar: ["توك تو", "تاوك تو"] },
  zapier: { en: [], ar: ["زابير", "زابيير"] },
  "google-ads": {
    en: ["adwords", "google adwords"],
    ar: ["قوقل ادز", "جوجل ادز", "إعلانات قوقل", "إعلانات جوجل"],
  },
};

/**
 * The partners the search band offers under the field ("Try Odoo, Meta, Twilio"; boards
 * AppsStoreHome P1, Dark and Ar). Each is a partner of an app of this catalogue and finds that app
 * first (tested); the band names it by its product name and draws its mark from `provider-marks.ts`.
 */
export const STORE_SEARCH_EXAMPLES: readonly string[] = ["odoo", "meta", "twilio"];
