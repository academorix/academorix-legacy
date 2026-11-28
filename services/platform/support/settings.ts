import { defineSettings } from "@academorix/settings";

import { STEP_UP_OPTIONAL_ACTIONS, stepUpActionsProblem } from "./step-up-actions";

/*
 * support's settings (spec 049 Definitions File — data and pure validators only, never an Encore
 * primitive; the Settings Service and `pnpm settings:gen` import it). Read at runtime through
 * `./settings-read.ts` (the Effective Values for the caller's academy).
 *
 *   support.chat.provider    which support chat the apps load: none | intercom | chatwoot (operator,
 *                            default none: no chat anywhere until an operator picks one)
 *   support.chat.enabled     the academy turns the support chat on for its staff AND its families
 *                            (off by default; families also need support.chat.mobile + consent)
 *   support.chat.mobile      operator switch for the mobile chat (guardian consent, spec 046 6.10).
 *                            The ONLY copy: the app follows `GET /support/chat/identity`, and the
 *                            flag catalogue has no key of this name
 *   support.chat.consent     the guardian's own consent to the mobile Messenger (user scope; its
 *                            history is the consent record: who + when)
 *   support.intercom.appId   the Messenger's public app id (Intercom › Settings › Installation)
 *   support.intercom.region  the Intercom data region (owner decision 2026-10-04: EU)
 *   support.chatwoot.baseUrl the self-hosted Chatwoot (Figentra Desk, UAE): https://desk.figentra.com
 *   support.chatwoot.websiteToken  the Chatwoot website inbox's public token (like Intercom's app id;
 *                            the inbox's identity HMAC token is the secret ChatwootIdentityValidationToken)
 *   support.helpCentre.url   where help articles live (empty = no Help Centre links)
 *   support.mailbox          where support tickets are e-mailed
 *   support.operator.sessionMaxAgeHours   how long an operator session keeps operator authority
 *   support.operator.idleMinutes          how long it may sit idle before a second factor is asked again
 *                            (identity/operator-session.ts enforces both in the authHandler; the
 *                            bounds here are the safe range, so the policy can't be switched off)
 *   support.operator.stepUpActions        the lower-stakes operator writes that ask for a fresh
 *                            second factor too (R1-108c, ACA-1051; Ops > Step-up policy). Only
 *                            ADDS a step-up: the always-asking writes are fixed in code
 *                            (./step-up-actions.ts, authority.ts)
 */

/** The operator session policy's defaults and safe bounds (one list with identity's reader). */
export const OPERATOR_SESSION_BOUNDS = {
  maxAgeHours: { default: 12, min: 1, max: 24 },
  idleMinutes: { default: 30, min: 5, max: 120 },
} as const;

const within = (v: unknown, b: { min: number; max: number }) =>
  typeof v === "number" && Number.isInteger(v) && v >= b.min && v <= b.max
    ? null
    : `must be a whole number from ${b.min} to ${b.max}`;

const URL_RE = /^https:\/\/[^\s/$.?#].[^\s]*$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/**
 * The pinned Chatwoot origin only (Figentra Desk, https://desk.figentra.com, for every environment;
 * staging uses its own test inbox there): the console loads a script from it and the app hands it the member's
 * identity, so an operator can never point it at another host. Same rule as
 * `CHATWOOT_ORIGIN_PATTERN` in @academorix/api (policy.test.ts checks they agree).
 */
const CHATWOOT_URL_RE = /^https:\/\/desk\.figentra\.com\/?$/;
/** Chatwoot website tokens are short alphanumeric strings (the inbox's public id). */
const CHATWOOT_TOKEN_RE = /^[A-Za-z0-9_-]{8,64}$/;

export default defineSettings("support", {
  "support.chat.provider": {
    type: "enum",
    default: "none",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: {
      label: "setting.support.chat.provider",
      description: "setting.support.chat.provider.description",
    },
    keywords: ["chatwoot", "intercom", "chat", "provider"],
    page: "support",
    group: "chat",
    order: 0,
    ui: {
      options: [
        { id: "none", i18n: "setting.option.chatProvider.none" },
        { id: "intercom", i18n: "setting.option.chatProvider.intercom" },
        { id: "chatwoot", i18n: "setting.option.chatProvider.chatwoot" },
      ],
    },
    surfaces: ["console"],
  },
  "support.chat.enabled": {
    type: "boolean",
    default: false,
    scopes: ["platform", "tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.support.chat.enabled",
      description: "setting.support.chat.enabled.description",
    },
    keywords: ["intercom", "chat", "messenger", "help"],
    page: "support",
    group: "chat",
    order: 1,
    surfaces: ["console"],
  },
  "support.chat.mobile": {
    type: "boolean",
    default: false,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: { label: "setting.support.chat.mobile" },
    keywords: ["intercom", "chat", "mobile"],
    page: "support",
    group: "chat",
    order: 2,
    surfaces: ["console"],
  },
  "support.chat.consent": {
    type: "boolean",
    default: false,
    scopes: ["user"],
    permission: {},
    sensitivity: "public",
    i18n: {
      label: "setting.support.chat.consent",
      description: "setting.support.chat.consent.description",
    },
    keywords: ["intercom", "chat", "consent", "mobile"],
    page: "support",
    group: "chat",
    order: 5,
    surfaces: ["mobile"],
  },
  "support.intercom.appId": {
    type: "string",
    default: "",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      v === "" || /^[a-z0-9]{6,16}$/i.test(String(v)) ? null : "not an Intercom app id",
    sensitivity: "public",
    i18n: {
      label: "setting.support.intercom.appId",
      description: "setting.support.intercom.appId.description",
    },
    keywords: ["intercom", "app id"],
    page: "support",
    group: "chat",
    order: 3,
    surfaces: ["console"],
  },
  "support.intercom.region": {
    type: "enum",
    default: "eu",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    sensitivity: "public",
    i18n: { label: "setting.support.intercom.region" },
    keywords: ["intercom", "region", "data residency"],
    page: "support",
    group: "chat",
    order: 4,
    ui: {
      options: [
        { id: "us", i18n: "setting.option.intercomRegion.us" },
        { id: "eu", i18n: "setting.option.intercomRegion.eu" },
        { id: "au", i18n: "setting.option.intercomRegion.au" },
      ],
    },
    surfaces: ["console"],
  },
  "support.chatwoot.baseUrl": {
    type: "string",
    default: "",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      v === "" || CHATWOOT_URL_RE.test(String(v))
        ? null
        : "must be https://desk.figentra.com (Figentra Desk)",
    sensitivity: "public",
    i18n: {
      label: "setting.support.chatwoot.baseUrl",
      description: "setting.support.chatwoot.baseUrl.description",
    },
    keywords: ["chatwoot", "chat", "address"],
    page: "support",
    group: "chat",
    order: 6,
    surfaces: ["console"],
  },
  "support.chatwoot.websiteToken": {
    type: "string",
    default: "",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      v === "" || CHATWOOT_TOKEN_RE.test(String(v)) ? null : "not a Chatwoot website token",
    sensitivity: "public",
    i18n: {
      label: "setting.support.chatwoot.websiteToken",
      description: "setting.support.chatwoot.websiteToken.description",
    },
    keywords: ["chatwoot", "chat", "website token", "inbox"],
    page: "support",
    group: "chat",
    order: 7,
    surfaces: ["console"],
  },
  // Empty by default (ACA-2124): help.academorix.com serves the console until the docs deploy
  // lands, so the apps hide the Help Centre link and article list until ops set an address.
  "support.helpCentre.url": {
    type: "string",
    default: "",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) =>
      v === "" || URL_RE.test(String(v)) ? null : "must be empty or an https:// address",
    sensitivity: "public",
    i18n: { label: "setting.support.helpCentre.url" },
    keywords: ["help", "articles", "help centre"],
    page: "support",
    group: "help",
    order: 1,
    surfaces: ["console", "mobile"],
  },
  "support.mailbox": {
    type: "string",
    default: "support@academorix.com",
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) => (EMAIL_RE.test(String(v)) ? null : "must be an e-mail address"),
    sensitivity: "public",
    i18n: { label: "setting.support.mailbox" },
    keywords: ["support", "tickets", "email"],
    page: "support",
    group: "help",
    order: 2,
    surfaces: ["console"],
  },
  "support.operator.sessionMaxAgeHours": {
    type: "integer",
    default: OPERATOR_SESSION_BOUNDS.maxAgeHours.default,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) => within(v, OPERATOR_SESSION_BOUNDS.maxAgeHours),
    sensitivity: "public",
    i18n: {
      label: "setting.support.operator.sessionMaxAgeHours",
      description: "setting.support.operator.sessionMaxAgeHours.description",
    },
    keywords: ["operator", "session", "sign out", "ops"],
    page: "support",
    group: "operators",
    order: 1,
    ui: {
      min: OPERATOR_SESSION_BOUNDS.maxAgeHours.min,
      max: OPERATOR_SESSION_BOUNDS.maxAgeHours.max,
      unit: "setting.unit.hours",
    },
    surfaces: ["console"],
  },
  "support.operator.idleMinutes": {
    type: "integer",
    default: OPERATOR_SESSION_BOUNDS.idleMinutes.default,
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: (v) => within(v, OPERATOR_SESSION_BOUNDS.idleMinutes),
    sensitivity: "public",
    i18n: {
      label: "setting.support.operator.idleMinutes",
      description: "setting.support.operator.idleMinutes.description",
    },
    keywords: ["operator", "idle", "lock", "timeout", "ops"],
    page: "support",
    group: "operators",
    order: 2,
    ui: {
      min: OPERATOR_SESSION_BOUNDS.idleMinutes.min,
      max: OPERATOR_SESSION_BOUNDS.idleMinutes.max,
      unit: "setting.unit.minutes",
    },
    surfaces: ["console"],
  },
  "support.operator.stepUpActions": {
    type: "string[]",
    default: [],
    scopes: ["platform"],
    permission: {},
    operatorOnly: true,
    validate: stepUpActionsProblem,
    sensitivity: "public",
    i18n: {
      label: "setting.support.operator.stepUpActions",
      description: "setting.support.operator.stepUpActions.description",
    },
    keywords: ["operator", "step-up", "second factor", "confirm", "ops"],
    page: "support",
    group: "operators",
    order: 3,
    ui: {
      options: STEP_UP_OPTIONAL_ACTIONS.map((id) => ({
        id,
        i18n: `setting.option.stepUpAction.${id}`,
      })),
    },
    surfaces: ["console"],
  },
});
